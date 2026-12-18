import { MessageError } from '@/i18n/MessageError'
import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { isAnimationFormat, type AnimationInfo } from './animation'
import { loadFFmpeg } from '@/hooks/useInitFFmpeg'
import { compressVideoToSize, MediaInputError } from '@/lib/media'

export interface VideoStream {
  index: number
  codec_name: string
  codec_long_name: string
  profile?: string
  width: number
  height: number
  display_aspect_ratio?: string
  sample_aspect_ratio?: string
  pix_fmt?: string
  color_range?: string
  color_space?: string
  color_transfer?: string
  color_primaries?: string
  r_frame_rate: string
  avg_frame_rate: string
  fps?: number
  level?: number
}

export interface AudioStream {
  index: number
  codec_name: string
  codec_long_name: string
  profile?: string
  sample_rate: number
  channels: number
  channel_layout?: string
  sample_fmt?: string
  bit_rate?: number
  bits_per_sample?: number
  language?: string
  title?: string
  is_default?: boolean
}

export interface SubtitleStream {
  index: number
  codec_name: string
  codec_long_name: string
  language?: string
  title?: string
  is_default?: boolean
  is_forced?: boolean
}

export interface FormatInfo {
  filename: string
  format_name: string
  format_long_name: string
  duration: number
  size: number
  bit_rate: number
  nb_streams: number
}

export interface VideoMetadata {
  format: FormatInfo
  video_streams: VideoStream[]
  audio_streams: AudioStream[]
  subtitle_streams: SubtitleStream[]
  // Legacy fields for backward compatibility
  duration: number
  width: number
  height: number
  bitrate: string
  fps: string
  codec: string
}

export interface VideoFile {
  file: File
  preview: string
  name: string
  size: number
  type: string
  duration?: number
  animation?: AnimationInfo
  dimensions?: { width: number; height: number }
}

export interface VideoConvertOptions {
  targetFormat: string
  videoCodec: string
  audioCodec: string
  preset: string
  animation?: { fps: number; loop: boolean }
  downscale?: {
    enabled: boolean
    resolution?: string // e.g., '1920x1080', '1280x720', etc.
    customWidth?: number
    customHeight?: number
    maintainAspectRatio?: boolean
  }
  signal?: AbortSignal
}

export interface VideoCompressOptions {
  goal?: string
  crf: number
  preset: string
  signal?: AbortSignal
}

export interface TrimOptions {
  startTime: string
  endTime: string
  signal?: AbortSignal
}

export interface AudioExtractOptions {
  audioFormat: string
  signal?: AbortSignal
}

interface FFProbeStream {
  index?: number
  codec_type?: string
  codec_name?: string
  codec_long_name?: string
  profile?: string
  width?: number
  height?: number
  display_aspect_ratio?: string
  sample_aspect_ratio?: string
  pix_fmt?: string
  color_range?: string
  color_space?: string
  color_transfer?: string
  color_primaries?: string
  r_frame_rate?: string
  avg_frame_rate?: string
  level?: number
  sample_rate?: number
  channels?: number
  channel_layout?: string
  sample_fmt?: string
  bit_rate?: string
  bits_per_sample?: number
  disposition?: {
    default?: number
    forced?: number
  }
  tags?: {
    language?: string
    title?: string
  }
}

interface FFProbeFormat {
  filename?: string
  format_name?: string
  format_long_name?: string
  duration?: string
  size?: string
  bit_rate?: string
  nb_streams?: number
}

interface FFProbeOutput {
  streams?: FFProbeStream[]
  format?: FFProbeFormat
}

export class FFmpegProcessor {
  // The hook shares one FFmpeg worker across category layout mounts.
  private static inputMounts = new WeakMap<
    FFmpeg,
    {
      directoryCreated: boolean
      owner: FFmpegProcessor | null
      pending: Promise<void>
    }
  >()
  private ffmpeg: FFmpeg
  private inputDir = '/input'
  private inputFileName: string | null = null
  public inputFile: VideoFile | null = null

