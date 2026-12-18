import { afterEach, expect, it, vi } from 'vitest'
import { MessageError } from '@/i18n/MessageError'
import { setupErrorReporting } from '../errorReporting'
import { reportToolError } from '../reportToolError'
import { siteUrl } from '../seo'

const captureError = vi.hoisted(() => vi.fn())
vi.mock('../sentry', () => ({ captureError }))

function setup(production: boolean, origin: string) {
  vi.stubEnv('PROD', production)
  const target = Object.assign(new EventTarget(), {
    location: { origin, pathname: '/es/images/ocr' },
  })
  vi.stubGlobal('window', target)
  return setupErrorReporting()
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  captureError.mockReset()
})

it('leaves development, previews and self-hosted copies alone', async () => {
  for (const [prod, origin] of [
    [false, siteUrl],
    [true, 'http://localhost:4173'],
    [true, siteUrl + '.example.com'],
  ] as const) {
    expect(setup(prod, origin)).toBeUndefined()
    reportToolError(new Error())
  }
  await vi.dynamicImportSettled()
  expect(captureError).not.toHaveBeenCalled()
})

it('handles global and React errors and reports only unexpected processing failures', async () => {
  const handlers = setup(true, siteUrl)!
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
  await vi.dynamicImportSettled()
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
