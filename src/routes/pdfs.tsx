import type { MessageText } from '@/i18n/messages'
import { message, renderMessage } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import {
  createFileRoute,
  Outlet,
  useChildMatches,
} from '@tanstack/react-router'
import { useState, useCallback, useEffect, useRef } from 'react'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import { ToolLayout } from '@/components/ToolLayout'
import { FileUpload } from '@/components/FileUpload'
import { useDocument } from '@/components/pdf/useDocument'
import { editors, PDFNavigation } from '@/components/PDFNavigation'
import { useProcessing } from '@/contexts/ProcessingContext'
import {
  PDFToolsContext,
  type PDFToolsContextType,
} from '@/contexts/PDFToolsContext'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent, UniqueIdentifier } from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  FileText,
  File,
  GripVertical,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react'
import { type PDFFile, isPDFFile, createPDFFile } from '@/lib/pdf'
import { formatFileSize } from '@/lib/shared'
import { Button } from '@/components/ui/button'

interface SortableFileItemProps {
  file: PDFFile
  index: number
  count: number
  pageCount?: number | null
  disabled: boolean
  onRemove: () => void
  onMove: (direction: -1 | 1) => void
}

function SortableFileItem({
  file,
  index,
  count,
  pageCount,
  disabled,
  onRemove,
  onMove,
}: SortableFileItemProps) {
  const t = useTranslator()
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: file.id, disabled })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`min-w-0 rounded-lg border bg-card p-1 shadow-card ${isDragging ? 'relative z-10 opacity-80 shadow-raised ring-2 ring-primary/50' : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex min-w-0 items-start">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t('pdfsDragToReorder', { filename: file.name })}
          disabled={disabled}
          className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing disabled:opacity-40"
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
        <div className="min-w-0 flex-1 pt-2.5">
          <p className="flex min-w-0 items-start gap-2 text-sm font-medium">
            <span className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
              {index + 1}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {file.name}
            </span>
          </p>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <p className="min-w-0 ps-7 text-xs text-muted-foreground">
              {formatFileSize(file.size, t)} ·{' '}
              {pageCount === undefined
                ? t('pdfsReadingPages')
                : pageCount === null
                  ? t('pdfsCouldNotReadPDF')
                  : t('pdfsMergePageCount', undefined, pageCount)}
            </p>
            <div className="flex shrink-0">
              <Button
                variant="ghost"
                size="icon"
                className="size-11 text-muted-foreground"
                aria-label={t('pdfsMoveUp', { filename: file.name })}
                disabled={disabled || index === 0}
                onClick={() => onMove(-1)}
              >
                <ArrowUp aria-hidden="true" className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 text-muted-foreground"
                aria-label={t('pdfsMoveDown', { filename: file.name })}
                disabled={disabled || index === count - 1}
                onClick={() => onMove(1)}
              >
                <ArrowDown aria-hidden="true" className="size-4" />
              </Button>
            </div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 text-muted-foreground hover:text-destructive"
          aria-label={t('pdfsRemove', { filename: file.name })}
          disabled={disabled}
          onClick={onRemove}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>
    </li>
  )
}

export const Route = createFileRoute('/pdfs')({
  component: PDFToolsLayout,
})

function OriginalNotice() {
  const t = useTranslator()
  const { edits } = useDocument()
  if (
    !edits.pages &&
    !edits.items.length &&
    !edits.covers.length &&
    !edits.watermark.text.trim() &&
    !Object.keys(edits.values).length &&
    !edits.flatten
  )
    return null
  return (
    <p
      role="status"
      className="mb-3 rounded-md border border-warning bg-card p-3 text-sm"
    >
      {t('studioOriginalPDF')}
    </p>
  )
}

function PDFToolsLayout() {
  const t = useTranslator()
  const { isProcessing } = useProcessing()
  // Outlet can still render the previous child while the location advances.
  // Choose its provider/layout from the same active matches as Outlet.
  const path = useChildMatches({ select: (matches) => matches[0]?.routeId })
  const merging = path === '/pdfs/merge'
  const [mergeFiles, setMergeFiles] = useWorkspaceState<PDFFile[]>(
    'pdfs.files',
    [],
  )
  const [singleFile, setSingleFile] = useWorkspaceState<PDFFile[]>(
    'pdfs.single-file',
    [],
  )
  const selectedFiles = merging ? mergeFiles : singleFile
  const setSelectedFiles = merging ? setMergeFiles : setSingleFile
  const [activeId, setActiveId] = useState<string | null>(null)
  const lastAnnouncedPosition = useRef<UniqueIdentifier | null>(null)
  const [pageCounts, setPageCounts] = useState<Record<string, number | null>>(
    {},
  )
  const [selectionError, setSelectionError] = useState<MessageText>('')
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  useEffect(() => {
    let current = true
    const missing = selectedFiles.filter(
      (file) => pageCounts[file.id] === undefined,
    )
    if (missing.length > 0) {
      void (async () => {
        const counts = await Promise.all(
          missing.map(async (file): Promise<[string, number | null]> => {
            try {
              const { PDFDocument } = await import('pdf-lib')
              const pdf = await PDFDocument.load(await file.file.arrayBuffer())
              return [file.id, pdf.getPageCount()]
            } catch (error) {
              console.warn('PDF page count could not be read:', error)
              return [file.id, null]
            }
          }),
        )
        if (current)
          setPageCounts((previous) => ({
            ...previous,
            ...Object.fromEntries(counts),
          }))
      })()
    }
    return () => {
      current = false
    }
  }, [selectedFiles, pageCounts])

  const handleFileSelect = useCallback(
    (files: FileList) => {
      if (isProcessing || files.length === 0) return
      setSelectionError('')
      const pdfFiles = Array.from(files)
        .filter(isPDFFile)
        .map((file) => ({ ...createPDFFile(file), id: crypto.randomUUID() }))
      if (pdfFiles.length) {
        if (merging) {
          setSelectedFiles((previous) => [...previous, ...pdfFiles])
          invalidateWorkspaceState(['result.pdfs.merge'])
        } else {
          invalidateWorkspaceState(['pdfs.edit.', 'result.pdfs.edit.'])
          setSelectedFiles(pdfFiles.slice(0, 1))
          setPageCounts({})
        }
      }
      if (pdfFiles.length !== files.length)
        setSelectionError(message('pdfsOnlyPDFFilesWereAddedChoose'))
    },
    [isProcessing, merging, setSelectedFiles],
  )

  const removeFile = useCallback(
    (id: string) => {
      setSelectedFiles((files) => files.filter((file) => file.id !== id))
      invalidateWorkspaceState(['result.pdfs.merge'])
    },
    [setSelectedFiles],
  )
  const clearFiles = useCallback(() => {
    setSelectedFiles([])
    invalidateWorkspaceState(
      merging ? ['result.pdfs.merge'] : ['pdfs.edit.', 'result.pdfs.edit.'],
    )
    setPageCounts({})
    setSelectionError('')
  }, [merging, setSelectedFiles])
  const reorderFiles = useCallback(
    (fromId: string, toId: string) => {
      setSelectedFiles((items) => {
        const from = items.findIndex((file) => file.id === fromId)
        const to = items.findIndex((file) => file.id === toId)
        return from < 0 || to < 0 ? items : arrayMove(items, from, to)
      })
      invalidateWorkspaceState(['result.pdfs.merge'])
    },
    [setSelectedFiles],
  )
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id)
      reorderFiles(String(active.id), String(over.id))
    setActiveId(null)
  }
  const activeFile = selectedFiles.find((file) => file.id === activeId)
  const contextValue: PDFToolsContextType = {
    selectedFiles,
    isProcessing,
    handleFileSelect,
    removeFile,
    clearFiles,
    reorderFiles,
    pageCounts,
  }
  if (path === '/pdfs/from-images') return <Outlet />
  const singleUpload = (
    <FileUpload
      selectedFiles={selectedFiles.map(({ name, size }) => ({ name, size }))}
      onFileSelect={handleFileSelect}
      onClearFiles={clearFiles}
      acceptedTypes=".pdf,application/pdf"
      title={t('pdfsChooseAPDF')}
      description={t('pdfsSelectThePDFYouWantTo')}
      supportedFormats={['PDF']}
      selectedFileIcon={File}
      disabled={isProcessing}
      unsavedEditsKey="pdfs.edit."
    />
  )
  const draggedFile = (id: UniqueIdentifier) =>
    selectedFiles.find((file) => file.id === id)?.name ?? 'PDF'
  const filePosition = (id: UniqueIdentifier) =>
    selectedFiles.findIndex((file) => file.id === id) + 1

  const pdfFileUpload = (
    <DndContext
      sensors={sensors}
      accessibility={{
        screenReaderInstructions: { draggable: t('pdfsDragInstructions') },
        announcements: {
          onDragStart: ({ active }) => {
            lastAnnouncedPosition.current = active.id
            return t('pdfsDragPickedUp', { filename: draggedFile(active.id) })
          },
          onDragOver: ({ active, over }) => {
            if (!over || over.id === lastAnnouncedPosition.current) return
            lastAnnouncedPosition.current = over.id
            return t('pdfsDragMoved', {
              filename: draggedFile(active.id),
              position: filePosition(over.id),
            })
          },
          onDragEnd: ({ active, over }) =>
            over
              ? t('pdfsDragDropped', {
                  filename: draggedFile(active.id),
                  position: filePosition(over.id),
                })
              : t('pdfsDragCancelled', { filename: draggedFile(active.id) }),
          onDragCancel: ({ active }) =>
            t('pdfsDragCancelled', { filename: draggedFile(active.id) }),
        },
      }}
      onDragStart={({ active }) => setActiveId(String(active.id))}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <FileUpload
        selectedFiles={selectedFiles.map((file) => ({
          name: file.name,
          size: file.size,
          id: file.id,
        }))}
        onFileSelect={handleFileSelect}
        onClearFiles={clearFiles}
        acceptedTypes=".pdf,application/pdf"
        title={t('pdfsChoosePDFFiles')}
        description={t('pdfsAddTwoOrMorePDFsThen')}
        supportedFormats={['PDF']}
        selectedFileIcon={File}
        multiple
        selectedActionLabel={t('pdfsAddFiles')}
        disabled={isProcessing}
      >
        {selectedFiles.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t('pdfsDragToReorderOrUseThe')}
            </p>
            <ol aria-label={t('pdfsPDFMergeOrder')} className="space-y-2">
              <SortableContext
                items={selectedFiles}
                strategy={verticalListSortingStrategy}
              >
                {selectedFiles.map((file, index) => (
                  <SortableFileItem
                    key={file.id}
                    file={file}
                    index={index}
                    count={selectedFiles.length}
                    pageCount={pageCounts[file.id]}
                    disabled={isProcessing}
                    onRemove={() => removeFile(file.id)}
                    onMove={(direction) => {
                      const target = selectedFiles[index + direction]
                      if (target) reorderFiles(file.id, target.id)
                    }}
                  />
                ))}
              </SortableContext>
            </ol>
          </div>
        )}
      </FileUpload>
      <DragOverlay>
        {activeFile && (
          <div
            aria-hidden="true"
            className="rounded-lg border bg-card p-3 text-sm font-medium shadow-md [overflow-wrap:anywhere]"
          >
            {activeFile.name}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
  return (
    <PDFToolsContext.Provider value={contextValue}>
      <ToolLayout
        title={t('toolsPDFsCategory')}
        icon={FileText}
        iconColor="text-primary"
        iconBgColor="bg-primary/10"
        fileUploadComponent={merging ? pdfFileUpload : singleUpload}
        navigationComponent={<PDFNavigation />}
      >
        {selectionError && (
          <p role="alert" className="text-sm text-destructive">
            {renderMessage(t, selectionError)}
          </p>
        )}
        {!merging && singleFile.length > 0 && !editors.includes(path ?? '') && (
          <OriginalNotice />
        )}
        <Outlet />
      </ToolLayout>
    </PDFToolsContext.Provider>
  )
}
