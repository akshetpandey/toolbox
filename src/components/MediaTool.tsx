import { SortableList, SortableItem } from '@/components/SortableList'
import { WorkspaceAction, Preview } from '@/components/WorkspaceSlots'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { audioFormatChoices } from '@/components/audioFormatChoices'
import { renderMessage, message } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import {
  Wave,
  useWaveform,
  ClipEditor,
  isValidRange,
} from '@/components/ClipEditor'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowUp,
  FileAudio,
  FileVideo,
  Merge,
  Music2,
  Scissors,
  Settings,
  X,
} from 'lucide-react'
import { FileUpload } from '@/components/FileUpload'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { ToolLayout } from '@/components/ToolLayout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ResponsiveTabs } from '@/components/ui/responsive-tabs'
import { useProcessing } from '@/contexts/ProcessingContext'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import {
  convertAudio,
  joinAudio,
  joinVideos,
  MediaInputError,
  type AudioFormat,
} from '@/lib/media'
import { downloadBlob, formatFileSize } from '@/lib/shared'
import { getVideoTabs } from '@/lib/videoToolsUtils'

const audioExtensions = /\.(m4a|wav|mp3|aac|flac|ogg|opus)$/i
const videoExtensions = /\.(mp4|webm|avi|mov|mkv)$/i
const maxJoinFiles = 20

type Mode = 'audio-convert' | 'audio-trim' | 'audio-join' | 'video-join'
interface SelectedFile {
  id: string
  file: File
}

