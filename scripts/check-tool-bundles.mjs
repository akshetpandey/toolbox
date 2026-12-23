import assert from 'node:assert/strict'
import { allTools } from '../src/lib/tools.ts'

async function checkSourceMap(origin, requested, chunk, source) {
  const script = requested.find(
    (path) => path.startsWith('assets/' + chunk + '-') && path.endsWith('.js'),
  )
  assert(script, 'Missing ' + chunk + ' bundle')
  const bundle = await fetch(new URL(script, origin))
  const reference = (await bundle.text()).match(
    /\/\/# sourceMappingURL=(\S+)/u,
  )?.[1]
  assert(reference, 'Missing source map link in ' + script)
  const url = new URL(reference, bundle.url)
  assert.equal(url.origin, origin)
  const response = await fetch(url)
  assert(response.ok, 'Missing public source map for ' + script)
  const map = await response.json()
  assert(
    map.sources.some((path) => path.endsWith(source)),
    'Missing ' + source + ' in ' + url.pathname,
  )
}

export async function checkToolBundles(browser, origin) {
  const response = await fetch(`${origin}/tool-engine-prefetch.json`)
  assert(response.ok, 'Production build must emit its engine manifest')
  const manifest = await response.json()
  assert.deepEqual(
    Object.keys(manifest).sort(),
    allTools.map(({ route }) => route).sort(),
  )
  const engines = new Set(Object.values(manifest).flat())
  assert(Object.values(manifest).every((assets) => assets.length > 0))
  for (const route of ['/images/ocr', '/pdfs/ocr']) {
    for (const name of [
      'sumo-det-',
      'sumo-rec-',
      'ocr.worker-',
      'ort-wasm-simd-threaded-',
    ]) {
      assert(
        manifest[route].some((file) => file.startsWith(`assets/${name}`)),
        `${route} must hint the local ${name} asset`,
      )
    }
  }
  const onDemandWasm =
    /^assets\/(?:ffmpeg-core|pandoc|typst_ts_web_compiler_bg|zeroperl)-[\w-]{8}\.wasm$/u
  assert(
    ![...engines].some((asset) => onDemandWasm.test(asset)),
    'Large WASM modules should be fetched only when their engines start',
  )

  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      globalThis.engineInitializations = []
      for (const name of [
        'instantiate',
        'instantiateStreaming',
        'compile',
        'compileStreaming',
      ]) {
        WebAssembly[name] = new Proxy(WebAssembly[name], {
          apply(target, receiver, args) {
            globalThis.engineInitializations.push(name)
            return Reflect.apply(target, receiver, args)
          },
        })
      }
      globalThis.Worker = new Proxy(Worker, {
        construct(target, args, constructor) {
          globalThis.engineInitializations.push('worker')
          return Reflect.construct(target, args, constructor)
        },
      })
    })
    const page = await context.newPage()
    const requested = []
    page.on('request', (request) =>
      requested.push(new URL(request.url()).pathname.slice(1)),
    )
    await page.goto(origin)
    await page.locator('#workspace-controls:not([disabled])').waitFor()
    const search = page.getByRole('searchbox')
    const searchChunk = /\/toolSearch-[^/]+\.js$/u
    assert(
      !requested.some((asset) => searchChunk.test(asset)),
      'Homepage should defer fuzzy search until the search field is used',
    )
    const homepageRequests = requested.filter((asset) =>
      /\.m?js$/u.test(asset),
    ).length
    const homepageJS = await page.evaluate(() => {
      const sizes = new Map()
      for (const entry of performance.getEntriesByType('resource')) {
        if (!/\.m?js$/u.test(new URL(entry.name).pathname)) continue
        sizes.set(
          entry.name,
          Math.max(sizes.get(entry.name) ?? 0, entry.encodedBodySize),
        )
      }
      return [...sizes.values()].reduce((total, size) => total + size, 0)
    })
    await checkSourceMap(origin, requested, 'bootstrap', 'src/main.tsx')
    await checkSourceMap(origin, requested, 'app-shell', 'src/renderApp.tsx')
    await search.fill('trim video')
    const videoLink = page
      .getByRole('link', { name: 'Trim video', exact: true })
      .first()
    await videoLink.hover()
    assert(
      requested.some((asset) => searchChunk.test(asset)),
      'Using search should load its separate JavaScript chunk',
    )
    // Intent preloading would schedule work after hovering, even without a click.
    await page.waitForTimeout(300)
    assert(
      !requested.some(
        (asset) =>
          engines.has(asset) ||
          asset === 'tool-engine-prefetch.json' ||
          /\/videos(?:\.trim)?-[^/]+\.js$/u.test(asset),
      ),
      'Homepage must not fetch tool code or processing engines on hover',
    )

    // Capture the actual browser request even if its download is still in
    // flight when the controls appear. No worker should start at this point.
    const mediaWorker = manifest['/videos/trim'].find((asset) =>
      /^assets\/media\.worker-[\w-]{8}\.js$/u.test(asset),
    )
    assert(mediaWorker, 'The trim tool must hint the local Mediabunny worker')
    assert(
      ![...engines].some((file) => file.includes('ffmpeg-core')),
      'Never prefetch the fallback engine',
    )
    // Match the capability gate in useToolPrefetch. WebKit currently
    // declines link prefetch, so no manifest or engine request should occur.
    const supportsPrefetch = await page.evaluate(() =>
      document.createElement('link').relList.supports('prefetch'),
    )
    const prefetched = supportsPrefetch
      ? page.waitForRequest((request) =>
          request.url().endsWith(`/${mediaWorker}`),
        )
      : null
    await videoLink.click()
    await page.getByRole('heading', { name: 'Trim video', level: 1 }).waitFor()
    if (prefetched) {
      await page
        .locator(`link[rel=prefetch][href$="/${mediaWorker}"]`)
        .waitFor({ state: 'attached' })
      assert.match(
        (await (await prefetched).allHeaders())['sec-purpose'] ?? '',
        /prefetch/,
      )
      const hints = await page
        .locator('link[rel=prefetch]')
        .evaluateAll((links) =>
          links.map((link) => ({
            file: new URL(link.href).pathname.slice(1),
            priority: link.fetchPriority,
          })),
        )
      assert(hints.some(({ file }) => file.endsWith('.js')))
      assert(
        hints.every(
          ({ file, priority }) =>
            manifest['/videos/trim'].includes(file) && priority === 'low',
        ),
      )
    } else {
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      )
      assert.equal(await page.locator('link[rel=prefetch]').count(), 0)
      assert(
        !requested.some(
          (asset) =>
            asset === 'tool-engine-prefetch.json' || engines.has(asset),
        ),
      )
    }
    assert.deepEqual(
      await page.evaluate(() => globalThis.engineInitializations),
      [],
    )
    assert(
      !requested.some(
        (asset) => asset.includes('ffmpeg-core') || onDemandWasm.test(asset),
      ),
      'Opening the trim tool must leave FFmpeg WASM for initialization',
    )
    await page.close()

    const saver = await context.newPage()
    await saver.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {
        value: { saveData: true },
      })
    })
    const dataSaverRequests = []
    saver.on('request', (request) =>
      dataSaverRequests.push(new URL(request.url()).pathname.slice(1)),
    )
    await saver.goto(`${origin}/office-documents/convert`)
    await saver
      .getByRole('heading', {
        name: allTools.find(
          ({ route }) => route === '/office-documents/convert',
        ).name,
        level: 1,
      })
      .waitFor()
    await saver.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )
    assert.equal(await saver.locator('link[rel=prefetch]').count(), 0)
    assert(
      !dataSaverRequests.some(
        (asset) => engines.has(asset) || asset === 'tool-engine-prefetch.json',
      ),
    )
    assert.deepEqual(
      await saver.evaluate(() => globalThis.engineInitializations),
      [],
    )
    console.log(
      `PASS production bundles: ${homepageRequests} homepage JS requests, ${(homepageJS / 1024).toFixed(1)} KiB compressed, public source maps, route-only hints, lazy initialization, and data saver`,
    )
  } finally {
    await context.close()
  }
}
