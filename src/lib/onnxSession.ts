import { env, InferenceSession } from 'onnxruntime-web/wasm'
import wasmModuleUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'

export function initializeOnnx(initialize: () => Promise<void>) {
  globalThis.onmessage = ({ data: wasm }: MessageEvent<string>) => {
    env.wasm.numThreads = 1
    env.wasm.wasmPaths = {
      mjs: new URL(wasmModuleUrl, location.href).href,
      wasm,
    }
    void initialize().then(
      () => postMessage('ready'),
      () => postMessage('error'),
    )
  }
}

export async function loadModel(url: string) {
  const response = await fetch(url, { mode: 'same-origin' })
  if (!response.ok) throw new Error('Model unavailable')
  return InferenceSession.create(await response.arrayBuffer(), {
    executionProviders: ['wasm'],
  })
}
