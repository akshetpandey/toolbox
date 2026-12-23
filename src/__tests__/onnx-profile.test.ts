// @vitest-environment node
import { readFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
import { expect, it } from 'vitest'
import {
  binary,
  loadProfile,
  verifiedRuntime,
} from '../../scripts/onnx-profile.ts'

function brotliBytes(bytes: Uint8Array) {
  return brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
  }).length
}

it('reproduces the pinned runtime, preserving the public interface and reducing Brotli bytes', () => {
  const original = readFileSync(binary)
  const { bytes } = verifiedRuntime()
  const full = new WebAssembly.Module(original)
  const profiled = new WebAssembly.Module(bytes)
  expect(WebAssembly.Module.imports(profiled)).toEqual(
    WebAssembly.Module.imports(full),
  )
  expect(WebAssembly.Module.exports(profiled)).toEqual(
    WebAssembly.Module.exports(full),
  )
  expect(brotliBytes(bytes)).toBeLessThan(brotliBytes(original))
}, 20000)

it('rejects stale input and output fingerprints', () => {
  const saved = loadProfile()
  expect(() =>
    verifiedRuntime({
      ...saved,
      inputs: { ...saved.inputs, recognizer: 'old' },
    }),
  ).toThrow('recognizer has changed')
  expect(() => verifiedRuntime({ ...saved, sha256: 'stale' })).toThrow(
    'Unverified ONNX output',
  )
})
