// @vitest-environment node
import { readFileSync } from 'node:fs'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import {
  compact,
  profilePath,
  sources,
  type EngineProfile,
  type EngineKey,
} from '../../scripts/engine-profiles.ts'
import { compactEncoder, readEncoder } from '../../scripts/mp3-profile.ts'

function verify(source: Uint8Array, candidate: Uint8Array) {
  const full = new WebAssembly.Module(source.slice())
  const small = new WebAssembly.Module(candidate.slice())
  expect(WebAssembly.Module.imports(small)).toEqual(
    WebAssembly.Module.imports(full),
  )
  expect(WebAssembly.Module.exports(small)).toEqual(
    WebAssembly.Module.exports(full),
  )
  const br = (data: Uint8Array) =>
    brotliCompressSync(data, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
    }).length
  const gz = (data: Uint8Array) => gzipSync(data, { level: 9 }).length
  expect(br(candidate)).toBeLessThan(br(source))
  expect(gz(candidate)).toBeLessThan(gz(source))
}
it.each(Object.keys(sources) as EngineKey[])(
  'preserves the %s ABI and shrinks both encodings',
  (key) => {
    verify(readFileSync(sources[key]), compact(key).bytes)
  },
  60000,
)

it('preserves the nested worker ABI and round trips its WASM literal', () => {
  const stock = readEncoder()
  const profiled = readEncoder(compactEncoder())
  verify(stock.bytes, profiled.bytes)
  expect(profiled.renderWorker(stock.bytes)).toBe(
    stock.renderWorker(stock.bytes),
  )
})
it('rejects stale source and output fingerprints', () => {
  const record = JSON.parse(
    readFileSync(profilePath('magic'), 'utf8'),
  ) as EngineProfile
  expect(() => compact('magic', { ...record, original: 'old' })).toThrow(
    'Engine has changed',
  )
  expect(() => compact('magic', { ...record, sha256: 'old' })).toThrow(
    'Unverified engine',
  )
})
