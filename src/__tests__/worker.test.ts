// @vitest-environment node
import { expect, test, vi } from 'vitest'
import worker from '@/worker'

const origin = 'https://toolbox.computer'

test.each([
  [
    'GET',
    '/Images/ReSiZe?mode=A%2BB&mode=C',
    '/images/resize?mode=A%2BB&mode=C',
  ],
  ['HEAD', '/PDFs/?source=Saved', '/pdfs/merge?source=Saved'],
  ['GET', '/PDFs/SPLIT', '/pdfs/split'],
])('redirects %s %s to %s', async (method, path, target) => {
  const fetchAsset = vi.fn()
  const response = await worker.fetch(new Request(origin + path, { method }), {
    ASSETS: { fetch: fetchAsset },
  })

  expect(response.status).toBe(301)
  expect(response.headers.get('location')).toBe(origin + target)
  expect(fetchAsset).not.toHaveBeenCalled()
})

test.each([
  ['/Images/Unknown', 404],
  ['/images/resize', 200],
  ['/assets/app.js', 200],
  ['/assets/missing-A1b2c3D4.js', 404],
  ['/tool-engine-prefetch.json', 304],
])('preserves the asset response for %s', async (path, status) => {
  const assetResponse = new Response(null, { status })
  const fetchAsset = vi.fn().mockResolvedValue(assetResponse)
  const request = new Request(origin + path)

  expect(await worker.fetch(request, { ASSETS: { fetch: fetchAsset } })).toBe(
    assetResponse,
  )
  expect(fetchAsset).toHaveBeenCalledExactlyOnceWith(request)
})

test.each([
  ['GET', '/assets/app-A1b2c3D4.js', 200, 'export {}'],
  ['HEAD', '/assets/app-A1b2c3D4.css', 200, null],
  ['GET', '/assets/app-A1b2c3D4.js.map', 304, null],
  ['HEAD', '/assets/pdf-engines-A1b2c3D4/pdfjs/wasm/jbig2.wasm', 200, null],
])(
  'caches %s %s with status %i for a year',
  async (method, path, status, body) => {
    const assetResponse = new Response(body, {
      status,
      headers: {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        ETag: '"current"',
      },
    })
    const response = await worker.fetch(
      new Request(origin + path, { method }),
      {
        ASSETS: { fetch: vi.fn().mockResolvedValue(assetResponse) },
      },
    )

    expect(response.status).toBe(status)
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    )
    expect(response.headers.get('etag')).toBe('"current"')
    expect(await response.text()).toBe(body ?? '')
  },
)
