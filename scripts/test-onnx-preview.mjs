// Exercise real profile misses through the built application, including the
// retry of the exact page that transferred its ImageBitmap to a failed worker.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { instrumentWasmInProcess } from 'wasmshake-plugin'
import { binary, reduceRuntime } from './onnx-profile.ts'
import { run } from './profile-onnx.mjs'
import { workflows } from './tool-workflow-cases.mjs'
import { workflowFixtures } from './tool-workflow-fixtures.mjs'

const stockOnly = process.argv.includes('--stock')
const stock = readFileSync(binary)
// Deliberately leave out inference. This valid binary should load and then trap.
const { profile } = await run(
  instrumentWasmInProcess(stock).bytes,
  true,
  false,
  true,
)
const incomplete = reduceRuntime(stock, profile)
const server = await preview({
  mode: 'static',
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
try {
  const manifest = await (
    await fetch(origin + '/tool-engine-prefetch.json')
  ).json()
  const routes = ['/images/background', '/images/ocr', '/pdfs/ocr']
  for (const route of routes) {
    const hints = manifest[route].filter(
      (name) => name.startsWith('assets/ort-') && name.endsWith('.wasm'),
    )
    assert.equal(hints.length, 1, 'Prefetch exactly one runtime')
    assert.match(
      hints[0],
      stockOnly ? /ort-wasm-simd-threaded-/ : /ort-profile-/,
    )
  }
  for (const browserType of [chromium, webkit]) {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const fixtures = await workflowFixtures(page)
      await page.close()
      for (const path of routes) {
        for (const mode of stockOnly
          ? ['stock']
          : ['normal', 'missing', 'incomplete']) {
          const context = await browser.newContext({ acceptDownloads: true })
          const errors = []
          const downloads = new Set()
          await context.route('**/*', async (route) => {
            const url = new URL(route.request().url())
            assert.equal(url.origin, origin)
            if (/\/ort-profile-.*\.wasm$/.test(url.pathname)) {
              downloads.add('profile')
              if (mode === 'missing')
                return route.fulfill({ status: 404, body: '' })
              if (mode === 'incomplete')
                return route.fulfill({
                  body: Buffer.from(incomplete),
                  contentType: 'application/wasm',
                })
            }
            if (/\/ort-wasm-simd-threaded-.*\.wasm$/.test(url.pathname))
              downloads.add('stock')
            await route.continue()
          })
          const target = await context.newPage()
          target.on('pageerror', (error) => errors.push(error.message))
          await target.addInitScript(() => {
            globalThis.ready = 0
            globalThis.Worker = class extends Worker {
              constructor(url, options) {
                super(url, options)
                if (/(ocr|background)\.worker-/.test(String(url)))
                  this.addEventListener('message', (e) => {
                    if (e.data === 'ready') globalThis.ready++
                  })
              }
            }
          })
          await target.goto(origin + path)
          await target
            .locator('#workspace-controls:not([disabled])')
            .waitFor({ state: 'attached' })
          await workflows[path](target, fixtures)
          assert.deepEqual(errors, [])
          assert.deepEqual(
            [...downloads],
            stockOnly
              ? ['stock']
              : mode === 'normal'
                ? ['profile']
                : ['profile', 'stock'],
          )
          assert.equal(
            await target.evaluate(() => globalThis.ready),
            mode === 'incomplete' ? 2 : 1,
          )
          console.log('PASS', browserType.name(), path, mode)
          await context.close()
        }
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
