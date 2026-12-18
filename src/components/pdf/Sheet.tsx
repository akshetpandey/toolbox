import {
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react'
import type { PDFMark, PDFFormField } from '@/lib/pdf-editor'
import { watermarkImage, watermarkBox, type Point } from '@/lib/pdf-stamp'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { FormLayer, position, type PreviewPage } from './PagePreview'
import type { Edits, Item, Change, Cover } from './useDocument'

export type Tool = PDFMark['type'] | 'select' | 'black' | 'marker' | 'watermark'
export type Mode = 'edit' | 'redact' | 'sign' | 'watermark' | 'organize'
const clamp = (n: number, max = 1) => Math.max(0, Math.min(n, max))
export function localPoint(sheet: HTMLElement, rotation: number, point: Point) {
  const rect = sheet.getBoundingClientRect()
  const x = clamp((point.x - rect.left) / rect.width)
  const y = clamp((point.y - rect.top) / rect.height)
  if (rotation === 90) return { x: y, y: 1 - x }
  if (rotation === 180) return { x: 1 - x, y: 1 - y }
  if (rotation === 270) return { x: 1 - y, y: x }
  return { x, y }
}
function area(a: Point, b: Point) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
}
function covers(areas: Cover[], preview: PreviewPage) {
  const { width, height } = preview
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 size-full overflow-hidden"
      viewBox={'0 0 ' + width + ' ' + height}
      preserveAspectRatio="none"
    >
      {areas.map((entry, i) =>
        'points' in entry ? (
          <g key={i}>
            <circle
              cx={entry.points[0].x * width}
              cy={entry.points[0].y * height}
              r={(entry.thickness * width) / 2}
            />
            <polyline
              points={entry.points
                .map(({ x, y }) => x * width + ',' + y * height)
                .join(' ')}
              fill="none"
              stroke="black"
              strokeWidth={entry.thickness * width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <rect
            key={i}
            x={entry.x * width}
            y={entry.y * height}
            width={entry.width * width}
            height={entry.height * height}
          />
        ),
      )}
    </svg>
  )
}
interface Drag {
  id: number
  start: Point
  item?: Item
  resize: boolean
  water: boolean
  points: Point[]
}
interface Props {
  sheet: RefObject<HTMLDivElement | null>
  preview: PreviewPage
  number: number
  rotation: number
  zoom: number
  tool: Tool
  mode: Mode
  thickness: number
  fields: PDFFormField[]
  edits: Edits
  change: Change
  selected: string | undefined
  select: (id?: string) => void
  add: (item: Item) => void
  visible: boolean
}
export function Sheet({
  sheet,
  preview,
  number,
  rotation,
  zoom,
  tool,
  mode,
  thickness,
  fields,
  edits,
  change,
  selected,
  select,
  add,
  visible,
}: Props) {
  const t = useWorkspaceTranslator()
  const { width, height, page } = preview
  const sideways = rotation % 180 !== 0
  const ratio = width / height
  const aspect = sideways ? 1 / ratio : ratio
  const gesture = useRef<Drag | undefined>(undefined)
  const [draft, setDraft] = useState<Cover>()
  const [moving, setMoving] = useState<Item>()
  const [offset, setOffset] = useState<Point>()
  const { items, watermark } = edits
  const water = useMemo(
    () => watermarkImage(watermark),
    [watermark.text, watermark.color],
  )
  const center = offset ?? watermark
  const waterBox =
    water && watermarkBox({ ...watermark, ...center }, water, width, height)
  const point = (e: PointerEvent<HTMLDivElement>) =>
    localPoint(e.currentTarget, rotation, { x: e.clientX, y: e.clientY })
  const drawing = ['highlight', 'box', 'black', 'marker'].includes(tool)
  const interactive = mode === 'edit' || mode === 'sign'
  function down(e: PointerEvent<HTMLDivElement>) {
    if (
      !e.isPrimary ||
      e.button !== 0 ||
      !(e.target instanceof Element) ||
      e.target.closest('input,select,textarea')
    )
      return
    const item = interactive
      ? items.find(
          (m) =>
            m.id ===
            (e.target as Element).closest<HTMLElement>('[data-item]')?.dataset
              .item,
        )
      : undefined
    const water = tool === 'watermark' && !!e.target.closest('[data-watermark]')
    select(item?.id)
    if (!item && !water && ['select', 'watermark'].includes(tool)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const start = point(e)
    gesture.current = {
      id: e.pointerId,
      start,
      item,
      resize: !!e.target.closest('[data-resize]'),
      water,
      points: [start],
    }
  }
  function move(e: PointerEvent<HTMLDivElement>, end: boolean) {
    const drag = gesture.current
    if (!drag || drag.id !== e.pointerId) return
    const { start, item, resize, points } = drag
    const at = point(e),
      dx = at.x - start.x,
      dy = at.y - start.y
    const box = area(at, start)
    if (item) {
      const w = Math.min(1 - item.x, Math.max(0.02, item.width + dx))
      const h = Math.min(1 - item.y, Math.max(0.015, item.height + dy))
      const scale = Math.min(w / item.width, (1 - item.y) / item.height)
      const next = resize
        ? 'png' in item
          ? { ...item, width: item.width * scale, height: item.height * scale }
          : { ...item, width: w, height: h }
        : {
            ...item,
            x: clamp(item.x + dx, 1 - item.width),
            y: clamp(item.y + dy, 1 - item.height),
          }
      if (end) {
        if (dx || dy)
          change({ items: items.map((m) => (m === item ? next : m)) })
      } else setMoving(next)
    } else if (drag.water && waterBox) {
      const next = { x: clamp(watermark.x + dx), y: clamp(watermark.y + dy) }
      if (end) change({ watermark: { ...watermark, ...next } })
      else setOffset(next)
    } else if (tool === 'marker' || tool === 'black') {
      if (tool === 'marker') points.push(at)
      const cover =
        tool === 'marker'
          ? { page, points, thickness: Math.min(thickness / width, 1) }
          : { page, ...box }
      if (!end) setDraft(cover)
      else if (tool === 'marker' || (box.width > 0 && box.height > 0))
        change({ covers: [...edits.covers, cover] })
    } else if (tool !== 'select' && tool !== 'watermark') {
      if (!end && drawing) setDraft({ page, ...box })
      if (end) {
        const dragged = box.width > 0.008 && box.height > 0.005
        const w = tool === 'check' ? 0.044 : tool === 'text' ? 0.32 : 0.25
        const h = Math.min(
          1,
          tool === 'check'
            ? w * ratio
            : tool === 'text'
              ? 24 / height
              : tool === 'highlight'
                ? 0.036
                : 0.1,
        )
        const rect = dragged
          ? box
          : {
              x: clamp(start.x - (tool === 'check' ? w / 2 : 0), 1 - w),
              y: clamp(start.y - h / 2, 1 - h),
              width: w,
              height: h,
            }
        add({
          ...rect,
          page,
          id: crypto.randomUUID(),
          type: tool,
          text: '',
          fontSize: 16,
        })
      }
    }
    if (end) cancel()
  }
  function cancel() {
    gesture.current = undefined
    setDraft(undefined)
    setMoving(undefined)
    setOffset(undefined)
  }
  const areas = edits.covers.filter((c) => c.page === page)
  if (draft && mode === 'redact') areas.push(draft)
  return (
    <div
      className="pdf-frame"
      style={{
        width:
          'min(' +
          zoom +
          '%, ' +
          aspect * zoom * 0.62 +
          'dvh, ' +
          zoom * 9 +
          'px)',
        aspectRatio: aspect,
      }}
    >
      <div
        ref={sheet}
        dir="ltr"
        className="pdf-sheet"
        data-tool={tool}
        role="group"
        aria-label={t('pdfsEditPDFPreview')}
        style={{
          width: sideways ? ratio * 100 + '%' : '100%',
          height: sideways ? 100 / ratio + '%' : '100%',
          transform: 'translate(-50%, -50%) rotate(' + rotation + 'deg)',
          touchAction: drawing ? 'none' : 'pan-x pan-y',
        }}
        onPointerDown={down}
        onPointerMove={(e) => move(e, false)}
        onPointerUp={(e) => move(e, true)}
        onPointerCancel={cancel}
      >
        <img
          src={preview.url}
          draggable={false}
          className="pointer-events-none block size-full"
          alt={t('pdfsEditPreviewOfPDFPage', { page: number })}
        />
        <div
          className={
            tool === 'select' && mode === 'edit' ? '' : 'pointer-events-none'
          }
        >
          <FormLayer
            fields={fields}
            preview={preview}
            edits={edits}
            change={change}
            editable={tool === 'select' && mode === 'edit'}
          />
        </div>
        {items
          .filter((item) => item.page === page)
          .map((stored) => {
            const item = stored.id === moving?.id ? moving : stored
            const active = item.id === selected && interactive
            const sign = 'png' in item
            const label = sign
              ? t('pdfsSignSignatureName')
              : item.type === 'text'
                ? item.text || t('pdfsEditText')
                : item.type === 'check'
                  ? t('pdfsEditCheckmark')
                  : item.type === 'highlight'
                    ? t('pdfsEditHighlight')
                    : t('pdfsEditRectangleOutline')
            return (
              <div
                key={item.id}
                data-item={item.id}
                data-active={active || undefined}
                role={interactive ? 'button' : undefined}
                tabIndex={interactive ? 0 : undefined}
                aria-label={interactive ? label : undefined}
                className={
                  'pdf-piece ' +
                  (interactive
                    ? 'cursor-move touch-none'
                    : 'pointer-events-none')
                }
                style={position(item)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (['Enter', ' '].includes(e.key)) {
                    e.preventDefault()
                    select(item.id)
                  }
                  if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault()
                    change({ items: items.filter((m) => m !== item) })
                    select()
                  }
                  if (e.key.startsWith('Arrow')) {
                    e.preventDefault()
                    const dx =
                      (Number(e.key === 'ArrowRight') -
                        Number(e.key === 'ArrowLeft')) /
                      width
                    const dy =
                      (Number(e.key === 'ArrowDown') -
                        Number(e.key === 'ArrowUp')) /
                      height
                    change(
                      {
                        items: items.map((m) =>
                          m === item
                            ? {
                                ...m,
                                x: clamp(m.x + dx, 1 - m.width),
                                y: clamp(m.y + dy, 1 - m.height),
                              }
                            : m,
                        ),
                      },
                      'nudge',
                    )
                  }
                }}
              >
                {sign ? (
                  <img
                    className="pointer-events-none size-full"
                    src={item.png}
                    alt=""
                  />
                ) : item.type === 'text' ? (
                  <div
                    className="size-full overflow-hidden font-[Arial] leading-[1.2] whitespace-pre"
                    style={{
                      fontSize:
                        (Math.min(item.fontSize, (item.height * height) / 1.2) *
                          100) /
                          width +
                        'cqw',
                      fontWeight: item.bold ? 700 : 400,
                      color: item.color ?? '#000',
                    }}
                  >
                    {active ? (
                      <input
                        autoFocus
                        value={item.text}
                        autoComplete="off"
                        maxLength={200}
                        aria-label={t('pdfsEditTextToAdd')}
                        onChange={(e) =>
                          change(
                            {
                              items: items.map((m) =>
                                m === stored
                                  ? { ...stored, text: e.target.value }
                                  : m,
                              ),
                            },
                            'text:' + item.id,
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') select()
                        }}
                      />
                    ) : (
                      item.text
                    )}
                  </div>
                ) : item.type === 'check' ? (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="size-full"
                  >
                    <path
                      d="M10 50L40 85L90 10"
                      stroke="black"
                      strokeWidth="10"
                      fill="none"
                    />
                  </svg>
                ) : (
                  <div
                    className={
                      'size-full ' +
                      (item.type === 'box'
                        ? 'border-[1.5px] border-black'
                        : 'bg-[#ffd900]/35')
                    }
                  />
                )}
                {active && (
                  <>
                    <span className="pdf-grip" />{' '}
                    <span data-resize className="pdf-grip" />
                  </>
                )}
              </div>
            )
          })}
        {draft && 'width' in draft && mode === 'edit' && (
          <div
            className={
              'absolute ' +
              (tool === 'box' ? 'border border-black' : 'bg-[#ffd900]/35')
            }
            style={position(draft)}
          />
        )}
        {visible &&
          water &&
          waterBox &&
          (!watermark.page || watermark.page === page) && (
            <img
              alt=""
              data-watermark
              draggable={false}
              className={
                'absolute ' +
                (mode === 'watermark'
                  ? 'cursor-move touch-none hover:outline-2 hover:outline-blue-600'
                  : 'pointer-events-none')
              }
              src={water.png}
              style={{
                ...position(waterBox),
                opacity: watermark.opacity / 100,
                transform: 'rotate(' + -watermark.angle + 'deg)',
              }}
            />
          )}
        {covers(areas, preview)}
      </div>
    </div>
  )
}
