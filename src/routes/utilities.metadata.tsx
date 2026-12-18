import { renderMessage, english, message } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useFileOperation } from '@/contexts/FileOperation'
import { createFileRoute } from '@tanstack/react-router'
import { Card, CardContent } from '@/components/ui/card'
import { WorkspaceAction } from '@/components/WorkspaceSlots'
import { useUtilities } from '@/contexts/UtilitiesContext'
import { useProcessing } from '@/contexts/ProcessingContext'
import { formatFileSize, stripFileMetadata } from '@/lib/metadata'
import { downloadBlob } from '@/lib/shared'
import { Info, FileText, Loader2, ShieldOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ResultCard, useToolResult } from '@/components/ResultCard'

export const Route = createFileRoute('/utilities/metadata')({
  component: MetadataExtractionPage,
})

function MetadataExtractionPage() {
  const t = useTranslator()
  const {
    selectedFile,
    fileMetadata,
    exifMetadata,
    isExtractingExif,
    clearFile,
  } = useUtilities()
  const { isProcessing } = useProcessing()
  // Replacement starts its own analysis; keep stripping progress local.
  const beginOperation = useFileOperation(selectedFile?.file, false)
  const [isStrippingMetadata, setIsStrippingMetadata] = useState(false)
  const [stripError, setStripError] = useState<MessageText | null>(null)
  const { result, setResult } = useToolResult(
    selectedFile?.file,
    'utilities.metadata',
  )
  const isImage = selectedFile?.type.startsWith('image/')
  const supportsRemoval =
    selectedFile &&
    ['image/jpeg', 'image/png', 'image/webp', 'image/tiff'].includes(
      selectedFile.type,
    )
  useEffect(() => {
    setStripError(null)
    setIsStrippingMetadata(false)
  }, [selectedFile])

  const handleStripMetadata = async () => {
    if (!selectedFile || !supportsRemoval) return
    const operation = beginOperation()
    setIsStrippingMetadata(true)
    setStripError(null)
    try {
      const blob = await stripFileMetadata(selectedFile.file)
      if (!operation.isCurrent()) return
      const filename = `no-metadata_${selectedFile.name}`
      setResult({
        blob,
        filename,
        sourceSize: selectedFile.size,
        details: [
          message('utilitiesMetadataEmbeddedImageMetadataRemovedColorProfile'),
        ],
      })
      downloadBlob(blob, filename)
    } catch {
      if (!operation.isCurrent()) return
      setStripError(message('utilitiesMetadataMetadataCouldNotBeRemovedNo'))
    } finally {
      if (operation.isCurrent()) setIsStrippingMetadata(false)
      operation.finish()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <FileText className="size-5 text-primary" />
            {t('utilitiesMetadataFileInformation')}
          </h2>
          {selectedFile ? (
            fileMetadata ? (
              <dl className="grid min-w-0 grid-cols-1 gap-4 text-sm">
                {[
                  [t('utilitiesMetadataMIMEType'), fileMetadata.mimeType],
                  [
                    t('utilitiesMetadataDescription'),
                    fileMetadata.description ===
                    english('metadataUnknownFileType')
                      ? t('metadataUnknownFileType')
                      : fileMetadata.description,
                  ],
                  [
                    t('utilitiesMetadataSize'),
                    formatFileSize(fileMetadata.size, t),
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="mt-1 break-words font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {isProcessing
                  ? t('utilitiesMetadataExtractingMetadata')
                  : t('utilitiesMetadataFileInformationIsNotAvailableChoose')}
              </p>
            )
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('utilitiesMetadataSelectAFileToExtractMetadata')}
            </p>
          )}
          {selectedFile && !isImage && (
            <p className="border-t pt-4 text-sm text-muted-foreground">
              {t('utilitiesMetadataThisFileTypeHasNoImage')}
            </p>
          )}
        </CardContent>
      </Card>
      {isImage && (
        <Card>
          <CardContent className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Info className="size-5 text-primary" />
              {t('utilitiesMetadataImageEXIFMetadata')}
            </h2>
            {isExtractingExif ? (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Loader2 className="size-4 animate-spin" />
                {t('utilitiesMetadataExtractingEXIFMetadata')}
              </p>
            ) : Object.keys(exifMetadata).length > 0 ? (
              <dl className="max-h-96 min-w-0 divide-y divide-border overflow-y-auto text-sm">
                {Object.entries(exifMetadata)
                  .filter(([, value]) => value !== null && value !== '')
                  .map(([key, value]) => (
                    <div
                      key={key}
                      className="grid min-w-0 grid-cols-1 gap-1 py-3 sm:grid-cols-2 sm:gap-4"
                    >
                      <dt className="break-words text-muted-foreground">
                        {key}:
                      </dt>
                      <dd className="min-w-0 break-all font-medium">
                        {String(value)}
                      </dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('utilitiesMetadataNoEXIFMetadataFound')}
              </p>
            )}
            <div className="space-y-3 border-t pt-4">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t('utilitiesMetadataCreateACopyWithEmbeddedEXIF')}
              </p>
              {supportsRemoval && (
                <WorkspaceAction
                  onClick={() => void handleStripMetadata()}
                  disabled={isStrippingMetadata || isProcessing}
                  className="h-auto min-h-11 w-full whitespace-normal sm:w-auto"
                >
                  {isStrippingMetadata ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ShieldOff className="size-4" />
                  )}
                  {isStrippingMetadata
                    ? t('utilitiesMetadataRemovingMetadata')
                    : t('utilitiesMetadataDownloadWithoutMetadata')}
                </WorkspaceAction>
              )}
            </div>
            {stripError && (
              <p role="alert" className="text-sm text-destructive">
                {renderMessage(t, stripError)}
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <ResultCard result={result} onReset={clearFile} />
    </div>
  )
}
