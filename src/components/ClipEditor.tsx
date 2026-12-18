import { useEffect, useRef, useState } from 'react'
import { Input, Label } from '@/components/ui'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { runMediaJob, type Waveform } from '@/lib/mediaJobs'
import { previewFrames } from '@/lib/media'

interface Range {
  start: string
  end: string
}
interface Props {
  file: File
  videoURL?: string
  animation?: boolean
  duration: number
  onDuration?: (seconds: number) => void
  range: Range
  onChange: (update: Partial<Range>) => void
  invalid: boolean
  disabled: boolean
}

export function isValidRange(
  { start, end }: Range,
  duration: number,
  allowOpenEnd = false,
) {
  const from = Number(start)
  const to = Number(end)
  if (
    !start.trim() ||
    !Number.isFinite(from) ||
    from < 0 ||
    (duration > 0 && from >= duration)
  )
    return false
  if (!end.trim()) return allowOpenEnd
  return Number.isFinite(to) && to > from && (!duration || to <= duration)
}

// Some browsers support a codec in Web Audio but not in a WebCodecs worker.
// Bound this whole-file fallback to short recordings and downsample it.
async function shortWaveform(
  file: File,
  duration: number,
  signal: AbortSignal,
) {
  if (!duration || duration > 300 || file.size > 16 * 1024 * 1024) return null
  const data = await file.arrayBuffer()
  signal.throwIfAborted()
  const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data)
  const peaks = new Float32Array(480)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = buffer.getChannelData(c)
    for (let i = 0; i < samples.length; i++) {
      const bin = Math.floor((i * peaks.length) / samples.length)
      peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]))
    }
  }
  return { duration: buffer.duration, peaks }
}

function Frames({
  file,
  start,
  end,
}: {
  file: File
  start: number
  end: number
}) {
  const t = useWorkspaceTranslator()
  const [urls, setUrls] = useState<string[] | null>()
  useEffect(() => {
    const controller = new AbortController()
    let images: string[] = []
    setUrls(undefined)
    const id = window.setTimeout(() => {
      void previewFrames(file, start, end, controller.signal).then(
        (frames) => {
          if (controller.signal.aborted) return
          images = frames.map((frame) => URL.createObjectURL(frame))
          setUrls(images)
        },
        () => {
          if (!controller.signal.aborted) setUrls(null)
        },
      )
    }, 250)
    return () => {
      window.clearTimeout(id)
      controller.abort()
      images.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [file, start, end])
  return urls ? (
    <div className="grid grid-cols-2 gap-3">
      {urls.map((url, i) => (
        <figure key={url}>
          <img
            alt=""
            className="aspect-video w-full rounded-lg bg-black object-contain"
            src={url}
          />
          <figcaption className="pt-1 text-center text-sm">
            {t(i ? 'videosTrimClipEnd' : 'videosTrimClipStart')}
          </figcaption>
        </figure>
      ))}
    </div>
  ) : (
    <p className="text-sm text-muted-foreground" role="status">
      {t(
        urls === null
          ? 'videosPreviewIsUnavailableForThisVideo'
          : 'videosReadingVideoInformation',
      )}
    </p>
  )
}

export function Wave({ peaks }: { peaks: Float32Array }) {
  const t = useWorkspaceTranslator()
  const scale = 42 / Math.max(0.01, ...peaks)
  return (
    <svg
      role="img"
      aria-label={t('mediaWaveform')}
      viewBox="0 0 480 90"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full text-primary"
    >
      <path
        stroke="currentColor"
        strokeWidth="1.5"
        d={Array.from({ length: 240 }, (_, i) => {
          const height = Math.max(
            1,
            Math.round(scale * Math.max(peaks[i * 2], peaks[i * 2 + 1])),
          )
          return `M${2 * i + 1} ${45 - height}v${height * 2}`
        }).join('')}
      />
    </svg>
  )
}

export function useWaveform(file: File, duration: number, video = false) {
  const [wave, setWave] = useState<Waveform | null>()
  useEffect(() => {
    if (video) return
    const controller = new AbortController()
    const { signal } = controller
    void runMediaJob({ kind: 'waveform', file }, signal).then(
      (result) => {
        if (!signal.aborted) setWave(result)
      },
      () => {
        if (!signal.aborted) setWave(null)
      },
    )
    return () => {
      controller.abort()
    }
  }, [file, video])

  useEffect(() => {
    if (wave !== null || !duration || video) return
    const controller = new AbortController()
    void shortWaveform(file, duration, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted && result) setWave(result)
      },
      () => {
        /* The timeline and numeric controls still work without peaks. */
      },
    )
    return () => controller.abort()
  }, [duration, file, video, wave])

  return wave
}

