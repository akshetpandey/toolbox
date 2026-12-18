import { expect, test } from 'vitest'
import { recognizeImageText } from '../ocr'

function receipt() {
  const canvas = document.createElement('canvas')
  canvas.width = 820
  canvas.height = 460
  const ctx = canvas.getContext('2d')!
  ctx.translate(108, 90)
  ctx.rotate((10 * Math.PI) / 180)
  ctx.font = 'bold 31px Arial'
  ctx.fillText('HARBOR BICYCLE REPAIR', 15, 0)
  ctx.font = '22px Arial'
  ctx.fillText('Rear tire', 15, 90)
  ctx.fillText('$39.95', 470, 90)
  ctx.fillText('Full service', 15, 135)
  ctx.fillText('$45.00', 470, 135)
  return canvas.toDataURL()
}

test('SumoOCR keeps prices on their rows when the receipt is tilted', async () => {
  const text = await recognizeImageText(
    receipt(),
    new AbortController().signal,
    () => undefined,
  )
  expect(text).toBe(
    'HARBOR BICYCLE REPAIR\nRear tire $39.95\nFull service $45.00',
  )
})

test('cancels image recognition while the worker is reading lines', async () => {
  const controller = new AbortController()
  const result = recognizeImageText(receipt(), controller.signal, (status) => {
    if (Number(status.values?.percent) > 0) controller.abort()
  })
  await expect(result).rejects.toMatchObject({ key: 'ocrStopped' })
})
