import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { instrumentWasmInProcess } from 'wasmshake-plugin'
import { digest, reduceRuntime } from './onnx-profile.ts'
import { mp3Profile, readEncoder } from './mp3-profile.ts'
import { observe } from './observe-profile.mjs'

const encoder = readEncoder()
const { bytes, report } = instrumentWasmInProcess(encoder.bytes)
const hits = new Set()
async function run(type, script, train) {
  const browser = await type.launch()
  try {
    const page = await browser.newPage()
    await page.route('http://127.0.0.1:49653/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<title>MP3 test</title>',
      }),
    )
    await page.goto('http://127.0.0.1:49653/')
    const outputs = await page.evaluate(async (source) => {
      const url = URL.createObjectURL(
        new Blob([source], { type: 'text/javascript' }),
      )
      const jobs = []
      for (const sampleRate of [16000, 22050, 32000, 44100, 48000])
        for (const numberOfChannels of [1, 2]) {
          const worker = new Worker(url)
          try {
            let id = 0
            function call(type, data) {
              return new Promise((resolve, reject) => {
                worker.onerror = (e) => reject(Error(e.message))
                worker.onmessage = (e) =>
                  e.data.success ? resolve(e.data) : reject(e.data.error)
                worker.postMessage({ id: ++id, command: { type, data } })
              })
            }
            await call('init', {
              sampleRate,
              numberOfChannels,
              bitrate: 192000,
            })
            const parts = []
            for (let n = 0; n < 16; n++) {
              const numberOfFrames = n === 15 ? 511 : 1152
              const audioData = Float32Array.from(
                { length: numberOfFrames * numberOfChannels },
                (_, i) => (n < 2 ? 0 : Math.sin(i * 0.07 + n) * 0.5),
              ).buffer
              parts.push(
                (await call('encode', { numberOfFrames, audioData })).data
                  .encodedData,
              )
            }
            const { data, trace } = await call('flush')
            const blob = new Blob([...parts, data.flushedData])
            if (!blob.size) throw new Error('Empty MP3')
            jobs.push({
              trace,
              hash: Array.from(
                new Uint8Array(
                  await crypto.subtle.digest(
                    'SHA-256',
                    await blob.arrayBuffer(),
                  ),
                ),
              ),
            })
          } finally {
            worker.terminate()
          }
        }
      return jobs
    }, script)
    if (train)
      for (const { trace } of outputs) {
        assert.equal(trace.count, report.numFuncs)
        for (const i of trace.hits) hits.add(i)
      }
    return outputs.map((o) => o.hash)
  } finally {
    await browser.close()
  }
}
const baseline = new Map()
for (const type of [chromium, webkit]) {
  const stock = await run(type, encoder.worker, false)
  assert.deepEqual(
    await run(
      type,
      '(' + observe.toString() + ')();' + encoder.renderWorker(bytes),
      true,
    ),
    stock,
  )
  baseline.set(type, stock)
}
const profile = {
  definedFuncs: report.numFuncs,
  executed_funcs: [...hits].sort((a, b) => a - b),
}
const reduced = reduceRuntime(encoder.bytes, profile)
const source = encoder.render(reduced)
const candidate = readEncoder(source)
assert(candidate.bytes.equals(reduced))
for (const [type, stock] of baseline)
  assert.deepEqual(await run(type, candidate.worker, false), stock)
console.log(
  'Verified stereo and mono across five sample rates:',
  hits.size,
  report.numFuncs,
  reduced.length,
)
writeFileSync(
  mp3Profile,
  JSON.stringify({
    original: digest(Buffer.from(encoder.source)),
    sha256: digest(Buffer.from(source)),
    profile,
  }) + '\n',
)