  constructor(ffmpeg: FFmpeg) {
    this.ffmpeg = ffmpeg
  }

  private async reloadFFmpeg() {
    const mount = this.getInputMount()
    const pending = mount.pending.then(async () => {
      if (mount.owner && mount.owner !== this) return
      const inputFile = this.inputFile
      this.inputFile = null
      this.inputFileName = null
      mount.owner = null
      mount.directoryCreated = false
      if (this.ffmpeg.loaded !== false) this.ffmpeg.terminate()
      await loadFFmpeg(this.ffmpeg)
      if (inputFile) await this.mountInput(inputFile, mount)
    })
    mount.pending = pending.catch(() => {
      // A subsequent selection may try again after a reload failure.
    })
    await pending
  }

  private getInputMount() {
    let mount = FFmpegProcessor.inputMounts.get(this.ffmpeg)
    if (!mount) {
      mount = {
        directoryCreated: false,
        owner: null,
        pending: Promise.resolve(),
      }
      FFmpegProcessor.inputMounts.set(this.ffmpeg, mount)
    }
    return mount
  }

  private async mountInput(
    videoFile: VideoFile,
    mount: ReturnType<FFmpegProcessor['getInputMount']>,
  ) {
    await this.releaseInputMount(mount)
    if (this.ffmpeg.loaded === false) {
      mount.directoryCreated = false
      await loadFFmpeg(this.ffmpeg)
    }
    if (!mount.directoryCreated) {
      await this.ffmpeg.createDir(this.inputDir)
      mount.directoryCreated = true
    }
    await this.ffmpeg.mount(
      //@ts-expect-error - WORKERFS is not a valid FFFSType
      'WORKERFS',
      { files: [videoFile.file] },
      this.inputDir,
    )
    this.inputFile = videoFile
    this.inputFileName = this.inputDir + '/' + videoFile.file.name
    mount.owner = this
  }

  private async releaseInputMount(
    mount: ReturnType<FFmpegProcessor['getInputMount']>,
  ) {
    if (!mount.owner) return
    if (this.ffmpeg.loaded !== false) {
      await this.ffmpeg.unmount(this.inputDir).catch((error: unknown) => {
        // Cancelling an encode can terminate the worker with an unmount queued.
        if (this.ffmpeg.loaded !== false) throw error
      })
    }
    mount.owner.inputFile = null
    mount.owner.inputFileName = null
    mount.owner = null
  }

  async mountInputFile(videoFile: VideoFile) {
    const mount = this.getInputMount()
    const pending = mount.pending.then(() => this.mountInput(videoFile, mount))
    mount.pending = pending.catch(() => {
      // Keep the queue usable after this caller receives its mount error.
    })
    await pending
  }

  async unmountInputFile() {
    const mount = this.getInputMount()
    const pending = mount.pending.then(async () => {
      if (mount.owner === this) await this.releaseInputMount(mount)
    })
    mount.pending = pending.catch(() => {
      // Keep the queue usable after this caller receives its mount error.
    })
    await pending
  }

  private async exec(command: string[], signal?: AbortSignal) {
    const exitCode = await this.ffmpeg.exec(command, -1, { signal })
    if (exitCode !== 0) {
      throw new Error(`FFmpeg exited with code ${exitCode}`)
    }
  }

  private getFileExtension(filename: string): string {
    return filename.split('.').pop() ?? ''
  }

  private createBlobFromFFmpegOutput(
    data: Uint8Array | string | { buffer: Uint8Array },
    mimeType: string,
  ): Blob {
    // Handle different data types from FFmpeg
    if (data instanceof Uint8Array) {
      return new Blob([data.buffer as ArrayBuffer], { type: mimeType })
    } else if (typeof data === 'string') {
      return new Blob([data], { type: mimeType })
    } else if (data?.buffer) {
      return new Blob([data.buffer.buffer as ArrayBuffer], { type: mimeType })
    } else {
      throw new Error('Unsupported data format from FFmpeg')
    }
  }

