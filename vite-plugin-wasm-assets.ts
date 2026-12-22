import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream'
import {
  brotliCompressSync,
  constants,
  createGunzip,
  gzipSync,
} from 'node:zlib'
import { resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { wasmEncoding } from './src/lib/wasmEncoding.ts'

async function isGzipped(filePath: string): Promise<boolean> {
  let file
  try {
    file = await open(filePath, 'r')
    const signature = Buffer.alloc(2)
    await file.read(signature, 0, signature.length, 0)
    return signature[0] === 0x1f && signature[1] === 0x8b
  } catch {
    // Missing assets must reach Vite's normal fallback without gzip headers.
    return false
  } finally {
    await file?.close()
  }
}

/** Compress client WASM before Cloudflare packages the assets, including PDF sidecars. */
export function wasmAssetsPlugin(): Plugin {
  return {
    name: 'wasm-assets',
    applyToEnvironment: (env) => env.name === 'client',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type === 'asset' && file.fileName.endsWith('.wasm')) {
            // Keep the original URL as the gzip fallback. Only the server
            // selects the sidecar, so engine loaders and prefetch URLs agree.
            this.emitFile({
              type: 'asset',
              fileName: file.fileName + '.br',
              source: brotliCompressSync(file.source, {
                params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
              }),
            })
            file.source = gzipSync(file.source, { level: 9 })
          }
        }
      },
    },
    configurePreviewServer(server) {
      const outDir = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next()
        let url: URL
        let pathname: string
        try {
          url = new URL(req.url ?? '/', 'http://localhost')
          pathname = decodeURIComponent(url.pathname)
        } catch {
          return next()
        }
        const base = server.config.base
        if (!pathname.startsWith(base) || !pathname.endsWith('.wasm'))
          return next()
        const filePath = resolve(outDir, pathname.slice(base.length))
        if (!filePath.startsWith(outDir + sep)) return next()

        // Let Vite handle raw modules and missing-file fallbacks as usual.
        void isGzipped(filePath).then((gzipped) => {
          if (!gzipped) return next()
          const encoding = wasmEncoding(req.headers['accept-encoding'])
          res.setHeader('Vary', 'Accept-Encoding')
          if (!encoding) {
            res.statusCode = 406
            return res.end()
          }
          res.setHeader('Content-Type', 'application/wasm')
          if (encoding === 'identity') {
            if (req.method === 'HEAD') return res.end()
            pipeline(
              createReadStream(filePath),
              createGunzip(),
              res,
              (error) => {
                if (error) next(error)
              },
            )
            return
          }
          if (encoding === 'br') req.url = url.pathname + '.br' + url.search
          res.setHeader('Content-Encoding', encoding)
          next()
        }, next)
      })
    },
  }
}
