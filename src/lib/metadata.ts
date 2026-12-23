import { runProfile } from './engineProfile'
import { MessageError } from '@/i18n/MessageError'
import { workspaceEnglish as english } from '@/i18n/workspaceMessages'
import zeroperlWasmUrl from '@/assets/zeroperl.wasm?url'
import type { parseMetadata, writeMetadata } from '@uswriting/exiftool'
import type { WASMagic } from 'wasmagic'
import type { md5 } from 'hash-wasm'
import type { sha1 } from 'hash-wasm'
import type { sha256 } from 'hash-wasm'

let _parseMetadata: typeof parseMetadata | null = null
let _writeMetadata: typeof writeMetadata | null = null
let _md5: typeof md5 | null = null
let _sha1: typeof sha1 | null = null
let _sha256: typeof sha256 | null = null
let zeroperlWasm: Promise<ArrayBuffer> | undefined

async function fetchExifAsset(...[input, init]: unknown[]) {
  if (typeof input !== 'string' || !input.endsWith('zeroperl.wasm'))
    return fetch(input as RequestInfo | URL, init as RequestInit)

  // ZeroPerl holds its WASM weakly. Keep the bytes for this page so a collected
  // runtime can read them again, and share any download already in progress.
  zeroperlWasm ??= fetch(zeroperlWasmUrl, init as RequestInit)
    .then((response) => {
      if (!response.ok)
        throw new Error(
          `ExifTool WASM download failed (HTTP ${response.status})`,
        )
      return response.arrayBuffer()
    })
    .catch((error: unknown) => {
      zeroperlWasm = undefined
      throw error
    })

  return new Response(await zeroperlWasm, {
    headers: { 'Content-Type': 'application/wasm' },
  })
}

// Lazy load EXIF tool library
async function loadExifTool(): Promise<{
  parseMetadata: typeof parseMetadata
  writeMetadata: typeof writeMetadata
}> {
  if (!_parseMetadata || !_writeMetadata) {
    console.log('📋 Metadata: Loading exiftool library...')
    const exifModule = await import('@uswriting/exiftool')
    _parseMetadata = exifModule.parseMetadata
    _writeMetadata = exifModule.writeMetadata
    console.log('📋 Metadata: exiftool library loaded successfully')
  }
  return { parseMetadata: _parseMetadata, writeMetadata: _writeMetadata }
}

// Lazy load hash-wasm
async function loadHashWasm(): Promise<{
  md5: typeof md5
  sha1: typeof sha1
  sha256: typeof sha256
}> {
  if (!_md5 || !_sha1 || !_sha256) {
    console.log('📋 Metadata: Loading hash-wasm library...')
    const hashModule = await import('./hashFunctions')
    _md5 = hashModule.md5
    _sha1 = hashModule.sha1
    _sha256 = hashModule.sha256
    console.log('📋 Metadata: hash-wasm library loaded successfully')
  }
  return { md5: _md5, sha1: _sha1, sha256: _sha256 }
}

// Interface for EXIF metadata
export type ExifMetadata = Record<string, string | number | boolean | null>

// Interface for file metadata from wasmagic
export interface FileMetadata {
  mimeType: string
  description: string
  extension?: string
  size: number
  name: string
}

// Interface for file hash results
export interface FileHashes {
  md5: string
  sha1: string
  sha256: string
}

// Keep the WASM URL with its matching engine and out of shared metadata code.
let magicInstance: Promise<WASMagic> | undefined

function initMagic() {
  magicInstance ??= Promise.all([
    import('wasmagic'),
    import('wasmagic/dist/libmagic-wrapper.wasm?url'),
  ])
    .then(([{ WASMagic }, wasm]) =>
      WASMagic.create({ locateFile: () => wasm.default }),
    )
    .catch((error: unknown) => {
      magicInstance = undefined
      throw error
    })
  return magicInstance
}

// Extract EXIF metadata from a file
export const extractExifMetadata = async (
  file: File,
  onProgress?: (isLoading: boolean) => void,
): Promise<ExifMetadata> => {
  console.log('📋 Metadata: Starting EXIF metadata extraction for', file.name)
  onProgress?.(true)

  try {
    const metadata = await runProfile('exif', { file, write: false })
    if (metadata && !(metadata instanceof Blob)) return metadata
    const { parseMetadata } = await loadExifTool()

    const exifResult = await parseMetadata(file, {
      args: ['-json'],
      transform: (data) => JSON.parse(data) as ExifMetadata[],
      fetch: fetchExifAsset,
    })
    console.log('📋 Metadata: EXIF metadata extraction successful', exifResult)

    // Extract data from the result if successful
    const exifData = exifResult.success ? exifResult.data[0] : {}
    return exifData
  } catch (error) {
    console.error('📋 Metadata: Error extracting EXIF metadata:', error)
    return {}
  } finally {
    onProgress?.(false)
  }
}

