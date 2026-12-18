import { useRef, useState } from 'react'
import { GripVertical, PenLine, X } from 'lucide-react'
import { Button, Input } from '@/components/ui'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import {
  textImage,
  defaultWatermark,
  type Watermark,
  type Point,
} from '@/lib/pdf-stamp'
import type { PDFPageEdit } from '@/lib/pdf-edit'
import '@fontsource/great-vibes/400.css'
import '@fontsource/dancing-script/400.css'
import '@fontsource/caveat/400.css'

type Place = (png: string, ratio: number, drop?: Point) => void

function SignaturePad({ place, close }: { place: Place; close: () => void }) {
  const t = useWorkspaceTranslator()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [empty, setEmpty] = useState(true)
  const bounds = useRef({ left: 900, top: 300, right: 0, bottom: 0 })
  function draw(e: React.PointerEvent<HTMLCanvasElement>, start = false) {
    const pad = e.currentTarget
    if (!pad.hasPointerCapture(e.pointerId)) return
    const rect = pad.getBoundingClientRect()
    const x = Math.min(
      900,
      Math.max(0, ((e.clientX - rect.left) * 900) / rect.width),
    )
    const y = Math.min(
      300,
      Math.max(0, ((e.clientY - rect.top) * 300) / rect.height),
    )
    const ink = pad.getContext('2d')!
    ink.lineWidth = 5
    ink.lineJoin = ink.lineCap = 'round'
    ink.strokeStyle = '#152846'
    if (start) {
      ink.beginPath()
      ink.moveTo(x, y)
    }
    ink.lineTo(x, y)
    ink.stroke()
    ink.beginPath()
    ink.moveTo(x, y)
    const b = bounds.current
    b.left = Math.min(b.left, x)
    b.top = Math.min(b.top, y)
    b.right = Math.max(b.right, x)
    b.bottom = Math.max(b.bottom, y)
    setEmpty(false)
  }
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal()
      }}
      onCancel={close}
      className="fixed inset-0 m-auto w-[min(92vw,36rem)] space-y-4 rounded-xl bg-card p-4 text-foreground shadow-raised backdrop:bg-black/40"
      aria-label={t('studioDraw')}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{t('studioDraw')}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('pDFActionCancel')}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <canvas
        width="900"
        height="300"
        ref={canvas}
        className="block w-full touch-none rounded-lg bg-white ring-1 ring-border"
        aria-label={t('studioDraw')}
        onPointerDown={(e) => {
          if (e.isPrimary) {
            e.currentTarget.setPointerCapture(e.pointerId)
            draw(e, true)
          }
        }}
        onPointerMove={(e) => draw(e)}
      />
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            canvas.current!.width = 900
            bounds.current = { left: 900, top: 300, right: 0, bottom: 0 }
            setEmpty(true)
          }}
        >
          {t('fileUploadClear')}
        </Button>
        <Button
          disabled={empty}
          onClick={() => {
            const { left, top, right, bottom } = bounds.current
            const result = document.createElement('canvas')
            result.width = Math.ceil(right - left) + 16
            result.height = Math.ceil(bottom - top) + 16
            result
              .getContext('2d')!
              .drawImage(canvas.current!, 8 - left, 8 - top)
            place(result.toDataURL(), result.width / result.height)
            close()
          }}
        >
          {t('pdfsEditAddToPage')}
        </Button>
      </div>
    </dialog>
  )
}

