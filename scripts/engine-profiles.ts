import { readFileSync } from 'node:fs'
import type { WasmshakeTrace } from 'wasmshake-plugin'
import { digest, reduceRuntime } from './onnx-profile.ts'

export const sources = {
  ffmpeg: new URL(import.meta.resolve('@ffmpeg/core-mt/wasm')),
  png: new URL(
    import.meta.resolve('libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm'),
  ),
  magick: new URL(import.meta.resolve('@imagemagick/magick-wasm/magick.wasm')),
  archive: new URL(import.meta.resolve('7z-wasm/7zz.wasm')),
  magic: new URL(import.meta.resolve('wasmagic/dist/libmagic-wrapper.wasm')),
  exif: new URL('../src/assets/zeroperl.wasm', import.meta.url),
  pandoc: new URL(import.meta.resolve('pandoc-wasm/pandoc.wasm')),
  typst: new URL(
    import.meta
      .resolve('@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'),
  ),
}
export type EngineKey = keyof typeof sources
export function profilePath(key: EngineKey) {
  return new URL(`./profiles/${key}.json`, import.meta.url)
}
export interface EngineProfile {
  original: string
  sha256: string
  profile: WasmshakeTrace
}
export function compact(
  key: EngineKey,
  record = JSON.parse(readFileSync(profilePath(key), 'utf8')) as EngineProfile,
) {
  const source = readFileSync(sources[key])
  if (digest(source) !== record.original) throw new Error('Engine has changed')
  const bytes = reduceRuntime(source, record.profile)
  if (
    !WebAssembly.validate(bytes) ||
    digest(bytes) !== record.sha256 ||
    bytes.length >= source.length
  )
    throw new Error('Unverified engine')
  return { bytes, hash: record.sha256 }
}
