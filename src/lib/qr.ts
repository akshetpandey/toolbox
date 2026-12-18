import { MessageError } from '@/i18n/MessageError'
export interface QRSettings {
  type: 'url' | 'text' | 'wifi'
  content: string
  ssid: string
  password: string
  security: 'WPA' | 'WEP' | 'nopass'
  hidden: boolean
  format: 'png' | 'svg'
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'
  showCaption: boolean
}

export function qrPayload(settings: QRSettings) {
  if (settings.type === 'wifi') {
    if (!settings.ssid.trim())
      throw new MessageError('qrEnterTheWiFiNetworkName')
    const escape = (value: string) => value.replace(/([\\;,:"])/g, '\\$1')
    return `WIFI:T:${settings.security};S:${escape(settings.ssid)};P:${settings.security === 'nopass' ? '' : escape(settings.password)};H:${settings.hidden};;`
  }
  const content = settings.content.trim()
  if (!content) throw new MessageError('qrEnterTheTextOrWebsiteAddress')
  if (settings.type === 'url') {
    try {
      const url = new URL(content)
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error()
    } catch {
      throw new MessageError('qrEnterAFullWebsiteAddressStarting')
    }
  }
  return content
}

const width = 1024
const fontSize = 56
const lineHeight = 76
const font = `${fontSize}px sans-serif`
const captionBaseline = (index: number) => width + fontSize + index * lineHeight

function captionLines(settings: QRSettings, payload: string) {
  if (!settings.showCaption) return []
  const labels =
    settings.type === 'wifi'
      ? [
          'SSID: ' + settings.ssid,
          ...(settings.security === 'nopass'
            ? []
            : ['Password: ' + settings.password]),
        ]
      : payload.split(/\r\n?|\n/u)
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = font
  const lines: string[] = []
  const segmenter = new Intl.Segmenter()
  for (const label of labels) {
    let line = ''
    for (const { segment } of segmenter.segment(label)) {
      if (line && ctx.measureText(line + segment).width > width - 96) {
        lines.push(line)
        line = ''
      }
      line += segment
    }
    lines.push(line)
  }
  // Bound the raster size even for input consisting of thousands of newlines.
  if (lines.length > 140) throw new MessageError('qrTheQRCodeCouldNotBe')
  return lines
}

// The inner SVG preserves the original square and four-module quiet zone.
// Build caption nodes as text so user input can never become SVG markup.
function captionedSVG(code: string, lines: string[], height: number) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
  const paper = document.createElementNS(ns, 'rect')
  paper.setAttribute('width', '100%')
  paper.setAttribute('height', '100%')
  paper.setAttribute('fill', 'white')
  svg.append(
    paper,
    new DOMParser().parseFromString(code, 'image/svg+xml').documentElement,
  )
  lines.forEach((line, index) => {
    const text = document.createElementNS(ns, 'text')
    text.setAttribute('x', String(width / 2))
    text.setAttribute('y', String(captionBaseline(index)))
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute(
      'style',
      'font: ' + font + ';white-space:pre;unicode-bidi:plaintext',
    )
    text.textContent = line
    svg.append(text)
  })
  return new XMLSerializer().serializeToString(svg)
}

export async function generateQRCode(settings: QRSettings): Promise<Blob> {
  const content = qrPayload(settings)
  const QRCode = await import('qrcode')
  const options = {
    errorCorrectionLevel: settings.errorCorrectionLevel,
    margin: 4,
    width,
  }
  try {
    const lines = captionLines(settings, content)
    const height = lines.length ? width + lines.length * lineHeight + 30 : width
    if (settings.format === 'svg') {
      const svg = await QRCode.toString(content, { ...options, type: 'svg' })
      return new Blob([lines.length ? captionedSVG(svg, lines, height) : svg], {
        type: 'image/svg+xml',
      })
    }
    const code = await QRCode.toCanvas(content, options)
    const canvas = lines.length ? document.createElement('canvas') : code
    try {
      if (lines.length) {
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(code, 0, 0)
        ctx.fillStyle = 'black'
        ctx.textAlign = 'center'
        ctx.font = font
        lines.forEach((line, index) =>
          ctx.fillText(line, width / 2, captionBaseline(index)),
        )
      }
      return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(blob)
              : reject(new MessageError('qrPNGExportFailed')),
          'image/png',
        )
      })
    } finally {
      canvas.width = 0
      code.width = 0
    }
  } catch {
    throw new MessageError('qrTheQRCodeCouldNotBe')
  }
}