  async extractMetadata(): Promise<VideoMetadata> {
    console.log('🎬 FFmpeg: Starting metadata extraction', {
      fileName: this.inputFileName,
    })
    try {
      // Use ffprobe to get detailed metadata in JSON format
      console.log('🎬 FFmpeg: Running ffprobe for detailed metadata')
      // core-mt 0.12.10 leaves its status at -1 even when ffprobe succeeds;
      // validate the emitted JSON instead of relying on that status value.
      await this.ffmpeg.ffprobe([
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        this.inputFileName ?? '',
        '-o',
        'metadata.json',
      ])

      // Read the JSON output
      console.log('🎬 FFmpeg: Reading ffprobe output')
      const jsonData = await this.ffmpeg.readFile('metadata.json')
      const jsonString = new TextDecoder().decode(jsonData as Uint8Array)
      const probeData = JSON.parse(jsonString) as FFProbeOutput

      // Extract format information
      const formatInfo: FormatInfo = {
        filename:
          probeData.format?.filename ?? this.inputFile?.name ?? 'Unknown',
        format_name: probeData.format?.format_name ?? 'Unknown',
        format_long_name: probeData.format?.format_long_name ?? 'Unknown',
        duration:
          Number(probeData.format?.duration) > 0
            ? Number(probeData.format?.duration)
            : (this.inputFile?.animation?.duration ??
              this.inputFile?.duration ??
              0),
        size: probeData.format?.size
          ? parseInt(probeData.format.size)
          : (this.inputFile?.size ?? 0),
        bit_rate: probeData.format?.bit_rate
          ? parseInt(probeData.format.bit_rate)
          : 0,
        nb_streams: probeData.format?.nb_streams ?? 0,
      }

      // Extract video streams
      const videoStreams: VideoStream[] =
        probeData.streams
          ?.filter((stream: FFProbeStream) => stream.codec_type === 'video')
          .map((stream: FFProbeStream) => {
            const fps = stream.r_frame_rate
              ? this.calculateFps(stream.r_frame_rate)
              : undefined
            return {
              index: stream.index ?? 0,
              codec_name: stream.codec_name ?? 'Unknown',
              codec_long_name: stream.codec_long_name ?? 'Unknown',
              profile: stream.profile,
              width: stream.width ?? 0,
              height: stream.height ?? 0,
              display_aspect_ratio: stream.display_aspect_ratio,
              sample_aspect_ratio: stream.sample_aspect_ratio,
              pix_fmt: stream.pix_fmt,
              color_range: stream.color_range,
              color_space: stream.color_space,
              color_transfer: stream.color_transfer,
              color_primaries: stream.color_primaries,
              r_frame_rate: stream.r_frame_rate ?? '0/0',
              avg_frame_rate: stream.avg_frame_rate ?? '0/0',
              fps,
              level: stream.level,
            }
          }) ?? []

      // Extract audio streams
      const audioStreams: AudioStream[] =
        probeData.streams
          ?.filter((stream: FFProbeStream) => stream.codec_type === 'audio')
          .map((stream: FFProbeStream) => ({
            index: stream.index ?? 0,
            codec_name: stream.codec_name ?? 'Unknown',
            codec_long_name: stream.codec_long_name ?? 'Unknown',
            profile: stream.profile,
            sample_rate: stream.sample_rate ?? 0,
            channels: stream.channels ?? 0,
            channel_layout: stream.channel_layout,
            sample_fmt: stream.sample_fmt,
            bit_rate: stream.bit_rate ? parseInt(stream.bit_rate) : undefined,
            bits_per_sample: stream.bits_per_sample,
            language: stream.tags?.language,
            title: stream.tags?.title,
            is_default: stream.disposition?.default === 1,
          })) ?? []

      // Extract subtitle streams
      const subtitleStreams: SubtitleStream[] =
        probeData.streams
          ?.filter((stream: FFProbeStream) => stream.codec_type === 'subtitle')
          .map((stream: FFProbeStream) => ({
            index: stream.index ?? 0,
            codec_name: stream.codec_name ?? 'Unknown',
            codec_long_name: stream.codec_long_name ?? 'Unknown',
            language: stream.tags?.language,
            title: stream.tags?.title,
            is_default: stream.disposition?.default === 1,
            is_forced: stream.disposition?.forced === 1,
          })) ?? []

      // Build complete metadata object
      const metadata: VideoMetadata = {
        format: formatInfo,
        video_streams: videoStreams,
        audio_streams: audioStreams,
        subtitle_streams: subtitleStreams,
        // Legacy fields for backward compatibility
        duration: formatInfo.duration,
        width: videoStreams[0]?.width ?? this.inputFile?.dimensions?.width ?? 0,
        height:
          videoStreams[0]?.height ?? this.inputFile?.dimensions?.height ?? 0,
        bitrate: formatInfo.bit_rate
          ? `${Math.round(formatInfo.bit_rate / 1000)} kbps`
          : 'Unknown',
        fps: videoStreams[0]?.fps ? `${videoStreams[0].fps} fps` : 'Unknown',
        codec: videoStreams[0]?.codec_name ?? 'Unknown',
      }

      // Clean up files
      try {
        console.log('🎬 FFmpeg: Cleaning up temporary files')
        await this.ffmpeg.deleteFile('metadata.json')
      } catch {
        // Ignore cleanup errors
      }

      console.log(
        '🎬 FFmpeg: Metadata extraction completed successfully',
        metadata,
      )
      return metadata
    } catch (error) {
      console.error('🎬 FFmpeg: Error extracting metadata:', error)
      // Fallback to basic metadata
      const fallbackMetadata: VideoMetadata = {
        format: {
          filename: this.inputFile?.name ?? 'Unknown',
          format_name:
            this.inputFile?.type.split('/')[1]?.toUpperCase() ?? 'Unknown',
          format_long_name: 'Unknown',
          duration: this.inputFile?.duration ?? 0,
          size: this.inputFile?.size ?? 0,
          bit_rate: 0,
          nb_streams: 0,
        },
        video_streams: [],
        audio_streams: [],
        subtitle_streams: [],
        duration: this.inputFile?.duration ?? 0,
        width: this.inputFile?.dimensions?.width ?? 0,
        height: this.inputFile?.dimensions?.height ?? 0,
        bitrate: 'Unknown',
        fps: 'Unknown',
        codec: 'Unknown',
      }
      console.log('🎬 FFmpeg: Using fallback metadata', fallbackMetadata)
      return fallbackMetadata
    }
  }

