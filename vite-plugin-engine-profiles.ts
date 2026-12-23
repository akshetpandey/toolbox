import { compactEncoder } from './scripts/mp3-profile.ts'
import type { Plugin } from 'vite'
import { compact, sources, type EngineKey } from './scripts/engine-profiles.ts'

// Only the media worker imports this lazy module. Development uses its plain
// re-export. Keep the vendor entry untouched for retry in a fresh worker.
let mp3Source: string | undefined
export function mp3WorkerPlugin(): Plugin {
  return {
    name: 'toolbox-mp3-profile',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/src/lib/lameProfile.ts') && mp3Source) return mp3Source
    },
  }
}

/** Publish profiles alongside unmodified stock engines. */
export function engineProfilesPlugin(): Plugin {
  const assets = new Map<string, Uint8Array>()
  return {
    name: 'toolbox-engine-profiles',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    config() {
      const disabled = new Set(process.env.TOOLBOX_DISABLE_PROFILES?.split(','))
      const urls: Partial<Record<EngineKey, string>> = {}
      for (const key of Object.keys(sources) as EngineKey[]) {
        if (disabled.has(key) || disabled.has('all')) continue
        try {
          const { bytes, hash } = compact(key)
          const path =
            'assets/' + key + '-profile-' + hash.slice(0, 12) + '.wasm'
          urls[key] = '/' + path
          assets.set(path, bytes)
        } catch (error) {
          console.warn(
            'Using stock ' +
              key +
              '. Run pnpm profile:' +
              (key === 'ffmpeg' ? 'ffmpeg' : 'engines') +
              ' to regenerate.',
            error,
          )
        }
      }
      mp3Source = undefined
      if (!disabled.has('all') && !disabled.has('lame')) {
        try {
          mp3Source = compactEncoder()
        } catch (error) {
          console.warn(
            'Using stock MP3 encoder. Run pnpm profile:mp3 to regenerate.',
            error,
          )
        }
      }
      return {
        define: {
          'import.meta.env.ENGINE_PROFILES': JSON.stringify(urls),
          'import.meta.env.MP3_PROFILE': JSON.stringify(!!mp3Source),
        },
      }
    },
    buildStart() {
      for (const [fileName, source] of assets)
        this.emitFile({ type: 'asset', fileName, source })
    },
  }
}
