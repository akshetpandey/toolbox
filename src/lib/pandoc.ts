import { MessageError } from '@/i18n/MessageError'
import { runProfile } from './engineProfile'

export interface ConversionOptions {
  from: string
  to: string
  standalone?: boolean
  additionalArgs?: string[]
}

export interface ConversionResult {
  success: boolean
  output?: Blob | string
  error?: string
}

export interface OfficeFile {
  id: string
  file: File
  name: string
  size: number
  type: string
}

async function normalizeWorkbook(file: File): Promise<Blob> {
  const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const relationships = 'xl/_rels/workbook.xml.rels'
  const parts = unzipSync(bytes, {
    filter: ({ name }) =>
      name === relationships || /^xl\/worksheets\/[^/]+\.xml$/u.test(name),
  })
  const updates: Record<string, Uint8Array> = {}
  for (const [name, part] of Object.entries(parts)) {
    const xml = strFromU8(part)
    if (name === relationships) {
      // The XLSX reader prefixes targets with xl/, even if they are rooted.
      const normalized = xml.replace(/(\bTarget\s*=\s*["'])\/xl\//gu, '$1')
      if (normalized !== xml) updates[name] = strToU8(normalized)
    } else if (xml.includes('inlineStr')) {
      const sheet = new DOMParser().parseFromString(xml, 'application/xml')
      const namespace = sheet.documentElement.namespaceURI
      const cells = Array.from(sheet.getElementsByTagNameNS(namespace, 'c'))
      let changed = false
      for (const cell of cells) {
        if (cell.getAttribute('t') !== 'inlineStr') continue
        const inline = Array.from(cell.children).find(
          (child) => child.localName === 'is',
        )
        if (!inline) continue
        // The reader understands cached string values but drops inline text.
        // Move the visible text to a value in this temporary conversion copy.
        const value = sheet.createElementNS(namespace, 'v')
        value.textContent = Array.from(
          inline.getElementsByTagNameNS(namespace, 't'),
        )
          .filter((text) => text.parentElement?.localName !== 'rPh')
          .map((text) => text.textContent)
          .join('')
        cell.setAttribute('t', 'str')
        inline.replaceWith(value)
        changed = true
      }
      if (changed)
        updates[name] = strToU8(new XMLSerializer().serializeToString(sheet))
    }
  }
  if (!Object.keys(updates).length) return file

  const files = { ...unzipSync(bytes), ...updates }
  return new Blob([zipSync(files, { level: 1 }).slice()], { type: file.type })
}

/**
 * Convert an office document to PDF using pandoc-wasm + typst.
 * Pipeline: input format → (pandoc) → typst markup → (typst WASM) → PDF
 */
export async function convertOfficeToPDF(
  file: File,
  paper: 'a4' | 'us-letter' = 'us-letter',
): Promise<ConversionResult> {
  try {
    const inputFormat = getOfficePdfInputFormat(file.name)
    if (!inputFormat) {
      throw new MessageError('pandocUnsupportedFileFormatChooseADOCX')
    }

    const source = inputFormat === 'xlsx' ? await normalizeWorkbook(file) : file
    // Step 1: Convert the office document to Typst markup via pandoc.
    // Use extract-media with a .zip extension so pandoc bundles embedded
    // images into a single zip file (directory mode is broken in pandoc-wasm
    // because its WASI filesystem iteration doesn't traverse subdirectories).
    const options = {
      from: inputFormat,
      to: 'typst',
      standalone: true,
      variables: { papersize: paper },
      'input-files': [file.name],
      'extract-media': 'media.zip',
    }
    const typstResult =
      (await runProfile('pandoc', { options, name: file.name, source })) ??
      (await (
        await import('pandoc-wasm')
      ).convert(options, null, { [file.name]: source }))

    if (!typstResult.stdout) {
      throw new Error(
        'Conversion to Typst failed — no output received' +
          (typstResult.stderr ? `: ${typstResult.stderr}` : ''),
      )
    }

    // Step 2: Extract embedded media from the zip pandoc produced.
    // pandoc puts images into media.zip (e.g. media/image1.png) and
    // the typst output references them as ./media/image1.png.
    const resourceFiles: Record<string, Uint8Array> = {}

    const mediaZip = typstResult.files?.['media.zip']
    if (mediaZip instanceof Blob && mediaZip.size > 0) {
      const zipBytes = new Uint8Array(await mediaZip.arrayBuffer())
      const media = await runProfile('archive', { action: 'media', zipBytes })
      const entries =
        media && !(media instanceof Uint8Array) && !Array.isArray(media)
          ? media
          : await (await import('./archive')).extractZipEntries(zipBytes)
      for (const [path, data] of Object.entries(entries)) {
        resourceFiles[path] = data
        // Also register with ./ prefix since pandoc may reference as ./media/…
        if (!path.startsWith('./')) {
          resourceFiles[`./${path}`] = data
        }
      }
    }

    // Step 3: Compile the Typst markup to PDF
    const pdfData =
      (await runProfile('typst', {
        source: typstResult.stdout,
        files: resourceFiles,
      })) ??
      (await (
        await import('./typst')
      ).compileTypstToPDF(typstResult.stdout, resourceFiles))

    const pdfBlob = new Blob([pdfData.slice()], {
      type: 'application/pdf',
    })

    return {
      success: true,
      output: pdfBlob,
    }
  } catch (error) {
    console.error('Office to PDF conversion error:', error)
    return {
      success: false,
      error:
        error instanceof Error ? error.message : 'Unknown conversion error',
    }
  }
}

/**
 * Convert an office document to another format using pandoc-wasm
 */
export async function convertOfficeDocument(
  file: File,
  options: ConversionOptions,
): Promise<ConversionResult> {
  try {
    // Build pandoc options object
    const pandocOptions: Record<string, unknown> = {
      from: options.from,
      to: options.to,
      'input-files': [file.name],
    }

    if (options.standalone) {
      pandocOptions.standalone = true
    }

    const { convert } = await import('pandoc-wasm')

    // Parse additional args into options
    if (options.additionalArgs) {
      for (let i = 0; i < options.additionalArgs.length; i++) {
        const arg = options.additionalArgs[i]
        if (arg.startsWith('--')) {
          const eqIndex = arg.indexOf('=')
          if (eqIndex !== -1) {
            pandocOptions[arg.slice(2, eqIndex)] = arg.slice(eqIndex + 1)
          } else if (
            i + 1 < options.additionalArgs.length &&
            !options.additionalArgs[i + 1].startsWith('--')
          ) {
            pandocOptions[arg.slice(2)] = options.additionalArgs[++i]
          } else {
            pandocOptions[arg.slice(2)] = true
          }
        }
      }
    }

    const result = await convert(pandocOptions, null, {
      [file.name]: file,
    })

    if (result.stdout) {
      return {
        success: true,
        output: result.stdout,
      }
    } else {
      throw new MessageError('pandocConversionFailedNoOutputReceived')
    }
  } catch (error) {
    console.error('Office document conversion error:', error)
    return {
      success: false,
      error:
        error instanceof Error ? error.message : 'Unknown conversion error',
    }
  }
}

/**
 * Get supported input formats for office documents
 */
export function getSupportedInputFormats(): string[] {
  return [
    'docx',
    'doc',
    'pptx',
    'ppt',
    'xlsx',
    'xls',
    'odt',
    'odp',
    'ods',
    'rtf',
  ]
}

/**
 * Get supported output formats
 */
export function getSupportedOutputFormats(): string[] {
  return ['pdf', 'html', 'markdown', 'docx', 'odt', 'txt', 'epub', 'latex']
}

/**
 * Check if a file is a supported office document
 */
export function isOfficeFile(file: File): boolean {
  const extension = file.name.toLowerCase().split('.').pop()
  return getSupportedInputFormats().includes(extension ?? '')
}

/**
 * Create an OfficeFile object from a File
 */
export function createOfficeFile(file: File): OfficeFile {
  return {
    id: `${file.name}-${file.size}-${Date.now()}`,
    file,
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
  }
}

/**
 * Get appropriate output filename with extension
 */
export function getOutputFilename(
  originalName: string,
  outputFormat: string,
): string {
  const baseName = originalName.replace(/\.[^/.]+$/, '')
  const extensions: Record<string, string> = {
    pdf: 'pdf',
    html: 'html',
    markdown: 'md',
    docx: 'docx',
    odt: 'odt',
    txt: 'txt',
    epub: 'epub',
    latex: 'tex',
  }

  const extension = extensions[outputFormat] || outputFormat
  return `${baseName}.${extension}`
}

export const officePdfInputFormats = ['docx', 'pptx', 'xlsx'] as const

export function getOfficePdfInputFormat(filename: string) {
  const ext = filename.toLowerCase().split('.').pop()
  return officePdfInputFormats.find((format) => format === ext)
}