  private calculateFps(frameRate: string): number | undefined {
    if (!frameRate || frameRate === '0/0') return undefined
    const [num, den] = frameRate.split('/')
    if (num && den && parseInt(den) !== 0) {
      return Math.round((parseInt(num) / parseInt(den)) * 100) / 100
    }
    return undefined
  }

  private async getCurrentVideoCodec(): Promise<string | null> {
    if (!this.inputFile) return null

    try {
      const metadata = await this.extractMetadata()
      return metadata.video_streams[0]?.codec_name || null
    } catch (error) {
      console.error('🎬 FFmpeg: Error getting current video codec:', error)
      return null
    }
  }

  private async getCurrentAudioCodec(): Promise<string | null> {
    if (!this.inputFile) return null

    try {
      const metadata = await this.extractMetadata()
      return metadata.audio_streams[0]?.codec_name || null
    } catch (error) {
      console.error('🎬 FFmpeg: Error getting current audio codec:', error)
      return null
    }
  }

  private mapCodecToFfmpegCodec(codec: string): string {
    // Map common codec names to FFmpeg codec names
    const codecMap: Record<string, string> = {
      h264: 'libx264',
      h265: 'libx265',
      hevc: 'libx265',
      vp8: 'libvpx',
      aac: 'aac',
      mp3: 'mp3',
      opus: 'libopus',
    }

    return codecMap[codec.toLowerCase()] || codec
  }

