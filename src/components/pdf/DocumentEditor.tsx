import { useMemo, useRef, useState } from 'react'
import {
  Bold,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Highlighter,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  Scan,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { message, renderMessage } from '@/i18n/messages'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { PDFAction, usePDFSource } from '@/components/PDFAction'
import { Button, Card, CardContent } from '@/components/ui'
import {
  PDFPageThumbnail,
  usePDFThumbnails,
} from '@/components/PDFPageThumbnail'
import { pdfBaseName, organizePDF } from '@/lib/pdf-edit'
import { editPDF, type PDFMark } from '@/lib/pdf-editor'
import { stampPDF, type Point } from '@/lib/pdf-stamp'
import { original, useDocument, type Item } from './useDocument'
import { FormPanel, useForm, usePreview } from './PagePreview'
import { Sheet, localPoint, type Tool, type Mode } from './Sheet'
import { PageGrid } from './PageGrid'
import { Signatures, WatermarkControls } from './StampControls'
import './editor.css'

const actions = {
  edit: ['pdfsEditSaveAndDownloadPDF', 'edited'],
  sign: ['pdfsSignAddSignatureAndDownload', 'signed'],
  organize: ['pdfsOrganizeSaveOrganizedPDF', 'organized'],
  redact: ['pdfsRedactRedactAndDownload', 'redacted'],
  watermark: ['pdfsWatermarkAddWatermarkAndDownload', 'watermarked'],
} as const
const tools = [
  ['select', MousePointer2, 'studioSelect'],
  ['text', Type, 'pdfsEditText'],
  ['check', Check, 'pdfsEditCheckmark'],
  ['highlight', Highlighter, 'pdfsEditHighlight'],
  ['box', Square, 'pdfsEditRectangleOutline'],
  ['black', Square, 'studioBlackBox'],
  ['marker', PenLine, 'studioMarker'],
] as const

export function DocumentEditor({ mode }: { mode: Mode }) {
  const t = useWorkspaceTranslator()
  const { file, count, clearFiles } = usePDFSource()
  if (!file || !count)
    return (
      <Card>
        <CardContent className="p-5">
          {!file ? (
            <p>{t('pdfsChooseAPDF')}</p>
          ) : count === null ? (
            <p role="alert">{t('pdfsSignChooseAReadableUnlockedPDF')}</p>
          ) : (
            <p role="status">{t('pdfsOrganizeReadingPages')}</p>
          )}
        </CardContent>
      </Card>
    )
  return <Editor file={file} count={count} mode={mode} clear={clearFiles} />
}

function Editor({
  file,
  count,
  mode,
  clear,
}: {
  file: File
  count: number
  mode: Mode
  clear: () => void
}) {
  const t = useWorkspaceTranslator()
  const { edits, change, undo, redo } = useDocument()
  const { items, covers, watermark, values } = edits
  const pages = useMemo(
    () =>
      edits.pages ??
      Array.from({ length: count }, (_, index) => ({ index, rotation: 0 })),
    [edits.pages, count],
  )
  const [current, go] = useWorkspaceState(
    'pdfs.edit.current',
    mode === 'sign' ? count : 1,
  )
  const [side] = useWorkspaceState('pdfs.edit.side', 'right')
  const index = Math.max(
    0,
    pages.findIndex((p) => p.index === current - 1),
  )
  const page = pages[index].index + 1
  const rotation = pages[index].rotation
  const grid = mode === 'organize'
  const [tool, setTool] = useState<Tool>(
    mode === 'redact' ? 'black' : mode === 'watermark' ? 'watermark' : 'select',
  )
  const [thickness, setThickness] = useState(18)
  const [selected, select] = useState<string>()
  const [visible, show] = useState(true)
  const [zoom, setZoom] = useState(100)
  const sheet = useRef<HTMLDivElement>(null)
  const { preview, error } = usePreview(file, page, !grid)
  const model = useForm(file)
  const fields = model.form?.fields
  const watch = usePDFThumbnails(
    !grid && (mode === 'edit' || mode === 'redact') ? file : undefined,
  )
  const active = items.find(
    (item) => item.page === page && item.id === selected,
  )
  const signatures = items.filter((item) => 'png' in item)
  const marks = items.filter(
    (item): item is PDFMark =>
      'type' in item && (item.type !== 'text' || !!item.text.trim()),
  )
  const retained = new Set(pages.map((p) => p.index + 1))
  const removed = pages.length !== count
  const flatten = edits.flatten || !!(removed && fields?.length)
  const hasWater =
    !!watermark.text.trim() && (!watermark.page || retained.has(watermark.page))
  const changed = !!(
    edits.pages !== null ||
    items.length ||
    covers.length ||
    Object.keys(values).length ||
    edits.flatten ||
    hasWater
  )
  const disabled =
    mode === 'edit'
      ? !model.form
      : mode === 'sign'
        ? !signatures.some((s) => retained.has(s.page))
        : mode === 'redact'
          ? !covers.some((c) => retained.has(c.page))
          : mode === 'watermark'
            ? !hasWater
            : !edits.pages
  const [label, suffix] = actions[mode]
  function visit(next: number) {
    select(undefined)
    go(next)
  }
  function add(item: Item) {
    change({ items: [...items, item] })
    select(item.id)
    setTool('select')
  }
  function place(png: string, ratio: number, drop?: Point) {
    const target = sheet.current
    if (!target || !preview) return
    const bounds = target.getBoundingClientRect()
    if (
      drop &&
      (drop.x < bounds.left ||
        drop.x > bounds.right ||
        drop.y < bounds.top ||
        drop.y > bounds.bottom)
    )
      return
    const w = Math.min(
      0.4,
      180 / preview.width,
      (ratio * 0.2 * preview.height) / preview.width,
    )
    const h = (w * preview.width) / preview.height / ratio
    const at = drop ? localPoint(target, rotation, drop) : undefined
    const x = at
      ? Math.min(1 - w, Math.max(0, at.x - w / 2))
      : side === 'left'
        ? 0.08
        : 0.92 - w
    const y = at ? Math.min(1 - h, Math.max(0, at.y - h / 2)) : 0.92 - h
    add({ id: crypto.randomUUID(), png, x, y, width: w, height: h, page })
  }
  function updateItem(patch: Partial<PDFMark>) {
    change(
      {
        items: items.map((item) =>
          item === active ? { ...item, ...patch } : item,
        ),
      },
      'style:' + selected,
    )
  }
  return (
    <PDFAction
      file={file}
      sourceKey={edits}
      name="pdfs.edit.document"
      label={t(label)}
      unsavedEdits={changed}
      onReset={clear}
      disabled={disabled || (!model.form && !model.error)}
      run={async (signal, status) => {
        let blob: Blob = file
        const details = []
        if (marks.length || Object.keys(values).length || flatten) {
          blob = await editPDF(blob, values, marks, flatten, signal)
          if (fields?.length && !covers.length)
            details.push(
              message(
                flatten
                  ? 'pdfsEditFormFieldsFlattened'
                  : 'pdfsEditFormFieldsKeptFillable',
              ),
            )
          if (marks.length)
            details.push(
              message('pdfsEditAdded', { count: marks.length }, marks.length),
            )
        }
        if (signatures.length || hasWater) {
          blob = await stampPDF(blob, signatures, watermark, signal)
          if (signatures.length === 1 && retained.has(signatures[0].page))
            details.push(
              message('studioSigned', {
                page:
                  pages.findIndex((p) => p.index === signatures[0].page - 1) +
                  1,
              }),
            )
          if (hasWater && !watermark.page)
            details.push(message('pdfsWatermarkWatermarkAppliedToAllPages'))
        }
        // Burn masks last. Never pass the original streams into a redacted download.
        if (covers.length) {
          const { redactPDF } = await import('@/lib/pdf-privacy')
          blob = await redactPDF(blob, covers, signal, (index, total) =>
            status(message('pdfsRedactRedactingPageOf', { index, total })),
          )
          details.push(
            message(
              'pdfsRedactCoveredCheckTheDownloadedPDF',
              { count: covers.length },
              covers.length,
            ),
          )
        }
        if (edits.pages) {
          signal.throwIfAborted()
          blob = await organizePDF(blob, pages)
          details.push(
            message('pdfsOrganizeOfPagesKept', {
              count: pages.length,
              second: count,
            }),
          )
        }
        return {
          blob,
          filename: pdfBaseName(file.name) + '-' + suffix + '.pdf',
          details,
        }
      }}
    >
      <div
        className="pdf-editor"
        onKeyDown={(e) => {
          if (
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          )
            return
          if (e.key === 'Escape') select(undefined)
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault()
            select(undefined)
            if (e.shiftKey) redo?.()
            else undo?.()
          }
        }}
      >
        <div className="pdf-tools">
          {mode === 'edit' || mode === 'redact'
            ? tools
                .filter(([key]) =>
                  mode === 'redact'
                    ? ['black', 'marker', 'select'].includes(key)
                    : !['black', 'marker'].includes(key),
                )
                .map(([key, Icon, label]) => (
                  <Button
                    key={key}
                    variant="ghost"
                    title={t(label)}
                    aria-label={t(label)}
                    aria-pressed={tool === key}
                    onClick={() => {
                      select(undefined)
                      setTool(key)
                    }}
                  >
                    <Icon className={key === 'black' ? 'fill-current' : ''} />
                    <span className="tool-label">{t(label)}</span>
                  </Button>
                ))
            : null}
          {tool === 'marker' && (
            <select
              className="select-field"
              aria-label={t('studioWidth')}
              value={thickness}
              onChange={(e) => setThickness(Number(e.target.value))}
            >
              {[8, 12, 18, 26, 40].map((n) => (
                <option value={n} key={n}>
                  {n} pt
                </option>
              ))}
            </select>
          )}
          {mode === 'sign' && (
            <Button
              disabled={!preview}
              variant="ghost"
              onClick={() =>
                add({
                  id: crypto.randomUUID(),
                  page,
                  type: 'text',
                  text: new Date().toLocaleDateString(),
                  fontSize: 14,
                  x: 0.1,
                  y: 0.75,
                  width: 0.3,
                  height: 0.08,
                })
              }
            >
              <Calendar />
              {t('studioDate')}
            </Button>
          )}
          {mode === 'watermark' && (
            <Button
              variant="ghost"
              aria-pressed={visible}
              onClick={() => show(!visible)}
            >
              {visible ? <Eye /> : <EyeOff />}
              {t('pdfsEditPDFPreview')}
            </Button>
          )}
          {grid && (
            <Button
              variant="ghost"
              disabled={!edits.pages}
              onClick={() => change({ pages: null })}
            >
              {t('pdfsOrganizeResetPageChanges')}
            </Button>
          )}
          <div className="ms-auto flex">
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('imagesRedactUndo')}
              title={t('imagesRedactUndo')}
              disabled={!undo}
              onClick={() => {
                select(undefined)
                undo?.()
              }}
            >
              <Undo2 />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('studioRedo')}
              title={t('studioRedo')}
              disabled={!redo}
              onClick={() => {
                select(undefined)
                redo?.()
              }}
            >
              <Redo2 />
            </Button>
          </div>
        </div>
        {active && (
          <div className="pdf-format">
            {'type' in active && active.type === 'text' && (
              <>
                <input
                  type="number"
                  min="6"
                  max="96"
                  className="w-16 rounded-md border px-2 py-2"
                  aria-label={t('pdfsEditTextSizePt')}
                  key={active.id + active.fontSize}
                  defaultValue={active.fontSize}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  onBlur={(e) => {
                    const size = Math.max(
                      6,
                      Math.min(96, e.target.valueAsNumber || active.fontSize),
                    )
                    e.target.value = String(size)
                    if (preview)
                      updateItem({
                        fontSize: size,
                        height: Math.min(
                          1 - active.y,
                          Math.max(
                            active.height,
                            (size * 1.3) / preview.height,
                          ),
                        ),
                      })
                  }}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  aria-pressed={!!active.bold}
                  aria-label={t('studioBold')}
                  onClick={() => updateItem({ bold: !active.bold })}
                >
                  <Bold />
                </Button>
                <input
                  type="color"
                  aria-label={t('imagesRedactColor')}
                  value={active.color ?? '#000000'}
                  onChange={(e) => updateItem({ color: e.target.value })}
                />
              </>
            )}
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('studioDuplicate')}
              onClick={() =>
                add({
                  ...active,
                  x: Math.min(1 - active.width, active.x + 0.025),
                  y: Math.min(1 - active.height, active.y + 0.04),
                  id: crypto.randomUUID(),
                })
              }
            >
              <Copy />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('pdfsEditRemove')}
              onClick={() => {
                change({ items: items.filter((item) => item !== active) })
                select(undefined)
              }}
            >
              <Trash2 />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('studioDone')}
              onClick={() => select(undefined)}
            >
              <Check />
            </Button>
          </div>
        )}
        {(mode === 'redact' || covers.length > 0) && (
          <div className="flex flex-wrap justify-between gap-1 border-b bg-card px-4 py-2 text-xs">
            <span className="max-w-3xl">
              {t('pdfsRedactDrawBlackBoxesOverEverythingYou')}
            </span>
            <span className="font-semibold">
              {t('pdfsRedactAreaCounts', {
                pageCount: covers.filter((c) => c.page === page).length,
                total: covers.length,
              })}
            </span>
          </div>
        )}
        {removed && !!fields?.length && (
          <p className="bg-card px-4 py-2 text-sm">
            {t('pdfsEditFormFieldsFlattened')}
          </p>
        )}
        {grid ? (
          <PageGrid
            file={file}
            pages={pages}
            setEdits={(pages) => change({ pages })}
          />
        ) : (
          <div className="pdf-body">
            <div className="pdf-panel">
              {mode === 'sign' ? (
                <Signatures place={place} ready={!!preview} />
              ) : mode === 'watermark' ? (
                <WatermarkControls
                  mark={watermark}
                  pages={pages}
                  go={visit}
                  update={(watermark, group) => {
                    show(true)
                    change({ watermark }, group)
                  }}
                />
              ) : (
                <>
                  {mode === 'edit' && (
                    <FormPanel
                      edits={edits}
                      change={change}
                      data={model}
                      locked={removed || !!covers.length}
                    />
                  )}
                  <div className="page-strip">
                    {pages.map(({ index, rotation }, i) => (
                      <button
                        type="button"
                        key={index}
                        aria-label={t('pdfsEditPage') + ' ' + (i + 1)}
                        aria-current={page === index + 1 ? 'page' : undefined}
                        onClick={() => visit(index + 1)}
                      >
                        <PDFPageThumbnail
                          index={index}
                          watch={watch}
                          rotation={rotation}
                          className="aspect-[4/5] size-auto w-full rounded-sm bg-muted p-1 sm:size-auto sm:w-full"
                        />
                        {i + 1}
                      </button>
                    ))}
                  </div>
                  {mode === 'edit' && (
                    <Button
                      variant="ghost"
                      disabled={!changed}
                      onClick={() => {
                        select(undefined)
                        change(original)
                      }}
                    >
                      {t('pdfsEditResetEdits')}
                    </Button>
                  )}
                </>
              )}
            </div>
            <div className="pdf-view">
              <div className="pdf-scroll" key={page}>
                {preview ? (
                  <Sheet
                    sheet={sheet}
                    preview={preview}
                    number={index + 1}
                    rotation={rotation}
                    zoom={zoom}
                    mode={mode}
                    tool={tool}
                    thickness={thickness}
                    fields={fields ?? []}
                    change={change}
                    edits={edits}
                    selected={selected}
                    select={select}
                    add={add}
                    visible={visible}
                  />
                ) : error ? (
                  <p role="alert">{renderMessage(t, error)}</p>
                ) : (
                  <p role="status">{t('pdfsEditUpdatingPreview')}</p>
                )}
              </div>
              <div className="page-controls">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('pdfsRedactPreviousPage')}
                  disabled={index === 0}
                  onClick={() => visit(pages[index - 1].index + 1)}
                >
                  <ChevronLeft className="rtl:rotate-180" />
                </Button>
                <input
                  aria-label={t('pdfsEditPage')}
                  type="number"
                  min={1}
                  max={pages.length}
                  className="h-10 w-14 rounded-md bg-card text-center"
                  value={index + 1}
                  onChange={(e) => {
                    const next = pages[e.target.valueAsNumber - 1]
                    if (next) visit(next.index + 1)
                  }}
                />
                <span>/ {pages.length}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('pdfsRedactNextPage')}
                  disabled={index === pages.length - 1}
                  onClick={() => visit(pages[index + 1].index + 1)}
                >
                  <ChevronRight className="rtl:rotate-180" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={zoom <= 50}
                  aria-label={t('studioZoomOut')}
                  onClick={() => setZoom(zoom - 25)}
                >
                  <Minus />
                </Button>
                <span>{zoom}%</span>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={zoom >= 300}
                  aria-label={t('studioZoomIn')}
                  onClick={() => setZoom(zoom + 25)}
                >
                  <Plus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('studioFit')}
                  onClick={() => setZoom(100)}
                >
                  <Scan />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PDFAction>
  )
}
