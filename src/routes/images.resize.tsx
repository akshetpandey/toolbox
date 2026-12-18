import { WorkspaceAction } from '@/components/WorkspaceSlots'
import { message, renderMessage, imageDimensions } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useFileOperation } from '@/contexts/FileOperation'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Link2, Loader2, Unlink2 } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'
import { type ResizeOptions } from '@/lib/imagemagick'
import { imageOutputFilename, isHeifImage } from '@/lib/imageFiles'
import { downloadBlob } from '@/lib/shared'
import { useProcessing } from '@/contexts/ProcessingContext'
import { useImageTools } from '@/contexts/ImageToolsContext'

export const Route = createFileRoute('/images/resize')({
  component: ResizePage,
})

function ResizePage() {
  const t = useTranslator()
  const { selectedFile, imageMagickProcessor, clearSelectedFile } =
    useImageTools()
  const { isProcessing } = useProcessing()
  const beginOperation = useFileOperation(selectedFile?.file)
  const [settings, setSettings] = useWorkspaceState('images.resize.settings', {
    source: null as File | null,
    width: '',
    height: '',
    maintainAspectRatio: true,
  })
  const [error, setError] = useState<MessageText | null>(null)
  const { result, setResult, clearResult } = useToolResult(
    selectedFile?.file,
    'images.resize',
  )

  useEffect(() => {
    const source = selectedFile?.file ?? null
    if (settings.source === source) return
    setSettings({
      source,
      width: selectedFile?.dimensions?.width.toString() ?? '',
      height: selectedFile?.dimensions?.height.toString() ?? '',
      maintainAspectRatio: true,
    })
    setError(null)
  }, [selectedFile, settings.source, setSettings])

  const setDimension = (field: 'width' | 'height', value: string) => {
    clearResult()
    setSettings((previous) => {
      const next = { ...previous, [field]: value }
      const dimensions = selectedFile?.dimensions
      if (previous.maintainAspectRatio && dimensions && Number(value) > 0) {
        const ratio = dimensions.width / dimensions.height
        if (field === 'width')
          next.height = String(Math.max(1, Math.round(Number(value) / ratio)))
        else next.width = String(Math.max(1, Math.round(Number(value) * ratio)))
      }
      return next
    })
  }

  const applyPercentage = (percentage: number) => {
    if (!selectedFile?.dimensions) return
    clearResult()
    setSettings((previous) => ({
      ...previous,
      width: String(
        Math.max(1, Math.round(selectedFile.dimensions!.width * percentage)),
      ),
      height: String(
        Math.max(1, Math.round(selectedFile.dimensions!.height * percentage)),
      ),
    }))
  }

  const validWidth =
    Number.isInteger(Number(settings.width)) && Number(settings.width) > 0
  const validHeight =
    Number.isInteger(Number(settings.height)) && Number(settings.height) > 0
  const validDimensions = validWidth && validHeight
  const original = selectedFile?.dimensions
  const activePreset = original
    ? [0.25, 0.5, 0.75, 1].find(
        (percentage) =>
          String(Math.max(1, Math.round(original.width * percentage))) ===
            settings.width &&
          String(Math.max(1, Math.round(original.height * percentage))) ===
            settings.height,
      )
    : undefined
  // Enlarging cannot add detail, so say so before people download a blurry
  // result by mistake.
  const enlarging =
    validDimensions &&
    original !== undefined &&
    (Number(settings.width) > original.width ||
      Number(settings.height) > original.height)

  const resizeImage = async () => {
    if (!selectedFile || !validDimensions) return
    const operation = beginOperation()
    setError(null)
    try {
      const options: ResizeOptions = {
        width: Number(settings.width),
        height: Number(settings.height),
        maintainAspectRatio: settings.maintainAspectRatio,
      }
      const blob = await imageMagickProcessor.resizeImage(selectedFile, options)
      if (!operation.isCurrent()) return
      const filename = imageOutputFilename(`resized_${selectedFile.name}`, blob)
      const dimensions = selectedFile.dimensions
      const ratio =
        settings.maintainAspectRatio && dimensions
          ? Math.min(
              options.width / dimensions.width,
              options.height / dimensions.height,
            )
          : null
      const width =
        ratio && dimensions
          ? Math.round(dimensions.width * ratio)
          : options.width
      const height =
        ratio && dimensions
          ? Math.round(dimensions.height * ratio)
          : options.height
      setResult({
        blob,
        filename,
        sourceSize: selectedFile.size,
        details: [
          message('mediaDimensionsPixels', {
            dimensions: imageDimensions(width, height),
          }),
        ],
      })
      downloadBlob(blob, filename)
    } catch {
      if (!operation.isCurrent()) return
      setError(message('imagesResizeThisImageCouldNotBeResized'))
    } finally {
      operation.finish()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="flex flex-col gap-5 p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold">
              {t('imagesResizeImageDimensions')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('imagesResizeStartWithTheOriginalSizeOr')}
            </p>
          </div>
          <Segmented
            size="stretch"
            label={t('imagesResizeResizePresets')}
            disabled={!selectedFile || isProcessing}
            value={activePreset}
            onChange={applyPercentage}
            options={[0.25, 0.5, 0.75, 1].map((percentage) => ({
              value: percentage,
              label:
                percentage === 1
                  ? t('imagesResizeOriginalSize')
                  : `${percentage * 100}%`,
            }))}
          />
          {original && (
            <label className="grid gap-2 text-sm font-medium">
              {t('studioScale')}
              <Input
                type="range"
                min={1}
                max={100}
                disabled={isProcessing}
                value={Math.max(
                  1,
                  Math.min(
                    100,
                    Math.round((Number(settings.width) * 100) / original.width),
                  ),
                )}
                onChange={(event) =>
                  applyPercentage(event.target.valueAsNumber / 100)
                }
              />
            </label>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2 sm:gap-3">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="width">{t('imagesResizeWidthPx')}</Label>
              <Input
                id="width"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={settings.width}
                aria-invalid={Boolean(settings.width) && !validWidth}
                disabled={!selectedFile || isProcessing}
                onChange={(event) => setDimension('width', event.target.value)}
              />
            </div>
            <span
              aria-hidden="true"
              className={cn(
                'mb-1 flex size-9 items-center justify-center rounded-full transition-colors',
                settings.maintainAspectRatio
                  ? 'bg-accent text-primary'
                  : 'text-muted-foreground',
              )}
            >
              {settings.maintainAspectRatio ? (
                <Link2 className="size-4" />
              ) : (
                <Unlink2 className="size-4" />
              )}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="height">{t('imagesResizeHeightPx')}</Label>
              <Input
                id="height"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={settings.height}
                aria-invalid={Boolean(settings.height) && !validHeight}
                disabled={!selectedFile || isProcessing}
                onChange={(event) => setDimension('height', event.target.value)}
              />
            </div>
          </div>
          <Label
            htmlFor="aspect-ratio"
            className="flex min-h-11 cursor-pointer items-center gap-3"
          >
            <Checkbox
              id="aspect-ratio"
              checked={settings.maintainAspectRatio}
              disabled={isProcessing}
              onCheckedChange={(checked) => {
                clearResult()
                setSettings((previous) => ({
                  ...previous,
                  maintainAspectRatio: checked === true,
                }))
              }}
            />
            {t('imagesResizeKeepAspectRatio')}
          </Label>
          {enlarging && (
            <p className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
              {t('imagesResizeLargerThanOriginal')}
            </p>
          )}
          {selectedFile && isHeifImage(selectedFile) && (
            <p className="text-sm text-muted-foreground">
              {t('imagesResizeHEICAndHEIFAreSavedAs')}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {renderMessage(t, error)}
            </p>
          )}
          <WorkspaceAction
            onClick={() => void resizeImage()}
            disabled={isProcessing || !validDimensions || !selectedFile}
            className="w-full sm:w-auto sm:self-end"
          >
            {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('imagesResizeResizeDownload')}
          </WorkspaceAction>
        </CardContent>
      </Card>
      <ResultCard
        result={result}
        onReset={clearSelectedFile}
        disabled={isProcessing}
      />
    </div>
  )
}
