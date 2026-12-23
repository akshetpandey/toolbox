import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { shakeWasmInProcess, type WasmshakeTrace } from 'wasmshake-plugin'

export const binary = new URL(
  import.meta.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'),
)
export const glue = new URL(
  import.meta.resolve('onnxruntime-web/ort-wasm-simd-threaded.mjs'),
)
export const models = {
  detector: new URL('../src/assets/sumoocr/sumo-det.onnx', import.meta.url),
  recognizer: new URL('../src/assets/sumoocr/sumo-rec.onnx', import.meta.url),
  background: new URL('../public/models/u2netp.onnx', import.meta.url),
}
export const profileFile = new URL('./onnx-profile.json', import.meta.url)
export function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function fingerprints() {
  return Object.fromEntries(
    Object.entries({ binary, glue, ...models }).map(([name, path]) => [
      name,
      digest(readFileSync(path)),
    ]),
  )
}

export function reduceRuntime(source: Uint8Array, profile: WasmshakeTrace) {
  // Preserve every export and import. Only remove code outside the function trace.
  return shakeWasmInProcess(source, {
    profile,
    keepImports: true,
    trimDataZeros: false,
    pruneIndirectBySig: false,
  }).bytes
}

interface SavedProfile {
  inputs: Record<string, string>
  profile: WasmshakeTrace
  sha256: string
}

export function loadProfile() {
  return JSON.parse(readFileSync(profileFile, 'utf8')) as SavedProfile
}

// A profile is valid only for the exact inputs used during parity testing.
export function verifiedRuntime(saved = loadProfile()) {
  for (const [name, hash] of Object.entries(fingerprints())) {
    if (saved.inputs[name] !== hash) throw new Error(name + ' has changed')
  }
  const source = readFileSync(binary)
  const bytes = reduceRuntime(source, saved.profile)
  if (
    digest(bytes) !== saved.sha256 ||
    !WebAssembly.validate(bytes) ||
    bytes.length >= source.length
  )
    throw new Error('Unverified ONNX output')
  return { bytes, hash: saved.sha256 }
}
