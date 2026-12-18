import { afterEach, expect, it, vi } from 'vitest'
import { MessageError } from '@/i18n/MessageError'
import { setupErrorReporting } from '../errorReporting'
import { reportToolError } from '../reportToolError'
import { siteUrl } from '../seo'

const { captureError, initSentry, loadReactApp } = vi.hoisted(() => ({
  captureError: vi.fn(),
  initSentry: vi.fn(),
  loadReactApp: vi.fn(() => ({ renderApp: vi.fn() })),
}))
vi.mock('../sentry', () => ({ captureError, initSentry }))
vi.mock('../../renderApp', loadReactApp)

function setLocation(production: boolean, origin: string) {
  vi.stubEnv('PROD', production)
  const target = Object.assign(new EventTarget(), {
    location: { origin, pathname: '/es/images/ocr' },
  })
  vi.stubGlobal('window', target)
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  captureError.mockReset()
  initSentry.mockReset()
})

it('initializes Sentry before the React module loads', async () => {
  setLocation(true, siteUrl)
  await import('../../main')
  await vi.dynamicImportSettled()
  expect(initSentry).toHaveBeenCalledOnce()
  expect(loadReactApp).toHaveBeenCalledOnce()
  expect(initSentry).toHaveBeenCalledBefore(loadReactApp)
})

it('leaves development, previews and self-hosted copies alone', () => {
  for (const [prod, origin] of [
    [false, siteUrl],
    [true, 'http://localhost:4173'],
    [true, siteUrl + '.example.com'],
  ] as const) {
    setLocation(prod, origin)
    expect(setupErrorReporting()).toBeUndefined()
    reportToolError(new Error())
  }
  expect(initSentry).not.toHaveBeenCalled()
  expect(captureError).not.toHaveBeenCalled()
})

it('allows startup to continue if monitoring fails', () => {
  setLocation(true, siteUrl)
  initSentry.mockImplementationOnce(() => {
    throw new Error('Monitoring unavailable')
  })
  expect(setupErrorReporting()).toBeUndefined()
})

it('handles global and React errors and reports only unexpected processing failures', () => {
  setLocation(true, siteUrl)
  const handlers = setupErrorReporting()!
  const error = new TypeError()
  window.dispatchEvent(new ErrorEvent('error', { error }))
  window.dispatchEvent(
    Object.assign(new Event('unhandledrejection'), { reason: error }),
  )
  handlers.onCaughtError(error)
  handlers.onUncaughtError(error)
  handlers.onRecoverableError(error)
  reportToolError(error)
  reportToolError(new MessageError('imagesOcrNoTextWasFoundTryA'))
  reportToolError(new DOMException('Cancelled', 'AbortError'))
  expect(captureError.mock.calls).toEqual(
    [
      'window',
      'rejection',
      'react.caught',
      'react.uncaught',
      'react.recoverable',
      'processing',
    ].map((source) => [error, source, '/es/images/ocr']),
  )
})
