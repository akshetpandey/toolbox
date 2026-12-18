import { MessageError } from '@/i18n/MessageError'
import type { PDFDocument } from 'pdf-lib'
import { pdfAssetsBase } from './pdf-asset-paths'

const fonts = new Map<boolean, Promise<ArrayBuffer>>()
function loadFont(bold: boolean) {
  const bytes =
    fonts.get(bold) ??
    fetch(
      `${pdfAssetsBase}pdfjs/standard_fonts/LiberationSans-${bold ? 'Bold' : 'Regular'}.ttf`,
    )
      .then((response) => {
        if (!response.ok)
          throw new MessageError('pdfEditorThePDFFontCouldNotBe')
        return response.arrayBuffer()
      })
      .catch((error: unknown) => {
        fonts.delete(bold)
        throw error
      })
  fonts.set(bold, bytes)
  return bytes
}

export async function embedPDFFont(
  document: PDFDocument,
  signal: AbortSignal,
  bold = false,
) {
  const [{ default: fontkit }, bytes] = await Promise.all([
    import('@pdf-lib/fontkit'),
    loadFont(bold),
  ])
  signal.throwIfAborted()
  document.registerFontkit(fontkit)
  return document.embedFont(bytes, { subset: true })
}
