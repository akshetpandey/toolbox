import { siteUrl } from './seo'
import type { ErrorSource } from './sentry'

function enabled() {
  return (
    import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    window.location.origin === siteUrl
  )
}

// Register before loading translations or hydrating. Keep the SDK off the
// startup path, and never let a failed import or report break the workspace.
export function reportError(error: unknown, source: ErrorSource) {
  if (
    !enabled() ||
    ((error instanceof Error || error instanceof DOMException) &&
      error.name === 'AbortError')
  )
    return
  const path = window.location.pathname
  void import('./sentry')
    .then(({ captureError }) => captureError(error, source, path))
    .catch(() => {
      // Offline or blocked by the browser.
    })
}

export function setupErrorReporting() {
  if (!enabled()) return
  window.addEventListener('error', (event) =>
    reportError(event.error, 'window'),
  )
  window.addEventListener('unhandledrejection', (event) =>
    reportError(event.reason, 'rejection'),
  )
  return {
    onUncaughtError: (error: unknown) => reportError(error, 'react.uncaught'),
    onCaughtError: (error: unknown) => reportError(error, 'react.caught'),
    onRecoverableError: (error: unknown) =>
      reportError(error, 'react.recoverable'),
  }
}
