import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'toolbox',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-04-03',
    env: { ASSETS: bindings.assets() },
    assets: {
      notFoundHandling: '404-page',
      runWorkerFirst: true,
    },
    observability: { enabled: true },
  },
})
