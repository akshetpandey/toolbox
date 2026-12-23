import { observe } from './observe-profile.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium, webkit } from 'playwright'
import { instrumentWasmInProcess } from 'wasmshake-plugin'
import { digest, reduceRuntime } from './onnx-profile.ts'
import { sources, profilePath } from './engine-profiles.ts'
import { workflows } from './tool-workflow-cases.mjs'
import { workflowFixtures } from './tool-workflow-fixtures.mjs'

const engines = process.argv.slice(2).length
  ? process.argv.slice(2)
  : Object.keys(sources).filter((key) => key !== 'ffmpeg')
const cases = {
  '/utilities/metadata': ['magic', 'exif'],
  '/images/metadata': ['exif'],
  '/images/resize': ['magick'],
  '/images/convert': ['magick'],
  '/images/batch': ['magick'],
  '/images/compress': ['magick', 'png'],
  '/images/crop': ['magick'],
  '/archives/compress': ['archive'],
  '/office-documents/convert': ['pandoc', 'typst', 'archive'],
}
const routes = Object.keys(cases).filter((path) =>
  cases[path].some((key) => engines.includes(key)),
)
const urls = Object.fromEntries(
  engines.map((key) => [key, '/training/' + key + '.wasm']),
)
const training = {}
for (const key of engines) {
  const { bytes, report } = instrumentWasmInProcess(readFileSync(sources[key]))
  training[key] = { bytes, count: report.numFuncs, hits: new Set() }
}
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  define: { 'import.meta.env.ENGINE_PROFILES': JSON.stringify(urls) },
})
await server.listen()
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
async function exercise(trainingMode) {
  for (const type of [chromium, webkit]) {
    const browser = await type.launch()
    try {
      const fixturePage = await browser.newPage()
      const fixtures = await workflowFixtures(fixturePage)
      await fixturePage.close()
      const context = await browser.newContext({ acceptDownloads: true })
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url())
        if (url.origin === origin) {
          const key = engines.find((k) => urls[k] === url.pathname)
          if (key)
            return route.fulfill({
              contentType: 'application/wasm',
              body: Buffer.from(training[key].bytes),
            })
          if (trainingMode && url.pathname.endsWith('/engine.worker.ts')) {
            const response = await route.fetch()
            return route.fulfill({
              response,
              body:
                '(' + observe.toString() + ')();\n' + (await response.text()),
            })
          }
        }
        return route.continue()
      })
      for (const path of routes) {
        const page = await context.newPage()
        await page.addInitScript(() => {
          globalThis.results = []
          globalThis.Worker = class extends Worker {
            constructor(url, options) {
              super(url, options)
              if (String(url).includes('engine.worker')) {
                this.addEventListener('error', (e) =>
                  globalThis.results.push({
                    engine: this.engine + ' ' + e.message,
                    ok: false,
                  }),
                )
                this.addEventListener('message', ({ data }) =>
                  globalThis.results.push({
                    engine: this.engine,
                    ok: data.ok,
                    trace: data.trace,
                  }),
                )
              }
            }
            postMessage(job, ...args) {
              this.engine = job?.engine
              super.postMessage(job, ...args)
            }
          }
        })
        page.setDefaultTimeout(90000)
        await page.goto(origin + path)
        await page
          .locator('#workspace-controls:not([disabled])')
          .waitFor({ state: 'attached' })

        if (path === '/images/compress' && engines.includes('png')) {
          await page
            .getByLabel(/^Upload files?$/)
            .setInputFiles('src/lib/__tests__/fixtures/sample-real.png')
          const [file] = await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('button', { name: 'Compress & download' }).click(),
          ])
          assert.equal(
            readFileSync(await file.path()).toString('ascii', 1, 4),
            'PNG',
          )
        }
        await workflows[path](page, fixtures, async () => {})
        if (path === '/archives/compress') await archiveCases(page, fixtures)
        if (path === '/utilities/metadata' || path === '/images/resize')
          await formatCases(page, path)
        if (path.startsWith('/office')) {
          await Promise.all([
            page.waitForEvent('download'),
            page
              .getByLabel(/^Upload files?$/)
              .setInputFiles('src/lib/__tests__/fixtures/DOCX_TestPage.docx'),
          ])
        }
        const results = await page.evaluate(() => globalThis.results)
        console.log(
          type.name(),
          path,
          results
            .map((r) => r.engine + '=' + (r.trace?.hits.length ?? r.ok))
            .join(' '),
        )
        assert(results.length, path)
        for (const { engine, ok, trace } of results) {
          assert(ok, engine + ' fell back')
          if (trainingMode) {
            assert.equal(trace?.count, training[engine].count)
            for (const i of trace.hits) training[engine].hits.add(i)
          }
        }
        await page.close()
      }
    } finally {
      await browser.close()
    }
  }
}
const records = {}
try {
  await exercise(true)
  for (const [key, info] of Object.entries(training)) {
    assert(info.hits.size, key)
    const source = readFileSync(sources[key])
    const profile = {
      definedFuncs: info.count,
      executed_funcs: [...info.hits].sort((a, b) => a - b),
    }
    const bytes = reduceRuntime(source, profile)
    assert(WebAssembly.validate(bytes))
    info.bytes = bytes
    records[key] = { original: digest(source), sha256: digest(bytes), profile }
    console.log(key, info.hits.size, info.count, bytes.length)
  }
  await exercise(false)
} finally {
  await server.close()
}
for (const [key, record] of Object.entries(records))
  writeFileSync(profilePath(key), JSON.stringify(record) + '\n')

