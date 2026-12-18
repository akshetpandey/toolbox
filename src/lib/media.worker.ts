import {
  ADTS,
  FLAC,
  MATROSKA,
  MP3,
  MP4,
  MPEG_TS,
  OGG,
  QTFF,
  Quality,
  WAVE,
  WEBM,
  AdtsOutputFormat,
  BlobSource,
  BufferTarget,
  Conversion,
  canEncodeAudio,
  Input,
  MkvOutputFormat,
  MovOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  WavOutputFormat,
  WebMOutputFormat,
  type ConversionOptions,
  type ConversionAudioOptions,
  type InputAudioTrack,
  type InputVideoTrack,
  type OutputFormat,
  type VideoCodec,
  type AudioCodec,
} from 'mediabunny'
import type { MediaJob, MediaResponse } from './mediaJobs'
import { encodingBudget, maxVideoSide } from './encodingBudget'
import { readVideoMetadata } from './mediaMetadata'
import { joinMedia } from './mediaJoin'

function openFile(file: File) {
  // Only self-contained files. In particular, never follow playlist URLs.
  return new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM, MATROSKA, MPEG_TS, MP3, WAVE, OGG, ADTS, FLAC],
  })
}

function formatFor(extension: string) {
  switch (extension) {
    case 'mp4':
    case 'm4v':
      return new Mp4OutputFormat()
    case 'mov':
      return new MovOutputFormat()
    case 'mkv':
      return new MkvOutputFormat()
    case 'webm':
      return new WebMOutputFormat()
  }
}

const videoCodecs: Record<string, VideoCodec> = {
  libx264: 'avc',
  libx265: 'hevc',
  libvpx: 'vp8',
}
const audioCodecs: Record<string, AudioCodec> = {
  aac: 'aac',
  mp3: 'mp3',
  libopus: 'opus',
}
const audioFormats = {
  aac: { format: AdtsOutputFormat, codec: 'aac', mime: 'audio/aac' },
  m4a: { format: Mp4OutputFormat, codec: 'aac', mime: 'audio/mp4' },
  mp3: { format: Mp3OutputFormat, codec: 'mp3', mime: 'audio/mpeg' },
  wav: { format: WavOutputFormat, codec: 'pcm-s16', mime: 'audio/wav' },
} as const

function send(message: MediaResponse) {
  postMessage(message)
}

type Options = Pick<ConversionOptions, 'video' | 'audio' | 'trim' | 'copy'>
async function convert(
  input: Input,
  format: OutputFormat,
  options: Options,
  audioMime?: string,
) {
  const output = new Output({ format, target: new BufferTarget() })
  const conversion = await Conversion.init({
    input,
    output,
    ...options,
    tracks: audioMime ? 'primary' : 'all',
    // A trim must never copy a GOP or use an edit list to hide earlier frames.
    // Re-encode audio too, and never carry artwork or chapters into a clip.
    copy: options.trim ? false : options.copy,
    tags: {},
    showWarnings: false,
  })
  // isValid alone can mean a silent video (or audio without the video).
  if (
    !conversion.isValid ||
    conversion.discardedTracks.some(
      ({ reason }) => reason !== 'discarded_by_user',
    )
  )
    return null
  // Descriptive track names are independent of container tags.
  for (const track of output.tracks) delete track.metadata.name
  conversion.onProgress = (fraction) => send({ progress: fraction })
  await conversion.execute()
  const data = output.target.buffer
  return data?.byteLength
    ? new Blob([data], { type: audioMime ?? format.mimeType })
    : null
}

async function dimensions(
  track: InputVideoTrack,
  width: number,
  height: number,
  keepAspect: boolean,
) {
  if (keepAspect) {
    const w = await track.getDisplayWidth()
    const h = await track.getDisplayHeight()
    const scale = Math.min(width / w, height / h)
    width = Math.max(2, Math.floor((w * scale) / 2) * 2)
    height = Math.max(2, Math.floor((h * scale) / 2) * 2)
  }
  return { width, height, fit: 'fill' as const }
}

