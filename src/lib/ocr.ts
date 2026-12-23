import { message } from '@/i18n/messages'
import type { LocalizedMessage } from '@/i18n/messages'
import { MessageError } from '@/i18n/MessageError'
import { createOnnxWorker, InferenceError } from './onnxWorker'
import { readingOrder } from './ocr-layout'
import type { OCRLine } from './ocr-layout'

function abortable<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(stopped(signal))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort))
  })
}

function stopped(signal: AbortSignal) {
  return new MessageError(
    signal.reason instanceof DOMException &&
      signal.reason.name === 'TimeoutError'
      ? 'ocrEngineTimedOut'
      : 'ocrStopped',
  )
}

function ocrError(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return stopped(signal)
  if (error instanceof InferenceError)
    return new MessageError(
      error.timeout
        ? 'ocrEngineTimedOut'
        : error.starting
          ? 'ocrEngineCouldNotLoad'
          : 'pDFActionYourFileCouldNotBeProcessed',
    )
  return error
}

/** Each page can be replayed while its canvas is still live. */
export async function createOCRWorker(
  signal: AbortSignal,
  onStatus?: (message: LocalizedMessage) => void,
) {
  const worker = await createOnnxWorker<OCRLine[]>(
    () =>
      new Worker(new URL('./ocr.worker.ts', import.meta.url), {
        type: 'module',
      }),
    signal,
    (percent) => onStatus?.(message('ocrRecognizingText', { percent })),
  ).catch((error: unknown) => {
    throw ocrError(error, signal)
  })
  return {
    async recognize(canvas: HTMLCanvasElement) {
      onStatus?.(message('ocrRecognizingText', { percent: 0 }))
      try {
        return readingOrder(await worker.run(() => createImageBitmap(canvas)))
      } catch (error) {
        throw ocrError(error, signal)
      }
    },
    terminate: worker.terminate,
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
