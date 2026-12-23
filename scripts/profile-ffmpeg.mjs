import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'
import { instrumentWasmInProcess } from 'wasmshake-plugin'
import { digest, reduceRuntime } from './onnx-profile.ts'
import { profilePath, sources } from './engine-profiles.ts'

// Prepend to both the parent core and the pthread bootstrap in the training
// server only. A pthread instantiates an already-compiled module synchronously.
function observe() {
  if (self.flush) return
  let instance,
    previous = 0
  self.flush = () => {
    const e = instance?.exports
    if (!e?.__wasmshake_num_funcs) return
    const count = e.__wasmshake_num_funcs(),
      hits = []
    for (let i = 0; i < Math.ceil(count / 64); i++) {
      const mask = e.__wasmshake_get_mask(i)
      if (mask)
        for (let b = 0; b < 64; b++)
          if ((mask >> BigInt(b)) & 1n) hits.push(64 * i + b)
    }
    if (hits.length > previous) console.log('fftrace:' + JSON.stringify(hits))
    previous = hits.length
  }
  WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
    construct(target, args) {
      instance = Reflect.construct(target, args)
      return instance
    },
  })
  for (const name of ['instantiate', 'instantiateStreaming']) {
    const original = WebAssembly[name]
    WebAssembly[name] = async (...args) => {
      const r = await original(...args)
      instance = r.instance ?? r
      return r
    }
  }
  const send = self.postMessage.bind(self)
  self.postMessage = (...args) => {
    if (!['LOG', 'PROGRESS'].includes(args[0]?.type)) self.flush()
    return send(...args)
  }
}
const source = readFileSync(sources.ffmpeg)
const { report, bytes } = instrumentWasmInProcess(source)
const hits = new Set()
let mode = 'train',
  candidate
const url = '/ffmpeg-profile.wasm'
const js = new Map([
  ['/ffmpeg-core/ffmpeg-core.js', '@ffmpeg/core-mt'],
  ['/ffmpeg-core/ffmpeg-core.worker.js', '@ffmpeg/core-mt/worker'],
])
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: {
    'import.meta.env.ENGINE_PROFILES': JSON.stringify({ ffmpeg: url }),
  },
  plugins: [
    {
      name: 'test-core',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
          res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
          if (req.url === url) {
            res.setHeader('Content-Type', 'application/wasm')
            return res.end(mode === 'train' ? bytes : candidate)
          }
          if (mode === 'train' && js.has(req.url)) {
            const script = readFileSync(
              new URL(import.meta.resolve(js.get(req.url))),
              'utf8',
            )
            const entry =
              'Module["invokeEntryPoint"](e.data.start_routine,e.data.arg)'
            if (req.url.endsWith('.worker.js')) assert(script.includes(entry))
            res.setHeader('Content-Type', 'text/javascript')
            return res.end(
              '(' +
                observe.toString() +
                ')();\n' +
                script.replace(
                  entry,
                  'try{' + entry + '}finally{self.flush()}',
                ),
            )
          }
          next()
        })
      },
    },
  ],
})
await server.listen()
const origin = 'http://127.0.0.1:' + server.httpServer.address().port

async function exercise(type) {
  const browser = await type.launch()
  try {
    const page = await browser.newPage()
    const loads = new Set()
    page.on('request', (r) => {
      if (r.url().endsWith('.wasm')) loads.add(new URL(r.url()).pathname)
    })
    page.on('console', (m) => {
      const text = m.text()
      if (text.startsWith('fftrace:'))
        for (const i of JSON.parse(text.slice(8))) hits.add(i)
      else if (m.type() === 'error' || text.startsWith('case '))
        console.log(text.slice(0, 145))
    })
    await page.goto(origin)
    page.setDefaultTimeout(60000)
    const outputs = await page.evaluate(async () => {
      globalThis.Worker = class extends Worker {
        constructor(url, options) {
          if (String(url).includes('media.worker'))
            throw new Error('Force FFmpeg')
          super(url, options)
        }
      }
      const { convertAudio, joinAudio, previewFrames, joinVideos } =
        await import('/src/lib/media.ts')
      const signal = AbortSignal.timeout(90000)
      const [mp4, webm, wav, m4a] = await Promise.all(
        [
          'sample.mp4',
          'sample.webm',
          'workflows/intro.wav',
          'workflows/soundtrack.m4a',
        ].map(async (path) => {
          const blob = await (
            await fetch('/src/lib/__tests__/fixtures/' + path)
          ).blob()
          return new File([blob], path.split('/').pop(), { type: blob.type })
        }),
      )
      const outputs = []
      for (const format of ['mp3', 'm4a', 'wav']) {
        console.log('case ' + format)
        outputs.push(
          await convertAudio(wav, format, signal),
          await convertAudio(m4a, format, signal, { start: 0.1, end: 0.5 }),
          await joinAudio([wav, m4a], format, signal),
        )
      }
      console.log('case frames')
      for (const file of [mp4, webm])
        outputs.push(...(await previewFrames(file, 0, 0.5, signal)))
      console.log('case join')
      outputs.push(await joinVideos([mp4, webm], signal))
      return Promise.all(
        outputs.map(async (blob) => [
          blob.type,
          blob.size,
          Array.from(
            new Uint8Array(
              await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()),
            ),
          ).join('.'),
        ]),
      )
    })
    console.log(
      type.name(),
      mode,
      hits.size,
      loads,
      outputs.map((o) => o[1]),
    )
    assert(outputs.every(([, size]) => size > 0))
    assert.deepEqual(
      loads,
      new Set(mode === 'miss' ? [url, '/ffmpeg-core/ffmpeg-core.wasm'] : [url]),
    )
    return outputs
  } finally {
    await browser.close()
  }
}
try {
  const baseline = new Map()
  for (const type of [chromium, webkit])
    baseline.set(type, await exercise(type))
  assert(hits.size)
  const profile = {
    definedFuncs: report.numFuncs,
    executed_funcs: [...hits].sort((a, b) => a - b),
  }
  const reduced = reduceRuntime(source, profile)
  candidate = reduced
  mode = 'profile'
  for (const type of baseline.keys())
    assert.deepEqual(await exercise(type), baseline.get(type))
  mode = 'miss'
  candidate = reduceRuntime(source, { ...profile, executed_funcs: [0] })
  for (const type of baseline.keys())
    assert.deepEqual(await exercise(type), baseline.get(type))
  writeFileSync(
    profilePath('ffmpeg'),
    JSON.stringify({
      original: digest(source),
      sha256: digest(reduced),
      profile,
    }) + '\n',
  )
} finally {
  await server.close()
}