// Extract file metadata using wasmagic
export const extractFileMetadata = async (
  file: File,
): Promise<FileMetadata> => {
  console.log('📋 Metadata: Starting file metadata extraction for', {
    name: file.name,
    size: file.size,
    type: file.type,
    lastModified: file.lastModified,
  })

  try {
    // Read the first 8KB of the file for magic byte detection
    const buffer = await file.slice(0, 8192).arrayBuffer()
    const bytes = new Uint8Array(buffer)

    console.log('📋 Metadata: File buffer info', {
      bufferSize: buffer.byteLength,
      firstBytes: Array.from(bytes.slice(0, 16))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' '),
      magicSignature: Array.from(bytes.slice(0, 4))
        .map((b) => String.fromCharCode(b))
        .join(''),
    })

    // Detect using wasmagic
    const trial = await runProfile('magic', bytes)
    const magic = trial ? undefined : await initMagic()
    const mimeType = trial?.mimeType ?? magic?.getMime(bytes)
    const description = trial?.description ?? magic?.detect(bytes)

    console.log('📋 Metadata: WASMagic detection results', {
      originalFileType: file.type,
      detectedMimeType: mimeType,
      detectedDescription: description,
      fallbackMimeType: mimeType ?? 'application/octet-stream',
      fallbackDescription: description ?? english('metadataUnknownFileType'),
    })

    const finalMimeType = mimeType ?? 'application/octet-stream'
    const finalDescription = description ?? english('metadataUnknownFileType')

    console.log('📋 Metadata: File metadata extraction successful', {
      mimeType: finalMimeType,
      description: finalDescription,
      size: file.size,
      name: file.name,
    })

    return {
      mimeType: finalMimeType,
      description: finalDescription,
      size: file.size,
      name: file.name,
    }
  } catch (error) {
    console.error('📋 Metadata: Error extracting file metadata:', error)
    return {
      mimeType: 'application/octet-stream',
      description: english('metadataUnknownFileType'),
      size: file.size,
      name: file.name,
    }
  }
}

// Strip metadata from files using ExifTool
export const stripFileMetadata = async (file: File): Promise<Blob> => {
  console.log('📋 Metadata: Starting metadata stripping for', file.name)

  try {
    const stripped = await runProfile('exif', { file, write: true })
    if (stripped instanceof Blob) return stripped
    const { writeMetadata } = await loadExifTool()

    // Use ExifTool to strip all metadata while preserving ICC color profiles.
    // The -all= tag removes all metadata; --icc_profile:all preserves ICC
    // profiles which are needed for correct color rendering. Without this,
    // exiftool emits "Warning: ICC_Profile deleted" which the WASM wrapper
    // treats as an error, causing the operation to fail entirely.
    const result = await writeMetadata(
      file,
      {},
      {
        args: ['-all=', '--icc_profile:all'],
        fetch: fetchExifAsset,
      },
    )

    console.log('📋 Metadata: Metadata stripping result', result)
    if (!result.success) {
      throw new Error(result.error || 'Failed to strip metadata')
    }
    if (!result.data?.byteLength) {
      throw new MessageError('metadataMetadataStrippingReturnedNoFileData')
    }

    console.log('📋 Metadata: Metadata stripping successful')
    return new Blob([result.data], { type: file.type })
  } catch (error) {
    console.error('📋 Metadata: Error stripping metadata:', error)
    throw error
  }
}

// Calculate file hashes (MD5, SHA1, SHA256)
export const calculateFileHashes = async (
  file: File,
  onProgress?: (progress: number) => void,
): Promise<FileHashes> => {
  console.log('📋 Metadata: Starting hash calculation for', file.name)

  try {
    const { md5, sha1, sha256 } = await loadHashWasm()

    const buffer = await file.arrayBuffer()
    const data = new Uint8Array(buffer)

    onProgress?.(25)

    // Calculate hashes using hash-wasm for better performance and MD5 support
    const [md5Hash, sha1Hash, sha256Hash] = await Promise.all([
      md5(data),
      sha1(data),
      sha256(data),
    ])

    const result = {
      md5: md5Hash,
      sha1: sha1Hash,
      sha256: sha256Hash,
    }

    console.log('📋 Metadata: Hash calculation successful', result)
    onProgress?.(100)

    return result
  } catch (error) {
    console.error('📋 Metadata: Error calculating file hashes:', error)
    return {
      md5: 'Error',
      sha1: 'Error',
      sha256: 'Error',
    }
  }
}

// Format file size helper
export { formatFileSize } from '@/lib/shared'