  private scaleFilters(options: VideoConvertOptions) {
    const downscale = options.downscale
    if (!downscale?.enabled) return []
    const [width, height] = downscale.resolution
      ? downscale.resolution.split('x').map(Number)
      : [downscale.customWidth ?? -1, downscale.customHeight ?? -1]
    if (
      ![width, height].every(
        (value) => Number.isInteger(value) && (value === -1 || value >= 1),
      )
    )
      throw new MediaInputError('ffmpegChooseValidOutputDimensions')
    const aspect = downscale.maintainAspectRatio
      ? `:force_original_aspect_ratio=decrease${isAnimationFormat(options.targetFormat) ? '' : ':force_divisible_by=2'}`
      : ''
    return [`scale=${width}:${height}${aspect}:flags=lanczos`]
  }

  private async convertAnimation(options: VideoConvertOptions): Promise<Blob> {
    const format = options.targetFormat
    const fps = options.animation?.fps ?? 15
    if (!Number.isInteger(fps) || fps < 1 || fps > 60)
      throw new MediaInputError('ffmpegChooseAFrameRateFrom1')
    const loop = options.animation?.loop ?? true
    const job = crypto.randomUUID()
    const output = `${job}.${format}`
    const palette = `${job}-palette.png`
    const filters = [`fps=${fps}`, ...this.scaleFilters(options)]
    const input = [
      ...this.animationInputOptions(),
      '-threads',
      '4',
      '-i',
      this.inputFileName ?? '',
    ]
    const command = [...input]
    try {
      if (format === 'gif') {
        // Two passes avoid retaining every decoded frame behind palettegen.
        await this.exec(
          [
            ...input,
            '-an',
            '-filter_threads',
            '1',
            '-vf',
            `${filters.join(',')},palettegen=stats_mode=diff`,
            '-frames:v',
            '1',
            '-threads',
            '1',
            '-f',
            'image2',
            palette,
          ],
          options.signal,
        )
        command.push(
          '-i',
          palette,
          '-an',
          '-filter_complex_threads',
          '1',
          '-lavfi',
          `[0:v]${filters.join(',')}[v];[v][1:v]paletteuse=dither=sierra2_4a`,
          '-c:v',
          'gif',
          '-loop',
          loop ? '0' : '-1',
        )
      } else if (format === 'apng') {
        command.push(
          '-an',
          '-filter_threads',
          '1',
          '-vf',
          filters.join(','),
          '-c:v',
          'apng',
          '-pix_fmt',
          'rgba',
          '-plays',
          loop ? '0' : '1',
        )
      } else {
        command.push(
          '-an',
          '-filter_threads',
          '1',
          '-vf',
          filters.join(','),
          '-c:v',
          'libwebp',
          '-lossless',
          '0',
          '-quality',
          '80',
          '-compression_level',
          '6',
          '-loop',
          loop ? '0' : '1',
        )
      }
      command.push('-threads', '4', '-f', format, output)
      await this.exec(command, options.signal)
      const data = await this.ffmpeg.readFile(output)
      return this.createBlobFromFFmpegOutput(data, `image/${format}`)
    } catch (error) {
      await this.reloadFFmpeg()
      throw error
    } finally {
      if (this.ffmpeg.loaded !== false) {
        await this.ffmpeg.deleteFile(output).catch(() => undefined)
        if (format === 'gif')
          await this.ffmpeg.deleteFile(palette).catch(() => undefined)
      }
    }
  }

  private animationInputOptions() {
    return this.inputFile?.animation ||
      /^image\/(?:gif|apng|png)$/.test(this.inputFile?.type ?? '') ||
      /\.(?:gif|apng)$/i.test(this.inputFileName ?? '')
      ? ['-ignore_loop', '1']
      : []
  }