async function archiveCases(page, fixtures) {
  await page.evaluate(async (locked) => {
    const { runProfile } = await import('/src/lib/engineProfile.ts')
    const file = new File(['zip roundtrip'], 'data.txt')
    for (const format of ['7z', 'tar', 'gzip', 'zip']) {
      const name = 'test.' + (format === 'gzip' ? 'tar.gz' : format)
      const bytes = await runProfile('archive', {
        action: 'compress',
        files: [{ name: file.name, file }],
        format,
        name: 'test',
      })
      const result = await runProfile('archive', {
        action: 'decompress',
        bytes,
        name,
      })
      if (new TextDecoder().decode(result?.[0]?.data) !== 'zip roundtrip')
        throw new Error(format)
    }
    const result = await runProfile('archive', {
      action: 'decompress',
      bytes: Uint8Array.from(atob(locked), (s) => s.charCodeAt(0)),
      name: 'locked.zip',
      password: 'field-team',
    })
    if (!result?.length) throw new Error('locked zip')
  }, fixtures.archive.buffer.toString('base64'))
}

async function formatCases(page, path) {
  const images = [
    'sample-real.png',
    'sample-exif.jpg',
    'sample.gif',
    'sample.webp',
    'sample.heic',
  ]
  const names = path.startsWith('/images')
    ? images
    : [
        ...images,
        'sample.txt',
        'sample.zip',
        'sample.pdf',
        'sample.mp4',
        'sample.webm',
        'DOCX_TestPage.docx',
      ]
  await page.evaluate(
    async ({ names, path }) => {
      const { createImageProcessor } =
        await import('/src/lib/profiledImages.ts')
      const { extractFileMetadata, extractExifMetadata } =
        await import('/src/lib/metadata.ts')
      const processor = createImageProcessor()
      for (const name of names) {
        const blob = await (
          await fetch('/src/lib/__tests__/fixtures/' + name)
        ).blob()
        const file = new File([blob], name, { type: blob.type })
        if (path.startsWith('/images')) {
          const image = {
            file,
            name,
            type: file.type,
            size: file.size,
            preview: '',
          }
          await processor.extractMetadata(image)
          await processor.resizeImage(image, {
            width: 32,
            height: 32,
            maintainAspectRatio: true,
          })
          await processor.previewImage(file)
          for (const targetFormat of ['jpeg', 'webp', 'png', 'gif'])
            await processor.convertImage(image, { targetFormat })
          await processor.removeBackgroundColor(file, '#ffffff', 10)
          await processor.compressImage(image, { quality: 70 })
        } else {
          await extractFileMetadata(file)
          if (!name.endsWith('.txt')) await extractExifMetadata(file)
        }
      }
    },
    { names, path },
  )
}
