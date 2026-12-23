import { reportError } from './errorReporting'
import type {
  FFmpegProcessor,
  VideoConvertOptions,
  VideoFile,
  VideoMetadata,
} from './ffmpeg'
import type { AudioFormat } from './media'

export interface TimeRange {
  start: number
  end?: number
}
export interface Waveform {
  duration: number
  peaks: Float32Array
}
type PreviewJob =
  | { kind: 'waveform'; file: File }
  | { kind: 'frames'; file: File; start: number; end: number }
type ExportJob =
  | {
      kind: 'convert'
      file: File
      options: Omit<VideoConvertOptions, 'signal'>
    }
  | { kind: 'compress'; file: File; goal: string }
  | { kind: 'size'; file: File; maxBytes: number }
  | { kind: 'trim'; file: File; range: TimeRange }
  | { kind: 'strip'; file: File }
  | {
      kind: 'audio'
      file: File
      format: AudioFormat | 'aac'
      range?: TimeRange
    }
  | { kind: 'joinAudio'; files: readonly File[]; format: AudioFormat }
  | { kind: 'joinVideo'; files: readonly File[] }

export type MediaJob = ExportJob | PreviewJob | { kind: 'probe'; file: File }
type JobResult = VideoMetadata | Blob | Waveform | Blob[] | null
let stockMp3 = false
export type MediaResponse =
  | { mp3Trial: true }
  | { progress: number }
  | { result: JobResult }

type Progress = (fraction: number) => void

// One worker owns all decoders, encoders and temporary data for a job. Stopping
// it on abort also interrupts probing, or a stalled platform codec.
export function runMediaJob(
  job: Extract<MediaJob, { kind: 'probe' }>,
  signal?: AbortSignal,
): Promise<VideoMetadata | null>
export function runMediaJob(
  job: Extract<PreviewJob, { kind: 'waveform' }>,
  signal: AbortSignal,
): Promise<Waveform | null>
export function runMediaJob(
  job: Extract<PreviewJob, { kind: 'frames' }>,
  signal: AbortSignal,
): Promise<Blob[] | null>
export function runMediaJob(
  job: ExportJob,
  signal: AbortSignal,
  progress?: Progress,
): Promise<Blob | null>
export async function runMediaJob(
  job: MediaJob,
  signal?: AbortSignal,
  progress?: Progress,
) {
  let trial = false
  const result = await runWorker(job, signal, progress, () => {
    trial = true
  })
  if (result !== null || !trial) return result
  signal?.throwIfAborted()
  if (!stockMp3) {
    stockMp3 = true
    reportError(new Error('WASM fallback'), 'wasm.lame')
  }
  return runWorker(job, signal, progress)
}

async function runWorker(
  job: MediaJob,
  signal: AbortSignal | undefined,
  progress: Progress | undefined,
  onTrial?: () => void,
) {
  signal?.throwIfAborted()
  if (typeof Worker === 'undefined') return null
  let worker: Worker
  try {
    worker = new Worker(new URL('./media.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch {
    return null
  }
  const { promise, resolve, reject } = Promise.withResolvers<JobResult>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => reject(signal?.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    worker.onmessage = ({ data }: MessageEvent<MediaResponse>) => {
      if ('mp3Trial' in data) {
        onTrial?.()
        timer ??= setTimeout(() => resolve(null), 120_000)
      } else if ('progress' in data) progress?.(data.progress)
      else resolve(data.result)
    }
    worker.onerror = (event) => {
      event.preventDefault()
      resolve(null)
    }
    worker.onmessageerror = () => resolve(null)
    worker.postMessage(stockMp3 ? { ...job, stockMp3: true } : job)
    return await promise
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
    worker.terminate()
  }
}

type Fallback = () => Promise<FFmpegProcessor>
export type VideoProcessor = Pick<
  FFmpegProcessor,
  | 'compressVideo'
  | 'compressToSize'
  | 'convertVideo'
  | 'trimVideo'
  | 'extractAudio'
  | 'stripMetadata'
>

export function videoProcessor(
  source: VideoFile,
  signal: AbortSignal,
  progress: Progress,
  fallback: Fallback,
): VideoProcessor {
  const { file } = source
  const process = async (
    job: ExportJob | null,
    run: (processor: FFmpegProcessor) => Promise<Blob>,
  ) => {
    if (job && !source.animation) {
      const result = await runMediaJob(job, signal, progress)
      if (result) return result
    }
    signal.throwIfAborted()
    const processor = await fallback()
    signal.throwIfAborted()
    return run(processor)
  }
  return {
    convertVideo(options) {
      const { signal: _signal, ...settings } = options
      return process(
        !settings.animation && settings.preset === 'veryfast'
          ? { kind: 'convert', file, options: settings }
          : null,
        (p) => p.convertVideo(options),
      )
    },
    compressVideo(options) {
      const { goal } = options
      return process(
        goal && goal !== 'custom' ? { kind: 'compress', file, goal } : null,
        (p) => p.compressVideo(options),
      )
    },
    compressToSize(maxBytes) {
      return process({ kind: 'size', file, maxBytes }, (p) =>
        p.compressToSize(maxBytes, signal),
      )
    },
    trimVideo(options) {
      const range = {
        start: Number(options.startTime),
        end: Number(options.endTime),
      }
      return process({ kind: 'trim', file, range }, (p) => p.trimVideo(options))
    },
    extractAudio(options) {
      const format = options.audioFormat
      return process(
        format === 'mp3' || format === 'aac' || format === 'wav'
          ? { kind: 'audio', file, format }
          : null,
        (p) => p.extractAudio(options),
      )
    },
    stripMetadata() {
      return process({ kind: 'strip', file }, (p) => p.stripMetadata())
    },
  }
}
