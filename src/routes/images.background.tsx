import { reportToolError } from '@/lib/reportToolError'
import { WorkspaceAction } from '@/components/WorkspaceSlots'
import { renderMessage, message } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useFileOperation } from '@/contexts/FileOperation'
import { useImageTools } from '@/contexts/ImageToolsContext'
import { useProcessing } from '@/contexts/ProcessingContext'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { downloadBlob } from '@/lib/shared'

export const Route = createFileRoute('/images/background')({
  component: RemoveImageBackground,
})

function RemoveImageBackground() {
  const t = useTranslator()
  const { selectedFile, clearSelectedFile, imageMagickProcessor } =
    useImageTools()
  const { isProcessing } = useProcessing()
  const beginOperation = useFileOperation(selectedFile?.file)
  const [mode, setMode] = useWorkspaceState<'auto' | 'color'>(
    'images.background.mode',
    'auto',
  )
  const [color, setColor] = useWorkspaceState(
    'images.background.color',
    '#ffffff',
  )
  const [tolerance, setTolerance] = useWorkspaceState(
    'images.background.tolerance',
    12,
  )
  const [error, setError] = useWorkspaceState<MessageText>(
    'images.background.error',
    '',
  )
  const { result, setResult, clearResult } = useToolResult(
    selectedFile?.file,
    'images.background',
  )
  const preview = useRef<HTMLImageElement>(null)
  const [outputPreview, setOutputPreview] = useState<{
    blob: Blob
    url: string
  } | null>(null)
  useEffect(() => {
    if (!result) {
      setOutputPreview(null)
      return
    }
    const url = URL.createObjectURL(result.blob)
    setOutputPreview({ blob: result.blob, url })
    return () => URL.revokeObjectURL(url)
  }, [result])

  const changeColor = (value: string) => {
    setColor(value)
    setError('')
    clearResult()
  }

  const sampleColor = (event: MouseEvent<HTMLButtonElement>) => {
    const image = preview.current
    if (!image?.naturalWidth || !image.naturalHeight) return
    const bounds = image.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    // Keyboard activation samples the center. The native color picker is also available.
    const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5
    const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    if (!context) return
    try {
      context.drawImage(
        image,
        Math.max(
          0,
          Math.min(image.naturalWidth - 1, Math.floor(x * image.naturalWidth)),
        ),
        Math.max(
          0,
          Math.min(
            image.naturalHeight - 1,
            Math.floor(y * image.naturalHeight),
          ),
        ),
        1,
        1,
        0,
        0,
        1,
        1,
      )
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
      if (alpha === 0) return
      changeColor(
        `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
      )
    } catch {
      setError(message('imagesBackgroundThePreviewColorCouldNotBe'))
    }
  }

  const removeBackground = async () => {
    if (!selectedFile) return
    const operation = beginOperation()
    setError('')
    clearResult()
    try {
      let blob: Blob
      if (mode === 'auto') {
        const { removeImageBackground } = await import('@/lib/imageBackground')
        if (!operation.isCurrent()) return
        blob = await removeImageBackground(selectedFile.preview)
      } else {
        blob = await imageMagickProcessor.removeBackgroundColor(
          selectedFile.file,
          color,
          tolerance,
        )
      }
      if (!operation.isCurrent()) return
      const filename = `${selectedFile.name.replace(/\.[^.]+$/, '')}-transparent.png`
      setResult({
        blob,
        filename,
        details: [message('imagesBackgroundTransparentPNG')],
      })
      downloadBlob(blob, filename)
    } catch (failure) {
      if (operation.isCurrent()) {
        reportToolError(failure)
        setError(
          mode === 'auto'
            ? message('imagesBackgroundTheBackgroundCouldNotBeRemoved')
            : message('imagesBackgroundTheColorCouldNotBeRemoved'),
        )
      }
    } finally {
      operation.finish()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="space-y-5 p-4 sm:p-6">
          <div className="space-y-2">
            <ChoiceCards
              legend={t('imagesBackgroundRemovalMethod')}
              name="background-mode"
              columns={2}
              value={mode}
              disabled={isProcessing}
              onChange={(value) => {
                setMode(value)
                clearResult()
                setError('')
              }}
              options={[
                {
                  value: 'auto',
                  label: t('imagesBackgroundDetectSubject'),
                  description: t('imagesBackgroundKeepTheMainSubjectInA'),
                },
                {
                  value: 'color',
                  label: t('imagesBackgroundSolidColor'),
                  description: t(
                    'imagesBackgroundMakeEveryPixelThatMatchesThe',
                  ),
                },
              ]}
            />
            <p className="text-sm text-muted-foreground">
              {t('imagesBackgroundAnimatedImagesExportTheirFirstFrame')}
            </p>
          </div>
          {mode === 'color' && (
            <fieldset className="space-y-4" disabled={isProcessing}>
              <div className="flex min-h-11 items-center gap-3">
                <Label htmlFor="background-color">
                  {t('imagesBackgroundColorToRemove')}
                </Label>
                <input
                  id="background-color"
                  type="color"
                  value={color}
                  onChange={(event) => changeColor(event.target.value)}
                  className="h-11 w-16 cursor-pointer rounded-lg border border-input bg-card p-1 shadow-card"
                />
                <span className="font-mono text-sm text-muted-foreground uppercase">
                  {color}
                </span>
              </div>
              <div className="space-y-2">
                <Label htmlFor="background-tolerance">
                  {t('imagesBackgroundColorTolerance', { percent: tolerance })}
                </Label>
                <Input
                  id="background-tolerance"
                  type="range"
                  min="0"
                  max="60"
                  value={tolerance}
                  onChange={(event) => {
                    setTolerance(Number(event.target.value))
                    clearResult()
                    setError('')
                  }}
                />
                <p className="text-sm text-muted-foreground">
                  {t('imagesBackgroundIncreaseToleranceToIncludeMoreShades')}
                </p>
              </div>
            </fieldset>
          )}
          {selectedFile &&
            (mode === 'color' ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  {t('imagesBackgroundSelectASpotInTheImage')}
                </p>
                <button
                  type="button"
                  aria-label={t('imagesBackgroundSampleAColorFromTheImage')}
                  disabled={isProcessing}
                  className="grid min-h-11 w-full min-w-11 cursor-crosshair place-items-center rounded-lg bg-muted/70 p-3 ring-1 ring-border ring-inset transition-shadow hover:ring-primary/50"
                  onClick={sampleColor}
                >
                  <img
                    ref={preview}
                    src={selectedFile.preview}
                    alt={t('imagesBackgroundBackgroundColorPreview')}
                    className="checkerboard block max-h-[45dvh] max-w-full rounded-sm"
                  />
                </button>
              </div>
            ) : (
              <div className="flex justify-center rounded-lg bg-muted/70 p-3">
                <img
                  src={selectedFile.preview}
                  alt={selectedFile.name}
                  className="checkerboard block max-h-[45dvh] max-w-full rounded-sm object-contain"
                />
              </div>
            ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {renderMessage(t, error)}
            </p>
          )}
          <WorkspaceAction
            className="w-full sm:w-auto"
            disabled={!selectedFile || isProcessing}
            onClick={() => void removeBackground()}
          >
            {isProcessing
              ? t('imagesBackgroundRemovingBackground')
              : t('imagesBackgroundRemoveBackgroundDownloadPNG')}
          </WorkspaceAction>
        </CardContent>
      </Card>
      {result && outputPreview?.blob === result.blob && (
        <section
          aria-label={t('imagesBackgroundBackgroundRemovalPreview')}
          className="flex justify-center rounded-xl border bg-card p-4 shadow-card"
        >
          <img
            src={outputPreview.url}
            alt={t('imagesBackgroundImageWithTheBackgroundRemoved')}
            className="checkerboard block max-h-80 max-w-full rounded-md"
          />
        </section>
      )}
      <ResultCard
        result={result}
        onReset={clearSelectedFile}
        disabled={isProcessing}
      />
    </div>
  )
}
