import type { EngineRequest, EngineJobs } from './engineProfile'

async function execute(
  job: EngineRequest,
): Promise<EngineJobs[typeof job.engine]['output']> {
  switch (job.engine) {
    case 'png': {
      const { default: init, ImageQuantizer } =
        await import('libimagequant-wasm/wasm/libimagequant_wasm.js')
      await init({ module_or_path: job.url })
      const bytes = new Uint8Array(await job.input.file.arrayBuffer())
      const encoder = new ImageQuantizer()
      try {
        // Match the stock quantizer's settings, including APNG frame handling.
        encoder.setSpeed(3)
        encoder.setQuality(0, job.input.quality)
        encoder.setMaxColors(256)
        const result = animated(bytes)
          ? encoder.quantizePngAnimation(bytes, 0.7, undefined, 'safe')
          : encoder.quantizePng(bytes, 0.7, 'safe')
        if (!result?.pngBytes.length) throw new Error()
        return new Blob([result.pngBytes], { type: 'image/png' })
      } finally {
        encoder.free()
      }
    }
    case 'magick': {
      const { ImageMagickProcessor, loadImageMagick } =
        await import('./imagemagick')
      const processor = new ImageMagickProcessor(
        () => loadImageMagick(job.url),
        true,
      )
      const input = job.input
      switch (input.action) {
        case 'extractMetadata':
          return processor.extractMetadata(...input.args)
        case 'resizeImage':
          return processor.resizeImage(...input.args)
        case 'previewImage':
          return processor.previewImage(...input.args)
        case 'transformImage':
          return processor.transformImage(...input.args)
        case 'removeBackgroundColor':
          return processor.removeBackgroundColor(...input.args)
        case 'compressToSize':
          return processor.compressToSize(...input.args)
        case 'convertImage':
          return processor.convertImage(...input.args)
        case 'compressImage':
          return processor.compressImage(...input.args)
      }
      break
    }
    case 'archive': {
      const { ArchiveProcessor, extractZipEntries } = await import('./archive')
      const input = job.input
      if (input.action === 'media')
        return extractZipEntries(input.zipBytes, job.url)
      const processor = new ArchiveProcessor()
      await processor.init(job.url)
      if (input.action === 'compress')
        return processor.compress(input.files, input.format, input.name)
      return processor.decompress(
        input.bytes,
        input.name,
        undefined,
        input.password,
      )
    }
    case 'magic': {
      const { WASMagic } = await import('wasmagic')
      const magic = await WASMagic.create({ locateFile: () => job.url })
      return {
        mimeType: magic.getMime(job.input),
        description: magic.detect(job.input),
      }
    }
    case 'exif': {
      const { parseMetadata, writeMetadata } =
        await import('@uswriting/exiftool')
      // ZeroPerl 1.0.10 checks for both globals before honoring its fetch
      // option. Without them it tries node:fs in a browser worker. This
      // one-shot realm runs only this job and is discarded after the reply.
      Object.defineProperties(globalThis, {
        window: { value: globalThis, configurable: true },
        document: { value: {}, configurable: true },
      })
      try {
        const fetchAsset = (...[input, init]: unknown[]) =>
          fetch(
            typeof input === 'string' && input.endsWith('zeroperl.wasm')
              ? job.url
              : (input as RequestInfo | URL),
            init as RequestInit,
          )
        const { file, write } = job.input
        if (write) {
          const result = await writeMetadata(
            file,
            {},
            { args: ['-all=', '--icc_profile:all'], fetch: fetchAsset },
          )
          if (!result.success || !result.data?.byteLength) throw new Error()
          return new Blob([result.data], { type: file.type })
        }
        const result = await parseMetadata(file, {
          args: ['-json'],
          transform: (data) =>
            JSON.parse(data) as import('./metadata').ExifMetadata[],
          fetch: fetchAsset,
        })
        if (!result.success || !result.data[0]) throw new Error()
        return result.data[0]
      } finally {
        Reflect.deleteProperty(globalThis, 'window')
        Reflect.deleteProperty(globalThis, 'document')
      }
    }
    case 'pandoc': {
      const { createPandocInstance } = await import('pandoc-wasm/core')
      const response = await fetch(job.url)
      if (!response.ok) throw new Error()
      const { convert } = await createPandocInstance(
        await response.arrayBuffer(),
      )
      const { options, name, source } = job.input
      const { stdout, files } = await convert(options, null, { [name]: source })
      if (!stdout) throw new Error()
      const media = files?.['media.zip']
      if (media !== undefined && !(media instanceof Blob)) throw new Error()
      const resources: Record<string, Blob> = {}
      if (media) resources['media.zip'] = media
      return { stdout, files: resources, stderr: '' }
    }
    case 'typst': {
      const { compileTypstToPDF } = await import('./typst')
      const pdf = await compileTypstToPDF(
        job.input.source,
        job.input.files,
        job.url,
      )
      if (new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-')
        throw new Error()
      return pdf
    }
  }
  throw new Error()
}

function animated(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (
    let offset = 8;
    offset + 8 <= bytes.length;
    offset += 12 + view.getUint32(offset)
  ) {
    const type = view.getUint32(offset + 4)
    if (type === 0x6163544c) return true // acTL
    if (type === 0x49444154 || type === 0x49454e44) break // IDAT, IEND
  }
  return false
}

// Return no diagnostics, paths or document contents on failure.
globalThis.onmessage = ({ data }: MessageEvent<EngineRequest>) => {
  // Allow queued wasm-bindgen cleanup to run before declaring success.
  void execute(data)
    .then(async (result) => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      postMessage({ ok: true, result })
    })
    .catch(() => postMessage({ ok: false }))
}