  async convertVideo(options: VideoConvertOptions): Promise<Blob> {
    if (isAnimationFormat(options.targetFormat))
      return this.convertAnimation(options)
    console.log('🎬 FFmpeg: Starting video conversion', {
      fileName: this.inputFileName,
      options,
    })

    const outputFileName = `output.${options.targetFormat}`
    // Build FFmpeg command based on format
    const command = [
      ...this.animationInputOptions(),
      '-i',
      this.inputFileName ?? '',
    ]

    // Get current video and audio codec information
    const currentVideoCodec = this.inputFile
      ? await this.getCurrentVideoCodec()
      : null
    const currentAudioCodec = this.inputFile
      ? await this.getCurrentAudioCodec()
      : null

    // Determine if we can use stream copy for video and audio
    const canCopyVideo =
      !options.downscale?.enabled &&
      currentVideoCodec &&
      this.mapCodecToFfmpegCodec(currentVideoCodec) === options.videoCodec
    const canCopyAudio =
      currentAudioCodec &&
      this.mapCodecToFfmpegCodec(currentAudioCodec) === options.audioCodec

    // Add memory-efficient encoding options
    if (['mp4', 'mov'].includes(options.targetFormat))
      command.push('-movflags', '+faststart')
    command.push('-max_muxing_queue_size', '1024') // Limit muxing queue
    command.push('-threads', '4')

    // Build video filter chain (all filters go into a single -vf argument)
    const videoFilters = this.scaleFilters(options)
    if (this.animationInputOptions().length)
      videoFilters.push('pad=ceil(iw/2)*2:ceil(ih/2)*2')
    if (videoFilters.length > 0) {
      command.push('-vf', videoFilters.join(','))
      console.log('🎬 FFmpeg: Video filters', { videoFilters })
    }

    // Set video codec (use stream copy if possible)
    if (canCopyVideo) {
      command.push('-c:v', 'copy')
      console.log('🎬 FFmpeg: Using video stream copy')
    } else {
      command.push('-c:v', options.videoCodec)
      if (['libx264', 'libx265'].includes(options.videoCodec))
        command.push('-preset', options.preset)
      command.push('-pix_fmt', 'yuv420p')
      // Add quality constraints to prevent memory issues
      if (options.videoCodec === 'libx264') {
        command.push('-crf', '23') // Reasonable quality
        command.push('-maxrate', '2M') // Max bitrate
        command.push('-bufsize', '4M') // Buffer size
      }
    }

    // Set audio codec (use stream copy if possible)
    if (canCopyAudio) {
      command.push('-c:a', 'copy')
      console.log('🎬 FFmpeg: Using audio stream copy')
    } else {
      command.push('-c:a', options.audioCodec)
    }

    // Add format-specific settings
    if (options.targetFormat === 'webm' && !canCopyVideo) {
      command.push('-crf', '30') // Quality level for WebM
      command.push('-b:v', '1M') // Target bitrate
    }

    // VP8 (libvpx) WASM-specific encoder settings:
    // Use realtime deadline + reduced lookahead to keep memory usage low.
    if (options.videoCodec === 'libvpx' && !canCopyVideo) {
      command.push(
        '-deadline',
        'realtime',
        '-cpu-used',
        '5',
        '-lag-in-frames',
        '0',
        '-auto-alt-ref',
        '0',
      )
    }

    command.push(outputFileName)

    console.log('🎬 FFmpeg: Executing conversion command', { command })

    const startTime = Date.now()
    try {
      await this.exec(command, options.signal)
      const processingTime = Date.now() - startTime
      console.log(`🎬 FFmpeg: Conversion completed in ${processingTime}ms`)
    } catch (error) {
      console.error('🎬 FFmpeg: Conversion failed', error)
      await this.reloadFFmpeg()
      throw error
    }

    console.log('🎬 FFmpeg: Reading output file', { outputFileName })
    const data = await this.ffmpeg.readFile(outputFileName)
    console.log('🎬 FFmpeg: Video conversion completed successfully')
    await this.ffmpeg.deleteFile(outputFileName)

    return this.createBlobFromFFmpegOutput(
      data,
      options.targetFormat === 'mkv'
        ? 'video/x-matroska'
        : options.targetFormat === 'avi'
          ? 'video/x-msvideo'
          : `video/${options.targetFormat}`,
    )
  }