export function ClipEditor({
  file,
  videoURL,
  animation,
  duration,
  onDuration,
  range,
  onChange,
  invalid,
  disabled,
}: Props) {
  const t = useWorkspaceTranslator()
  const [failed, setFailed] = useState(false)

  const player = useRef<HTMLMediaElement | null>(null)
  const playhead = useRef<HTMLSpanElement>(null)
  const video = videoURL !== undefined
  const wave = useWaveform(file, duration, video)
  const start = Math.min(duration, Math.max(0, Number(range.start) || 0))
  const end = Math.max(
    start,
    Math.min(duration, range.end ? Number(range.end) || 0 : duration),
  )
  const fraction = (seconds: number) => `${(seconds / duration) * 100}%`
  const step = Math.min(0.001, duration)

  useEffect(() => {
    if (video) return
    const audio = player.current
    if (!audio) return
    const url = URL.createObjectURL(file)
    audio.src = url
    return () => URL.revokeObjectURL(url)
  }, [file, video])
  useEffect(() => {
    if (wave?.duration && Number.isFinite(wave.duration))
      onDuration?.(wave.duration)
  }, [wave, onDuration])

  // Seeking to the end lets the user inspect that cut. Play then restarts
  // from the beginning of the selection instead of continuing past it.
  const previousEnd = useRef(end)
  useEffect(() => {
    const media = player.current
    if (!media || !duration || invalid || failed) return
    const toEnd = end !== previousEnd.current && end < duration
    previousEnd.current = end
    if (!media.paused) media.pause()
    let frame = 0
    const position = () => {
      if (playhead.current)
        playhead.current.style.left = `${Math.max(0, Math.min(media.currentTime / duration, 1)) * 100}%`
    }
    const seek = () => {
      media.currentTime = toEnd ? Math.max(start, end - 0.001) : start
      position()
    }
    const tick = () => {
      cancelAnimationFrame(frame)
      if (!media.paused && media.currentTime < start && !media.seeking)
        media.currentTime = start
      if (!media.paused && media.currentTime >= end) {
        media.pause()
        media.currentTime = end
      }
      position()
      if (!media.paused) frame = requestAnimationFrame(tick)
    }
    const play = () => {
      if (media.currentTime < start || media.currentTime >= end - 0.002)
        media.currentTime = start
      tick()
    }
    if (media.readyState >= 1) seek()
    media.addEventListener('loadedmetadata', seek)
    media.addEventListener('play', play)
    media.addEventListener('timeupdate', tick)
    media.addEventListener('seeked', position)
    return () => {
      cancelAnimationFrame(frame)
      media.removeEventListener('loadedmetadata', seek)
      media.removeEventListener('play', play)
      media.removeEventListener('timeupdate', tick)
      media.removeEventListener('seeked', position)
      if (!media.paused) media.pause()
    }
  }, [duration, start, end, failed, invalid])

  const mediaProps = {
    controls: true,
    preload: 'metadata',
    ref: (node: HTMLMediaElement | null) => {
      player.current = node
    },
    onError: () => setFailed(true),
  }
  return (
    <>
      {animation ? (
        <img
          src={videoURL}
          alt={t('videosSourceAnimationPreview')}
          className="mx-auto max-h-72 rounded-lg object-contain"
        />
      ) : video ? (
        failed ? (
          duration > 0 &&
          !invalid && <Frames file={file} start={start} end={end} />
        ) : (
          <video
            {...mediaProps}
            playsInline
            src={videoURL}
            aria-label={t('videosSourceVideoPreview')}
            className="max-h-80 w-full rounded-lg bg-black object-contain"
          />
        )
      ) : failed ? (
        <p className="text-sm text-muted-foreground">
          {t('mediaToolPreviewIsUnavailableYouCanStill')}
        </p>
      ) : (
        <audio
          {...mediaProps}
          className="w-full"
          aria-label={t('mediaToolPreviewAudio')}
          onLoadedMetadata={(e) => {
            const length = e.currentTarget.duration
            if (!wave && Number.isFinite(length) && length > 0)
              onDuration?.(length)
          }}
        />
      )}
      {duration > 0 && (
        <div
          role="group"
          aria-label={t('videosTrimClipTimeline')}
          className="rounded-xl border bg-muted/40 p-3"
        >
          <div dir="ltr" className={wave ? 'relative h-24' : 'relative h-12'}>
            <div className="absolute inset-y-0 inset-x-[11px]">
              {wave ? (
                <Wave peaks={wave.peaks} />
              ) : (
                <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-border" />
              )}
              <div
                className="absolute inset-y-0 left-0 bg-muted/75"
                style={{ width: fraction(start) }}
              />
              <div
                className="absolute inset-y-0 right-0 bg-muted/75"
                style={{ left: fraction(end) }}
              />
              <div
                className="absolute inset-y-0 rounded-sm border-x-2 border-primary bg-primary/10"
                style={{ left: fraction(start), width: fraction(end - start) }}
              >
                {!wave && (
                  <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 bg-primary" />
                )}
              </div>
              {!failed && !animation && (
                <span
                  aria-hidden="true"
                  ref={playhead}
                  className="absolute inset-y-0 w-px bg-foreground"
                />
              )}
            </div>
            <input
              type="range"
              aria-label={t('videosTrimClipStart')}
              min={0}
              max={duration}
              step={step}
              value={start}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  start: String(
                    Math.max(0, Math.min(e.target.valueAsNumber, end - step)),
                  ),
                })
              }
              className={`dual-range absolute inset-0 w-full ${start > duration / 2 ? 'z-10' : ''}`}
            />
            <input
              type="range"
              aria-label={t('videosTrimClipEnd')}
              min={0}
              max={duration}
              step={step}
              value={end}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  end: String(
                    Math.min(
                      duration,
                      Math.max(e.target.valueAsNumber, start + step),
                    ),
                  ),
                })
              }
              className="dual-range absolute inset-0 w-full"
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm tabular-nums">
            <span className="text-muted-foreground">
              {t('videosTrimOriginal')} {duration.toFixed(2)} s
            </span>
            <span className="font-semibold text-primary">
              {t('videosTrimSelected')} {Math.max(0, end - start).toFixed(2)} s
            </span>
          </div>
        </div>
      )}
      <fieldset disabled={disabled} className="grid grid-cols-2 gap-3">
        {(['start', 'end'] as const).map((key) => (
          <div className="min-w-0 space-y-2" key={key}>
            <Label htmlFor={'trim-' + key}>
              {t(
                key === 'start'
                  ? 'videosTrimStartSeconds'
                  : 'videosTrimEndSeconds',
              )}
            </Label>
            <Input
              id={'trim-' + key}
              type="number"
              min={0}
              max={duration || undefined}
              step="any"
              inputMode="decimal"
              value={range[key]}
              placeholder={
                !video && key === 'end' ? t('mediaToolEndOfFile') : undefined
              }
              aria-invalid={invalid}
              aria-describedby={invalid ? 'trim-error' : undefined}
              onChange={(event) => onChange({ [key]: event.target.value })}
            />
          </div>
        ))}
      </fieldset>
      {invalid && (
        <p id="trim-error" role="alert" className="text-sm text-destructive">
          {duration
            ? t('videosTrimChooseAStartAtOrAfter', {
                duration: duration.toFixed(3),
              })
            : t('mediaToolEnterAStartAtOrAfter')}
        </p>
      )}
    </>
  )
}
