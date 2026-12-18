import type { Input } from 'mediabunny'
import type { VideoMetadata } from './ffmpeg'

const codecNames: Record<string, string> = {
  avc: 'h264',
  hevc: 'hevc',
  av1: 'av1',
}

// Read container metadata without requiring a decoder. A short packet sample
// supplies the frame rate even for formats without an average in the header.
export async function readVideoMetadata(
  input: Input,
  file: File,
): Promise<VideoMetadata | null> {
  const videos = await input.getVideoTracks()
  if (!videos.length) return null
  const duration = await input.computeDuration()
  if (!Number.isFinite(duration) || duration <= 0) return null
  const format = await input.getFormat()
  const video_streams = await Promise.all(
    videos.map(async (track) => {
      const codec = await track.getCodec()
      const name = codec ? (codecNames[codec] ?? codec) : 'Unknown'
      const stats = await track.computePacketStats(120)
      const fps = Number.isFinite(stats.averagePacketRate)
        ? Number(stats.averagePacketRate.toFixed(3))
        : undefined
      const space = await track.getColorSpace()
      const width = await track.getDisplayWidth()
      const height = await track.getDisplayHeight()
      return {
        index: track.number - 1,
        codec_name: name,
        codec_long_name: (await track.getCodecParameterString()) ?? name,
        width,
        height,
        fps,
        r_frame_rate: String(fps ?? 0),
        avg_frame_rate: String(fps ?? 0),
        color_space: space.matrix ?? undefined,
        color_transfer: space.transfer ?? undefined,
        color_primaries: space.primaries ?? undefined,
        color_range:
          space.fullRange == null
            ? undefined
            : space.fullRange
              ? 'Full'
              : 'Limited',
      }
    }),
  )
  const audio_streams = await Promise.all(
    (await input.getAudioTracks()).map(async (track) => {
      const name = (await track.getCodec()) ?? 'Unknown'
      return {
        index: track.number - 1,
        codec_name: name,
        codec_long_name: (await track.getCodecParameterString()) ?? name,
        sample_rate: await track.getSampleRate(),
        channels: await track.getNumberOfChannels(),
        bit_rate: (await track.getAverageBitrate()) ?? undefined,
        language: await track.getLanguageCode(),
        title: (await track.getName()) ?? undefined,
        is_default: (await track.getDisposition()).default,
      }
    }),
  )
  const first = video_streams[0]
  if (!first.width || !first.height) return null
  const bitRate = Math.round((file.size * 8) / duration)
  return {
    format: {
      filename: file.name,
      format_name: format.name,
      format_long_name: format.name,
      size: file.size,
      bit_rate: bitRate,
      duration,
      nb_streams: (await input.getTracks()).length,
    },
    video_streams,
    audio_streams,
    subtitle_streams: [],
    duration,
    width: first.width,
    height: first.height,
    bitrate: Math.round(bitRate / 1000) + ' kbps',
    fps: first.fps ? first.fps + ' fps' : 'Unknown',
    codec: first.codec_name,
  }
}
