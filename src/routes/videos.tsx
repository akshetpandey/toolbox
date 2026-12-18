import { message, renderMessage, imageDimensions } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { MessageError, messageFromError } from '@/i18n/MessageError'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import {
  createFileRoute,
  Outlet,
  useLocation,
  useNavigate,
  useChildMatches,
} from '@tanstack/react-router'
import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { ResponsiveTabs } from '@/components/ui/responsive-tabs'
import { ToolLayout } from '@/components/ToolLayout'
import { FileUpload } from '@/components/FileUpload'
import { useInitFFmpeg } from '@/hooks/useInitFFmpeg'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import type { FFmpegProcessor, VideoFile, VideoMetadata } from '@/lib/ffmpeg'
import { runMediaJob } from '@/lib/mediaJobs'
import { readAnimationInfo } from '@/lib/animation'
import { formatFileSize, formatDuration } from '@/lib/shared'
import { useProcessing } from '@/contexts/ProcessingContext'
import {
  VideoToolsContext,
  type VideoToolsContextType,
} from '@/contexts/VideoToolsContext'

import { Upload, FileVideo, Loader2, Video as VideoIcon } from 'lucide-react'
import { getVideoTabs } from '@/lib/videoToolsUtils'

function invalidateVideoWork() {
  invalidateWorkspaceState(['videos.', 'result.videos.'], {
    preserve: ['videos.files', 'videos.metadata'],
  })
}

export const Route = createFileRoute('/videos')({
  component: VideoToolsLayout,
})

// Helper function to format time in seconds to human-readable format
const formatTime = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60

  if (hrs > 0) {
    return `${hrs}h ${mins}m ${secs}s`
  } else if (mins > 0) {
    return `${mins}m ${secs}s`
  } else {
    return `${secs}s`
  }
}

