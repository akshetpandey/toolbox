import type { Plugin } from 'vite'
import { toolPaths } from './src/lib/toolPaths.ts'

interface Engine {
  packages: string[]
  /** Original names of assets emitted at fingerprinted paths. */
  assets?: string[]
  /** Vite emits worker bundles and their assets without the original names. */
  workerAssets?: RegExp
  /** URLs used by engines that resolve their own sidecars. */
  static?: string[]
}

// Chrome's in-memory cache can reject prefetched files this large. Let the
// engine load them on demand, including when imported through a chunk.
const onDemandWasm = new Set([
  'ffmpeg-core.wasm',
  'pandoc.wasm',
  'typst_ts_web_compiler_bg.wasm',
  'zeroperl.wasm',
])

const engines = {
  magick: {
    packages: ['@imagemagick/magick-wasm'],
    assets: ['magick.wasm'],
  },
  png: { packages: ['libimagequant-wasm'] },
  subject: {
    packages: [],
    workerAssets:
      /^assets\/(?:background\.worker|ort-wasm-simd-threaded|ort-profile)-[\w-]{8}\.(?:js|mjs|wasm)$/u,
    static: ['models/u2netp.onnx'],
  },
  exif: { packages: ['@uswriting/exiftool'] },
  media: {
    packages: [],
    workerAssets: /^assets\/media\.worker-[\w-]{8}\.js$/u,
  },
  editPDF: { packages: ['pdf-lib'] },
  renderPDF: {
    packages: ['pdfjs-dist'],
    assets: ['pdf-engines/pdfjs/pdf.worker.min.mjs'],
  },
  ocr: {
    packages: [],
    workerAssets:
      /^assets\/(?:ocr\.worker|ort-wasm-simd-threaded|ort-profile|sumo-det|sumo-rec)-[\w-]{8}\.(?:js|mjs|wasm|onnx)$/u,
  },
  qr: { packages: ['qrcode'] },
  pdfFont: {
    packages: ['@pdf-lib/fontkit'],
    assets: ['pdf-engines/pdfjs/standard_fonts/LiberationSans-Regular.ttf'],
  },
  word: { packages: ['docx'] },
  archive: { packages: ['7z-wasm'], assets: ['7zz.wasm'] },
  zip: { packages: ['fflate'] },
  office: {
    packages: [
      'pandoc-wasm',
      '@bjorn3/browser_wasi_shim',
      '@myriaddreamin/typst.ts',
      '@myriaddreamin/typst-ts-web-compiler',
    ],
  },
  hash: { packages: ['hash-wasm'] },
  mime: { packages: ['wasmagic'], assets: ['libmagic-wrapper.wasm'] },
} satisfies Record<string, Engine>

const toolEngines = {
  imageResize: ['magick'],
  imageCompress: ['magick', 'png'],
  imageConvert: ['magick'],
  imageRedact: ['exif'],
  imageMetadata: ['magick', 'exif'],
  imageCrop: ['magick'],
  imageBatch: ['magick', 'zip'],
  imageBackground: ['subject', 'magick'],
  imageOCR: ['ocr'],
  videoCompress: ['media'],
  videoConvert: ['media'],
  videoTrim: ['media'],
  videoExtract: ['media'],
  videoMetadata: ['media'],
  videoJoin: ['media'],
  audioConvert: ['media'],
  audioTrim: ['media'],
  audioJoin: ['media'],
  pdfEditor: ['editPDF', 'renderPDF', 'pdfFont'],
  pdfMerge: ['editPDF'],
  pdfCompress: ['editPDF'],
  pdfSplit: ['editPDF', 'zip'],
  pdfOrganize: ['editPDF', 'renderPDF'],
  pdfFromImages: ['editPDF'],
  pdfToImages: ['editPDF', 'renderPDF', 'zip'],
  pdfOCR: ['editPDF', 'renderPDF', 'pdfFont', 'ocr'],
  pdfRedact: ['editPDF', 'renderPDF'],
  pdfSign: ['editPDF', 'renderPDF'],
  pdfWatermark: ['editPDF', 'renderPDF'],
  pdfToWord: ['editPDF', 'renderPDF', 'word'],
  documentConvert: ['office', 'archive', 'zip', 'renderPDF'],
  archiveCompress: ['archive'],
  archiveExtract: ['archive'],
  qrCode: ['qr'],
  fileHash: ['hash'],
  fileMetadata: ['mime', 'exif'],
} satisfies Record<keyof typeof toolPaths, (keyof typeof engines)[]>

