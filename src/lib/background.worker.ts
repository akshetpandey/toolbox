import { Tensor } from 'onnxruntime-web/wasm'
import { initializeOnnx, loadModel } from './onnxSession'

initializeOnnx(async () => {
  const session = await loadModel(
    `${import.meta.env.BASE_URL}models/u2netp.onnx`,
  )
  const outputName = session.outputNames[0]
  async function infer(input: Float32Array) {
    const tensor = new Tensor('float32', input, [1, 3, 320, 320])
    try {
      const output = (
        await session.run({ [session.inputNames[0]]: tensor }, [outputName])
      )[outputName]
      try {
        const values = output.data
        if (
          !(values instanceof Float32Array) ||
          values.length !== 320 * 320 ||
          !values.every(Number.isFinite)
        )
          throw new Error('Invalid mask')
        postMessage(values)
      } finally {
        output.dispose()
      }
    } finally {
      tensor.dispose()
    }
  }
  globalThis.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    void infer(data).catch(() => postMessage('error'))
  }
})
