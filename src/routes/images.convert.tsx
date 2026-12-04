import { message, renderMessage, imageDimensions } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useFileOperation } from '@/contexts/FileOperation'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Loader2 } from 'lucide-react'
import { type ImageConvertOptions } from '@/lib/imagemagick'
import { isHeifImage } from '@/lib/imageFiles'
import { downloadBlob } from '@/lib/shared'
import { useProcessing } from '@/contexts/ProcessingContext'
import { useImageTools } from '@/contexts/ImageToolsContext'

export const Route = createFileRoute('/images/convert')({
  component: ConvertPage,
})

function ConvertPage() {
  const t = useTranslator()
  const { selectedFile, imageMagickProcessor, clearSelectedFile } =
    useImageTools()
  const { isProcessing } = useProcessing()
  const beginOperation = useFileOperation(selectedFile?.file)
  const [targetFormat, setTargetFormat] = useWorkspaceState(
    'images.convert.format',
    selectedFile && isHeifImage(selectedFile) ? 'jpg' : 'webp',
  )
  const [error, setError] = useState<MessageText | null>(null)
  const { result, setResult, clearResult } = useToolResult(
    selectedFile?.file,
    'images.convert',
  )
  const sourceFormat = /^image\/(png|webp|jpe?g)$/u
    .exec(selectedFile?.type ?? '')?.[1]
    ?.replace('jpeg', 'jpg')
  const sameFormat = sourceFormat === targetFormat
  const changeFormat = (format: string) => {
    setTargetFormat(format)
    clearResult()
    setError(null)
  }

  const convertImage = async (imageFile: typeof selectedFile) => {
    if (!imageFile) {
      console.warn('🖼️ ConvertTool: No file selected')
      return
    }

    console.log('🖼️ ConvertTool: Starting image conversion', {
      fileName: imageFile.name,
      targetFormat,
    })

    const operation = beginOperation()
    setError(null)

    try {
      const options: ImageConvertOptions = {
        targetFormat,
      }

      console.log(
        '🖼️ ConvertTool: Calling ImageMagick convert with options',
        options,
      )
      const blob = await imageMagickProcessor.convertImage(imageFile, options)
      if (!operation.isCurrent()) return
      console.log('🖼️ ConvertTool: Conversion completed', {
        originalSize: imageFile.size,
        newSize: blob.size,
      })

      const filename = `${imageFile.name.replace(/\.[^/.]+$/, '')}.${targetFormat}`
      setResult({
        blob,
        filename,
        sourceSize: imageFile.size,
        details: imageFile.dimensions
          ? [
              message('mediaDimensionsPixels', {
                dimensions: imageDimensions(
                  imageFile.dimensions.width,
                  imageFile.dimensions.height,
                ),
              }),
            ]
          : [],
      })
      downloadBlob(blob, filename)

      console.log('🖼️ ConvertTool: Conversion successful - file downloaded')
    } catch (error) {
      if (!operation.isCurrent()) return
      console.error('🖼️ ConvertTool: Error during conversion:', error)
      setError(message('imagesConvertThisImageCouldNotBeConverted'))
    } finally {
      operation.finish()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="p-4 sm:p-6 flex flex-col gap-5">
          <ChoiceCards
            legend={t('imagesConvertTargetFormat')}
            name="format"
            value={targetFormat}
            disabled={isProcessing}
            onChange={changeFormat}
            options={[
              {
                value: 'webp',
                label: t('imagesConvertWebPRecommended'),
                description: t('imagesConvertWebPDescription'),
              },
              {
                value: 'png',
                label: t('imagesConvertPNGLossless'),
                description: t('imagesConvertPNGDescription'),
              },
              {
                value: 'jpg',
                label: t('imagesConvertJPGCompressed'),
                description: t('imagesConvertJPGDescription'),
              },
            ]}
          />
          {sameFormat && (
            <p className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
              {t('imagesConvertAlreadyInThisFormat')}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {t('imagesConvertConvertsTheFirstFrameOfAnimated')}
          </p>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {renderMessage(t, error)}
            </p>
          )}
          <div className="flex justify-end">
            <Button
              onClick={() => void convertImage(selectedFile)}
              disabled={isProcessing || !selectedFile}
              className="w-full sm:w-auto"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : null}
              {t('imagesConvertConvertDownload')}
            </Button>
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
