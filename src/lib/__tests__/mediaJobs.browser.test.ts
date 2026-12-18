import { describe, test, expect, vi } from 'vitest'
import { runMediaJob, videoProcessor } from '../mediaJobs'
import type { VideoFile } from '../ffmpeg'

async function fixture(name = 'forest.mp4') {
  const response = await fetch('/src/lib/__tests__/fixtures/workflows/' + name)
  if (!response.ok) throw new Error('Media fixture unavailable')
  return new File([await response.blob()], name)
}

const signal = new AbortController().signal
const probe = (blob: Blob) =>
  runMediaJob({ kind: 'probe', file: new File([blob], 'result.mp4') })

describe('local media worker', () => {
  test('reads HEVC without requiring a decoder, strips descriptive MP4 tags without losing sound', async () => {
    const mov = await fixture('portrait.mov')
    expect(await runMediaJob({ kind: 'probe', file: mov })).toMatchObject({
      width: 540,
      height: 960,
      codec: 'hevc',
    })
    const file = await fixture()
    const stripped = await runMediaJob({ kind: 'strip', file }, signal)
    expect(stripped).toBeInstanceOf(Blob)
    expect(
      new TextDecoder().decode(await stripped!.arrayBuffer()),
    ).not.toContain('TOOLBOX_PRIVATE_FIXTURE')
    const info = await probe(stripped!)
    expect(info).toMatchObject({
      duration: 9,
      width: 1920,
      height: 1080,
      audio_streams: [{ codec_name: 'aac', channels: 6 }],
    })
  })

  test('resizes, compresses and verifies a size cap without loading FFmpeg', async () => {
    const file = await fixture()
    const source: VideoFile = {
      file,
      name: file.name,
      preview: '',
      size: file.size,
      type: 'video/mp4',
    }
    const fallback = vi.fn(() =>
      Promise.reject(new Error('Unexpected FFmpeg load')),
    )
    const progress = vi.fn()
    const processor = videoProcessor(source, signal, progress, fallback)
    const resized = await processor.convertVideo({
      targetFormat: 'mp4',
      videoCodec: 'libx264',
      audioCodec: 'aac',
      preset: 'veryfast',
      downscale: {
        enabled: true,
        resolution: '640x640',
        maintainAspectRatio: true,
      },
      signal,
    })
    expect(await probe(resized)).toMatchObject({
      width: 640,
      height: 360,
      audio_streams: [{ codec_name: 'aac', channels: 6 }],
    })
    expect(progress).toHaveBeenCalled()
    const compressed = await processor.compressVideo({
      goal: 'balanced',
      crf: 28,
      preset: 'veryfast',
      signal,
    })
    expect(compressed.size).toBeLessThan(file.size)
    const limited = await processor.compressToSize(1_700_000, signal)
    expect(limited.size).toBeLessThanOrEqual(1_700_000)
    expect(await probe(limited)).toMatchObject({
      duration: 9,
      codec: 'h264',
      audio_streams: [{ codec_name: 'aac' }],
    })
    expect(fallback).not.toHaveBeenCalled()
  })
  test('uses the fallback for unsupported input, never for cancellation', async () => {
    const file = await fixture()
    const source: VideoFile = {
      file,
      name: file.name,
      preview: '',
      size: file.size,
      type: 'video/mp4',
    }
    const controller = new AbortController()
    const fallback = vi.fn(() => Promise.reject(new Error('FFmpeg requested')))
    const processor = videoProcessor(
      source,
      controller.signal,
      vi.fn(),
      fallback,
    )
    const clip = processor.trimVideo({ startTime: '1', endTime: '2' })
    controller.abort()
    await expect(clip).rejects.toMatchObject({ name: 'AbortError' })
    expect(fallback).not.toHaveBeenCalled()
    const invalid = new File(['not media'], 'bad.mp4')
    await expect(
      videoProcessor(
        { ...source, file: invalid },
        signal,
        vi.fn(),
        fallback,
      ).stripMetadata(),
    ).rejects.toThrow('FFmpeg requested')
    expect(fallback).toHaveBeenCalledOnce()
  })

  test('extracts and trims audio and joins clips in the local worker', async () => {
    const file = await fixture()
    const wav = await fixture('intro.wav')
    const mp3 = await runMediaJob(
      { kind: 'audio', file, format: 'mp3' },
      signal,
    )
    expect(mp3?.type).toBe('audio/mpeg')
    expect(mp3?.size).toBeGreaterThan(100_000)
    const extracted = await runMediaJob(
      { kind: 'audio', file, format: 'aac' },
      signal,
    )
    expect(extracted?.type).toBe('audio/aac')
    const trimmed = await runMediaJob(
      { kind: 'audio', file: wav, format: 'wav', range: { start: 1, end: 2 } },
      signal,
    )
    expect(trimmed?.size).toBeGreaterThan(44000)
    const joined = await runMediaJob(
      {
        kind: 'joinAudio',
        files: [wav, await fixture('soundtrack.m4a')],
        format: 'wav',
      },
      signal,
    )
    expect(joined?.size).toBeGreaterThan(2_660_000)
    expect(joined?.size).toBeLessThan(2_720_000)
    const clip = await runMediaJob(
      { kind: 'trim', file, range: { start: 1, end: 2 } },
      signal,
    )
    const part = new File([clip!], 'clip.mp4')
    const video = await runMediaJob(
      { kind: 'joinVideo', files: [part, part] },
      signal,
    )
    expect(video).toBeInstanceOf(Blob)
    const info = await probe(video!)
    expect(info?.duration).toBeGreaterThan(1.94)
    expect(info?.duration).toBeLessThan(2.18)
    expect(info?.audio_streams[0].channels).toBe(2)
  })
})
