import { siteUrl } from './seo'
import { captureError, initSentry, type ErrorSource } from './sentry'

function enabled() {
  return (
    import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    window.location.origin === siteUrl
  )
}

export function reportError(error: unknown, source: ErrorSource) {
  if (
    !enabled() ||
    ((error instanceof Error || error instanceof DOMException) &&
      error.name === 'AbortError')
  )
    return
  try {
    captureError(error, source, window.location.pathname)
  } catch {
    // Reporting must never interrupt the tool's own error handling.
  }
}

export function setupErrorReporting() {
  if (!enabled()) return
  try {
    initSentry()
  } catch {
    // The workspace must still open if monitoring is unavailable.
    return
  }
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
