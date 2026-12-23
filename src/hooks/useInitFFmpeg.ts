import { message, renderMessage } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { messageFromError } from '@/i18n/MessageError'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useState, useCallback } from 'react'
import type { FFmpeg } from '@ffmpeg/ffmpeg'

interface UseInitFFmpegReturn {
  ffmpeg: FFmpeg | null
  isInitialized: boolean
  isInitializing: boolean
  error: string | null
  init: () => Promise<FFmpeg | null>
  setProgressCallback: (callback: (progress: number) => void) => void
}

let initializationPromise: Promise<void> | null = null
let ffmpegInstance: FFmpeg | null = null
let isInitialized = false
let progressCallback: ((progress: number) => void) | null = null
async function getCoreUrls() {
  if (import.meta.env.DEV)
    return {
      script: '/ffmpeg-core/ffmpeg-core.js',
      wasm: '/ffmpeg-core/ffmpeg-core.wasm',
      worker: '/ffmpeg-core/ffmpeg-core.worker.js',
    }
  const [script, wasm, worker] = await Promise.all([
    import('@ffmpeg/core-mt?url'),
    import('@ffmpeg/core-mt/wasm?url'),
    import('@ffmpeg/core-mt/worker?url&no-inline'),
  ])
  return { script: script.default, wasm: wasm.default, worker: worker.default }
}
type CoreAssets = Promise<{
  coreURL: string
  wasmURL: string
  workerURL: string
}>
let coreAssets: CoreAssets | null = null
let profiledAssets: CoreAssets | null = null

// Lazy load FFmpeg modules
async function loadFFmpegModules() {
  console.log('🎬 FFmpeg: Loading FFmpeg modules...')
  const [ffmpegModule, utilModule] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ])
  console.log('🎬 FFmpeg: Modules loaded successfully')
  return {
    FFmpeg: ffmpegModule.FFmpeg,
    toBlobURL: utilModule.toBlobURL,
  }
}

function getAssets(profile?: string) {
  // Blob URLs keep the core and worker same-origin under cross-origin isolation.
  return Promise.all([loadFFmpegModules(), getCoreUrls()])
    .then(async ([{ toBlobURL }, coreUrls]) => ({
      coreURL: await toBlobURL(coreUrls.script, 'text/javascript'),
      wasmURL: await toBlobURL(profile ?? coreUrls.wasm, 'application/wasm'),
      workerURL: await toBlobURL(coreUrls.worker, 'text/javascript'),
    }))
    .catch((error: unknown) => {
      if (profile) profiledAssets = null
      else coreAssets = null
      throw error
    })
}

export async function loadFFmpeg(
  ffmpeg: FFmpeg,
  signal?: AbortSignal,
  profile?: string,
) {
  const assets = await (profile
    ? (profiledAssets ??= getAssets(profile))
    : (coreAssets ??= getAssets()))
  signal?.throwIfAborted()
  await ffmpeg.load(assets, { signal })
}

export function useInitFFmpeg(): UseInitFFmpegReturn {
  const t = useTranslator()
  const setProgressCallback = useCallback(
    (callback: (progress: number) => void) => {
      progressCallback = callback
    },
    [],
  )

  const [state, setState] = useState<
    Omit<UseInitFFmpegReturn, 'error'> & { error: MessageText | null }
  >({
    ffmpeg: null,
    isInitialized: false,
    isInitializing: false,
    error: null,
    init: () => Promise.resolve(null),
    setProgressCallback,
  })

  const init = useCallback(async (): Promise<FFmpeg | null> => {
    // If already initialized, return immediately
    if (isInitialized && ffmpegInstance) {
      setState((prev) => ({
        ...prev,
        ffmpeg: ffmpegInstance,
        isInitialized: true,
        isInitializing: false,
        error: null,
        setProgressCallback,
      }))
      return ffmpegInstance
    }

    // If initialization is already in progress, wait for it
    if (initializationPromise) {
      setState((prev) => ({ ...prev, isInitializing: true }))
      try {
        await initializationPromise
        setState((prev) => ({
          ...prev,
          ffmpeg: ffmpegInstance,
          isInitialized: true,
          isInitializing: false,
          error: null,
          setProgressCallback,
        }))
      } catch (error) {
        setState((prev) => ({
          ...prev,
          isInitialized: false,
          isInitializing: false,
          error: messageFromError(
            error,
            message('useInitFFmpegFailedToInitializeFFmpeg'),
          ),
          setProgressCallback,
        }))
      }
      return ffmpegInstance
    }

    // Start initialization
    setState((prev) => ({ ...prev, isInitializing: true, error: null }))

    initializationPromise = (async () => {
      try {
        const { FFmpeg } = await loadFFmpegModules()

        ffmpegInstance = new FFmpeg()

        // Set up logging
        ffmpegInstance.on('log', ({ message }) => {
          console.log('FFmpeg:', message)
        })
        ffmpegInstance.on('progress', (event) => {
          console.log('FFmpeg progress:', event)
          // Use the actual progress value from FFmpeg (0-1 float)
          if (progressCallback && event.progress !== undefined) {
            progressCallback(event.progress)
          }
        })

        await loadFFmpeg(ffmpegInstance)
        isInitialized = true
      } catch (err) {
        console.error('Failed to initialize FFmpeg:', err)
        throw err
      }
    })()

    try {
      await initializationPromise
      setState((prev) => ({
        ...prev,
        ffmpeg: ffmpegInstance,
        isInitialized: true,
        isInitializing: false,
        error: null,
        setProgressCallback,
      }))
    } catch (error) {
      initializationPromise = null
      setState((prev) => ({
        ...prev,
        isInitialized: false,
        isInitializing: false,
        error: messageFromError(
          error,
          message('useInitFFmpegFailedToInitializeFFmpeg'),
        ),
        setProgressCallback,
      }))
    }
    return ffmpegInstance
  }, [setProgressCallback])

  return {
    ffmpeg: state.ffmpeg,
    isInitialized: state.isInitialized,
    isInitializing: state.isInitializing,
    error: state.error === null ? null : renderMessage(t, state.error),
    init,
    setProgressCallback,
  }
}
