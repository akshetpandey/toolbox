import { describe, expect, test } from 'vitest'
import { PDFArray, PDFDocument, PDFName, degrees, rgb } from 'pdf-lib'
import { unzipSync } from 'fflate'
import {
  canvasBlob,
  extractPDFPages,
  imagesToPDF,
  organizePDF,
  parsePageRanges,
  savePDF,
} from '../pdf-edit'
import { compressPDF } from '../pdf-compress'
import { exportPDFImages, openBrowserPDF, renderPDFPage } from '../pdf-render'
import { makeSearchablePDF, redactPDF } from '../pdf-privacy'
import { stampPDF, defaultWatermark, textImage } from '../pdf-stamp'

const signal = new AbortController().signal

async function sample() {
  const document = await PDFDocument.create()
  document.setTitle('Confidential metadata')
  document.addPage([300, 200]).drawText('Confidential text', {
    x: 15,
    y: 150,
    size: 24,
    color: rgb(0, 0, 0),
  })
  document.addPage([200, 300]).drawText('Second page')
  return savePDF(document)
}

async function renderedText(blob: Blob, pageNumber = 1) {
  const document = await openBrowserPDF(blob)
  try {
    const page = await document.getPage(pageNumber)
    const { items } = await page.getTextContent()
    return items.flatMap((item) => ('str' in item ? [item.str] : [])).join(' ')
  } finally {
    await document.loadingTask.destroy()
  }
}

