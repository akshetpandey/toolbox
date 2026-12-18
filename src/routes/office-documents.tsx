import type { MessageText } from '@/i18n/messages'
import { message, renderMessage } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute, Outlet } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useEffect, useState } from 'react'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import { ToolLayout } from '@/components/ToolLayout'
import { FileUpload } from '@/components/FileUpload'
import {
  OfficeToolsContext,
  type ConversionStatus,
  type OfficeToolsContextType,
} from '@/contexts/OfficeToolsContext'

import { Upload, FileText, Building } from 'lucide-react'
import {
  createOfficeFile,
  getOfficePdfInputFormat,
  officePdfInputFormats,
  type OfficeFile,
} from '@/lib/pandoc'

export const Route = createFileRoute('/office-documents')({
  component: OfficeDocumentsLayout,
})

function OfficeDocumentsLayout() {
  const t = useTranslator()
  const [selectionError, setSelectionError] = useState<MessageText>('')
  const [selectedFile, updateSelectedFile] =
    useWorkspaceState<OfficeFile | null>('office.file', null)
  const selectedFileRef = useRef<OfficeFile | null>(selectedFile)
  const fileUploadRef = useRef<HTMLDivElement>(null)
  const [conversionStatus, setConversionStatus] =
    useWorkspaceState<ConversionStatus>('office.status', null)

  const setSelectedFile = useCallback(
    (file: OfficeFile | null) => {
      selectedFileRef.current = file
      setSelectionError('')
      updateSelectedFile(file)
      setConversionStatus(null)
      invalidateWorkspaceState(['result.office.', 'office.manual'])
    },
    [updateSelectedFile, setConversionStatus],
  )

  const chooseAnotherFile = useCallback(() => {
    fileUploadRef.current
      ?.querySelector<HTMLInputElement>('input[type=file]')
      ?.click()
  }, [])

  const isCurrentFile = useCallback(
    (file: OfficeFile) => selectedFileRef.current === file,
    [],
  )

  useEffect(() => {
    selectedFileRef.current = selectedFile
    return () => {
      selectedFileRef.current = null
    }
  }, [selectedFile])

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null)
  }, [setSelectedFile])

  const handleFileSelect = useCallback(
    (files: FileList) => {
      console.log('📄 OfficeTools: File selection started', {
        fileCount: files.length,
      })

      // Only process the first file
      const file = files[0]
      if (!file) return

      if (getOfficePdfInputFormat(file.name)) {
        console.log('📄 OfficeTools: Processing office file', {
          name: file.name,
          size: file.size,
          type: file.type,
        })

        const officeFile = createOfficeFile(file)
        setSelectedFile(officeFile)
      } else {
        setSelectionError(message('officeDocumentsChooseADOCXPPTXOrXLSX'))
      }
    },
    [setSelectedFile],
  )

  // Context value
  const contextValue: OfficeToolsContextType = useMemo(
    () => ({
      selectedFile,
      setSelectedFile,
      isCurrentFile,
      conversionStatus,
      setConversionStatus,
      clearSelectedFile,
      chooseAnotherFile,
    }),
    [
      selectedFile,
      conversionStatus,
      clearSelectedFile,
      setSelectedFile,
      isCurrentFile,
      chooseAnotherFile,
    ],
  )

  const officeFileUpload = (
    <div ref={fileUploadRef}>
      <FileUpload
        selectedFiles={
          selectedFile
            ? [
                {
                  name: selectedFile.name,
                  size: selectedFile.size,
                  type: selectedFile.type,
                },
              ]
            : []
        }
        onFileSelect={(files) => void handleFileSelect(files)}
        onClearFiles={clearSelectedFile}
        acceptedTypes={officePdfInputFormats
          .map((format) => `.${format}`)
          .join(',')}
        title={t('officeDocumentsDropAnOfficeFileHere')}
        description={t('officeDocumentsChooseAWordPowerPointOrExcel')}
        supportedFormats={['DOCX', 'PPTX', 'XLSX']}
        emptyStateIcon={Upload}
        selectedFileIcon={FileText}
      />
      {selectionError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {renderMessage(t, selectionError)}
        </p>
      )}
    </div>
  )

  return (
    <OfficeToolsContext.Provider value={contextValue}>
      <ToolLayout
        title={t('officeDocumentsConvertDocumentToPDF')}
        icon={Building}
        iconColor="text-primary"
        iconBgColor="bg-primary/10"
        fileUploadComponent={officeFileUpload}
      >
        <Outlet />
      </ToolLayout>
    </OfficeToolsContext.Provider>
  )
}