async function compress(
  input: Input,
  track: InputVideoTrack,
  job: Extract<MediaJob, { kind: 'compress' | 'size' }>,
) {
  const duration = await input.computeDuration()
  if (!Number.isFinite(duration) || duration <= 0) return null
  const audio = await input.getPrimaryAudioTrack()
  const bySize = job.kind === 'size'
  const budget = encodingBudget(
    bySize ? job.maxBytes : job.file.size,
    duration,
    !!audio,
  )
  // Keep compatible AAC packets intact. Native AAC encoders can reject a
  // 5.1 track at 128 kbps even after a successful capability check.
  const copyAudio = audio && (await audio.getCodec()) === 'aac'
  if (copyAudio) {
    const rate =
      (await audio.getAverageBitrate()) ??
      (await audio.computePacketStats(120)).averageBitrate
    budget.videoKbps += budget.audioKbps - Math.ceil(rate / 1000)
  }
  if (!bySize) {
    // Quality goals are relative to the source. Explicit CRF/preset controls
    // are handled by the software encoder instead.
    const factor =
      job.goal === 'smaller' ? 0.4 : job.goal === 'balanced' ? 0.62 : 0.85
    budget.videoKbps = Math.max(24, Math.round(budget.videoKbps * factor))
  }
  for (let attempt = 0; attempt < 3 && budget.videoKbps >= 24; attempt++) {
    const limit = maxVideoSide(budget.videoKbps)
    const size = bySize
      ? await dimensions(
          track,
          Math.min(limit, await track.getDisplayWidth()),
          Math.min(limit, await track.getDisplayHeight()),
          true,
        )
      : {}
    const result = await convert(input, new Mp4OutputFormat(), {
      video: {
        codec: 'avc',
        quality: new Quality({ bitrate: budget.videoKbps * 1000 }),
        ...size,
      },
      audio: {
        codec: 'aac',
        quality:
          audio && !copyAudio
            ? new Quality({ bitrate: budget.audioKbps * 1000 })
            : undefined,
      },
    })
    if (!result || !bySize || result.size <= job.maxBytes) return result
    budget.videoKbps = Math.floor(
      ((budget.videoKbps * job.maxBytes) / result.size) * 0.88,
    )
  }
  // Fall back to the two-pass encoder if rate control overshot the limit.
  return null
}

// The encoder extension bundles its own LAME WASM locally. Leave it out of
// the initial worker and load it only when an MP3 actually needs encoding.
async function enableMp3() {
  if (!(await canEncodeAudio('mp3'))) {
    const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder')
    registerMp3Encoder()
  }
}

async function audioOptions(
  codec: AudioCodec,
  track: InputAudioTrack,
  trimming = false,
): Promise<ConversionAudioOptions> {
  if (codec !== 'mp3' || (!trimming && (await track.getCodec()) === 'mp3'))
    return { codec }
  await enableMp3()
  return {
    codec,
    numberOfChannels: Math.min(2, await track.getNumberOfChannels()),
    quality: new Quality({ bitrate: 192000 }),
  }
}

async function processJob(job: MediaJob) {
  if (job.kind === 'joinVideo' || job.kind === 'joinAudio') {
    const audio = job.kind === 'joinAudio' ? audioFormats[job.format] : null
    if (audio?.codec === 'mp3') await enableMp3()
    return joinMedia(
      job.files,
      openFile,
      audio
        ? { format: new audio.format(), mime: audio.mime, codec: audio.codec }
        : null,
    )
  }
  const { file } = job
  const input = openFile(file)
  try {
    if (job.kind === 'probe') return await readVideoMetadata(input, file)
    if (job.kind === 'audio') {
      const audio = await input.getPrimaryAudioTrack()
      if (!audio) return null
      if (job.range) {
        const { start, end } = job.range
        const duration = await audio.computeDuration()
        if (
          !Number.isFinite(start) ||
          start < 0 ||
          start >= duration ||
          (end !== undefined &&
            (!Number.isFinite(end) || end <= start || end > duration + 0.01))
        )
          return null
      }
      const target = audioFormats[job.format]
      return await convert(
        input,
        new target.format(),
        {
          video: { discard: true },
          audio: await audioOptions(target.codec, audio, !!job.range),
          trim: job.range,
        },
        target.mime,
      )
    }
    const video = await input.getPrimaryVideoTrack()
    if (!video) return null
    switch (job.kind) {
      case 'size':
      case 'compress':
        return await compress(input, video, job)
      case 'strip':
      case 'trim': {
        const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
        const format = formatFor(extension)
        if (!format) return null
        if (job.kind === 'strip')
          return await convert(input, format, { copy: { mode: 'forced' } })
        const webm = extension === 'webm'
        return await convert(input, format, {
          trim: job.range,
          video: { codec: webm ? 'vp8' : 'avc' },
          audio: { codec: webm ? 'opus' : 'aac' },
        })
      }
      case 'convert': {
        const { targetFormat, videoCodec, audioCodec, downscale } = job.options
        const format = formatFor(targetFormat)
        if (!format || !videoCodecs[videoCodec] || !audioCodecs[audioCodec])
          return null
        let size = {}
        if (downscale?.enabled) {
          const [width, height] = downscale.resolution
            ?.split('x')
            .map(Number) ?? [downscale.customWidth, downscale.customHeight]
          if (!width || !height || width < 1 || height < 1) return null
          size = await dimensions(
            video,
            width,
            height,
            !!downscale.maintainAspectRatio,
          )
        }
        return await convert(input, format, {
          video: { codec: videoCodecs[videoCodec], ...size },
          audio: (track) => audioOptions(audioCodecs[audioCodec], track),
        })
      }
    }
  } finally {
    input.dispose()
  }
}

globalThis.onmessage = ({ data }: MessageEvent<MediaJob>) => {
  void processJob(data).then(
    (result) => send({ result }),
    // Platform encoders can also fail *after* a successful capability check.
    () => send({ result: null }),
  )
}
