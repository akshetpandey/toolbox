import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import wasmModuleUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import wasmBinaryUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import detectorUrl from '../assets/sumoocr/sumo-det.onnx?url'
import recognizerUrl from '../assets/sumoocr/sumo-rec.onnx?url'
import characters from '../assets/sumoocr/rec.classes.json'
import { detectBoxes } from './ocr-detection'
import type { OCRBox, OCRLine } from './ocr-layout'

env.wasm.numThreads = 1
env.wasm.wasmPaths = {
  mjs: new URL(wasmModuleUrl, location.href).href,
  wasm: new URL(wasmBinaryUrl, location.href).href,
}

async function load(url: string) {
  const response = await fetch(url, { mode: 'same-origin' })
  if (!response.ok) throw new Error('OCR model unavailable')
  return InferenceSession.create(await response.arrayBuffer(), {
    executionProviders: ['wasm'],
  })
}

// Both SumoOCR Tiny models take planar BGR channels normalized to [-1, 1].
async function infer(
  session: InferenceSession,
  ctx: OffscreenCanvasRenderingContext2D,
) {
  const { width, height } = ctx.canvas
  const pixels = ctx.getImageData(0, 0, width, height).data
  const area = width * height
  const values = new Float32Array(3 * area)
  for (let i = 0; i < area; i++) {
    values[i] = pixels[4 * i + 2] / 127.5 - 1
    values[area + i] = pixels[4 * i + 1] / 127.5 - 1
    values[2 * area + i] = pixels[4 * i] / 127.5 - 1
  }
  const input = new Tensor('float32', values, [1, 3, height, width])
  try {
    const output = await session.run({ [session.inputNames[0]]: input })
    const result = output[session.outputNames[0]]
    try {
      const data = result.data
      if (!(data instanceof Float32Array)) throw new Error('Invalid OCR output')
      return data
    } finally {
      result.dispose()
    }
  } finally {
    input.dispose()
  }
}

// Greedy CTC decoding. Repeated symbols collapse unless separated by a
// blank. SumoOCR doubles the weight of spaces to counter dropped word gaps.
function decode(scores: Float32Array) {
  let previous = 0
  let text = ''
  let confidence = 0
  const stride = characters.length
  for (let i = 0; i < scores.length; i += stride) {
    let best = 0
    for (let j = 1; j < stride; j++)
      if (scores[i + j] > scores[i + best]) best = j
    if (2 * scores[i + stride - 1] > scores[i + best]) best = stride - 1
    if (best !== 0 && best !== previous) {
      text += characters[best]
      confidence += scores[i + best]
    }
    previous = best
  }
  return confidence >= 0.8 * text.length ? text.trim() : ''
}

function crop(
  ctx: OffscreenCanvasRenderingContext2D,
  image: ImageBitmap,
  box: OCRBox,
) {
  // Deskew the full-resolution line and keep its aspect ratio at the
  // recognition model's fixed height. Bound very long, thin detections.
  const height = 40
  const width = Math.max(
    8,
    Math.min(3200, Math.round((height * box.width) / box.height)),
  )
  ctx.canvas.width = width
  ctx.canvas.height = height
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  ctx.translate(width / 2, height / 2)
  ctx.scale(width / box.width, height / box.height)
  ctx.rotate(-box.angle)
  ctx.drawImage(image, -box.x, -box.y)
}

async function recognize(
  image: ImageBitmap,
  detector: InferenceSession,
  recognizer: InferenceSession,
) {
  const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
  const size = (n: number) => 32 * Math.max(1, Math.round((n * scale) / 32))
  const width = size(image.width)
  const height = size(image.height)
  const ctx = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(image, 0, 0, width, height)
  const scores = await infer(detector, ctx)
  const boxes = detectBoxes(
    scores,
    width,
    height,
    image.width / width,
    image.height / height,
  )
  const lines: OCRLine[] = []
  for (const [index, box] of boxes.entries()) {
    crop(ctx, image, box)
    const text = decode(await infer(recognizer, ctx))
    if (text) lines.push({ ...box, text })
    postMessage(Math.round((100 * (index + 1)) / boxes.length))
  }
  return lines
}

// Each worker owns both sessions for the lifetime of one image or PDF.
// Termination cancels synchronous WASM work and releases the whole heap.
async function initialize() {
  const [detector, recognizer] = await Promise.all([
    load(detectorUrl),
    load(recognizerUrl),
  ])
  globalThis.onmessage = ({ data: image }: MessageEvent<ImageBitmap>) => {
    void recognize(image, detector, recognizer)
      .then(
        (lines) => postMessage(lines),
        () => postMessage('error'),
      )
      .finally(() => image.close())
  }
  postMessage('ready')
}
void initialize().catch(() => postMessage('error'))
