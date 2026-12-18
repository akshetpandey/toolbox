import { WorkspaceAction, Preview } from '@/components/WorkspaceSlots'
import { message, renderMessage, imageDimensions } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute } from '@tanstack/react-router'
import { useRef, type PointerEvent } from 'react'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useFileOperation } from '@/contexts/FileOperation'
import { useImageTools } from '@/contexts/ImageToolsContext'
import { useProcessing } from '@/contexts/ProcessingContext'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { useUnsavedEdits } from '@/hooks/useUnsavedEdits'
import { imageOutputFilename, isHeifImage } from '@/lib/imageFiles'
import type { ImageTransformOptions } from '@/lib/imagemagick'
import { downloadBlob } from '@/lib/shared'
import { cn } from '@/lib/utils'
import {
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCw,
  Undo2,
} from 'lucide-react'

type DragMode = 'new' | 'move' | 'nw' | 'ne' | 'sw' | 'se'

export const Route = createFileRoute('/images/crop')({
  component: CropImage,
})

const rotations = [0, 90, 180, 270] as const
function CropImage() {
  const t = useTranslator()
  const cropRatios = [
    { label: t('imagesCropSquare11'), ratio: 1 },
    { label: t('imagesCropPortrait45'), ratio: 4 / 5 },
    { label: t('imagesCropLandscape169'), ratio: 16 / 9 },
  ]
  const fields = [
    { key: 'x', label: t('imagesCropLeftPx') },
    { key: 'y', label: t('imagesCropTopPx') },
    { key: 'width', label: t('imagesCropCropWidthPx') },
    { key: 'height', label: t('imagesCropCropHeightPx') },
  ] as const
  type CropInput = Record<(typeof fields)[number]['key'], string>
  const { selectedFile, imageMagickProcessor, clearSelectedFile } =
    useImageTools()
  const { isProcessing } = useProcessing()
  const beginOperation = useFileOperation(selectedFile?.file)
  const { result, setResult, clearResult } = useToolResult(
    selectedFile?.file,
    'images.crop',
  )
  const [settings, setSettings] = useWorkspaceState('images.crop.settings', {
    crop: null as CropInput | null,
    rotation: 0 as ImageTransformOptions['rotation'],
    flipHorizontal: false,
    flipVertical: false,
  })
  const [error, setError] = useWorkspaceState<MessageText>(
    'images.crop.error',
    '',
  )
  const drag = useRef<{
    x: number
    y: number
    pointerId: number
    mode: DragMode
    origin: { x: number; y: number; width: number; height: number }
  } | null>(null)
  const dimensions = selectedFile?.dimensions
  const cropInput = settings.crop ?? {
    x: '0',
    y: '0',
    width: dimensions?.width.toString() ?? '',
    height: dimensions?.height.toString() ?? '',
  }
  const crop = {
    x: Number(cropInput.x),
    y: Number(cropInput.y),
    width: Number(cropInput.width),
    height: Number(cropInput.height),
  }
  const valid =
    dimensions &&
    fields.every(
      ({ key }) => cropInput[key].trim() && Number.isSafeInteger(crop[key]),
    ) &&
    crop.x >= 0 &&
    crop.y >= 0 &&
    crop.width >= 1 &&
    crop.height >= 1 &&
    crop.x + crop.width <= dimensions.width &&
    crop.y + crop.height <= dimensions.height
  const sideways = settings.rotation === 90 || settings.rotation === 270
  const outputWidth = sideways ? crop.height : crop.width
  const outputHeight = sideways ? crop.width : crop.height

  const update = (changes: Partial<typeof settings>) => {
    setSettings((previous) => ({ ...previous, ...changes }))
    if (result) clearResult()
    if (error) setError('')
  }

  const getPoint = (event: PointerEvent<HTMLDivElement>) => {
    if (!dimensions) return null
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return null
    return {
      x: Math.round(
        Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)) *
          dimensions.width,
      ),
      y: Math.round(
        Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) *
          dimensions.height,
      ),
    }
  }

  const selectCrop = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start || start.pointerId !== event.pointerId || !dimensions) return
    const end = getPoint(event)
    if (!end) return
    const { origin } = start
    let next: { x: number; y: number; width: number; height: number }
    if (start.mode === 'move') {
      // Move the selection without changing its size or leaving the image.
      next = {
        ...origin,
        x: Math.min(
          dimensions.width - origin.width,
          Math.max(0, origin.x + end.x - start.x),
        ),
        y: Math.min(
          dimensions.height - origin.height,
          Math.max(0, origin.y + end.y - start.y),
        ),
      }
    } else {
      // New selections span from where the drag began. A corner handle moves
      // its corner by the drag distance and keeps the opposite corner fixed,
      // so grabbing a handle slightly off its corner, or tapping it, does not
      // make the selection jump.
      let anchor: { x: number; y: number } = start
      let corner = end
      if (start.mode !== 'new') {
        const west = start.mode.endsWith('w')
        const north = start.mode.startsWith('n')
        anchor = {
          x: west ? origin.x + origin.width : origin.x,
          y: north ? origin.y + origin.height : origin.y,
        }
        corner = {
          x: Math.min(
            dimensions.width,
            Math.max(
              0,
              (west ? origin.x : origin.x + origin.width) + end.x - start.x,
            ),
          ),
          y: Math.min(
            dimensions.height,
            Math.max(
              0,
              (north ? origin.y : origin.y + origin.height) + end.y - start.y,
            ),
          ),
        }
      }
      if (anchor.x === corner.x || anchor.y === corner.y) return
      next = {
        x: Math.min(anchor.x, corner.x),
        y: Math.min(anchor.y, corner.y),
        width: Math.abs(anchor.x - corner.x),
        height: Math.abs(anchor.y - corner.y),
      }
    }
    // A tap on the selection or a handle changes nothing; keep any result.
    if (
      start.mode !== 'new' &&
      next.x === origin.x &&
      next.y === origin.y &&
      next.width === origin.width &&
      next.height === origin.height
    )
      return
    update({
      crop: {
        x: String(next.x),
        y: String(next.y),
        width: String(next.width),
        height: String(next.height),
      },
    })
  }
  const centerCrop = (ratio: number) => {
    if (!dimensions) return
    const width = Math.max(
      1,
      Math.min(dimensions.width, Math.round(dimensions.height * ratio)),
    )
    const height = Math.max(
      1,
      Math.min(dimensions.height, Math.round(dimensions.width / ratio)),
    )
    update({
      crop: {
        x: String(Math.floor((dimensions.width - width) / 2)),
        y: String(Math.floor((dimensions.height - height) / 2)),
        width: String(width),
        height: String(height),
      },
    })
  }

  const save = async () => {
    if (!selectedFile || !valid) return
    const operation = beginOperation()
    setError('')
    try {
      const { blob, width, height } = await imageMagickProcessor.transformImage(
        selectedFile.file,
        {
          crop: settings.crop ? crop : undefined,
          rotation: settings.rotation,
          flipHorizontal: settings.flipHorizontal,
          flipVertical: settings.flipVertical,
        },
      )
      if (!operation.isCurrent()) return
      const filename = imageOutputFilename(`edited_${selectedFile.name}`, blob)
      setResult({
        blob,
        filename,
        details: [
          message('mediaDimensionsPixels', {
            dimensions: imageDimensions(width, height),
          }),
        ],
      })
      downloadBlob(blob, filename)
    } catch {
      if (operation.isCurrent())
        setError(message('imagesCropTheImageCouldNotBeEdited'))
    } finally {
      operation.finish()
    }
  }

  const edited =
    settings.crop !== null ||
    settings.rotation !== 0 ||
    settings.flipHorizontal ||
    settings.flipVertical
  useUnsavedEdits('images.crop.', edited && !result)
  const showSelection = Boolean(dimensions && valid)
  const selectionStyle = dimensions
    ? {
        left: `${(crop.x / dimensions.width) * 100}%`,
        top: `${(crop.y / dimensions.height) * 100}%`,
        width: `${(crop.width / dimensions.width) * 100}%`,
        height: `${(crop.height / dimensions.height) * 100}%`,
      }
    : undefined
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="@container p-4 sm:p-6">
          {selectedFile && dimensions ? (
            <div className="grid gap-5">
              <Preview>
                <div className="flex min-w-0 flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {t('imagesCropDragOverTheImageToSelect')}
                  </p>
                  <div className="flex min-h-48 items-center justify-center rounded-lg bg-muted/70 p-3 ring-1 ring-border ring-inset sm:p-5">
                    <div
                      className="relative inline-flex max-w-full cursor-crosshair touch-none select-none"
                      onPointerDown={(event) => {
                        if (
                          isProcessing ||
                          event.button !== 0 ||
                          !event.isPrimary
                        )
                          return
                        const point = getPoint(event)
                        if (!point) return
                        const handle = (
                          event.target as HTMLElement
                        ).closest<HTMLElement>('[data-crop-handle]')?.dataset
                          .cropHandle as DragMode | undefined
                        drag.current = {
                          ...point,
                          pointerId: event.pointerId,
                          mode: handle && showSelection ? handle : 'new',
                          origin: crop,
                        }
                        event.currentTarget.setPointerCapture(event.pointerId)
                      }}
                      onPointerMove={selectCrop}
                      onPointerUp={(event) => {
                        selectCrop(event)
                        drag.current = null
                      }}
                      onLostPointerCapture={() => {
                        drag.current = null
                      }}
                    >
                      <img
                        src={selectedFile.preview}
                        alt={t('imagesCropImageCropPreview')}
                        draggable={false}
                        className="checkerboard pointer-events-none block h-auto max-h-[60vh] w-auto max-w-full"
                      />
                      {settings.crop && showSelection && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 overflow-hidden"
                        >
                          <div
                            className="absolute shadow-[0_0_0_9999px_oklch(0_0_0/0.55)]"
                            style={selectionStyle}
                          />
                        </div>
                      )}
                      {settings.crop && showSelection && (
                        <div
                          aria-hidden="true"
                          data-crop-handle="move"
                          className="absolute cursor-move border-2 border-white outline outline-1 outline-black/40"
                          style={selectionStyle}
                        >
                          <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,transparent_33.2%,rgb(255_255_255/0.45)_33.3%,transparent_33.5%,transparent_66.5%,rgb(255_255_255/0.45)_66.6%,transparent_66.8%),linear-gradient(to_bottom,transparent_33.2%,rgb(255_255_255/0.45)_33.3%,transparent_33.5%,transparent_66.5%,rgb(255_255_255/0.45)_66.6%,transparent_66.8%)]" />
                          {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                            <span
                              key={corner}
                              data-crop-handle={corner}
                              className={cn(
                                'absolute flex size-11 items-center justify-center',
                                corner.startsWith('n')
                                  ? '-top-5.5'
                                  : '-bottom-5.5',
                                corner.endsWith('w')
                                  ? '-left-5.5'
                                  : '-right-5.5',
                                corner === 'nw' || corner === 'se'
                                  ? 'cursor-nwse-resize'
                                  : 'cursor-nesw-resize',
                              )}
                            >
                              <span className="size-4 rounded-full border-2 border-primary bg-white shadow-md" />
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </Preview>
              <div className="flex min-w-0 flex-col gap-5">
                <fieldset
                  className="grid gap-5 md:grid-cols-2"
                  disabled={isProcessing}
                >
                  <div className="space-y-2">
                    <h3 id="crop-presets" className="text-sm font-medium">
                      {t('imagesCropCropPresets')}
                    </h3>
                    <div
                      className="grid grid-cols-3 gap-2"
                      role="group"
                      aria-labelledby="crop-presets"
                    >
                      {cropRatios.map(({ label, ratio }) => (
                        <Button
                          key={label}
                          variant="outline"
                          className="h-auto min-h-11 px-2 py-2 text-xs whitespace-normal sm:text-sm"
                          onClick={() => centerCrop(ratio)}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {fields.map(({ key, label }) => (
                      <div key={key} className="space-y-1.5">
                        <Label htmlFor={`crop-${key}`}>{label}</Label>
                        <Input
                          id={`crop-${key}`}
                          type="number"
                          inputMode="numeric"
                          min={key === 'x' || key === 'y' ? '0' : '1'}
                          step="1"
                          aria-invalid={!valid}
                          value={cropInput[key]}
                          onChange={(event) =>
                            update({
                              crop: { ...cropInput, [key]: event.target.value },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                  {!valid && (
                    <p className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
                      {t('imagesCropEnterWholePixelsAndKeepThe')}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      className="col-span-2"
                      onClick={() =>
                        update({
                          rotation:
                            rotations[
                              (rotations.indexOf(settings.rotation) + 1) %
                                rotations.length
                            ],
                        })
                      }
                    >
                      <RotateCw aria-hidden="true" />
                      {t('imagesCropRotate90')}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto min-h-11 py-2 whitespace-normal"
                      aria-pressed={settings.flipHorizontal}
                      onClick={() =>
                        update({ flipHorizontal: !settings.flipHorizontal })
                      }
                    >
                      <FlipHorizontal2 aria-hidden="true" />
                      {t('imagesCropFlipHorizontally')}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto min-h-11 py-2 whitespace-normal"
                      aria-pressed={settings.flipVertical}
                      onClick={() =>
                        update({ flipVertical: !settings.flipVertical })
                      }
                    >
                      <FlipVertical2 aria-hidden="true" />
                      {t('imagesCropFlipVertically')}
                    </Button>
                  </div>
                  <p role="status" className="text-sm text-muted-foreground">
                    {t('imagesCropRotateAndFlipApplyAfter', {
                      rotation: settings.rotation,
                    })}
                    {isHeifImage(selectedFile) &&
                      ' ' + t('imagesCropHEICAndHEIFAreSavedAs')}
                  </p>
                </fieldset>
                {valid && edited && (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
                    <h3 className="text-sm font-medium">
                      {t('imagesCropPreviewEditedImage', {
                        dimensions: imageDimensions(outputWidth, outputHeight),
                      })}
                    </h3>
                    <div className="flex justify-center rounded-md bg-card p-2">
                      <svg
                        role="img"
                        aria-label={t('imagesCropEditedImagePreview')}
                        width={outputWidth}
                        height={outputHeight}
                        viewBox={`0 0 ${outputWidth} ${outputHeight}`}
                        className="checkerboard block h-auto max-h-48 w-auto max-w-full overflow-hidden"
                      >
                        <g
                          transform={`translate(${outputWidth / 2} ${outputHeight / 2}) scale(${settings.flipHorizontal ? -1 : 1} ${settings.flipVertical ? -1 : 1}) rotate(${settings.rotation})`}
                        >
                          <image
                            href={selectedFile.preview}
                            width={dimensions.width}
                            height={dimensions.height}
                            x={-crop.x - crop.width / 2}
                            y={-crop.y - crop.height / 2}
                          />
                        </g>
                      </svg>
                    </div>
                  </div>
                )}
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {renderMessage(t, error)}
                  </p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row-reverse @3xl:flex-col">
                  <WorkspaceAction
                    className="w-full sm:flex-1 @3xl:flex-none"
                    disabled={!valid || isProcessing}
                    onClick={() => void save()}
                  >
                    {isProcessing ? (
                      <Loader2 aria-hidden="true" className="animate-spin" />
                    ) : (
                      <Download aria-hidden="true" />
                    )}
                    {isProcessing
                      ? t('imagesCropPreparingImage')
                      : t('imagesCropApplyEditsDownload')}
                  </WorkspaceAction>
                  <Button
                    variant="ghost"
                    className="w-full sm:w-auto @3xl:w-full"
                    disabled={!edited || isProcessing}
                    onClick={() =>
                      update({
                        crop: null,
                        rotation: 0,
                        flipHorizontal: false,
                        flipVertical: false,
                      })
                    }
                  >
                    <Undo2 aria-hidden="true" />
                    {t('imagesCropResetEdits')}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('imagesCropChooseAnImageToCropRotate')}
            </p>
          )}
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