export function MediaTool({ mode }: { mode: Mode }) {
  const t = useTranslator()
  const audioTabs = [
    { value: 'convert', label: t('mediaToolConvert'), icon: Settings },
    { value: 'trim', label: t('mediaToolTrim'), icon: Scissors },
    { value: 'join', label: t('mediaToolJoin'), icon: Merge },
  ]
  const video = mode === 'video-join'
  const joining = video || mode === 'audio-join'
  const trimming = mode === 'audio-trim'
  const tool = joining ? 'join' : trimming ? 'trim' : 'convert'
  const category = video ? 'videos' : 'audio'
  const key = `${category}.${tool}`
  const media = video ? 'video' : 'audio'
  const title = video
    ? t('mediaToolJoinVideos')
    : t(
        joining
          ? 'toolsAudioJoinName'
          : trimming
            ? 'toolsAudioTrimName'
            : 'toolsAudioConvertName',
      )
  const Icon = video ? FileVideo : FileAudio
  const navigate = useNavigate()
  const { isProcessing, setIsProcessing } = useProcessing()
  const [files, setFiles] = useWorkspaceState<SelectedFile[]>(
    joining ? `${key}.files` : 'audio.source',
    [],
  )
  const [settings, setSettings] = useWorkspaceState<{
    format: AudioFormat
    start: string
    end?: string
  }>(`${key}.settings`, { format: 'mp3', start: '0' })
  const { result, setResult, clearResult } = useToolResult(files, key)
  const [error, setError] = useState<MessageText>()
  const [cancelled, setCancelled] = useState(false)
  const operation = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      const controller = operation.current
      if (!controller) return
      operation.current = null
      controller.abort()
      setIsProcessing(false)
    },
    [files, setIsProcessing],
  )

  const [duration, setDuration] = useWorkspaceState('audio.trim.duration', 0)
  const range = {
    start: settings.start,
    end: settings.end ?? (duration ? String(duration) : ''),
  }
  const invalidRange = trimming && !isValidRange(range, duration, true)
  const start = Number(range.start)
  const end = range.end ? Number(range.end) : undefined

  const updateFiles = (next: SelectedFile[]) => {
    setFiles(next)
    setError(undefined)
    setCancelled(false)
    if (joining) invalidateWorkspaceState([`result.${key}`])
    else {
      invalidateWorkspaceState([
        'result.audio.convert',
        'result.audio.trim',
        'audio.convert.settings',
        'audio.trim.settings',
        'audio.trim.duration',
      ])
    }
  }
  const selectFiles = (selection: FileList) => {
    const accepted = joining
      ? Array.from(selection)
      : Array.from(selection).slice(0, 1)
    const pattern = video ? videoExtensions : audioExtensions
    if (
      accepted.some(
        (file) =>
          file.size === 0 ||
          (!file.type.startsWith(`${media}/`) && !pattern.test(file.name)),
      )
    ) {
      setError(
        message(
          video
            ? 'mediaToolChooseSupportedVideo'
            : 'mediaToolChooseSupportedAudio',
        ),
      )
      return
    }
    const current = joining ? files : []
    if (current.length + accepted.length > maxJoinFiles) {
      setError(message('mediaToolChooseUpToFilesAtA', { maxJoinFiles }))
      return
    }
    updateFiles([
      ...current,
      ...accepted.map((file) => ({ id: crypto.randomUUID(), file })),
    ])
  }
  const moveFile = (index: number, offset: number) => {
    const next = [...files]
    const [entry] = next.splice(index, 1)
    next.splice(index + offset, 0, entry)
    updateFiles(next)
  }
  const updateSettings = (changes: Partial<typeof settings>) => {
    setSettings({ ...settings, ...changes })
    clearResult()
    setError(undefined)
    setCancelled(false)
  }
  const ready = files.length >= (joining ? 2 : 1) && !invalidRange

  const process = async () => {
    if (!ready || isProcessing || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    setIsProcessing(true)
    setError(undefined)
    setCancelled(false)
    clearResult()
    try {
      const sources = files.map(({ file }) => file)
      const blob = video
        ? await joinVideos(sources, signal)
        : joining
          ? await joinAudio(sources, settings.format, signal)
          : await convertAudio(
              sources[0],
              settings.format,
              signal,
              trimming ? { start, end } : undefined,
            )
      if (operation.current !== controller || signal.aborted) return
      const extension = video ? 'mp4' : settings.format
      const name = sources[0].name.replace(/\.[^/.]+$/, '')
      const sameFormat = sources[0].name.toLowerCase().endsWith(`.${extension}`)
      const suffix = trimming ? '_clip' : sameFormat ? '_converted' : ''
      const filename = joining
        ? `joined-${media}.${extension}`
        : `${name}${suffix}.${extension}`
      setResult({
        blob,
        filename,
        details: joining
          ? [message('mediaToolFilesJoined', { count: sources.length })]
          : undefined,
      })
      downloadBlob(blob, filename)
    } catch (cause) {
      if (operation.current !== controller) return
      if (signal.aborted) setCancelled(true)
      else if (cause instanceof MediaInputError)
        setError(message(cause.key, cause.values))
      else
        setError(
          joining
            ? message('mediaToolTheseFilesCouldNotBeJoined')
            : message('mediaToolThisAudioFileCouldNotBe'),
        )
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setIsProcessing(false)
      }
    }
  }
  return (
    <ToolLayout
      title={title}
      icon={video ? FileVideo : Music2}
      iconColor={video ? 'text-violet-600' : 'text-rose-600'}
      iconBgColor=""
      fileUploadComponent={
        <FileUpload
          selectedFiles={files.map(({ file }) => ({
            name: file.name,
            size: file.size,
          }))}
          onFileSelect={selectFiles}
          onClearFiles={() => updateFiles([])}
          acceptedTypes={
            video
              ? 'video/*,.mp4,.webm,.avi,.mov,.mkv'
              : 'audio/*,.m4a,.wav,.mp3,.aac,.flac,.ogg,.opus'
          }
          title={
            joining
              ? t(
                  video
                    ? 'mediaToolChooseVideoFiles'
                    : 'mediaToolChooseAudioFiles',
                )
              : t('mediaToolChooseAnAudioFile')
          }
          description={
            joining
              ? t('mediaToolAddFilesInTheOrderYou')
              : t('mediaToolYourAudioStaysOnThisDevice')
          }
          supportedFormats={
            video
              ? ['MP4', 'WebM', 'MOV', 'MKV', 'AVI']
              : ['M4A', 'WAV', 'MP3', 'AAC', 'FLAC', 'OGG']
          }
          emptyStateIcon={Icon}
          selectedFileIcon={Icon}
          selectedActionLabel={
            joining ? t('mediaToolAddFiles') : t('mediaToolChangeFile')
          }
          disabled={isProcessing}
          multiple={joining}
        >
          {joining ? (
            <SortableList
              items={files}
              describe={(item) => item.file.name}
              id={(item) => item.id}
              onChange={updateFiles}
            >
              <ol
                className="space-y-2"
                aria-label={t('mediaToolPlaybackOrder')}
              >
                {files.map(({ id, file }, index) => (
                  <SortableItem
                    id={id}
                    label={file.name}
                    key={id}
                    className="flex min-w-0 items-start rounded-lg border bg-card p-1 ps-3 shadow-card"
                  >
                    <div className="min-w-0 flex-1 pt-2.5">
                      <p className="flex min-w-0 items-start gap-2 text-sm font-medium">
                        <span className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                          {index + 1}
                        </span>
                        <span className="min-w-0 break-all">{file.name}</span>
                      </p>
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <p className="ps-7 text-xs text-muted-foreground">
                          {formatFileSize(file.size, t)}
                        </p>
                        <div className="flex shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11 text-muted-foreground"
                            aria-label={t('mediaToolMoveFileUp', {
                              number: index + 1,
                            })}
                            disabled={isProcessing || index === 0}
                            onClick={() => moveFile(index, -1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11 text-muted-foreground"
                            aria-label={t('mediaToolMoveFileDown', {
                              number: index + 1,
                            })}
                            disabled={
                              isProcessing || index === files.length - 1
                            }
                            onClick={() => moveFile(index, 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label={t('mediaToolRemoveFile', {
                        number: index + 1,
                      })}
                      disabled={isProcessing}
                      onClick={() =>
                        updateFiles(files.filter((entry) => entry.id !== id))
                      }
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </SortableItem>
                ))}
              </ol>
            </SortableList>
          ) : !trimming && files[0] ? (
            <AudioPreview key={files[0].id} file={files[0].file} />
          ) : undefined}
        </FileUpload>
      }
      navigationComponent={
        <ResponsiveTabs
          tabs={video ? getVideoTabs(t) : audioTabs}
          currentTab={tool}
          onTabChange={(value) =>
            void navigate({ to: `/${category}/${value}` })
          }
          isProcessing={isProcessing}
        />
      }
    >
      <Card>
        <CardContent className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
          <h2 className="text-lg font-semibold">
            {trimming
              ? t('mediaToolClipSettings')
              : t('mediaToolExportSettings')}
          </h2>
          {joining && (
            <p className="text-sm text-muted-foreground">
              {video
                ? t('mediaToolJoinAtLeastTwoClipsInto')
                : t('mediaToolJoinAtLeastTwoAudioFiles')}
            </p>
          )}
          {trimming && files[0] && (
            <Preview>
              <div className="mx-auto flex max-w-3xl flex-col gap-4">
                <ClipEditor
                  key={files[0].id}
                  file={files[0].file}
                  duration={duration}
                  onDuration={setDuration}
                  range={range}
                  invalid={invalidRange}
                  disabled={isProcessing}
                  onChange={updateSettings}
                />
              </div>
            </Preview>
          )}
          {!video && (
            <ChoiceCards<AudioFormat>
              legend={t('mediaToolOutputFormat')}
              value={settings.format}
              disabled={isProcessing}
              onChange={(format) => updateSettings({ format })}
              options={audioFormatChoices(t, 'm4a')}
            />
          )}
          {isProcessing && operation.current && (
            <div className="space-y-3 rounded-lg border p-4">
              <p role="status" className="text-sm font-medium">
                {joining
                  ? t('mediaToolJoiningFilesInYourBrowser')
                  : t('mediaToolProcessingAudioInYourBrowser')}
              </p>
              <progress
                className="h-2 w-full accent-primary"
                aria-label={t('mediaToolProcessingFiles')}
              />
              <Button
                variant="outline"
                onClick={() => operation.current?.abort()}
              >
                {t('mediaToolCancelProcessing')}
              </Button>
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
            >
              {renderMessage(t, error)}
            </p>
          )}
          {cancelled && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('mediaToolProcessingCancelledYouCanTryAgain')}
            </p>
          )}
          <WorkspaceAction
            className="min-h-11 w-full sm:w-auto sm:self-end"
            disabled={isProcessing || !ready}
            onClick={() => void process()}
          >
            {trimming ? t('mediaToolCreateAudioClip') : title}
          </WorkspaceAction>
        </CardContent>
      </Card>
      <ResultCard
        result={result}
        disabled={isProcessing}
        onReset={() => updateFiles([])}
      />
    </ToolLayout>
  )
}

function AudioPreview({ file }: { file: File }) {
  const t = useTranslator()
  const ref = useRef<HTMLAudioElement>(null)
  const [duration, setDuration] = useState(0)
  const wave = useWaveform(file, duration)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <div className="mx-auto max-w-xl space-y-3 rounded-xl bg-card p-5 shadow-card">
      {wave && (
        <div className="relative h-24">
          <Wave peaks={wave.peaks} />
        </div>
      )}
      <audio
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        controls
        preload="metadata"
        ref={ref}
        aria-label={t('mediaToolPreviewAudio')}
        className="mx-auto w-full max-w-xl"
      />
    </div>
  )
}
