import { readFileSync } from 'node:fs'
import { parseAst } from 'vite'
import { digest, reduceRuntime } from './onnx-profile.ts'
import type { EngineProfile } from './engine-profiles.ts'

export const mp3Entry = new URL(import.meta.resolve('@mediabunny/mp3-encoder'))
export const mp3Profile = new URL('./profiles/lame.json', import.meta.url)

interface Literal {
  start: number
  end: number
  text: string
}
function* literals(value: unknown): Generator<Literal> {
  if (!value || typeof value !== 'object') return
  const node = value as {
    type?: string
    start: number
    end: number
    value?: unknown
  }
  if (node.type === 'Literal' && typeof node.value === 'string')
    yield { ...node, text: node.value }
  if (node.type === 'TemplateElement') {
    const text = (node.value as { cooked?: string }).cooked
    if (text) yield { start: node.start - 1, end: node.end + 1, text }
  }
  for (const child of Object.values(value)) yield* literals(child)
}
function unique(script: string, test: (text: string) => boolean) {
  const matches = [...literals(parseAst(script))].filter((node) =>
    test(node.text),
  )
  if (matches.length !== 1) throw new Error('Unexpected MP3 encoder layout')
  return matches[0]
}

// Escape only JS delimiters and line endings. JSON escaping every control
// byte expands the nested worker even when the WASM binary is smaller.
const quote = (s: string) =>
  "'" +
  s
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n')
    .replaceAll(/\x00(?=\d)/g, '\\x00')
    .replaceAll('\0', '\\0') +
  "'"

// The package ships an inline worker containing one Latin-1 WASM literal.
// Parse both JS layers without evaluating vendor code or matching minified names.
export function readEncoder(source = readFileSync(mp3Entry, 'utf8')) {
  const worker = unique(source, (text) =>
    text.includes('WebAssembly.instantiate'),
  )
  const wasm = unique(worker.text, (text) => text.startsWith('\0asm'))
  const bytes = Buffer.from(wasm.text, 'latin1')
  function renderWorker(binary: Uint8Array) {
    return (
      worker.text.slice(0, wasm.start) +
      quote(Buffer.from(binary).toString('latin1')) +
      worker.text.slice(wasm.end)
    )
  }
  function render(binary: Uint8Array) {
    return (
      source.slice(0, worker.start) +
      quote(renderWorker(binary)) +
      source.slice(worker.end)
    )
  }
  return { bytes, source, worker: worker.text, renderWorker, render }
}

export function compactEncoder() {
  const { source, bytes, render } = readEncoder()
  const record = JSON.parse(readFileSync(mp3Profile, 'utf8')) as EngineProfile
  if (digest(Buffer.from(source)) !== record.original)
    throw new Error('MP3 encoder changed')
  const reduced = reduceRuntime(bytes, record.profile)
  const result = render(reduced)
  if (
    !WebAssembly.validate(reduced) ||
    digest(Buffer.from(result)) !== record.sha256 ||
    !readEncoder(result).bytes.equals(reduced)
  )
    throw new Error('Unverified MP3 encoder')
  return result
}
