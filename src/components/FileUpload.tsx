import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useHydrated } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Upload, FileImage, RefreshCw, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { formatFileSize } from '@/lib/shared'
import { cn } from '@/lib/utils'
import { handledDrops, pageDropTargets } from '@/lib/pageDrop'
import { hasUnsavedEdits } from '@/hooks/useUnsavedEdits'

interface FileItem {
  name: string
  size?: number
  [key: string]: string | number | boolean | undefined | object
}
interface FileUploadProps {
  selectedFiles: FileItem[]
  onFileSelect: (files: FileList) => void
  onClearFiles: () => void
  acceptedTypes: string
  title: string
  description: string
  supportedFormats: string[]
  emptyStateIcon?: LucideIcon
  selectedFileIcon?: LucideIcon
  children?: React.ReactNode
  multiple?: boolean
  selectedActionLabel?: string
  disabled?: boolean
  /** Accept files dropped anywhere on the page, not only on this card. */
  dropAnywhere?: boolean
  /**
   * Workspace prefix that replacing or clearing the file invalidates. When an
   * editor under it has undownloaded edits, those actions ask first.
   */
  unsavedEditsKey?: string
}

const hasFiles = (event: DragEvent) =>
  Boolean(event.dataTransfer?.types.includes('Files'))

export function FileUpload({
  selectedFiles,
  onFileSelect,
  onClearFiles,
  acceptedTypes,
  title,
  description,
  supportedFormats,
  emptyStateIcon: EmptyIcon = Upload,
  selectedFileIcon: SelectedIcon = FileImage,
  children,
  multiple = false,
  selectedActionLabel,
  disabled: disabledByTool = false,
  dropAnywhere = true,
  unsavedEditsKey,
}: FileUploadProps) {
  const t = useTranslator()
  const hydrated = useHydrated()
  const disabled = !hydrated || disabledByTool
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [pageDragging, setPageDragging] = useState(false)
  const selected = selectedFiles.length > 0
  // Replacing or clearing a file in an editor would throw away its edits.
  // Ask only once a replacement is in hand, so cancelling the picker never
  // prompts and the prompt cannot outlast the click that opens the picker.
  const confirmDiscard = () =>
    !unsavedEditsKey ||
    !selected ||
    !hasUnsavedEdits(unsavedEditsKey) ||
    window.confirm(t('fileUploadDiscardEdits'))
  const choose = () => {
    if (!disabled) input.current?.click()
  }
  const select = (files: FileList) => {
    if (confirmDiscard()) onFileSelect(files)
  }
  const latest = useRef({ select, disabled })
  latest.current = { select, disabled }

  useEffect(() => {
    if (!dropAnywhere || !hydrated) return
    const id = Symbol('file-upload')
    pageDropTargets.push(id)
    const active = () => pageDropTargets.at(-1) === id
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!hasFiles(event) || !active() || latest.current.disabled) return
      depth++
      setPageDragging(true)
    }
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setPageDragging(false)
    }
    const drop = (event: DragEvent) => {
      depth = 0
      setPageDragging(false)
      if (!hasFiles(event) || !active() || handledDrops.has(event)) return
      event.preventDefault()
      const files = event.dataTransfer?.files
      if (files?.length && !latest.current.disabled)
        latest.current.select(files)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      pageDropTargets.splice(pageDropTargets.indexOf(id), 1)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [dropAnywhere, hydrated])

  return (
    <section
      aria-label={
        selected ? t('fileUploadSelectedFiles') : t('fileUploadChooseFiles')
      }
      data-dragging={dragging || undefined}
      className={cn(
        'file-upload @container relative min-w-0 rounded-xl border bg-card shadow-card transition-[border-color,box-shadow]',
        dragging ? 'border-primary ring-4 ring-primary/15' : 'border-border',
      )}
      onDragOver={(event) => {
        event.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        handledDrops.add(event.nativeEvent)
        setDragging(false)
        if (!disabled && event.dataTransfer.files.length)
          select(event.dataTransfer.files)
      }}
    >
      {selected ? (
        <div className="file-summary min-w-0 p-3 sm:p-4 @2xl:flex @2xl:items-center @2xl:gap-4">
          <div className="min-w-0 @2xl:flex-1">
            {selectedFiles.length > 1 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <SelectedIcon
                    aria-hidden="true"
                    className="size-4 text-muted-foreground"
                  />
                  {t('fileUploadSelectedFilesText', {
                    count: selectedFiles.length,
                  })}
                </p>
              </div>
            )}
            {children ?? (
              <ul className="space-y-2">
                {selectedFiles.map((file, index) => (
                  <li
                    key={`${file.name}-${index}`}
                    className="flex min-w-0 items-center gap-3"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <SelectedIcon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium break-all">
                        {file.name}
                      </span>
                      {file.size !== undefined && (
                        <span className="block text-sm text-muted-foreground">
                          {formatFileSize(file.size, t)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3 @2xl:mt-0 @2xl:shrink-0 @2xl:border-t-0 @2xl:pt-0">
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={choose}
              className="flex-1 @2xl:flex-none"
            >
              {multiple ? (
                <Upload aria-hidden="true" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              {selectedActionLabel ?? t('fileUploadChangeFile')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                if (confirmDiscard()) onClearFiles()
              }}
              className="text-muted-foreground hover:text-destructive"
            >
              <X aria-hidden="true" />
              {t('fileUploadClear')}
            </Button>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            'm-1.5 flex flex-col items-center rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors sm:px-6 sm:py-8',
            dragging
              ? 'border-primary bg-accent/50'
              : 'border-border bg-muted/30',
            !disabled &&
              'cursor-pointer hover:border-primary/50 hover:bg-accent/30',
          )}
          onClick={(event) => {
            // The button handles its own clicks; the rest of the zone is a
            // larger pointer target for the same action.
            if (!(event.target as HTMLElement).closest('button')) choose()
          }}
        >
          <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-card text-primary shadow-card ring-1 ring-border">
            <EmptyIcon aria-hidden="true" className="size-6" />
          </div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            {description}
          </p>
          <Button
            type="button"
            disabled={disabled}
            onClick={choose}
            className="mt-5 min-w-40"
          >
            <Upload aria-hidden="true" />
            {t(multiple ? 'fileUploadChooseFiles' : 'fileUploadChooseFile')}
          </Button>
          {hydrated && (
            <p className="mt-2 hidden text-xs text-muted-foreground [@media(hover:hover)]:block">
              {t(
                multiple
                  ? 'fileUploadOrDropFilesHere'
                  : 'fileUploadOrDropFileHere',
              )}
            </p>
          )}
          <ul
            aria-label={t('fileUploadSupportedFormats')}
            className="mt-4 flex max-w-sm flex-wrap justify-center gap-1"
          >
            {supportedFormats.map((format) => (
              <li
                key={format}
                className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[0.6875rem] font-medium tracking-wide text-muted-foreground"
              >
                {format}
              </li>
            ))}
          </ul>
        </div>
      )}
      {pageDragging &&
        !dragging &&
        // Portal out of the sticky file column, whose stacking context would
        // otherwise let later controls paint above the overlay.
        createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/80 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-card px-8 py-6 text-center shadow-raised">
              <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                <Upload className="size-6" />
              </span>
              <p className="text-base font-semibold">
                {t(
                  multiple
                    ? 'fileUploadDropFilesToAdd'
                    : 'fileUploadDropFileToOpen',
                )}
              </p>
            </div>
          </div>,
          document.body,
        )}
      <input
        ref={input}
        type="file"
        accept={acceptedTypes}
        multiple={multiple}
        disabled={disabled}
        aria-label={
          multiple ? t('fileUploadUploadFiles') : t('fileUploadUploadFile')
        }
        className="hidden"
        onChange={(event) => {
          if (event.target.files?.length && !disabled)
            select(event.target.files)
          event.target.value = ''
        }}
      />
    </section>
  )
}