describe('browser-only PDF tools', () => {
  test('extracts, splits and organizes pages in the chosen order', async () => {
    const input = await sample()
    expect(parsePageRanges('2, 1-2', 2)).toEqual([[1], [0, 1]])
    expect(parsePageRanges('１－３、５', 5)).toEqual([[0, 1, 2], [4]])
    expect(parsePageRanges('١–٣، ٥', 5)).toEqual([[0, 1, 2], [4]])
    expect(parsePageRanges('۱-۳، ۵', 5)).toEqual([[0, 1, 2], [4]])
    expect(() => parsePageRanges('0-1', 2)).toThrow('between 1 and 2')
    const extracted = await extractPDFPages(input, '2', false, signal)
    expect(await renderedText(extracted.blob)).toBe('Second page')

    const split = await extractPDFPages(input, '', true, signal)
    const files = unzipSync(new Uint8Array(await split.blob.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['part-001.pdf', 'part-002.pdf'])
    const second = await PDFDocument.load(files['part-002.pdf'])
    expect(second.getPageCount()).toBe(1)

    const arranged = await organizePDF(input, [{ index: 1, rotation: 90 }])
    const reorganized = await PDFDocument.load(await arranged.arrayBuffer())
    expect(reorganized.getPageCount()).toBe(1)
    expect(reorganized.getPage(0).getRotation().angle).toBe(90)
    expect(await renderedText(arranged)).toBe('Second page')
  })

  test('compresses a PDF without losing selectable text or growing the file', async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 360
    const context = canvas.getContext('2d')!
    const noise = context.createImageData(canvas.width, canvas.height)
    for (let index = 0; index < noise.data.length; index += 4) {
      const value = (index ^ (index >>> 7) ^ (index >>> 13)) % 255
      noise.data.set([value, 255 - value, value ^ 0x66, 255], index)
    }
    context.putImageData(noise, 0, 0)
    const photo = await canvasBlob(canvas, 'image/jpeg', 1)
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([480, 360])
    page.drawImage(await pdf.embedJpg(await photo.arrayBuffer()))
    page.drawText('Text stays selectable', { x: 20, y: 20, size: 16 })
    const original = await savePDF(pdf)
    const compressed = await compressPDF(original, 'small', signal)
    expect(compressed.size).toBeLessThan(original.size)
    expect(await renderedText(compressed)).toBe('Text stays selectable')
  })

  test('round trips PNG files through PDF and exports multiple pages as a ZIP', async () => {
    const original = await sample()
    const archive = await exportPDFImages(
      original,
      [0, 1],
      'png',
      1,
      signal,
      () => undefined,
    )
    const images = unzipSync(new Uint8Array(await archive.arrayBuffer()))
    const files = Object.entries(images).map(
      ([name, data]) =>
        new File([data], name, {
          type: 'image/png',
        }),
    )
    const rebuilt = await imagesToPDF(files, 'photo', signal)
    const result = await PDFDocument.load(await rebuilt.arrayBuffer())
    expect(result.getPages().map((page) => page.getSize())).toEqual([
      { width: 225, height: 150 },
      { width: 150, height: 225 },
    ])
  })

  test('redaction burns in opaque boxes and leaves no original text or title', async () => {
    const original = await sample()
    const output = await redactPDF(
      original,
      [{ page: 1, x: 0, y: 0, width: 0.75, height: 0.4 }],
      signal,
      () => undefined,
    )
    const stripped = await PDFDocument.load(await output.arrayBuffer())
    expect(stripped.getTitle()).toBeUndefined()
    expect(
      stripped
        .getPage(0)
        .node.lookupMaybe(PDFName.of('Annots'), PDFArray)
        ?.size() ?? 0,
    ).toBe(0)
    expect(await renderedText(output)).toBe('')
    expect(await renderedText(output, 2)).toBe('')
    const pdf = await openBrowserPDF(output)
    try {
      const { canvas } = await renderPDFPage(await pdf.getPage(1), 1)
      const context = canvas.getContext('2d')!
      expect(Array.from(context.getImageData(20, 40, 1, 1).data)).toEqual([
        0, 0, 0, 255,
      ])
      expect(Array.from(context.getImageData(290, 190, 1, 1).data)).toEqual([
        255, 255, 255, 255,
      ])
    } finally {
      await pdf.loadingTask.destroy()
    }
  })

  test('marker strokes erase pixels on a rotated sheet and discard text', async () => {
    const original = await sample()
    const marked = await redactPDF(
      original,
      [
        {
          page: 1,
          points: [
            { x: 0.1, y: 0.25 },
            { x: 0.8, y: 0.25 },
            { x: 0.8, y: 0.8 },
          ],
          thickness: 0.09,
        },
      ],
      signal,
      () => undefined,
    )
    const rotated = await organizePDF(marked, [
      { index: 1, rotation: 0 },
      { index: 0, rotation: 90 },
    ])
    expect(await renderedText(rotated, 2)).toBe('')
    const pdf = await openBrowserPDF(rotated)
    try {
      const { canvas } = await renderPDFPage(await pdf.getPage(2), 1)
      expect([canvas.width, canvas.height]).toEqual([200, 300])
      const pixel = (x: number, y: number) =>
        Array.from(canvas.getContext('2d')!.getImageData(x, y, 1, 1).data)
      expect(pixel(150, 75)).toEqual([0, 0, 0, 255])
      expect(pixel(70, 240)).toEqual([0, 0, 0, 255])
      expect(pixel(70, 100)).toEqual([255, 255, 255, 255])
    } finally {
      await pdf.loadingTask.destroy()
    }
  })
  test('reordering all pages preserves the interactive form and its values', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([220, 300])
    doc.addPage([300, 240])
    const field = doc.getForm().createTextField('First name')
    field.setText('Sam')
    field.addToPage(page, { width: 80, height: 20, x: 30, y: 40 })
    const output = await organizePDF(await savePDF(doc), [
      { index: 1, rotation: 0 },
      { index: 0, rotation: 0 },
    ])
    const reordered = await PDFDocument.load(await output.arrayBuffer())
    expect(reordered.getPage(1).getWidth()).toBe(220)
    expect(reordered.getForm().getTextField('First name').getText()).toBe('Sam')
    expect(reordered.getPage(1).node.Annots()?.size()).toBe(1)
  })
  test('uses same-origin OCR engines to add searchable text to a scan', async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 240
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 640, 240)
    context.fillStyle = '#000'
    context.font = 'bold 44px sans-serif'
    context.fillText('TOOLBOX SEARCH', 55, 120)
    const image = await canvasBlob(canvas, 'image/png')
    const scan = await imagesToPDF(
      [new File([image], 'scan.png', { type: 'image/png' })],
      'photo',
      signal,
    )
    expect(await renderedText(scan)).toBe('')
    const result = await makeSearchablePDF(scan, signal, () => undefined)
    expect(result.recognized).toBe(1)
    expect(await renderedText(result.blob)).toMatch(/TOOLBOX\s+SEARCH/)
  })

  test('adds aligned invisible OCR on a rotated crop and leaves text and blank pages alone', async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText('Original text')
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 240
    const ctx = canvas.getContext('2d')!
    ctx.font = 'bold 44px Arial'
    ctx.fillText('TOOLBOX SEARCH', 55, 120)
    const scan = await pdf.embedPng(canvas.toDataURL())
    const page = pdf.addPage([300, 700])
    page.setCropBox(30, 30, 240, 640)
    page.setRotation(degrees(90))
    page.drawImage(scan, {
      x: 270,
      y: 30,
      width: 640,
      height: 240,
      rotate: degrees(90),
    })
    pdf.addPage([200, 100])
    const original = await savePDF(pdf)

    const progress: number[] = []
    const result = await makeSearchablePDF(original, signal, (status) =>
      progress.push(Number(status.values?.page)),
    )
    expect(result.recognized).toBe(1)
    expect(progress).toEqual([2, 3])
    expect(await renderedText(result.blob, 1)).toBe('Original text')
    expect(await renderedText(result.blob, 3)).toBe('')

    const before = await openBrowserPDF(original)
    const after = await openBrowserPDF(result.blob)
    try {
      const rotated = await after.getPage(2)
      expect(rotated.rotate).toBe(90)
      expect(rotated.view).toEqual([30, 30, 270, 670])
      const { canvas: rendered, viewport } = await renderPDFPage(rotated, 1)
      const { canvas: reference } = await renderPDFPage(
        await before.getPage(2),
        1,
      )
      expect(rendered.toDataURL() === reference.toDataURL()).toBe(true)
      const { items } = await rotated.getTextContent()
      const item = items.find(
        (item) => 'str' in item && item.str.includes('TOOLBOX'),
      )
      if (!item || !('str' in item)) throw new Error('Missing OCR text')
      const [x, y] = viewport.convertToViewportPoint(
        Number(item.transform[4]),
        Number(item.transform[5]),
      ) as [number, number]
      expect(Math.abs(x - 55)).toBeLessThan(15)
      expect(Math.abs(y - 120)).toBeLessThan(15)
      expect(
        Math.abs(item.width - ctx.measureText('TOOLBOX SEARCH').width),
      ).toBeLessThan(30)
    } finally {
      await before.loadingTask.destroy()
      await after.loadingTask.destroy()
    }
  })

  test('returns the same input when every page is searchable or blank', async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText('Already searchable')
    pdf.addPage([400, 300])
    const input = await savePDF(pdf)
    const result = await makeSearchablePDF(input, signal, () => undefined)
    expect(result.recognized).toBe(0)
    expect(result.blob).toBe(input)
  })

  test('adds stamps while keeping the original text selectable', async () => {
    const original = await sample()
    const image = textImage('Ada Example', 'italic 112px cursive', '#111')
    const signed = await stampPDF(
      original,
      [
        {
          id: 'a',
          page: 2,
          x: 0.55,
          y: 0.8,
          width: 0.36,
          height: 0.1,
          png: image.png,
        },
      ],
      defaultWatermark,
      signal,
    )
    const watermarked = await stampPDF(
      signed,
      [],
      { ...defaultWatermark, text: 'Draft' },
      signal,
    )
    expect(await renderedText(watermarked)).toBe('Confidential text')
    expect(await renderedText(watermarked, 2)).toBe('Second page')
  })
})
