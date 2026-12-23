import stockUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { reportError } from './errorReporting'

// Remember a failed profile across tools for this page only. A reload can
// pick up a new release. Never store a user's input or send it to monitoring.
let profile = import.meta.env.ONNX_PROFILE as string | undefined

type Input = ImageBitmap | Float32Array
export class InferenceError extends Error {
  constructor(
    readonly starting: boolean,
    readonly timeout = false,
  ) {
    super('ONNX worker failed')
  }
}

function request<T>(
  worker: Worker,
  data: string | Input,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void,
) {
  const starting = typeof data === 'string'
  return new Promise<T>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.onmessage = null
      worker.onmessageerror = null
      worker.onerror = null
    }
    const abort = () => {
      finish()
      reject(new DOMException('Stopped', 'AbortError'))
    }
    const fail = (timeout = false) => {
      finish()
      reject(new InferenceError(starting, timeout))
    }
    // Limit stalls without timing out a long page that is still making progress.
    let timer = setTimeout(() => fail(true), starting ? 30_000 : 120_000)
    if (signal?.aborted) {
      abort()
      return
    }
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      fail()
    }
    worker.onmessageerror = () => fail()
    worker.onmessage = ({
      data: reply,
    }: MessageEvent<'ready' | 'error' | number | T>) => {
      if (reply === 'error' || starting !== (reply === 'ready')) fail()
      else if (typeof reply === 'number') {
        clearTimeout(timer)
        timer = setTimeout(() => fail(true), 120_000)
        onProgress?.(reply)
      } else {
        finish()
        resolve(reply as T)
      }
    }
    try {
      // OCR can recreate a transferred bitmap from the same page. Keep the
      // caller's normalized background tensor intact for a possible retry.
      worker.postMessage(
        data,
        typeof data === 'string' || data instanceof Float32Array ? [] : [data],
      )
    } catch {
      fail()
    }
  })
}

// A worker owns one ORT singleton. A trap can poison both its session and
// memory, so retry the whole operation once in a new worker with stock WASM.
export async function createOnnxWorker<T>(
  create: () => Worker,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void,
) {
  let worker: Worker | undefined
  let candidate = profile
  function terminate() {
    worker?.terminate()
    worker = undefined
  }
  async function attempt(): Promise<void>
  async function attempt(operation: (active: Worker) => Promise<T>): Promise<T>
  async function attempt(
    operation?: (active: Worker) => Promise<T>,
  ): Promise<T | void> {
    for (;;) {
      signal?.throwIfAborted()
      try {
        if (!worker) {
          worker = create()
          const url = candidate
            ? import.meta.env.BASE_URL + candidate
            : stockUrl
          await request(worker, new URL(url, location.href).href, signal)
        }
        if (operation) return await operation(worker)
        return
      } catch (error) {
        terminate()
        if (signal?.aborted || !(error instanceof InferenceError)) throw error
        if (!candidate) {
          reportError(error, 'onnx.full')
          throw error
        }
        profile = undefined
        candidate = undefined
        reportError(
          error,
          error.starting ? 'onnx.profile.load' : 'onnx.profile.run',
        )
      }
    }
  }
  await attempt()
  return {
    run: (input: () => Input | Promise<ImageBitmap>) =>
      attempt(async (active) => {
        signal?.throwIfAborted()
        const data = await input()
        try {
          return await request<T>(active, data, signal, onProgress)
        } finally {
          if (!(data instanceof Float32Array)) data.close()
        }
      }),
    terminate,
  }
}
