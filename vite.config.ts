import { defineConfig } from 'vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { ffmpegCorePlugin } from './vite-plugin-ffmpeg-core.ts'
import { pandocWasmPlugin } from './vite-plugin-pandoc-wasm.ts'
import {
  engineProfilesPlugin,
  mp3WorkerPlugin,
} from './vite-plugin-engine-profiles.ts'
import { onnxProfilePlugin } from './vite-plugin-onnx.ts'
import { wasmAssetsPlugin } from './vite-plugin-wasm-assets.ts'
import { seoPagesPlugin } from './vite-plugin-seo-pages.ts'
import { pdfAssetsPlugin } from './vite-plugin-pdf-assets.ts'
import { toolPrefetchPlugin } from './vite-plugin-tool-prefetch.ts'

const appShellChunk = 'app-shell'

export default defineConfig(({ command, isPreview, mode }) => ({
  build: {
    // The Vite-only preview reads the same assets as the packaged Worker.
    outDir:
      isPreview && mode === 'static'
        ? '.cloudflare/output/v1/workers/default/assets'
        : undefined,
  },
  environments: {
    client: {
      build: {
        target: ['chrome135', 'safari26', 'firefox140'],
        sourcemap: true,
        modulePreload: { polyfill: false },
        rolldownOptions: {
          output: {
            codeSplitting: {
              // Initialize reporting first, then load the React shell together.
              // Tool routes and processing engines stay lazy.
              groups: [
                { name: 'bootstrap', tags: ['$initial'] },
                {
                  name: appShellChunk,
                  test: /[\\/]src[\\/]renderApp\.tsx$/u,
                  includeDependenciesRecursively: true,
                },
              ],
            },
          },
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      '@pdf-lib/fontkit',
      'qrcode',
      'mediabunny',
      '@mediabunny/mp3-encoder',
    ],
    exclude: [
      '@ffmpeg/core-mt',
      '@ffmpeg/ffmpeg',
      '@ffmpeg/util',
      '7z-wasm',
      '@imagemagick/magick-wasm',
      'libimagequant-wasm',
      'pdfjs-dist',
      'onnxruntime-web/wasm',
      '@uswriting/exiftool',
      'hash-wasm',
      'pandoc-wasm',
      '@myriaddreamin/typst.ts',
      '@myriaddreamin/typst-ts-web-compiler',
    ],
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    ffmpegCorePlugin(),
    pandocWasmPlugin(),
    pdfAssetsPlugin(),
    onnxProfilePlugin(),
    engineProfilesPlugin(),
    toolPrefetchPlugin(appShellChunk),
    (!isPreview || mode === 'static') && wasmAssetsPlugin(),
    // Use the Workers runtime for production builds and the full Worker preview.
    // Development and the static browser tests need Vite's normal middleware.
    (command === 'build' || (isPreview && mode !== 'static')) &&
      cloudflare({ types: { generate: false } }),
    tailwindcss(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    seoPagesPlugin(),
    command === 'build' &&
      sentryVitePlugin({
        authToken: process.env.SENTRY_AUTH_TOKEN,
        org: 'happy-human',
        project: 'toolbox-react',
        sourcemaps: { delete: false },
        telemetry: false,
      }).map((plugin) => ({
        ...plugin,
        applyToEnvironment: (env) => env.name === 'client',
      })),
  ],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  assetsInclude: ['**/*.wasm'],
  worker: {
    format: 'es',
    plugins: () => [mp3WorkerPlugin()],
  },
}))