const styles = ['Great Vibes', 'Dancing Script', 'Caveat']
export function Signatures({ place, ready }: { place: Place; ready: boolean }) {
  const t = useWorkspaceTranslator()
  const [name, setName] = useWorkspaceState('pdfs.edit.signatureName', '')
  const [drawing, setDrawing] = useState(false)
  const [drag, setDrag] = useState<{ index: number; x: number; y: number }>()
  const start = useRef<Point | undefined>(undefined)
  const ignoreClick = useRef(false)
  const [side, setSide] = useWorkspaceState('pdfs.edit.side', 'right')
  const [failed, setFailed] = useState(false)
  async function generate(font: string, drop?: Point) {
    const text = name.trim()
    if (!text) return
    try {
      const face = '128px "' + font + '", cursive'
      await document.fonts.load(face, text)
      const { png, w, h } = textImage(text, face, '#152846')
      place(png, w / h, drop)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <label className="grid gap-1.5 font-medium">
        {t('pdfsSignSignatureName')}
        <Input
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
        />
      </label>
      <Button
        variant="outline"
        disabled={!ready}
        onClick={() => setDrawing(true)}
      >
        <PenLine />
        {t('studioDraw')}
      </Button>
      {drawing && (
        <SignaturePad place={place} close={() => setDrawing(false)} />
      )}
      <div className="signature-choices">
        {styles.map((font, index) => (
          <button
            key={font}
            type="button"
            aria-label={t('studioPlace') + ' ' + (index + 1)}
            disabled={!ready || !name.trim()}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return
              ignoreClick.current = false
              start.current = { x: e.clientX, y: e.clientY }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (
                !start.current ||
                !e.currentTarget.hasPointerCapture(e.pointerId)
              )
                return
              if (
                Math.hypot(
                  e.clientX - start.current.x,
                  e.clientY - start.current.y,
                ) > 6
              ) {
                ignoreClick.current = true
                setDrag({ index, x: e.clientX, y: e.clientY })
              }
            }}
            onPointerUp={(e) => {
              if (ignoreClick.current)
                void generate(font, { x: e.clientX, y: e.clientY })
              start.current = undefined
              setDrag(undefined)
            }}
            onPointerCancel={() => {
              setDrag(undefined)
              start.current = undefined
            }}
            onClick={(e) => {
              if (!ignoreClick.current || e.detail === 0) void generate(font)
            }}
          >
            <GripVertical className="size-4 shrink-0 text-muted-foreground" />
            <span
              className="truncate"
              style={{ fontFamily: font + ', cursive' }}
            >
              {name.trim() || font}
            </span>
          </button>
        ))}
      </div>
      {drag && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white/85 p-2 text-2xl text-blue-950 shadow-raised"
          style={{ left: drag.x, top: drag.y, fontFamily: styles[drag.index] }}
        >
          {name}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('studioSignHint')}</p>
      <label className="grid gap-1">
        {t('pdfsSignPosition')}
        <select
          className="select-field w-full"
          value={side}
          onChange={(e) => setSide(e.target.value)}
        >
          <option value="right">{t('pdfsSignBottomRight')}</option>
          <option value="left">{t('pdfsSignBottomLeft')}</option>
        </select>
      </label>
      {failed && <p role="alert">{t('pdfStampTextRenderingIsUnavailable')}</p>}
    </>
  )
}

export function WatermarkControls({
  mark,
  pages,
  update,
  go,
}: {
  mark: Watermark
  pages: PDFPageEdit[]
  update: (next: Watermark, group?: string) => void
  go: (id: number) => void
}) {
  const t = useWorkspaceTranslator()
  return (
    <>
      <label className="grid gap-1.5 font-medium">
        {t('pdfsWatermarkWatermarkText')}
        <Input
          value={mark.text}
          placeholder={t('pdfsWatermarkDraft')}
          maxLength={80}
          onChange={(e) =>
            update({ ...mark, text: e.target.value }, 'water-text')
          }
        />
      </label>
      <label className="grid gap-1">
        {t('pDFActionPages')}
        <select
          aria-label={t('pDFActionPages')}
          className="select-field w-full"
          value={mark.page}
          onChange={(e) => {
            const page = Number(e.target.value)
            if (page) go(page)
            update({ ...mark, page })
          }}
        >
          <option value={0}>{t('pDFActionAllPages')}</option>
          {pages.map(({ index }, i) => (
            <option key={index} value={index + 1}>
              {t('pdfsEditPage')} {i + 1}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between">
        {t('imagesRedactColor')}
        <input
          type="color"
          value={mark.color}
          onChange={(e) =>
            update({ ...mark, color: e.target.value }, 'water-color')
          }
        />
      </label>
      {(
        [
          ['opacity', t('studioOpacity'), 5, 100, '%'],
          ['size', t('pdfsEditTextSizePt'), 8, 160, ' pt'],
          ['angle', t('studioAngle'), -90, 90, '°'],
        ] as const
      ).map(([key, label, min, max, unit]) => (
        <label key={key} className="grid gap-1">
          <span className="flex justify-between gap-1">
            {label}
            <output>
              {mark[key]}
              {unit}
            </output>
          </span>
          <Input
            type="range"
            min={min}
            max={max}
            value={mark[key]}
            aria-label={label}
            onChange={(e) =>
              update({ ...mark, [key]: e.target.valueAsNumber }, 'water-' + key)
            }
          />
        </label>
      ))}
      <Button variant="outline" onClick={() => update(defaultWatermark)}>
        {t('pdfsEditRemove')}
      </Button>
    </>
  )
}
