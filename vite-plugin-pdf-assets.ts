import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import type { Plugin } from 'vite'

export function pdfAssetsPlugin(): Plugin {
  const require = createRequire(import.meta.url)
  const root = 'pdf-engines'
  const pdfjs = dirname(require.resolve('pdfjs-dist/package.json'))
  const assets = new Map<string, string>()
  const add = (filename: string, source: string) => {
    assets.set(`/${root}/pdfjs/${filename}`, source)
  }
  add('pdf.worker.min.mjs', resolve(pdfjs, 'legacy/build/pdf.worker.min.mjs'))
  add('LICENSE', resolve(pdfjs, 'LICENSE'))
  for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
    const source = resolve(pdfjs, folder)
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('quickjs')) continue
      add(`${folder}/${entry.name}`, resolve(source, entry.name))
    }
  }

  let buildDirectory: string
  const buildAssets = new Map<string, Buffer>()

  return {
    name: 'toolbox-pdf-engines',
    applyToEnvironment: (env) => env.name === 'client',
    config(_config, { command }) {
      if (command !== 'build') return

      // PDF.js requests sidecars by filename. Version the directory so
      // those relative URLs stay valid and every file can be cached together.
      const hash = createHash('sha256')
      for (const [pathname, file] of [...assets].sort(([left], [right]) =>
        left.localeCompare(right, 'en'),
      )) {
        const source = readFileSync(file)
        const logicalName = pathname.slice(1)
        hash.update(logicalName).update('\0')
        hash.update(createHash('sha256').update(source).digest())
        buildAssets.set(logicalName, source)
      }
      buildDirectory = `assets/${root}-${hash.digest('base64url').slice(0, 8)}`
      return {
        define: {
          'import.meta.env.TOOLBOX_PDF_ASSETS': JSON.stringify(
            `/${buildDirectory}/`,
          ),
        },
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next()
        const pathname = request.url?.split('?')[0]
        const file = pathname && assets.get(pathname)
        if (!file) return next()
        // These responses bypass Vite's static middleware. The workers need
        // the same isolation headers as the page that creates them.
        for (const [name, value] of Object.entries(
          server.config.server.headers ?? {},
        )) {
          if (value !== undefined) response.setHeader(name, value)
        }
        const data = readFileSync(file)
        response.setHeader('Content-Length', data.length)
        response.setHeader(
          'Content-Type',
          /\.m?js$/.test(file)
            ? 'text/javascript'
            : file.endsWith('.wasm')
              ? 'application/wasm'
              : 'application/octet-stream',
        )
        response.end(request.method === 'HEAD' ? undefined : data)
      })
    },
    generateBundle() {
      for (const [name, source] of buildAssets) {
        this.emitFile({
          type: 'asset',
          name,
          fileName: `${buildDirectory}/${name.slice(root.length + 1)}`,
          source,
        })
      }
    },
  }
}
