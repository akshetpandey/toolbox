import { reportToolError } from '@/lib/reportToolError'
import { WorkspaceAction } from '@/components/WorkspaceSlots'
import { message, renderMessage, imageDimensions } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useFileOperation } from '@/contexts/FileOperation'
import { createFileRoute } from '@tanstack/react-router'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2 } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import { imageOutputFilename, isHeifImage } from '@/lib/imageFiles'
import { downloadBlob } from '@/lib/shared'
import { useProcessing } from '@/contexts/ProcessingContext'
import { useImageTools } from '@/contexts/ImageToolsContext'

export const Route = createFileRoute('/images/compress')({
  component: CompressPage,
})

function CompressPage() {
  const t = useTranslator()
  const { selectedFile, imageMagickProcessor, clearSelectedFile } =
    useImageTools()
  const { isProcessing } = useProcessing()
  const beginOperation = useFileOperation(selectedFile?.file)
  const [quality, setQuality] = useWorkspaceState('images.compress.quality', 85)
  const [mode, setMode] = useWorkspaceState<'quality' | 'limit'>(
    'images.compress.mode',
    'quality',
  )
  const [sizeLimit, setSizeLimit] = useWorkspaceState(
    'images.compress.limit',
    '100',
  )
  const [allowResize, setAllowResize] = useWorkspaceState(
    'images.compress.allowResize',
    false,
  )
  const [error, setError] = useWorkspaceState<MessageText | null>(
    'images.compress.error',
    null,
  )
  const { result, setResult, clearResult } = useToolResult(
    selectedFile?.file,
    'images.compress',
  )

  const maximumBytes = Math.floor(Number(sizeLimit) * 1000)
  const validSizeLimit =
    Number.isSafeInteger(maximumBytes) && maximumBytes >= 100
  const resetOutput = () => {
    clearResult()
    setError(null)
  }

  const compressImage = async () => {
    const imageFile = selectedFile
    if (!imageFile || (mode === 'limit' && !validSizeLimit)) return
    const operation = beginOperation()
    resetOutput()

    try {
      const output =
        mode === 'limit'
          ? await imageMagickProcessor.compressToSize(
              imageFile.file,
              maximumBytes,
              allowResize,
            )
          : {
              blob: await imageMagickProcessor.compressImage(imageFile, {
                quality,
              }),
              width: imageFile.dimensions?.width,
              height: imageFile.dimensions?.height,
            }
      if (!operation.isCurrent()) return
      if (!output || (mode === 'limit' && output.blob.size > maximumBytes)) {
        setError(
          allowResize
            ? message('imagesCompressThisImageCouldNotMeetThe')
            : message('imagesCompressTheImageCouldNotMeetThe'),
        )
        return
      }

      const { blob, width, height } = output
      const filename = imageOutputFilename(`compressed_${imageFile.name}`, blob)
      const details =
        width && height
          ? [
              message('mediaDimensionsPixels', {
                dimensions: imageDimensions(width, height),
              }),
            ]
          : []
      if (mode === 'limit')
        details.push(
          message('imagesCompressMeetsTheByteLimit', {
            maximumBytes: maximumBytes.toLocaleString(),
          }),
        )
      setResult({
        blob,
        filename,
        sourceSize: imageFile.size,
        details,
      })
      downloadBlob(blob, filename)
    } catch (cause) {
      if (!operation.isCurrent()) return
      reportToolError(cause)
      setError(message('imagesCompressThisImageCouldNotBeCompressed'))
    } finally {
      operation.finish()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="p-4 sm:p-6 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 id="compression-goal" className="text-sm font-medium">
              {t('imagesCompressCompressionGoal')}
            </h2>
            <Segmented
              size="stretch"
              labelId="compression-goal"
              disabled={isProcessing}
              value={mode}
              onChange={(value) => {
                setMode(value)
                resetOutput()
              }}
              options={[
                { value: 'quality', label: t('imagesCompressChooseQuality') },
                { value: 'limit', label: t('imagesCompressSetAFileSizeLimit') },
              ]}
            />
          </div>
          {mode === 'quality' ? (
            <>
              <div
                className="grid gap-2 sm:grid-cols-3"
                role="radiogroup"
                aria-label={t('imagesCompressCompressionPresets')}
              >
                {(
                  [
                    [t('imagesCompressSmallerFile'), 60],
                    [t('imagesCompressBalanced'), 85],
                    [t('imagesCompressHigherQuality'), 95],
                  ] as const
                ).map(([label, value]) => (
                  <label
                    key={value}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent/60 has-checked:ring-1 has-checked:ring-primary has-disabled:cursor-not-allowed has-disabled:opacity-60"
                  >
                    <input
                      type="radio"
                      name="image-quality-preset"
                      checked={quality === value}
                      disabled={isProcessing}
                      onChange={() => {
                        setQuality(value)
                        resetOutput()
                      }}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium">{label}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {value}%
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="quality" className="text-sm font-medium">
                    {t('imagesCompressQuality')}
                  </Label>
                  <output
                    htmlFor="quality"
                    className="rounded-md bg-muted px-2 py-0.5 text-sm font-semibold tabular-nums"
                  >
                    {quality}%
                  </output>
                </div>
                <Input
                  id="quality"
                  type="range"
                  min="1"
                  max="100"
                  value={quality}
                  onChange={(e) => {
                    setQuality(Number(e.target.value))
                    resetOutput()
                  }}
                  disabled={isProcessing}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{t('imagesCompressSmallerFile')}</span>
                  <span>{t('imagesCompressBetterQuality')}</span>
                </div>
              </div>
              {selectedFile && isHeifImage(selectedFile) && (
                <p className="text-sm text-muted-foreground">
                  {t('imagesCompressHEICAndHEIFAreSavedAs')}
                </p>
              )}
            </>
          ) : (
            <fieldset className="flex flex-col gap-3" disabled={isProcessing}>
              <Label htmlFor="image-size-limit">
                {t('imagesCompressMaximumFileSizeKB')}
              </Label>
              <div className="relative">
                <Input
                  id="image-size-limit"
                  type="number"
                  min="0.1"
                  step="any"
                  inputMode="decimal"
                  className="pe-12"
                  aria-invalid={Boolean(sizeLimit) && !validSizeLimit}
                  value={sizeLimit}
                  onChange={(event) => {
                    setSizeLimit(event.target.value)
                    resetOutput()
                  }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
                >
                  {t('imagesCompressKilobytes')}
                </span>
              </div>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label={t('imagesCompressCommonLimits')}
              >
                {[100, 200, 500, 1000, 2000].map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    aria-pressed={sizeLimit === String(limit)}
                    onClick={() => {
                      setSizeLimit(String(limit))
                      resetOutput()
                    }}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-3.5 text-sm font-medium tabular-nums shadow-card transition-colors hover:border-primary/40 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground disabled:opacity-50"
                  >
                    {limit < 1000
                      ? t('imagesCompressSizeKB', { size: limit })
                      : t('imagesCompressSizeMB', { size: limit / 1000 })}
                  </button>
                ))}
              </div>
              {selectedFile &&
                validSizeLimit &&
                selectedFile.size <= maximumBytes && (
                  <p className="rounded-lg bg-success-soft px-3.5 py-2.5 text-sm text-success">
                    {t('imagesCompressAlreadyWithinLimit')}
                  </p>
                )}
              <Label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={allowResize}
                  onChange={(event) => {
                    setAllowResize(event.target.checked)
                    resetOutput()
                  }}
                />
                {t('imagesCompressAllowSmallerDimensionsIfNeeded')}
              </Label>
              <p className="text-sm text-muted-foreground">
                {t('imagesCompressSavesAStillJPGWithA')}
              </p>
            </fieldset>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {renderMessage(t, error)}
            </p>
          )}
          <div className="flex justify-end">
            <WorkspaceAction
              onClick={() => void compressImage()}
              disabled={
                isProcessing ||
                !selectedFile ||
                (mode === 'limit' && !validSizeLimit)
              }
              className="w-full sm:w-auto"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : null}
              {t('imagesCompressCompressDownload')}
            </WorkspaceAction>
          </div>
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
