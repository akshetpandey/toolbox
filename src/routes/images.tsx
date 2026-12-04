import { message, imageDimensions, renderMessage } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { MessageError } from '@/i18n/MessageError'
import {
  createFileRoute,
  Outlet,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'
import { useState, useCallback, useEffect, useMemo } from 'react'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import { ResponsiveTabs } from '@/components/ui/responsive-tabs'
import { ToolLayout } from '@/components/ToolLayout'
import { FileUpload } from '@/components/FileUpload'
import {
  ImageMagickProcessor,
  type ImageMetadata,
  formatFileSize,
} from '@/lib/imagemagick'
import {
  acceptedImageTypes,
  isHeifImage,
  isSupportedImage,
  supportedImageFormats,
} from '@/lib/imageFiles'
import { type ImageFile } from '@/lib/shared'
import { extractExifMetadata, type ExifMetadata } from '@/lib/metadata'
import { useProcessing } from '@/contexts/ProcessingContext'
import {
  ImageToolsContext,
  type ImageToolsContextType,
} from '@/contexts/ImageToolsContext'
import {
  Image as ImageIcon,
  Info,
  Maximize,
  FileImage,
  Loader2,
  Settings,
  Zap,
  Eye,
  Crop,
  Images,
  Eraser,
  ScanText,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function invalidateImageWork() {
  invalidateWorkspaceState(['images.', 'result.images.'], {
    // These provider-owned values are reset explicitly with each selection.
    // Keep their setters live for the new file's asynchronous metadata work.
    preserve: [
      'images.files',
      'images.metadata',
      'images.exif',
      'images.selection',
    ],
  })
}

export const Route = createFileRoute('/images')({
  component: ImageToolsLayout,
})

function readImageDimensions(preview: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.width, height: image.height })
    image.onerror = () =>
      reject(new MessageError('imagesTheBrowserCouldNotOpenThis'))
    image.src = preview
  })
}

const pendingImageDetails = new WeakMap<
  File,
  { magick: Promise<ImageMetadata>; exif: Promise<ExifMetadata> }
>()
function imageDetails(image: ImageFile, processor: ImageMagickProcessor) {
  const pending = pendingImageDetails.get(image.file)
  if (pending) return pending
  const details = {
    magick: processor.extractMetadata(image),
    exif: extractExifMetadata(image.file),
  }
  pendingImageDetails.set(image.file, details)
  return details
}