// Video-specific file upload component
function VideoFileUpload({
  selectedFiles,
  onFileSelect,
  onClear,
  disabled,
  showPreview,
}: {
  selectedFiles: VideoFile[]
  onFileSelect: (files: FileList) => Promise<void>
  onClear: () => void
  disabled: boolean
  showPreview: boolean
}) {
  const t = useTranslator()
  const [failedPreview, setFailedPreview] = useState<string | null>(null)
  // Convert VideoFile to simple format for FileUpload component
  const simpleFiles = selectedFiles.map((file) => ({
    name: file.name,
    size: file.size,
    type: file.type,
    preview: file.preview,
    duration: file.duration,
    dimensions: file.dimensions,
  }))

  return (
    <FileUpload
      selectedFiles={simpleFiles}
      disabled={disabled}
      onFileSelect={(files) => void onFileSelect(files)}
      onClearFiles={onClear}
      acceptedTypes="video/*,image/gif,image/apng,image/png,.mp4,.webm,.avi,.mov,.mkv,.gif,.apng,.png"
      title={t('videosDropAVideoOrAnimationHere')}
      description={t('videosVideoFilesGIFsAndAnimatedPNGs')}
      supportedFormats={['MP4', 'WebM', 'AVI', 'MOV', 'MKV', 'GIF', 'APNG']}
      emptyStateIcon={Upload}
      selectedFileIcon={FileVideo}
    >
      {selectedFiles.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2">
            {selectedFiles.map((file) => (
              <div key={file.name} className="flex flex-col gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <FileVideo aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium break-all text-foreground">
                      {file.name}
                    </p>
                    <p className="flex flex-wrap gap-x-1.5 text-sm text-muted-foreground">
                      <span>{formatFileSize(file.size, t)}</span>
                      {file.dimensions && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t('mediaDimensions', {
                              dimensions: imageDimensions(
                                file.dimensions.width,
                                file.dimensions.height,
                              ),
                            })}
                          </span>
                        </>
                      )}
                      {file.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t('videosDuration') + ' '}
                            {formatDuration(file.duration)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                {showPreview && (
                  <details>
                    <summary className="text-sm font-medium">
                      {file.animation
                        ? t('videosPreviewAnimation')
                        : t('videosPreviewVideo')}
                    </summary>
                    {file.animation ? (
                      <img
                        src={file.preview}
                        alt={t('videosSourceAnimationPreview')}
                        className="mt-2 max-h-64 max-w-full rounded-lg object-contain"
                      />
                    ) : (
                      <video
                        aria-label={t('videosSourceVideoPreview')}
                        src={file.preview}
                        className="mt-2 max-h-64 w-full rounded-lg bg-muted"
                        controls
                        preload="metadata"
                        onError={() => setFailedPreview(file.preview)}
                      />
                    )}
                    {failedPreview === file.preview && (
                      <p className="mt-2 text-sm text-muted-foreground">
                        {t('videosPreviewIsUnavailableForThisVideo')}
                      </p>
                    )}
                  </details>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </FileUpload>
  )
}

function VideoToolsLayout() {
  // Keep the provider choice in sync with Outlet's rendered match, rather
  // than the location, which can advance before a navigation commits.
  const child = useChildMatches({ select: (matches) => matches[0]?.routeId })
  return child === '/videos/join' ? <Outlet /> : <SingleVideoWorkspace />
}

function SingleVideoWorkspace() {
  const t = useTranslator()
  const { ffmpeg, isInitialized, error, init, setProgressCallback } =
    useInitFFmpeg()
  const { isProcessing, setIsProcessing } = useProcessing()
  const navigate = useNavigate()
  const location = useLocation()
  const [selectedFiles, setSelectedFiles] = useWorkspaceState<VideoFile[]>(
    'videos.files',
    [],
  )
  const [metadata, setMetadata] = useWorkspaceState<
    Record<string, VideoMetadata>
  >('videos.metadata', {})
  const [isPreparing, setIsPreparing] = useState(false)
  const [preparationMessage, setPreparationMessage] = useState<MessageText>(
    message('videosPreparingVideoTools'),
  )
  const [preparationError, setPreparationError] = useState<MessageText | null>(
    null,
  )
  const [progress, setProgress] = useState(0)
  const [progressStartTime, setProgressStartTime] = useState<number | null>(
    null,
  )
  const [estimatedTimeRemaining, setEstimatedTimeRemaining] = useState<
    string | null
  >(null)
  const [elapsedTime, setElapsedTime] = useState<string | null>(null)
  const [showSlowProcessingWarning, setShowSlowProcessingWarning] =
    useState(false)
  const [currentAbortController, setCurrentAbortController] =
    useState<AbortController | null>(null)

  // Create FFmpeg processor instance
  const ffmpegProcessorRef = useRef<FFmpegProcessor | null>(null)
  const probeController = useRef<AbortController | null>(null)
  const fileSelectionId = useRef(0)
  const fileSelectionTask = useRef(Promise.resolve())
  const getFfmpegProcessor = useCallback(
    async (input?: VideoFile): Promise<FFmpegProcessor> => {
      let processor = ffmpegProcessorRef.current
      if (!processor) {
        const core = isInitialized ? ffmpeg! : await init()
        if (!core) throw new Error('Failed to initialize video tools')
        const { FFmpegProcessor } = await import('@/lib/ffmpeg')
        processor = new FFmpegProcessor(core)
        ffmpegProcessorRef.current = processor
      }
      const selected = input ?? selectedFiles[0]
      if (selected && processor.inputFile?.file !== selected.file)
        await processor.mountInputFile(selected)
      return processor
    },
    [isInitialized, ffmpeg, init, selectedFiles],
  )

  useEffect(() => {
    return () => {
      fileSelectionId.current++
      probeController.current?.abort()
      setIsProcessing(false)
      void fileSelectionTask.current
        .then(() => ffmpegProcessorRef.current?.unmountInputFile())
        .catch(console.error)
    }
  }, [setIsProcessing])

  // Determine current tab from URL path
  const currentTab = useMemo(() => {
    const path = location.pathname
    if (path.includes('/metadata')) return 'metadata'
    if (path.includes('/convert')) return 'convert'
    if (path.includes('/compress')) return 'compress'
    if (path.includes('/trim')) return 'trim'
    if (path.includes('/extract')) return 'extract'
    return 'metadata' // default
  }, [location.pathname])

  // Handle tab changes
  const handleTabChange = useCallback(
    (value: string) => {
      if (isProcessing) return // Prevent tab changes while processing

      void navigate({
        to: `/videos/${value}`,
      })
    },
    [navigate, isProcessing],
  )

  const handleProgress = useCallback(
    (progressValue: number) => {
      const progressPercent = Math.round(progressValue * 1000) / 10
      setProgress(progressPercent)

      const now = Date.now()
      if (progressStartTime && progressPercent > 0) {
        const elapsed = now - progressStartTime
        const elapsedSeconds = Math.floor(elapsed / 1000)
        const elapsedStr = formatTime(elapsedSeconds)
        setElapsedTime(elapsedStr)

        const estimatedTotalTime = elapsed / (progressPercent / 100)
        const remainingTime = estimatedTotalTime - elapsed
        const remainingSeconds = Math.floor(remainingTime / 1000)

        if (estimatedTotalTime > 1800000 && !showSlowProcessingWarning) {
          setShowSlowProcessingWarning(true)
        }

        if (remainingSeconds > 0 && progressPercent < 100) {
          setEstimatedTimeRemaining(formatTime(remainingSeconds))
        } else {
          setEstimatedTimeRemaining(null)
        }
      }
    },
    [progressStartTime, showSlowProcessingWarning],
  )
  const progressHandler = useRef(handleProgress)
  progressHandler.current = handleProgress
  const reportProgress = useCallback(
    (value: number) => progressHandler.current(value),
    [],
  )
  useEffect(() => {
    setProgressCallback(reportProgress)
  }, [setProgressCallback, reportProgress])

  // Prevent navigation away while processing
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (isProcessing) {
        event.preventDefault()
        event.returnValue = t('videosVideoProcessingIsInProgressAre')
      }
    }

    if (isProcessing) {
      window.addEventListener('beforeunload', handleBeforeUnload)
    }

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [isProcessing])

  const prepareVideoFile = useCallback(
    async (videoFile: VideoFile) => {
      const selectionId = ++fileSelectionId.current
      setIsPreparing(true)
      setPreparationMessage(message('videosPreparingVideoTools'))
      setPreparationError(null)
      probeController.current?.abort()
      const controller = new AbortController()
      probeController.current = controller
      try {
        const task = fileSelectionTask.current.then(async () => {
          if (selectionId !== fileSelectionId.current) return
          setPreparationMessage(message('videosReadingVideoInformation'))
          // A container can be inspected even if this browser cannot decode it.
          if (ffmpegProcessorRef.current?.inputFile)
            await ffmpegProcessorRef.current.unmountInputFile()
          const native = videoFile.animation
            ? null
            : await runMediaJob(
                { kind: 'probe', file: videoFile.file },
                controller.signal,
              )
          if (selectionId !== fileSelectionId.current) return
          const meta =
            native ??
            (await (await getFfmpegProcessor(videoFile)).extractMetadata())
          if (selectionId !== fileSelectionId.current) return
          setMetadata({ [videoFile.name]: meta })
          setSelectedFiles([
            {
              ...videoFile,
              ...(meta.width > 0 && meta.height > 0
                ? { dimensions: { width: meta.width, height: meta.height } }
                : {}),
              ...(Number.isFinite(meta.duration) && meta.duration > 0
                ? { duration: meta.duration }
                : {}),
            },
          ])
        })
        fileSelectionTask.current = task.catch(() => {
          // The current caller reports errors; future selections may retry.
        })
        await task
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('🎬 VideoTools: Error extracting metadata:', error)
        if (selectionId === fileSelectionId.current)
          setPreparationError(message('videosWeCouldNotPrepareThisVideo'))
      } finally {
        if (selectionId === fileSelectionId.current) setIsPreparing(false)
      }
    },
    [getFfmpegProcessor, setMetadata, setSelectedFiles],
  )

  useEffect(() => {
    const file = selectedFiles[0]
    if (file && !metadata[file.name] && !isPreparing && !preparationError)
      void prepareVideoFile(file)
  }, [selectedFiles, metadata, isPreparing, preparationError, prepareVideoFile])

  const handleFileSelect = useCallback(
    async (files: FileList) => {
      console.log('🎬 VideoTools: File selection started', {
        fileCount: files.length,
      })

      const file = files[0]
      if (!file || isProcessing) return
      const request = ++fileSelectionId.current
      probeController.current?.abort()
      setIsPreparing(true)
      setPreparationError(null)
      try {
        const video =
          file.type.startsWith('video/') ||
          /\.(mp4|webm|avi|mov|mkv)$/i.test(file.name)
        const animation = video ? null : await readAnimationInfo(file)
        if (request !== fileSelectionId.current) return
        if (!video && !animation)
          throw new MessageError('videosChooseAVideoGIFOrAnimated')
        console.log('🎬 VideoTools: Processing video file', {
          name: file.name,
          size: file.size,
          type: file.type,
        })

        for (const previous of selectedFiles)
          URL.revokeObjectURL(previous.preview)
        const preview = URL.createObjectURL(file)
        const videoFile: VideoFile = {
          file,
          preview,
          name: file.name,
          size: file.size,
          type: animation ? `image/${animation.format}` : file.type,
          ...(animation ? { animation } : {}),
        }

        setSelectedFiles([videoFile])
        setMetadata({})
        invalidateVideoWork()

        await prepareVideoFile(videoFile)
      } catch (cause) {
        if (request === fileSelectionId.current) {
          setPreparationError(
            messageFromError(cause, message('videosThisFileCouldNotBeOpened')),
          )
          setIsPreparing(false)
        }
      }
    },
    [
      prepareVideoFile,
      selectedFiles,
      setSelectedFiles,
      setMetadata,
      isProcessing,
    ],
  )

  const clearSelectedFile = useCallback(() => {
    fileSelectionId.current++
    probeController.current?.abort()
    void fileSelectionTask.current
      .then(() => ffmpegProcessorRef.current?.unmountInputFile())
      .catch(console.error)
    setIsProcessing(false)
    setIsPreparing(false)
    setPreparationError(null)
    for (const file of selectedFiles) URL.revokeObjectURL(file.preview)
    setSelectedFiles([])
    setMetadata({})
    invalidateVideoWork()
    setProgress(0)
    setProgressStartTime(null)
    setEstimatedTimeRemaining(null)
    setElapsedTime(null)
    setShowSlowProcessingWarning(false)
    setCurrentAbortController(null)
  }, [setIsProcessing, selectedFiles, setSelectedFiles, setMetadata])

  const cancelProcessing = useCallback(() => {
    if (currentAbortController) {
      console.log('🎬 VideoTools: Cancelling current processing operation')
      currentAbortController.abort('User cancelled')
    }
  }, [currentAbortController])

  const contextValue: VideoToolsContextType = useMemo(
    () => ({
      selectedFile: selectedFiles[0] || null,
      metadata,
      reportProgress,
      isProcessing,
      isPreparing,
      progress,
      progressStartTime,
      estimatedTimeRemaining,
      elapsedTime,
      showSlowProcessingWarning,
      currentAbortController,
      handleFileSelect,
      clearSelectedFile,
      setProgress,
      setProgressStartTime,
      setEstimatedTimeRemaining,
      setElapsedTime,
      setShowSlowProcessingWarning,
      setCurrentAbortController,
      getFfmpegProcessor,
      setIsProcessing,
      cancelProcessing,
    }),
    [
      selectedFiles,
      metadata,
      isProcessing,
      isPreparing,
      progress,
      progressStartTime,
      estimatedTimeRemaining,
      elapsedTime,
      showSlowProcessingWarning,
      currentAbortController,
      handleFileSelect,
      clearSelectedFile,
      getFfmpegProcessor,
      reportProgress,
      setIsProcessing,
      cancelProcessing,
    ],
  )

  return (
    <VideoToolsContext.Provider value={contextValue}>
      <ToolLayout
        title={
          {
            metadata: t('videosVideoInformation'),
            convert: t('videosConvertVideo'),
            compress: t('videosCompressVideo'),
            trim: t('videosTrimVideo'),
            extract: t('videosExtractAudioText'),
          }[currentTab] ?? t('videosVideoTools')
        }
        icon={VideoIcon}
        iconColor="text-purple-500"
        iconBgColor="bg-gradient-to-br from-purple-500/10 to-purple-500/5"
        fileUploadComponent={
          <div className="min-w-0 space-y-3">
            <VideoFileUpload
              selectedFiles={selectedFiles}
              onFileSelect={handleFileSelect}
              onClear={clearSelectedFile}
              disabled={isPreparing || isProcessing}
              showPreview={currentTab !== 'trim'}
            />
            {isPreparing && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-lg border p-3 text-sm"
              >
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                {renderMessage(t, preparationMessage)}
              </div>
            )}
            {(preparationError ?? error) && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
              >
                {preparationError
                  ? renderMessage(t, preparationError)
                  : t('videosVideoToolsCouldNotLoadCheck')}
              </div>
            )}
            {!isPreparing &&
              !isProcessing &&
              selectedFiles[0] &&
              metadata[selectedFiles[0].name] &&
              !preparationError &&
              !error && (
                <p role="status" className="text-sm text-muted-foreground">
                  {t('videosReadyToProcessYourVideoStays')}
                </p>
              )}
          </div>
        }
        navigationComponent={
          <ResponsiveTabs
            tabs={getVideoTabs(t)}
            currentTab={currentTab}
            onTabChange={handleTabChange}
            isProcessing={isProcessing}
          />
        }
      >
        <Outlet />
      </ToolLayout>
    </VideoToolsContext.Provider>
  )
}
