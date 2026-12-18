import { WorkspaceAction, Preview } from '@/components/WorkspaceSlots'
import { message } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { ClipEditor, isValidRange } from '@/components/ClipEditor'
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
  const invalid = !isValidRange(current, duration)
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
          {action.selectedFile && (
            <Preview>
              <div className="mx-auto flex max-w-3xl flex-col gap-4">
                <ClipEditor
                  key={action.selectedFile.preview}
                  file={action.selectedFile.file}
                  videoURL={action.selectedFile.preview}
                  animation={!!action.selectedFile.animation}
                  duration={duration}
                  range={current}
                  invalid={duration > 0 && invalid}
                  disabled={action.busy || !duration}
                  onChange={(update) => {
                    setRange({ ...current, ...update })
                    action.clearResult()
                  }}
                />
              </div>
            </Preview>
          )}
          <p className="text-sm text-muted-foreground">
            {t('videosTrimTheClipKeepsItsOriginalFormat')}
          </p>
          <VideoActionStatus
            label={t('videosTrimTrimmingVideo')}
            error={action.error}
            diagnostic={action.diagnostic}
          />
          <WorkspaceAction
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
          </WorkspaceAction>
        </CardContent>
      </Card>
      <ResultCard
        result={action.result}
        onReset={action.busy ? undefined : action.clearSelectedFile}
      />
    </div>
  )
}