/** Record the actual hashed assets so runtime hints never import an engine. */
export function toolPrefetchPlugin(startupChunk: string): Plugin {
  return {
    name: 'toolbox-engine-prefetch',
    applyToEnvironment: (env) => env.name === 'client',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const entries = Object.values(bundle)
        const onDemandFiles = new Set(
          entries.flatMap((entry) =>
            entry.type === 'asset' &&
            entry.names.some((name) => onDemandWasm.has(name))
              ? [entry.fileName]
              : [],
          ),
        )
        // Never hint both runtimes, even when a JS chunk references the fallback.
        if (
          entries.some((entry) =>
            entry.fileName.startsWith('assets/ort-profile-'),
          )
        ) {
          for (const entry of entries)
            if (
              /^assets\/ort-wasm-simd-threaded-[\w-]{8}\.wasm$/u.test(
                entry.fileName,
              )
            )
              onDemandFiles.add(entry.fileName)
        }
        const appShell = new Set<string>()
        const addShellChunk = (file: string) => {
          const chunk = bundle[file]
          if (appShell.has(file) || chunk?.type !== 'chunk') return
          appShell.add(file)
          for (const dep of chunk.imports) addShellChunk(dep)
        }
        for (const entry of entries) {
          // Vite can reference the shell directly after removing the empty
          // HTML entry chunk, in which case the shell is not marked isEntry.
          if (
            entry.type === 'chunk' &&
            (entry.isEntry || entry.name === startupChunk)
          )
            addShellChunk(entry.fileName)
        }
        const profileWorker = entries.find((entry) =>
          /^assets\/engine\.worker-[\w-]{8}\.js$/u.test(entry.fileName),
        )
        const assetsByEngine = new Map<string, Set<string>>()
        for (const [key, engine] of Object.entries<Engine>(engines)) {
          const profileKey = key === 'mime' ? 'magic' : key
          const profile = entries.find((entry) =>
            entry.fileName.startsWith('assets/' + profileKey + '-profile-'),
          )
          const officeProfiles =
            key === 'office' &&
            ['pandoc', 'typst'].every((name) =>
              entries.some((entry) =>
                entry.fileName.startsWith('assets/' + name + '-profile-'),
              ),
            )
          if (profile || officeProfiles) {
            // The stock JS can embed a complete WASM module (PNG). Hint the
            // worker instead. Office and ExifTool binaries stay on demand.
            const hints = new Set<string>()
            if (profileWorker) hints.add(profileWorker.fileName)
            if (profile && key !== 'exif') hints.add(profile.fileName)
            assetsByEngine.set(key, hints)
            continue
          }
          const files = new Set(engine.static)
          const addChunk = (file: string) => {
            const chunk = bundle[file]
            if (
              appShell.has(file) ||
              files.has(file) ||
              chunk?.type !== 'chunk'
            )
              return
            // Locale-only chunks are UI assets even when engines use their messages.
            if (
              chunk.moduleIds.length > 0 &&
              chunk.moduleIds.every((id) => id.includes('/src/i18n/'))
            )
              return
            files.add(file)
            for (const dep of chunk.imports) addChunk(dep)
            for (const asset of chunk.viteMetadata?.importedAssets ?? [])
              files.add(asset)
          }
          for (const entry of entries) {
            if (entry.type === 'chunk') {
              if (
                entry.moduleIds.some((id) =>
                  engine.packages.some((pkg) =>
                    id.includes(`/node_modules/${pkg}/`),
                  ),
                )
              )
                addChunk(entry.fileName)
            } else if (
              engine.assets?.some((name) => entry.names.includes(name)) ||
              engine.workerAssets?.test(entry.fileName)
            ) {
              files.add(entry.fileName)
            }
          }
          assetsByEngine.set(key, files)
        }
        const manifest = Object.fromEntries(
          Object.entries(toolEngines).map(([tool, keys]) => [
            toolPaths[tool as keyof typeof toolPaths],
            [
              ...new Set(
                keys.flatMap((key) => [...(assetsByEngine.get(key) ?? [])]),
              ),
            ]
              .filter((file) => !onDemandFiles.has(file))
              .sort(),
          ]),
        )
        this.emitFile({
          type: 'asset',
          fileName: 'tool-engine-prefetch.json',
          source: JSON.stringify(manifest),
        })
      },
    },
  }
}
