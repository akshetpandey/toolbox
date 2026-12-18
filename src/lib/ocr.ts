import { message } from '@/i18n/messages'
import type { LocalizedMessage } from '@/i18n/messages'
import { MessageError } from '@/i18n/MessageError'
import { readingOrder } from './ocr-layout'
import type { OCRLine } from './ocr-layout'

function abortable<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () =>
      reject(
        new MessageError(
          signal.reason instanceof DOMException &&
            signal.reason.name === 'TimeoutError'
            ? 'ocrEngineTimedOut'
            : 'ocrStopped',
        ),
      )
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort))
  })
}

type OCRReply = 'ready' | 'error' | number | OCRLine[]

/** The caller processes one page at a time and terminates in a finally block. */
export async function createOCRWorker(
  signal: AbortSignal,
  onStatus?: (message: LocalizedMessage) => void,
) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./ocr.worker.ts', import.meta.url), {
    type: 'module',
  })
  function nextResult(starting = false) {
    return new Promise<OCRLine[]>((resolve, reject) => {
      const fail = () =>
        reject(
          new MessageError(
            starting
              ? 'ocrEngineCouldNotLoad'
              : 'pDFActionYourFileCouldNotBeProcessed',
          ),
        )
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<OCRReply>) => {
        if (data === 'error') fail()
        else if (typeof data === 'number') {
          if (!signal.aborted)
            onStatus?.(message('ocrRecognizingText', { percent: data }))
        } else resolve(data === 'ready' ? [] : data)
      }
    })
  }
  try {
    await abortable(
      nextResult(true),
      AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    )
  } catch (error) {
    worker.terminate()
    throw error
  }
  return {
    async recognize(canvas: HTMLCanvasElement) {
      signal.throwIfAborted()
      const bitmap = await createImageBitmap(canvas)
      try {
        signal.throwIfAborted()
        onStatus?.(message('ocrRecognizingText', { percent: 0 }))
        const result = nextResult()
        worker.postMessage(bitmap, [bitmap])
        return readingOrder(await abortable(result, signal))
      } finally {
        bitmap.close()
      }
    },
    terminate: () => worker.terminate(),
  }
}

export async function recognizeImageText(
  preview: string,
  signal: AbortSignal,
  onStatus: (message: LocalizedMessage) => void,
) {
  signal.throwIfAborted()
  const image = new Image()
  image.src = preview
  await abortable(image.decode(), signal)
  signal.throwIfAborted()
  const scale = Math.min(
    1,
    6000 / Math.max(image.width, image.height),
    Math.sqrt(12_000_000 / (image.width * image.height)),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  let worker: Awaited<ReturnType<typeof createOCRWorker>> | undefined
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new MessageError('ocrImageRenderingIsUnavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    worker = await createOCRWorker(signal, onStatus)
    const rows = await worker.recognize(canvas)
    signal.throwIfAborted()
    return rows.map((row) => row.map((line) => line.text).join(' ')).join('\n')
  } finally {
    canvas.width = 0
    worker?.terminate()
  }
}
