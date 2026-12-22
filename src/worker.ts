/**
 * Cloudflare Worker that serves the Vite client build.
 *
 * Redirect mixed-case app paths to their canonical URLs.
 * Cache Vite's fingerprinted assets for one year.
 *
 * WASM files are pre-compressed with Brotli and gzip during the build step
 * (vite-plugin-wasm-assets.ts). This worker intercepts those requests
 * and sets the correct Content-Encoding so browsers decompress them
 * transparently. All other requests are passed through unchanged.
 */

import { categoryRedirects, toolPaths } from './lib/toolPaths.ts'
import { wasmEncoding } from './lib/wasmEncoding.ts'

type AssetRequest = Request & { cf?: { clientAcceptEncoding?: string | null } }

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}

const canonicalPaths = new Map<string, string>([
  ...Object.values(toolPaths).map((path) => [path, path] as const),
  ...Object.entries(categoryRedirects),
])

// Assets can carry the content hash in their filename or enclosing directory.
const fingerprintedAssetPath = /^\/assets\/[^/]+-[\w-]{8}(?:\/|(?:\.[^/.]+)+$)/

export default {
  async fetch(request: AssetRequest, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const lowercasePath = url.pathname.toLowerCase()
    if (
      url.pathname !== lowercasePath &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const canonical = canonicalPaths.get(lowercasePath.replace(/\/$/, ''))
      if (canonical) {
        url.pathname = canonical
        return Response.redirect(url, 301)
      }
    }

    const wasm =
      url.pathname.endsWith('.wasm') &&
      (request.method === 'GET' || request.method === 'HEAD')
    // Cloudflare can normalize Accept-Encoding before invoking the Worker.
    const encoding = wasm
      ? wasmEncoding(
          request.cf?.clientAcceptEncoding ??
            request.headers.get('Accept-Encoding'),
        )
      : undefined
    if (encoding === null) {
      return new Response(null, {
        status: 406,
        headers: { Vary: 'Accept-Encoding' },
      })
    }
    let assetRequest = request
    if (encoding === 'br') {
      const assetUrl = new URL(url)
      assetUrl.pathname += '.br'
      assetRequest = new Request(assetUrl, request)
    }
    if (encoding === 'identity') {
      // Ranges and validators on disk describe the gzip representation.
      assetRequest = new Request(url, request)
      assetRequest.headers.delete('Range')
      assetRequest.headers.delete('If-None-Match')
    }
    const response = await env.ASSETS.fetch(assetRequest)
    const cacheAsset =
      (response.status === 200 || response.status === 304) &&
      fingerprintedAssetPath.test(url.pathname)
    const serveWasm = wasm && (response.ok || response.status === 304)
    if (!cacheAsset && !serveWasm) return response

    const headers = new Headers(response.headers)
    if (cacheAsset) {
      // A 304 can refresh the policy of an already cached response.
      headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    }
    let body = response.body
    if (serveWasm && encoding) {
      headers.append('Vary', 'Accept-Encoding')
      headers.set('Content-Type', 'application/wasm')
      if (encoding === 'identity') {
        headers.delete('Content-Length')
        headers.delete('ETag')
        headers.delete('Accept-Ranges')
        if (body) body = body.pipeThrough(new DecompressionStream('gzip'))
      } else {
        headers.set('Content-Encoding', encoding)
      }
    }

    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
      // @ts-expect-error — Workers must pass precompressed bytes through.
      encodeBody: serveWasm ? 'manual' : 'automatic',
    })
  },
}
