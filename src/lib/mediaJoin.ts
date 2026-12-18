import {
  AudioSample,
  Conversion,
  NullTarget,
  WavOutputFormat,
  AudioSampleSource,
  BufferTarget,
  Mp4OutputFormat,
  Output,
  VideoSampleSink,
  VideoSampleSource,
  canEncodeAudio,
  Quality,
  type AudioCodec,
  type Input,
  type InputAudioTrack,
  type InputVideoTrack,
  type OutputFormat,
} from 'mediabunny'

async function appendVideo(
  source: VideoSampleSource,
  track: InputVideoTrack,
  offset: number,
  start: number,
  end: number,
) {
  let written = false
  for await (const sample of new VideoSampleSink(track).samples(start, end)) {
    try {
      sample.setTimestamp(offset + Math.max(0, sample.timestamp - start))
      await source.add(sample)
      written = true
    } finally {
      sample.close()
    }
  }
  if (!written) throw new Error('Empty video track')
}

const stereo = { sampleRate: 48000, numberOfChannels: 2 }

// Each clip gets its own resampler. The shared encoder only sees stereo 48 kHz
// samples, even when consecutive inputs have different rates or layouts.
async function appendAudio(
  source: AudioSampleSource,
  track: InputAudioTrack | null,
  offset: number,
  start: number,
  end: number,
) {
  const { sampleRate, numberOfChannels } = stereo
  let cursor = 0
  const pad = async (until: number) => {
    let frames = Math.round((until - cursor) * sampleRate)
    while (frames > 0) {
      const count = Math.min(4096, frames)
      const silence = new AudioSample({
        ...stereo,
        format: 'f32',
        data: new Float32Array(count * numberOfChannels),
        timestamp: offset + cursor,
      })
      try {
        await source.add(silence)
      } finally {
        silence.close()
      }
      frames -= count
      cursor += count / sampleRate
    }
  }
  if (track) {
    // Read the normalized samples in the process callback. NullTarget discards
    // the temporary PCM output instead of buffering a second file in memory.
    const conversion = await Conversion.init({
      input: track.input,
      output: new Output({
        format: new WavOutputFormat(),
        target: new NullTarget(),
      }),
      tracks: 'primary',
      copy: false,
      trim: { start, end },
      video: { discard: true },
      tags: {},
      showWarnings: false,
      audio: {
        codec: 'pcm-f32',
        ...stereo,
        async process(sample) {
          await pad(Math.min(sample.timestamp, end - start))
          const part = sample.clone()
          try {
            part.setTimestamp(offset + cursor)
            await source.add(part)
            cursor += part.duration
          } finally {
            part.close()
          }
          return sample
        },
      },
    })
    if (!conversion.isValid) throw new Error('Cannot normalize audio')
    await conversion.execute()
    if (!cursor) throw new Error('Empty audio track')
  }
  // Preserve silence, including clips without an audio track.
  await pad(end - start)
}

export async function joinMedia(
  files: readonly File[],
  openFile: (file: File) => Input,
  audioOnly: { codec: AudioCodec; format: OutputFormat; mime: string } | null,
) {
  const codec = audioOnly?.codec ?? 'aac'
  if (!(await canEncodeAudio(codec, stereo))) return null
  const inputs = files.map(openFile)
  try {
    const clips = []
    for (const input of inputs) {
      const video = audioOnly ? null : await input.getPrimaryVideoTrack()
      const audio = await input.getPrimaryAudioTrack()
      const primary = video ?? audio
      if (!primary || (!audioOnly && !video) || !(await primary.canDecode()))
        return null
      if (video && audio && !(await audio.canDecode())) return null
      const start = Math.max(0, await primary.getFirstTimestamp())
      const end = await primary.computeDuration()
      if (!Number.isFinite(end) || end <= start) return null
      clips.push({ video, audio, start, end })
    }
    const output = new Output({
      format: audioOnly?.format ?? new Mp4OutputFormat(),
      target: new BufferTarget(),
    })
    const first = clips[0].video
    let videoSource: VideoSampleSource | undefined
    if (first) {
      const width = await first.getDisplayWidth()
      const height = await first.getDisplayHeight()
      videoSource = new VideoSampleSource({
        codec: 'avc',
        quality: new Quality('high'),
        sizeChangeBehavior: 'contain',
        transform: {
          width: width > height ? 1280 : 720,
          height: height > width ? 1280 : 720,
          fit: 'contain',
          frameRate: 30,
        },
      })
      output.addVideoTrack(videoSource)
    }
    const audioSource = new AudioSampleSource({
      codec,
      quality:
        codec === 'pcm-s16' ? undefined : new Quality({ bitrate: 192000 }),
    })
    output.addAudioTrack(audioSource)
    await output.start()
    let offset = 0
    for (const { video, audio, start, end } of clips) {
      await Promise.all([
        videoSource &&
          video &&
          appendVideo(videoSource, video, offset, start, end),
        appendAudio(audioSource, audio, offset, start, end),
      ])
      offset += end - start
    }
    await output.finalize()
    const data = output.target.buffer
    return data?.byteLength
      ? new Blob([data], { type: audioOnly?.mime ?? 'video/mp4' })
      : null
  } finally {
    for (const input of inputs) input.dispose()
  }
}