  async compressVideo(options: VideoCompressOptions): Promise<Blob> {
    console.log('🎬 FFmpeg: Starting video compression', {
      fileName: this.inputFileName,
      options,
    })

    const outputFileName = 'compressed.mp4'

    const command = [
      '-i',
      this.inputFileName ?? '',
      '-c:v',
      'libx264',
      '-crf',
      options.crf.toString(),
      '-preset',
      options.preset,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      // Add memory-efficient encoding options
      '-movflags',
      '+faststart',
      '-threads',
      '4', // Use a small no. of thread to avoid memory issues
      '-max_muxing_queue_size',
      '1024',
      // Add quality constraints to prevent memory issues
      '-maxrate',
      '2M',
      '-bufsize',
      '4M',
      outputFileName,
    ]

    console.log('🎬 FFmpeg: Executing compression command', { command })

    const startTime = Date.now()
    try {
      await this.exec(command, options.signal)
      const processingTime = Date.now() - startTime
      console.log(`🎬 FFmpeg: Compression completed in ${processingTime}ms`)
    } catch (error) {
      console.error('🎬 FFmpeg: Compression failed', error)
      await this.reloadFFmpeg()
      throw error
    }

    console.log('🎬 FFmpeg: Reading output file', { outputFileName })
    const data = await this.ffmpeg.readFile(outputFileName)
    console.log('🎬 FFmpeg: Video compression completed successfully')
    await this.ffmpeg.deleteFile(outputFileName)

    return this.createBlobFromFFmpegOutput(data, 'video/mp4')
  }

