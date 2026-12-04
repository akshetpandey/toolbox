import { message } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { ResultCard } from '@/components/ResultCard'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { useVideoAction, VideoActionStatus } from '@/lib/videoToolsUtils'

export const Route = createFileRoute('/videos/trim')({
  component: VideoTrimComponent,
})

function VideoTrimComponent() {
  const t = useTranslator()
  const action = useVideoAction(
    'videos.trim',
    message('videosTrimTheClipCouldNotBeCreated'),
  )
  const source = action.selectedFile?.file
  const duration = Number.isFinite(action.selectedFile?.duration)
    ? (action.selectedFile?.duration ?? 0)
    : 0
  const [range, setRange] = useWorkspaceState<{
    source: File | undefined
    duration: number
    start: string
    end: string
  }>('videos.trim.range', {
    source,
    duration,
    start: '0',
    end: String(duration),
  })
  const current =
    range.source === source
      ? range
      : { source, duration, start: '0', end: String(duration) }
  useEffect(() => {
    if (range.source !== source || (duration > 0 && range.duration === 0))
      setRange({ source, duration, start: '0', end: String(duration) })
  }, [source, duration, range.source, range.duration, setRange])
  const start = Number(current.start)
  const end = Number(current.end)
  const invalid =
    !current.start.trim() ||
    !current.end.trim() ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= end ||
    end > duration
  const quickRange = (startAt: number, length: number) => {
    const start = Math.max(0, Math.min(startAt, duration))
    setRange({
      source,
      duration,
      start: String(start),
      end: String(Math.min(duration, start + length)),
    })
  }
  // When the thumbs meet, keep the one with room to move on top: start in the
  // upper half of the timeline, end in the lower half.
  const startOnTop = start > duration / 2
  const extension =
    action.selectedFile?.animation?.format ??
    action.selectedFile?.name.split('.').pop() ??
    'mp4'
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="flex min-w-0 flex-col gap-5 p-4 sm:p-6">
          <h2 className="text-lg font-semibold">
            {t('videosTrimClipSettings')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('videosTrimChooseTheSectionToKeepYour')}
          </p>
          {duration > 0 && (
            <div className="space-y-4">
              <div
                role="group"
                aria-label={t('videosTrimClipTimeline')}
                className="rounded-lg border border-border bg-muted/40 px-3 pt-2 pb-3"
              >
                <div
                  className="relative h-11"
                  style={{
                    ['--start' as string]: `${(Math.max(0, start) / duration) * 100}%`,
                    ['--end' as string]: `${(Math.min(duration, end) / duration) * 100}%`,
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-border"
                  >
                    <div className="absolute inset-y-0 start-(--start) end-[calc(100%-var(--end))] bg-primary" />
                  </div>
                  <input
                    type="range"
                    aria-label={t('videosTrimClipStart')}
                    min="0"
                    max={duration}
                    step="0.01"
                    value={Math.max(0, start)}
                    disabled={action.busy}
                    onChange={(event) =>
                      setRange({
                        ...current,
                        start: String(
                          Math.min(
                            Number(event.target.value),
                            Math.max(0, end - Math.min(0.01, duration)),
                          ),
                        ),
                      })
                    }
                    className={`dual-range absolute inset-0 w-full ${startOnTop ? 'z-10' : ''}`}
                  />
                  <input
                    type="range"
                    aria-label={t('videosTrimClipEnd')}
                    min="0"
                    max={duration}
                    step="0.01"
                    value={Math.min(duration, end)}
                    disabled={action.busy}
                    onChange={(event) =>
                      setRange({
                        ...current,
                        end: String(
                          Math.max(
                            Number(event.target.value),
                            Math.min(
                              duration,
                              start + Math.min(0.01, duration),
                            ),
                          ),
                        ),
                      })
                    }
                    className="dual-range absolute inset-0 w-full"
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
                  <span className="text-muted-foreground">
                    {t('videosTrimOriginal') + ' '}
                    {duration.toFixed(2)} s
                  </span>
                  <span className="font-semibold text-primary">
                    {t('videosTrimSelected') + ' '}
                    {Math.max(0, end - start).toFixed(2)} s
                  </span>
                </div>
              </div>
            </div>
          )}
          <div className="space-y-2">
            <span className="text-sm font-medium">
              {t('videosTrimQuickSelections')}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Button
                variant="outline"
                disabled={action.busy || duration <= 0}
                onClick={() => quickRange(0, 30)}
              >
                {t('videosTrimFirst30S')}
              </Button>
              <Button
                variant="outline"
                disabled={action.busy || duration <= 0}
                onClick={() => quickRange(0, 60)}
              >
                {t('videosTrimFirstMinute')}
              </Button>
              <Button
                variant="outline"
                disabled={action.busy || duration <= 0}
                onClick={() => quickRange(Math.max(0, duration - 30), 30)}
              >
                {t('videosTrimLast30S')}
              </Button>
              <Button
                variant="outline"
                disabled={action.busy || duration <= 0}
                onClick={() => quickRange(0, duration)}
              >
                {t('videosTrimEntireVideo')}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {t('videosTrimPresetsStopAtTheEndOf')}
            </p>
          </div>
          <fieldset
            disabled={action.busy || duration <= 0}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="space-y-2">
              <Label htmlFor="trim-start">{t('videosTrimStartSeconds')}</Label>
              <Input
                id="trim-start"
                type="number"
                min="0"
                max={duration}
                step="0.001"
                value={current.start}
                aria-invalid={duration > 0 && invalid}
                aria-describedby={
                  invalid && duration > 0 ? 'trim-error' : undefined
                }
                onChange={(event) =>
                  setRange({ ...current, start: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="trim-end">{t('videosTrimEndSeconds')}</Label>
              <Input
                id="trim-end"
                type="number"
                min="0"
                max={duration}
                step="0.001"
                value={current.end}
                aria-invalid={duration > 0 && invalid}
                aria-describedby={
                  invalid && duration > 0 ? 'trim-error' : undefined
                }
                onChange={(event) =>
                  setRange({ ...current, end: event.target.value })
                }
              />
            </div>
          </fieldset>
          {duration > 0 && invalid && (
            <p
              id="trim-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {t('videosTrimChooseAStartAtOrAfter', {
                duration: duration.toFixed(3),
              })}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {t('videosTrimTheClipKeepsItsOriginalFormat')}
          </p>
          <VideoActionStatus
            label={t('videosTrimTrimmingVideo')}
            error={action.error}
            diagnostic={action.diagnostic}
          />
          <Button
            className="min-h-11 w-full sm:w-auto sm:self-end"
            disabled={action.busy || !source || duration <= 0 || invalid}
            onClick={() =>
              void action.run(async (processor, signal) => ({
                blob: await processor.trimVideo({
                  startTime: String(start),
                  endTime: String(end),
                  signal,
                }),
                filename: `${action.selectedFile!.name.replace(/\.[^/.]+$/, '')}_trimmed.${extension}`,
                details: [
                  message('videosTrimClipDetails', {
                    start: start.toFixed(2),
                    end: end.toFixed(2),
                    duration: (end - start).toFixed(2),
                  }),
                  extension.toUpperCase(),
                ],
              }))
            }
          >
            {action.isProcessing
              ? t('videosTrimTrimming')
              : t('videosTrimCreateClip')}
          </Button>
        </CardContent>
      </Card>
      <ResultCard
        result={action.result}
        onReset={action.busy ? undefined : action.clearSelectedFile}
      />
    </div>
  )
}
