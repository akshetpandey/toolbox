import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

const files = new Map([
  [
    '/ffmpeg-core/ffmpeg-core.js',
    { source: import.meta.resolve('@ffmpeg/core-mt'), type: 'text/javascript' },
  ],
  [
    '/ffmpeg-core/ffmpeg-core.wasm',
    {
      source: import.meta.resolve('@ffmpeg/core-mt/wasm'),
      type: 'application/wasm',
    },
  ],
  [
    '/ffmpeg-core/ffmpeg-core.worker.js',
    {
      source: import.meta.resolve('@ffmpeg/core-mt/worker'),
      type: 'text/javascript',
    },
  ],
])

export function ffmpegCorePlugin(): Plugin {
  return {
    name: 'ffmpeg-core-serve',
    apply: 'serve',
    configureServer(server) {
      // A blob worker needs the original script bytes. Vite otherwise adds
      // module imports to the JavaScript served by the development server.
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next()
        const asset = files.get(request.url?.split('?')[0] ?? '')
        if (!asset) return next()

        const data = readFileSync(new URL(asset.source))
        response.setHeader('Content-Type', asset.type)
        response.setHeader('Content-Length', data.length)
        response.end(request.method === 'HEAD' ? undefined : data)
      })
    },
  }
}