  async compressToSize(maxBytes: number, signal: AbortSignal) {
    if (!this.inputFileName) throw new MessageError('ffmpegChooseAVideoFirst')
    signal.throwIfAborted()
    const stop = () => {
      if (this.getInputMount().owner === this) this.ffmpeg.terminate()
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      return await compressVideoToSize(
        this.ffmpeg,
        this.inputFileName,
        maxBytes,
        signal,
      )
    } catch (error) {
      if (signal.aborted || !(error instanceof MediaInputError))
        await this.reloadFFmpeg()
      signal.throwIfAborted()
      throw error
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }

  async trimVideo(options: TrimOptions): Promise<Blob> {
    console.log('🎬 FFmpeg: Starting video trimming', {
      fileName: this.inputFileName,
      options,
    })

    const extension =
      this.inputFile?.animation?.format ??
      this.getFileExtension(this.inputFileName ?? '').toLowerCase()
    const outputFileName = `trimmed.${extension}`
    const outputMimeType = this.inputFile?.type ?? 'video/mp4'
    const seconds = (time: string) =>
      time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
    const duration = seconds(options.endTime) - seconds(options.startTime)
    const command = [
      '-ss',
      options.startTime,
      '-threads',
      '4',
      ...this.animationInputOptions(),
      '-i',
      this.inputFileName ?? '',
      '-t',
      String(duration),
      // Exclude attached pictures, chapter thumbnails and other side streams.
      // All output video is re-encoded, including cuts between keyframes.
      '-map',
      '0:V:0',
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-filter_threads',
      '1',
    ]

    if (extension === 'gif') {
      command.push('-an', '-c:v', 'gif', '-f', 'gif')
    } else if (extension === 'apng') {
      command.push('-an', '-c:v', 'apng', '-f', 'apng', '-plays', '1')
    } else if (extension === 'webm') {
      command.push(
        '-c:v',
        'libvpx',
        '-deadline',
        'realtime',
        '-cpu-used',
        '4',
        '-c:a',
        'libopus',
      )
    } else if (extension === 'avi') {
      command.push('-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'libmp3lame')
    } else if (['mp4', 'mov', 'm4v', 'mkv'].includes(extension)) {
      // Re-encode so cuts between keyframes retain video from the chosen start.
      command.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-c:a',
        'aac',
      )
    }
    command.push('-threads', '4', outputFileName)

    console.log('🎬 FFmpeg: Executing trim command', { command, extension })
    try {
      await this.exec(command, options.signal)
    } catch (error) {
      console.error('🎬 FFmpeg: Trimming failed', error)
      await this.reloadFFmpeg()
      throw error
    }

    console.log('🎬 FFmpeg: Reading output file', { outputFileName })
    const data = await this.ffmpeg.readFile(outputFileName)
    console.log('🎬 FFmpeg: Video trimming completed successfully')
    await this.ffmpeg.deleteFile(outputFileName)

    return this.createBlobFromFFmpegOutput(data, outputMimeType)
  }

  async extractAudio(options: AudioExtractOptions): Promise<Blob> {
    console.log('🎬 FFmpeg: Starting audio extraction', {
      fileName: this.inputFileName,
      options,
    })

    const outputFileName = `audio.${options.audioFormat}`

    let command: string[]
    if (options.audioFormat === 'mp3') {
      command = [
        '-i',
        this.inputFileName ?? '',
        '-vn',
        '-acodec',
        'libmp3lame',
        '-ab',
        '192k',
        outputFileName,
      ]
    } else if (options.audioFormat === 'wav') {
      command = [
        '-i',
        this.inputFileName ?? '',
        '-vn',
        '-acodec',
        'pcm_s16le',
        outputFileName,
      ]
    } else if (options.audioFormat === 'aac') {
      command = [
        '-i',
        this.inputFileName ?? '',
        '-vn',
        '-acodec',
        'aac',
        '-ab',
        '192k',
        outputFileName,
      ]
    } else {
      throw new MessageError('ffmpegUnsupportedAudioFormat', {
        audioFormat: options.audioFormat,
      })
    }

    console.log('🎬 FFmpeg: Executing audio extraction command', { command })
    try {
      await this.exec(command, options.signal)
    } catch (error) {
      console.error('🎬 FFmpeg: Audio extraction failed', error)
      await this.reloadFFmpeg()
      throw error
    }

    console.log('🎬 FFmpeg: Reading output file', { outputFileName })
    const data = await this.ffmpeg.readFile(outputFileName)
    console.log('🎬 FFmpeg: Audio extraction completed successfully')
    await this.ffmpeg.deleteFile(outputFileName)

    return this.createBlobFromFFmpegOutput(data, `audio/${options.audioFormat}`)
  }

  async stripMetadata(): Promise<Blob> {
    console.log('🎬 FFmpeg: Starting metadata stripping', {
      fileName: this.inputFileName,
    })

    const outputFileName = `stripped.${this.getFileExtension(this.inputFileName ?? '')}`

    const command = [
      '-i',
      this.inputFileName ?? '',
      '-map_metadata',
      '-1', // Remove all metadata
      '-c',
      'copy', // Use stream copy for speed (no re-encoding)
      outputFileName,
    ]

    console.log('🎬 FFmpeg: Executing metadata stripping command', { command })
    try {
      await this.exec(command)
    } catch (error) {
      console.error('🎬 FFmpeg: Metadata stripping failed', error)
      await this.reloadFFmpeg()
      throw error
    }

    console.log('🎬 FFmpeg: Reading output file', { outputFileName })
    const data = await this.ffmpeg.readFile(outputFileName)
    console.log('🎬 FFmpeg: Metadata stripping completed successfully')
    await this.ffmpeg.deleteFile(outputFileName)

    return this.createBlobFromFFmpegOutput(
      data,
      this.inputFile?.type ?? 'video/mp4',
    )
  }
}
