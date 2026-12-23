import type { Plugin } from 'vite'
import { verifiedRuntime } from './scripts/onnx-profile.ts'

/** Publish a separate, immutable candidate. Vite still emits the stock URL for recovery. */
export function onnxProfilePlugin(): Plugin {
  let asset: { fileName: string; source: Uint8Array } | undefined
  return {
    name: 'toolbox-onnx-profile',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    config() {
      if (process.env.TOOLBOX_ONNX_PROFILE === '0') return
      try {
        const { bytes, hash } = verifiedRuntime()
        asset = {
          fileName: 'assets/ort-profile-' + hash.slice(0, 8) + '.wasm',
          source: bytes,
        }
        return {
          define: {
            'import.meta.env.ONNX_PROFILE': JSON.stringify(asset.fileName),
          },
        }
      } catch (error) {
        console.warn(
          'Using stock ONNX Runtime. Run pnpm profile:onnx to regenerate.',
          error,
        )
      }
    },
    buildStart() {
      if (asset) this.emitFile({ type: 'asset', ...asset })
    },
  }
}
