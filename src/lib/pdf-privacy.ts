import { message } from '@/i18n/messages'
import type { LocalizedMessage } from '@/i18n/messages'
import { MessageError } from '@/i18n/MessageError'
import { canvasBlob, loadEditablePDF, savePDF } from './pdf-edit'
import type { PDFFont, PDFPage } from 'pdf-lib'
import type { PageViewport } from 'pdfjs-dist'
import { createOCRWorker } from './ocr'
import type { OCRLine } from './ocr-layout'
import { embedPDFFont } from './pdf-font'
import {
  openBrowserPDF,
  PDF_REDACTION_SCALE,
  renderPDFPage,
} from './pdf-render'

export interface PDFRedaction {
  page: number
  x: number
  y: number
  width: number
  height: number
}

export interface MarkerStroke {
  page: number
  points: { x: number; y: number }[]
  thickness: number
}
export async function redactPDF(
  file: Blob,
  areas: (PDFRedaction | MarkerStroke)[],
  signal: AbortSignal,
  onPage: (page: number, count: number) => void,
) {
  if (areas.length === 0)
    throw new MessageError('pdfPrivacyMarkAtLeastOneAreaTo')
  const { PDFDocument } = await import('pdf-lib')
  const output = await PDFDocument.create()
  const source = await openBrowserPDF(file)
  try {
    if (
      areas.some((area) => {
        const { page } = area
        if ('points' in area)
          return (
            !Number.isInteger(page) ||
            page < 1 ||
            page > source.numPages ||
            !Number.isFinite(area.thickness) ||
            area.thickness <= 0 ||
            !area.points.length ||
            area.points.some(
              ({ x, y }) =>
                ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
            )
          )
        const { x, y, width, height } = area
        return (
          !Number.isInteger(page) ||
          page < 1 ||
          page > source.numPages ||
          ![x, y, width, height].every(Number.isFinite) ||
          x < 0 ||
          y < 0 ||
          width <= 0 ||
          height <= 0 ||
          x + width > 1.000001 ||
          y + height > 1.000001
        )
      })
    )
      throw new MessageError('pdfPrivacyOneOrMoreRedactionAreasAre')

    for (let page = 1; page <= source.numPages; page++) {
      signal.throwIfAborted()
      onPage(page, source.numPages)
      const { canvas, width, height } = await renderPDFPage(
        await source.getPage(page),
        PDF_REDACTION_SCALE,
        signal,
      )
      try {
        const context = canvas.getContext('2d')
        if (!context)
          throw new MessageError('pdfPrivacyPDFRenderingIsUnavailable')
        context.fillStyle = '#000'
        for (const area of areas) {
          if (area.page !== page) continue
          if ('points' in area) {
            const [start, ...rest] = area.points
            // Round caps include the full ends of every stroke, even a tap.
            const radius = (area.thickness * canvas.width) / 2
            context.beginPath()
            context.arc(
              start.x * canvas.width,
              start.y * canvas.height,
              radius,
              0,
              Math.PI * 2,
            )
            context.fill()
            context.beginPath()
            context.lineWidth = radius * 2
            context.lineJoin = context.lineCap = 'round'
            context.strokeStyle = '#000'
            context.moveTo(start.x * canvas.width, start.y * canvas.height)
            for (const point of rest)
              context.lineTo(point.x * canvas.width, point.y * canvas.height)
            context.stroke()
            continue
          }
          const left = Math.floor(area.x * canvas.width)
          const top = Math.floor(area.y * canvas.height)
          const right = Math.ceil((area.x + area.width) * canvas.width)
          const bottom = Math.ceil((area.y + area.height) * canvas.height)
          context.fillRect(left, top, right - left, bottom - top)
        }
        // Embed only the painted pixels into a new PDF. Original streams,
        // annotations, attachments, metadata and text cannot be recovered.
        const encoded = await canvasBlob(canvas, 'image/png')
        const image = await output.embedPng(await encoded.arrayBuffer())
        output
          .addPage([width, height])
          .drawImage(image, { x: 0, y: 0, width, height })
      } finally {
        canvas.width = 0
      }
    }
    signal.throwIfAborted()
    return savePDF(output)
  } finally {
    await source.loadingTask.destroy()
  }
}

async function addTextLayer(
  page: PDFPage,
  viewport: PageViewport,
  font: PDFFont,
  lines: OCRLine[],
) {
  const {
    beginText,
    endText,
    pushGraphicsState,
    popGraphicsState,
    setFontAndSize,
    setTextRenderingMode,
    TextRenderingMode,
    setTextMatrix,
    showText,
  } = await import('pdf-lib')
  const key = page.node.newFontDictionary('OCR', font.ref)
  page.pushOperators(
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
    setFontAndSize(key, 1),
  )
  for (const line of lines) {
    const advance = font.widthOfTextAtSize(line.text, 1)
    if (!advance) continue
    // PDF.js renders the rotated crop box, in pixels with y pointing down.
    // Fit the line's advance and baseline back onto the original PDF page.
    const [x, y] = viewport.convertToPdfPoint(line.x, line.y) as [
      number,
      number,
    ]
    const angle = (viewport.rotation * Math.PI) / 180 - line.angle
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const scale = viewport.scale * viewport.userUnit
    const width = line.width / scale
    const height = line.height / scale
    // Put the baseline three quarters of the way down the detected line.
    page.pushOperators(
      setTextMatrix(
        (cos * width) / advance,
        (sin * width) / advance,
        -sin * height,
        cos * height,
        x - (cos * width) / 2 + (sin * height) / 4,
        y - (sin * width) / 2 - (cos * height) / 4,
      ),
      showText(font.encodeText(line.text)),
    )
  }
  page.pushOperators(endText(), popGraphicsState())
}

export async function makeSearchablePDF(
  file: Blob,
  signal: AbortSignal,
  onStatus: (message: LocalizedMessage) => void,
) {
  signal.throwIfAborted()
  const output = await loadEditablePDF(file)
  const source = await openBrowserPDF(file)
  let worker: Awaited<ReturnType<typeof createOCRWorker>> | undefined
  let font: PDFFont | undefined
  let recognized = 0
  try {
    for (let page = 1; page <= source.numPages; page++) {
      signal.throwIfAborted()
      const originalPage = await source.getPage(page)
      const existing = await originalPage.getTextContent()
      if (existing.items.some((item) => 'str' in item && item.str.trim()))
        continue
      onStatus(
        message('pdfsOcrRecognizingPage', { page, total: source.numPages }),
      )
      signal.throwIfAborted()
      worker ??= await createOCRWorker(signal)
      const { canvas, viewport } = await renderPDFPage(originalPage, 3, signal)
      try {
        const lines = (await worker.recognize(canvas)).flat()
        signal.throwIfAborted()
        if (!lines.length) continue
        font ??= await embedPDFFont(output, signal)
        await addTextLayer(output.getPage(page - 1), viewport, font, lines)
        recognized++
      } finally {
        canvas.width = 0
      }
    }
    signal.throwIfAborted()
    return { blob: recognized ? await savePDF(output) : file, recognized }
  } finally {
    worker?.terminate()
    await source.loadingTask.destroy()
  }
}