function ImageToolsLayout() {
  const t = useTranslator()
  const imageTabs = [
    {
      value: 'ocr',
      label: t('imagesImageToText'),
      title: t('imagesImageToTextOCR'),
      icon: ScanText,
    },
    {
      value: 'metadata',
      label: t('imagesMetadata'),
      title: t('imagesImageMetadata'),
      icon: Info,
    },
    {
      value: 'resize',
      label: t('imagesResize'),
      title: t('imagesResizeImage'),
      icon: Maximize,
    },
    {
      value: 'convert',
      label: t('imagesConvert'),
      title: t('imagesConvertImage'),
      icon: Settings,
    },
    {
      value: 'compress',
      label: t('imagesCompress'),
      title: t('imagesCompressImage'),
      icon: Zap,
    },
    {
      value: 'crop',
      label: t('imagesCropRotate'),
      title: t('imagesCropRotateAndFlipImage'),
      icon: Crop,
    },
    {
      value: 'batch',
      label: t('imagesBatch'),
      title: t('imagesBatchResizeOrConvertImages'),
      icon: Images,
    },
    {
      value: 'redact',
      label: t('imagesRedact'),
      title: t('imagesRedactImage'),
      icon: Eye,
    },
    {
      value: 'background',
      label: t('imagesRemoveBackground'),
      title: t('imagesRemoveImageBackground'),
      icon: Eraser,
    },
  ]
  const { isProcessing } = useProcessing()
  const navigate = useNavigate()
  const location = useLocation()
  const [selectedFiles, setSelectedFiles] = useWorkspaceState<ImageFile[]>(
    'images.files',
    [],
  )
  const [metadata, setMetadata] = useWorkspaceState<
    Record<string, ImageMetadata>
  >('images.metadata', {})
  const [exifMetadata, setExifMetadata] = useWorkspaceState<ExifMetadata>(
    'images.exif',
    {},
  )
  const [isExtractingExif, setIsExtractingExif] = useState(false)
  const [isPreparing, setIsPreparing] = useState(false)
  const [selectionError, setSelectionError] = useState<MessageText | null>(null)
  const [batchSelectionError, setBatchSelectionError] =
    useState<MessageText | null>(null)
  const [batchFiles, setBatchFiles] = useWorkspaceState<File[]>(
    'imageBatch.files',
    [],
  )

  const [selection] = useWorkspaceState('images.selection', () => ({
    request: 0,
    activeRequest: 0,
  }))

  // Create ImageMagick processor instance - use useMemo to prevent recreation on every render
  const imageMagickProcessor = useMemo(() => new ImageMagickProcessor(), [])

  // Determine current tab from URL path
  const activeTab =
    imageTabs.find(
      ({ value }) =>
        location.pathname.replace(/\/$/, '') === `/images/${value}`,
    ) ?? imageTabs.find(({ value }) => value === 'metadata')!
  const isBatch = activeTab.value === 'batch'

  const showMetadata = activeTab.value === 'metadata'
  const selected = selectedFiles[0]
  useEffect(() => {
    if (!showMetadata || !selected) return
    let active = true
    const request = selection.activeRequest
    const isCurrent = () => active && selection.activeRequest === request
    const job = imageDetails(selected, imageMagickProcessor)
    setIsExtractingExif(true)
    void job.magick.then((details) => {
      if (isCurrent()) setMetadata({ [selected.name]: details })
    })
    void job.exif.then((details) => {
      if (isCurrent()) {
        setExifMetadata(details)
        setIsExtractingExif(false)
      }
    })
    return () => {
      active = false
    }
  }, [
    showMetadata,
    selected,
    selection,
    imageMagickProcessor,
    setMetadata,
    setExifMetadata,
  ])

  // Handle tab changes
  const handleTabChange = useCallback(
    (value: string) => {
      if (isProcessing) return // Prevent tab changes while processing

      void navigate({
        to: `/images/${value}`,
      })
    },
    [navigate, isProcessing],
  )

  const handleFileSelect = useCallback(
    async (files: FileList) => {
      const file = files[0]
      if (!file) return
      const request = ++selection.request
      const isCurrent = () => selection.request === request
      if (!isSupportedImage(file)) {
        setIsPreparing(false)
        setSelectionError(message('imagesChooseAJPGPNGWebPGIF'))
        return
      }
      setIsPreparing(true)
      setSelectionError(null)
      let preview = ''
      let retainedPreview = false
      try {
        if (!isHeifImage(file)) preview = URL.createObjectURL(file)
        let dimensions = preview
          ? await readImageDimensions(preview).catch(() => null)
          : null
        if (!isCurrent()) return
        if (!dimensions) {
          const converted = await imageMagickProcessor.previewImage(file)
          if (!isCurrent()) return
          if (preview) URL.revokeObjectURL(preview)
          preview = URL.createObjectURL(converted.blob)
          dimensions = converted.dimensions
        }

        const imageFile: ImageFile = {
          file,
          preview,
          name: file.name,
          size: file.size,
          type: file.type || (isHeifImage(file) ? 'image/heic' : ''),
          dimensions,
        }

        selection.activeRequest = request
        retainedPreview = true
        setSelectedFiles((previous) => {
          previous.forEach((image) => URL.revokeObjectURL(image.preview))
          return [imageFile]
        })
        setMetadata({})
        setExifMetadata({})
        setIsExtractingExif(false)
        invalidateImageWork()
        setIsPreparing(false)
      } catch {
        if (isCurrent())
          setSelectionError(message('imagesThisImageCouldNotBeOpened'))
      } finally {
        if (!retainedPreview && preview) URL.revokeObjectURL(preview)
        if (isCurrent()) setIsPreparing(false)
      }
    },
    [
      imageMagickProcessor,
      selection,
      setSelectedFiles,
      setMetadata,
      setExifMetadata,
    ],
  )

  const clearSelectedFile = useCallback(() => {
    selection.activeRequest = ++selection.request
    setIsPreparing(false)
    setSelectionError(null)
    setSelectedFiles((previous) => {
      previous.forEach((image) => URL.revokeObjectURL(image.preview))
      return []
    })
    setMetadata({})
    setExifMetadata({})
    setIsExtractingExif(false)
    invalidateImageWork()
  }, [selection, setSelectedFiles, setMetadata, setExifMetadata])

  // Adding or removing images keeps the chosen settings; only clearing the
  // batch starts over.
  const replaceBatchFiles = (files: File[], { keepOptions = true } = {}) => {
    setBatchFiles(files)
    invalidateWorkspaceState([
      'imageBatch.failed',
      'result.imageBatch.',
      ...(keepOptions ? [] : ['imageBatch.options']),
    ])
  }

  const contextValue: ImageToolsContextType = {
    selectedFile: selectedFiles[0] || null,
    batchFiles,
    clearBatchFiles: () => replaceBatchFiles([], { keepOptions: false }),
    metadata,
    exifMetadata,
    isExtractingExif,
    imageMagickProcessor,
    isProcessing,
    handleFileSelect,
    clearSelectedFile,
  }

  const largePreview = !['crop', 'redact'].includes(activeTab.value)
  const imageFileUpload = isBatch ? (
    <FileUpload
      selectedFiles={batchFiles.map(({ name, size }) => ({ name, size }))}
      onFileSelect={(files) => {
        const selected = Array.from(files)
        if (selected.some((file) => !isSupportedImage(file))) {
          setBatchSelectionError(message('imagesChooseOnlyImageFilesForA'))
          return
        }
        setBatchSelectionError(null)
        // Adding never discards earlier picks, and the same file is not
        // queued twice.
        const key = (file: File) =>
          `${file.name}:${file.size}:${file.lastModified}`
        const existing = new Set(batchFiles.map(key))
        replaceBatchFiles([
          ...batchFiles,
          ...selected.filter((file) => !existing.has(key(file))),
        ])
      }}
      onClearFiles={() => {
        setBatchSelectionError(null)
        replaceBatchFiles([], { keepOptions: false })
      }}
      disabled={isProcessing}
      acceptedTypes={acceptedImageTypes}
      title={t('imagesDropImagesHere')}
      description={t('imagesApplyTheSameChangesToEvery')}
      supportedFormats={supportedImageFormats}
      selectedActionLabel={t('imagesAddMoreImages')}
      multiple
    >
      <ul className="-mx-1 max-h-80 space-y-0.5 overflow-y-auto">
        {batchFiles.map((file, index) => (
          <li
            key={`${file.name}-${file.lastModified}-${index}`}
            className="flex min-w-0 items-center gap-3 rounded-lg px-1 py-0.5 hover:bg-muted/60"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <FileImage aria-hidden="true" className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {file.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                {formatFileSize(file.size, t)}
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isProcessing}
              aria-label={t('fileUploadRemoveFile', { filename: file.name })}
              className="shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => {
                setBatchSelectionError(null)
                replaceBatchFiles(
                  batchFiles.filter((_, item) => item !== index),
                )
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </FileUpload>
  ) : (
    <FileUpload
      selectedFiles={selectedFiles.map((file) => ({
        name: file.name,
        size: file.size,
        preview: file.preview,
        dimensions: file.dimensions,
        type: file.type,
      }))}
      onFileSelect={(files) => void handleFileSelect(files)}
      onClearFiles={clearSelectedFile}
      disabled={isProcessing || isPreparing}
      acceptedTypes={acceptedImageTypes}
      title={t('imagesDropAnImageHere')}
      description={t('imagesChooseAnImageFromThisDevice')}
      supportedFormats={supportedImageFormats}
      selectedFileIcon={FileImage}
      unsavedEditsKey="images."
    >
      {/* Phones and tablets keep a compact row. On desktop, tools without
          their own canvas show a larger preview to confirm the right image. */}
      {selectedFiles.map((file) => (
        <div
          key={file.name}
          className={cn(
            'flex min-w-0 items-center gap-3',
            largePreview && 'xl:flex-col xl:items-stretch',
          )}
        >
          <div
            className={cn(
              'flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted ring-1 ring-border ring-inset sm:size-20',
              largePreview && 'xl:h-auto xl:min-h-32 xl:w-full xl:p-3',
            )}
          >
            <img
              src={file.preview}
              alt={file.name}
              className={cn(
                'size-full object-contain',
                largePreview &&
                  'xl:size-auto xl:max-h-64 xl:max-w-full xl:rounded-sm xl:shadow-sm xl:checkerboard',
              )}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-medium break-all text-foreground">
              {file.name}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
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
            </p>
          </div>
        </div>
      ))}
    </FileUpload>
  )

  const imageToolsNav = (
    <ResponsiveTabs
      tabs={imageTabs}
      currentTab={activeTab.value}
      onTabChange={handleTabChange}
      isProcessing={isProcessing}
    />
  )
  const uploadError = isBatch ? batchSelectionError : selectionError

  return (
    <ImageToolsContext.Provider value={contextValue}>
      <ToolLayout
        title={activeTab.title}
        icon={ImageIcon}
        iconColor="text-blue-500"
        iconBgColor="bg-gradient-to-br from-blue-500/10 to-blue-500/5"
        fileUploadComponent={
          <div className="space-y-3">
            {imageFileUpload}
            {!isBatch && isPreparing && (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />{' '}
                {t('imagesPreparingImageTools')}
              </p>
            )}
            {uploadError && (
              <p role="alert" className="text-sm text-destructive">
                {renderMessage(t, uploadError)}
              </p>
            )}
          </div>
        }
        navigationComponent={imageToolsNav}
      >
        <div inert={!isBatch && isPreparing}>
          <Outlet />
        </div>
      </ToolLayout>
    </ImageToolsContext.Provider>
  )
}
