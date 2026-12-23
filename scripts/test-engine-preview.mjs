import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import { sources, profilePath } from './engine-profiles.ts'
import { readEncoder, mp3Profile } from './mp3-profile.ts'
import { reduceRuntime } from './onnx-profile.ts'
import { workflows } from './tool-workflow-cases.mjs'
import { workflowFixtures } from './tool-workflow-fixtures.mjs'

const stockOnly = process.argv.includes('--stock')
const cases = {
  '/audio/convert': ['lame'],
  '/audio/trim': ['ffmpeg'],
  '/office-documents/convert': ['pandoc', 'typst', 'archive'],
  '/images/compress': ['png', 'magick'],
  '/utilities/metadata': ['magic', 'exif'],
  '/archives/compress': ['archive'],
}
const incomplete = {}
const originals = {}
const root = '.cloudflare/output/v1/workers/default/assets/assets/'
for (const [key, source] of Object.entries(sources)) {
  const { profile } = JSON.parse(readFileSync(profilePath(key), 'utf8'))
  // Valid WebAssembly, with initialization or processing code deliberately removed.
  const bad = reduceRuntime(readFileSync(source), {
    definedFuncs: profile.definedFuncs,
    executed_funcs: [0],
  })
  assert(WebAssembly.validate(bad))
  incomplete[key] = Buffer.from(bad)
  const name = basename(source.pathname, '.wasm')
  originals[key] =
    key === 'png'
      ? globSync(root + '*.js')
          .filter(
            (path) =>
              readFileSync(path, 'utf8').includes('AGFzbQ') &&
              !path.includes('hashFunctions'),
          )
          .map((path) => basename(path))
      : globSync(root + name + '-????????.wasm').map((path) => basename(path))
  assert(originals[key].length, key + ' stock file missing')
}
const [lame] = globSync(root + 'lameProfile-*.js')

originals.lame = globSync(root + 'mediabunny-mp3-encoder-*.js').map((file) =>
  basename(file),
)
if (stockOnly) {
  // Vite may retain the tiny re-export stub even when no candidate is emitted.
  if (lame)
    assert(!readFileSync(lame, 'utf8').includes('WebAssembly.instantiate'))
} else {
  const encoder = readEncoder(readFileSync(lame, 'utf8'))
  const { profile } = JSON.parse(readFileSync(mp3Profile, 'utf8'))
  incomplete.lame = encoder.render(
    reduceRuntime(readEncoder().bytes, {
      definedFuncs: profile.definedFuncs,
      executed_funcs: [0],
    }),
  )
}
const server = await preview({
  mode: 'static',
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
try {
  const manifest = await (
    await fetch(origin + '/tool-engine-prefetch.json')
  ).json()
  const hints = Object.values(manifest)
    .flat()
    .map((path) => basename(path))
  assert(Object.values(manifest).every((files) => files.length > 0))
  for (const [key, files] of Object.entries(originals)) {
    if (stockOnly) continue
    assert(
      !files.some((file) => hints.includes(file)),
      key + ' hinted the fallback',
    )
    if (['magick', 'magic', 'png', 'archive'].includes(key))
      assert(
        hints.some((file) => file.startsWith(key + '-profile-')),
        key + ' missing profile hint',
      )
  }
  for (const type of [chromium, webkit]) {
    const browser = await type.launch()
    try {
      const fixturePage = await browser.newPage()
      const fixtures = await workflowFixtures(fixturePage)
      await fixturePage.close()
      for (const mode of stockOnly
        ? ['stock']
        : ['normal', 'missing', 'trap']) {
        for (const [path, keys] of Object.entries(cases)) {
          const context = await browser.newContext({ acceptDownloads: true })
          try {
            const stock = new Set(),
              profiles = new Set(),
              errors = []
            await context.route('**/*', async (route) => {
              const url = new URL(route.request().url())
              const file = basename(url.pathname)
              for (const [key, files] of Object.entries(originals)) {
                if (files.includes(file)) stock.add(key)
                if (
                  (key === 'lame' && lame && file === basename(lame)) ||
                  (file.startsWith(key + '-profile-') && file.endsWith('.wasm'))
                ) {
                  profiles.add(key)
                  if (mode === 'missing')
                    return route.fulfill({ status: 404, body: '' })
                  if (mode === 'trap')
                    return route.fulfill({
                      contentType:
                        key === 'lame' ? 'text/javascript' : 'application/wasm',
                      body: incomplete[key],
                    })
                }
              }
              return route.continue()
            })
            const page = await context.newPage()
            page.on('pageerror', (err) => errors.push(err.message))
            await page.addInitScript((forceFFmpeg) => {
              globalThis.attempts = []
              globalThis.Worker = class extends Worker {
                constructor(url, options) {
                  if (forceFFmpeg && String(url).includes('media.worker'))
                    throw new Error('Force FFmpeg')
                  super(url, options)
                  this.isEngine = String(url).includes('engine.worker')
                }
                postMessage(job, ...rest) {
                  if (this.isEngine) globalThis.attempts.push(job.engine)
                  super.postMessage(job, ...rest)
                }
              }
            }, keys.includes('ffmpeg'))
            await page.goto(origin + path)
            await page
              .locator('#workspace-controls:not([disabled])')
              .waitFor({ state: 'attached' })
            if (path === '/images/compress') {
              await page
                .getByLabel(/^Upload files?$/)
                .setInputFiles('src/lib/__tests__/fixtures/sample-real.png')
              const [file] = await Promise.all([
                page.waitForEvent('download'),
                page
                  .getByRole('button', { name: 'Compress & download' })
                  .click(),
              ])
              assert.equal(
                readFileSync(await file.path()).toString('ascii', 1, 4),
                'PNG',
              )
            }
            await workflows[path](page, fixtures, async () => {})
            console.log(
              type.name(),
              mode,
              path,
              'profiles',
              ...profiles,
              'stock',
              ...stock,
              'errors',
              errors,
            )
            assert.deepEqual(errors, [])
            if (stockOnly) {
              assert.equal(profiles.size, 0)
              for (const key of keys)
                assert(stock.has(key), key + ' not exercised')
            } else {
              for (const key of keys)
                assert(profiles.has(key), key + ' not exercised')
              assert.deepEqual(stock, mode === 'normal' ? new Set() : profiles)
              if (mode !== 'normal') {
                const attempts = await page.evaluate(() => globalThis.attempts)
                assert.equal(
                  new Set(attempts).size,
                  attempts.length,
                  'Retried a disabled profile',
                )
              }
            }
          } finally {
            await context.close()
          }
        }
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
