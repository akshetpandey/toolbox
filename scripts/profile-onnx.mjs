// Rebuild the function-only trace from the shipped models. Each run gets a
// separate ORT singleton and WASM heap. No user files or network access.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { setImmediate } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads'
import {
  instrumentWasmInProcess,
  extractTraceFromInstance,
} from 'wasmshake-plugin'
import {
  binary,
  glue,
  models,
  profileFile,
  fingerprints,
  digest,
  reduceRuntime,
} from './onnx-profile.ts'

function* shapes(model, exhaustive) {
  if (model === 'background') {
    yield [320, 320]
  } else if (model === 'detector') {
    // The app rounds both axes to 32 and caps the longer one at 1280.
    if (!exhaustive) {
      yield* [
        [32, 32],
        [32, 1280],
        [1280, 32],
        [480, 832],
        [1280, 1280],
      ]
      return
    }
    for (let h = 32; h <= 1280; h += 32)
      for (let w = 32; w <= 1280; w += 32) yield [h, w]
  } else {
    if (!exhaustive) {
      for (const width of [8, 9, 40, 113, 3199, 3200]) yield [40, width]
      return
    }
    for (let w = 8; w <= 3200; w++) yield [40, w]
  }
}

async function measure({ wasm, instrument, exhaustive, startupOnly }) {
  let instance
  if (instrument) {
    // ORT doesn't expose its instance. Observe only this disposable Node worker.
    const instantiate = WebAssembly.instantiate
    WebAssembly.instantiate = async (...args) => {
      const result = await instantiate(...args)
      const current = result.instance ?? result
      if (current.exports.__wasmshake_num_funcs) instance = current
      return result
    }
  }
  const { env, InferenceSession, Tensor } = await import('onnxruntime-web/wasm')
  env.wasm.numThreads = 1
  env.wasm.wasmPaths = { mjs: glue.href }
  env.wasm.wasmBinary = wasm
  const hash = createHash('sha256')
  let count = 0
  for (const [name, path] of Object.entries(models)) {
    const session = await InferenceSession.create(readFileSync(path), {
      executionProviders: ['wasm'],
    })
    try {
      if (startupOnly) continue
      for (const [h, w] of shapes(name, exhaustive)) {
        const pixels = new Float32Array(3 * h * w)
        for (let i = 0; i < pixels.length; i++)
          pixels[i] = ((i * 31 + h + w) % 256) / 127.5 - 1
        const input = new Tensor('float32', pixels, [1, 3, h, w])
        const outputName = session.outputNames[0]
        const outputs = await session.run({ [session.inputNames[0]]: input }, [
          outputName,
        ])
        const output = outputs[outputName]
        hash.update(JSON.stringify(output.dims)).update(output.data)
        output.dispose()
        input.dispose()
        count++
        if (count % 250 === 0) {
          console.log(name, count)
          await setImmediate()
        }
      }
    } finally {
      await session.release()
    }
  }
  return {
    count,
    hash: hash.digest('hex'),
    profile: instrument ? extractTraceFromInstance(instance) : undefined,
  }
}

export function run(wasm, instrument, exhaustive, startupOnly = false) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { wasm, instrument, exhaustive, startupOnly },
    })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) =>
      reject(
        new Error('Runner exited before returning results (' + code + ')'),
      ),
    )
  })
}

if (!isMainThread) {
  parentPort.postMessage(await measure(workerData))
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const update = process.argv.includes('--write')
  const exhaustive = update || process.argv.includes('--all')
  const original = readFileSync(binary)
  const inputs = fingerprints()
  const [reference, trace] = await Promise.all([
    run(original, false, exhaustive),
    update
      ? run(instrumentWasmInProcess(original).bytes, true, exhaustive)
      : undefined,
  ])
  const existing = update ? undefined : JSON.parse(readFileSync(profileFile))
  if (existing) assert.deepEqual(existing.inputs, inputs)
  if (trace) assert.equal(trace.hash, reference.hash)
  const profile = trace?.profile ?? existing.profile
  const candidate = reduceRuntime(original, profile)
  const result = await run(candidate, false, exhaustive)
  assert.equal(result.hash, reference.hash)
  const sha256 = digest(candidate)
  if (update)
    writeFileSync(
      profileFile,
      JSON.stringify({ inputs, sha256, profile }) + '\n',
    )
  else assert.equal(existing.sha256, sha256)
  console.log(
    result.count,
    'matching tensors,',
    profile.executed_funcs.length,
    'of',
    profile.definedFuncs,
    'functions,',
    candidate.length,
    'bytes',
  )
}
