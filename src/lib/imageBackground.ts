import { MessageError } from '@/i18n/MessageError'
import { createOnnxWorker, InferenceError } from './onnxWorker'

const modelSize = 320
const pixelCount = modelSize * modelSize
const mean = [0.485, 0.456, 0.406]
const deviation = [0.229, 0.224, 0.225]

async function predictMask(input: Float32Array) {
  try {
    const worker = await createOnnxWorker<Float32Array>(
      () =>
        new Worker(new URL('./background.worker.ts', import.meta.url), {
          type: 'module',
        }),
    )
    return await worker.run(() => input).finally(worker.terminate)
  } catch (error) {
    if (error instanceof InferenceError)
      throw new MessageError(
        error.starting
          ? 'imageBackgroundTheBackgroundModelCouldNotBe'
          : 'imageBackgroundTheBackgroundModelReturnedAnInvalid',
      )
    throw error
  }
}

export async function removeImageBackground(previewUrl: string): Promise<Blob> {
  const image = new Image()
  image.src = previewUrl
  await image.decode()

  const mask = document.createElement('canvas')
  mask.width = mask.height = modelSize
  const maskContext = mask.getContext('2d', { willReadFrequently: true })
  if (!maskContext)
    throw new MessageError('imageBackgroundTheBrowserCouldNotOpenThis')
  maskContext.imageSmoothingQuality = 'high'
  maskContext.drawImage(image, 0, 0, modelSize, modelSize)
  const pixels = maskContext.getImageData(0, 0, modelSize, modelSize).data
  // U²-Netp expects normalized planar RGB at 320 × 320.
  let maximum = 1
  for (let offset = 0; offset < pixels.length; offset += 4) {
    maximum = Math.max(
      maximum,
      pixels[offset],
      pixels[offset + 1],
      pixels[offset + 2],
    )
  }
  const input = new Float32Array(3 * pixelCount)
  for (let channel = 0; channel < 3; channel++) {
    for (let pixel = 0; pixel < pixelCount; pixel++) {
      input[channel * pixelCount + pixel] =
        (pixels[pixel * 4 + channel] / maximum - mean[channel]) /
        deviation[channel]
    }
  }

  const values = await predictMask(input)
  const alphaMask = maskContext.createImageData(modelSize, modelSize)
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const range = max - min
  if (!Number.isFinite(range) || range <= Number.EPSILON) {
    throw new MessageError('imageBackgroundASubjectCouldNotBeIsolated')
  }
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    alphaMask.data[pixel * 4 + 3] = ((values[pixel] - min) / range) * 255
  }
  maskContext.putImageData(alphaMask, 0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context)
    throw new MessageError('imageBackgroundTheBrowserCouldNotCreateThe')
  context.drawImage(image, 0, 0)
  context.globalCompositeOperation = 'destination-in'
  context.imageSmoothingQuality = 'high'
  context.drawImage(mask, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new MessageError('imageBackgroundTheOutputImageCouldNotBe'))
    }, 'image/png')
  })
}
