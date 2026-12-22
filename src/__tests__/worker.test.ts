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

test.each([
  ['GET', 'gzip, br', 200, 'br'],
  ['HEAD', 'BR, gzip', 200, 'br'],
  ['GET', 'br;q=0, gzip', 200, 'gzip'],
  ['GET', 'gzip;q=0.8, br;q=0.5', 200, 'gzip'],
  ['GET', 'br', 304, 'br'],
  ['GET', 'gzip', 304, 'gzip'],
  ['GET', '*;q=1, br;q=0', 200, 'gzip'],
] as const)(
  'negotiates WASM for %s %s (%i)',
  async (method, accept, status, encoding) => {
    const path = '/assets/pdf-engines-A1b2c3D4/pdfjs/wasm/jbig2.wasm'
    const request = Object.assign(
      new Request(origin + path + '?v=1', {
        method,
        headers: {
          'Accept-Encoding': 'br, gzip',
          'If-None-Match': '"original"',
        },
      }),
      { cf: { clientAcceptEncoding: accept } },
    )
    const body = method === 'HEAD' || status === 304 ? null : 'compressed bytes'
    const response = await worker.fetch(request, {
      ASSETS: {
        fetch: (asset) => {
          expect(asset.url).toBe(
            origin + path + (encoding === 'br' ? '.br' : '') + '?v=1',
          )
          expect(asset.method).toBe(method)
          expect(asset.headers.get('If-None-Match')).toBe('"original"')
          return Promise.resolve(
            new Response(body, {
              status,
              headers: { Vary: 'Origin', ETag: '"current"' },
            }),
          )
        },
      },
    })
    expect(response.headers.get('vary')).toBe('Origin, Accept-Encoding')
    expect(response.headers.get('content-encoding')).toBe(encoding)
    expect(response.headers.get('content-type')).toBe('application/wasm')
    expect(response.headers.get('etag')).toBe('"current"')
    expect(response.headers.get('cache-control')).toContain('immutable')
    expect(response.status).toBe(status)
    expect(await response.text()).toBe(body ?? '')
  },
)

test('streams uncompressed WASM if the client requires identity', async () => {
  const request = new Request(origin + '/assets/example-A1b2c3D4.wasm', {
    headers: { 'Accept-Encoding': 'identity', Range: 'bytes=0-1' },
  })
  const response = await worker.fetch(request, {
    ASSETS: {
      fetch: (asset) => {
        expect(asset.headers.has('Range')).toBe(false)
        return Promise.resolve(
          new Response(
            new Response('wasm').body!.pipeThrough(
              new CompressionStream('gzip'),
            ),
            {
              headers: { 'Content-Length': '24', ETag: '"gzip"' },
            },
          ),
        )
      },
    },
  })
  expect(response.headers.get('content-encoding')).toBeNull()
  expect(response.headers.get('content-length')).toBeNull()
  expect(response.headers.get('etag')).toBeNull()
  expect(await response.text()).toBe('wasm')
})

test('does not send an explicitly forbidden encoding', async () => {
  const request = new Request(origin + '/test.wasm', {
    headers: { 'Accept-Encoding': '*;q=0' },
  })
  const response = await worker.fetch(request, { ASSETS: { fetch: vi.fn() } })
  expect(response.status).toBe(406)
})

test('preserves missing asset responses without marking them as compressed', async () => {
  const missing = new Response('missing', { status: 404 })
  const request = new Request(origin + '/missing.wasm', {
    headers: { 'Accept-Encoding': 'br' },
  })
  const response = await worker.fetch(request, {
    ASSETS: { fetch: vi.fn().mockResolvedValue(missing) },
  })
  expect(response).toBe(missing)
})
