import { MessageError } from '@/i18n/MessageError'
import { loadEditablePDF, savePDF } from './pdf-edit'
import { displayPosition } from './pdf-editor'

export interface Point {
  x: number
  y: number
}
export interface Box extends Point {
  width: number
  height: number
}
export interface Signature extends Box {
  id: string
  page: number
  png: string
}

export const defaultWatermark = {
  text: '',
  page: 0,
  color: '#33518c',
  size: 72,
  opacity: 28,
  angle: 30,
  x: 0.5,
  y: 0.5,
}
export type Watermark = typeof defaultWatermark

// The preview and the export use the very same transparent bitmap, including
// glyph fallback, ascenders and descenders. Bound allocations for long names.
export function textImage(text: string, font: string, color: string) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new MessageError('pdfStampTextRenderingIsUnavailable')
  ctx.font = font
  const metrics = ctx.measureText(text)
  const left = Math.max(0, metrics.actualBoundingBoxLeft)
  const right = Math.max(metrics.width, metrics.actualBoundingBoxRight)
  const top = Math.max(0, metrics.actualBoundingBoxAscent)
  const w = left + right + 16
  const h = top + Math.max(0, metrics.actualBoundingBoxDescent) + 16
  const scale = Math.min(1, 4096 / w, 1024 / h)
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  ctx.scale(scale, scale)
  ctx.fillStyle = color
  ctx.font = font
  ctx.fillText(text, 8 + left, 8 + top)
  const png = canvas.toDataURL()
  canvas.width = 0
  return { png, w, h }
}

export function watermarkImage(mark: Watermark) {
  if (!mark.text.trim()) return null
  return textImage(mark.text.trim(), 'bold 128px sans-serif', mark.color)
}

export function watermarkBox(
  mark: Watermark,
  image: { w: number; h: number },
  width: number,
  height: number,
) {
  const radians = (mark.angle * Math.PI) / 180
  const sin = Math.abs(Math.sin(radians))
  const cos = Math.abs(Math.cos(radians))
  const extentX = image.w * cos + image.h * sin
  const extentY = image.w * sin + image.h * cos
  const scale = Math.min(
    mark.size / 128,
    (width * 0.96) / extentX,
    (height * 0.96) / extentY,
  )
  const halfX = (extentX * scale) / (2 * width)
  const halfY = (extentY * scale) / (2 * height)
  const w = (image.w * scale) / width
  const h = (image.h * scale) / height
  return {
    x: Math.max(halfX, Math.min(1 - halfX, mark.x)) - w / 2,
    y: Math.max(halfY, Math.min(1 - halfY, mark.y)) - h / 2,
    width: w,
    height: h,
  }
}

export async function stampPDF(
  file: Blob,
  signatures: Signature[],
  mark: Watermark,
  signal: AbortSignal,
) {
  const { degrees } = await import('pdf-lib')
  const pdf = await loadEditablePDF(file)
  const pages = pdf.getPages()
  const water = watermarkImage(mark)
  const overlay = water && (await pdf.embedPng(water.png))
  if (
    signatures.some((s) => !pages[s.page - 1]) ||
    (mark.page && !pages[mark.page - 1])
  )
    throw new MessageError('pdfStampChooseAPageInThisPDF')
  for (const [index, page] of pages.entries()) {
    signal.throwIfAborted()
    const crop = page.getCropBox()
    const sideways = page.getRotation().angle % 180 !== 0
    const w = sideways ? crop.height : crop.width
    const h = sideways ? crop.width : crop.height
    function draw(
      image: import('pdf-lib').PDFImage,
      box: Box,
      angle = 0,
      opacity = 1,
    ) {
      const width = box.width * w
      const height = box.height * h
      const radians = (angle * Math.PI) / 180
      // Convert top-left, center-rotated UI bounds to the PDF's lower-left pivot.
      const left =
        box.x * w +
        (width * (1 - Math.cos(radians)) + height * Math.sin(radians)) / 2
      const bottom =
        (1 - box.y) * h -
        (height * (1 + Math.cos(radians)) + width * Math.sin(radians)) / 2
      const { x, y, rotation } = displayPosition(page, left, bottom)
      page.drawImage(image, {
        x,
        y,
        width,
        height,
        rotate: degrees(rotation + angle),
        opacity,
      })
    }
    for (const signature of signatures)
      if (signature.page === index + 1)
        draw(await pdf.embedPng(signature.png), signature)
    if (overlay && water && (!mark.page || mark.page === index + 1))
      draw(
        overlay,
        watermarkBox(mark, water, w, h),
        mark.angle,
        mark.opacity / 100,
      )
  }
  return savePDF(pdf)
}
