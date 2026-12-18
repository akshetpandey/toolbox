import { MessageError } from '@/i18n/MessageError'
import type { PDFDocument } from 'pdf-lib'
import { pdfAssetsBase } from './pdf-asset-paths'

let fontBytes: Promise<ArrayBuffer> | undefined
function loadFont() {
  fontBytes ??= fetch(
    `${pdfAssetsBase}pdfjs/standard_fonts/LiberationSans-Regular.ttf`,
  )
    .then((response) => {
      if (!response.ok) throw new MessageError('pdfEditorThePDFFontCouldNotBe')
      return response.arrayBuffer()
    })
    .catch((error: unknown) => {
      fontBytes = undefined
      throw error
    })
  return fontBytes
}

export async function embedPDFFont(document: PDFDocument, signal: AbortSignal) {
  const [{ default: fontkit }, bytes] = await Promise.all([
    import('@pdf-lib/fontkit'),
    loadFont(),
  ])
  signal.throwIfAborted()
  document.registerFontkit(fontkit)
  return document.embedFont(bytes, { subset: true })
}
