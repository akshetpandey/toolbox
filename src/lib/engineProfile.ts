import type { convert } from 'pandoc-wasm'
import { reportError } from './errorReporting'

import type { ImageMagickProcessor } from './imagemagick'
import type { ArchiveFile, CompressionFormat, ExtractedFile } from './archive'
import type { ExifMetadata } from './metadata'

type ConvertOptions = Parameters<typeof convert>[0]
type ConvertResult = Awaited<ReturnType<typeof convert>>
type ImageMethod = Exclude<keyof ImageMagickProcessor, 'dispose'>
type ImageJob = {
  [M in ImageMethod]: { action: M; args: Parameters<ImageMagickProcessor[M]> }
}[ImageMethod]
export interface EngineJobs {
  png: { input: { file: File; quality: number }; output: Blob }
  magick: {
    input: ImageJob
    output: Awaited<ReturnType<ImageMagickProcessor[ImageMethod]>>
  }
  archive: {
    input:
      | { action: 'media'; zipBytes: Uint8Array }
      | {
          action: 'compress'
          files: ArchiveFile[]
          format: CompressionFormat
          name: string
        }
      | {
          action: 'decompress'
          bytes: Uint8Array
          name: string
          password?: string
        }
    output: Uint8Array | ExtractedFile[] | Record<string, Uint8Array>
  }
  magic: {
    input: Uint8Array
    output: { mimeType: string; description: string }
  }
  exif: { input: { file: File; write: boolean }; output: Blob | ExifMetadata }
  pandoc: {
    input: { options: ConvertOptions; name: string; source: Blob }
    output: Pick<ConvertResult, 'stdout' | 'files' | 'stderr'>
  }
  typst: {
    input: { source: string; files: Record<string, Uint8Array> }
    output: Uint8Array
  }
}

export type Engine = keyof EngineJobs
export type EngineRequest = {
  [K in Engine]: { engine: K; url: string; input: EngineJobs[K]['input'] }
}[Engine]

const profiles = import.meta.env.ENGINE_PROFILES as
  | Partial<Record<Engine, string>>
  | undefined
const disabled = new Set<Engine>()

export function hasProfile(engine: Engine) {
  return Boolean(profiles?.[engine]) && !disabled.has(engine)
}

// Each trial owns its entire heap. Only a complete result crosses the boundary.
// No transfer list: the caller must retain all inputs for the stock operation.
const queues = new Map<Engine, Promise<unknown>>()
export async function runProfile<K extends Engine>(
  engine: K,
  input: EngineJobs[K]['input'],
): Promise<EngineJobs[K]['output'] | undefined> {
  if (!hasProfile(engine)) return
  // Batch uploads must not start an unbounded number of WASM heaps.
  const next = (queues.get(engine) ?? Promise.resolve()).then(() =>
    attempt(engine, input),
  )
  queues.set(engine, next)
  try {
    return await next
  } finally {
    if (queues.get(engine) === next) queues.delete(engine)
  }
}

async function attempt<K extends Engine>(
  engine: K,
  input: EngineJobs[K]['input'],
): Promise<EngineJobs[K]['output'] | undefined> {
  const path = profiles?.[engine]
  if (!path || disabled.has(engine)) return
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const trial = new Worker(new URL('./engine.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker = trial
    return await new Promise<EngineJobs[K]['output']>((resolve, reject) => {
      const fail = () => reject(new Error('Profiled WASM job failed'))
      timer = setTimeout(fail, 120_000)
      trial.onmessageerror = fail
      trial.onerror = (event) => {
        event.preventDefault()
        fail()
      }
      trial.onmessage = ({
        data,
      }: MessageEvent<
        { ok: true; result: EngineJobs[K]['output'] } | { ok: false }
      >) => {
        if (data?.ok && data.result != null) resolve(data.result)
        else fail()
      }
      trial.postMessage({
        engine,
        input,
        url: new URL(path, location.href).href,
      })
    })
  } catch {
    // The first miss switches this engine to stock until the page reloads.
    if (!disabled.has(engine)) {
      disabled.add(engine)
      reportError(new Error('WASM fallback'), `wasm.${engine}`)
    }
    return undefined
  } finally {
    clearTimeout(timer)
    worker?.terminate()
  }
}
