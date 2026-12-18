import { afterEach, expect, it, vi } from 'vitest'
import { captureEvent, flush, getClient, withScope } from '@sentry/react'
import { captureError } from '../sentry'
import { siteUrl } from '../seo'

// Exercise the actual SDK and envelope serialization without any network I/O.
const send = vi.hoisted(() =>
  vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}'))),
)
vi.mock('@sentry/react', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@sentry/react')>()
  return {
    ...sdk,
    makeFetchTransport: (
      options: Parameters<typeof sdk.makeFetchTransport>[0],
    ) => sdk.makeFetchTransport(options, send),
  }
})

afterEach(() => {
  send.mockClear()
})

const secret = 'PRIVATE-person@example.com-passphrase.pdf'
const filename = siteUrl + '/assets/pdfs.edit-abc123_X.js'
const debugId = '12345678-1234-1234-1234-123456789abc'

async function envelope() {
  await flush()
  expect(send).toHaveBeenCalledOnce()
  const [, request] = send.mock.calls[0]
  expect(request).toMatchObject({
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  const body = request?.body
  if (typeof body !== 'string') throw new Error('Expected a text envelope')
  expect(body).not.toContain('PRIVATE')
  const lines = body.split('\n')
  expect(lines).toHaveLength(3)
  expect(Object.keys(JSON.parse(lines[0]) as object).sort()).toEqual([
    'event_id',
    'sent_at',
  ])
  expect(JSON.parse(lines[1])).toEqual({ type: 'event' })
  return JSON.parse(lines[2]) as import('@sentry/react').Event
}

it('keeps a known tool and type without messages, causes, scope data or attachments', async () => {
  withScope((scope) => {
    scope.setUser({ email: secret, ip_address: '192.0.2.1' })
    scope.setExtra('file', new File([secret], secret))
    scope.setContext('qr', { password: secret })
    scope.addAttachment({ filename: secret, data: secret })
    scope.addBreadcrumb({ message: secret })
    scope.setTag('text', secret)
    captureError(
      new TypeError(secret, { cause: new Error(secret) }),
      'processing',
      '/pt-br/pdfs/edit',
    )
  })
  const event = await envelope()
  expect(event.tags).toEqual({ source: 'processing', route: '/pdfs/edit' })
  expect(event.sdk?.settings).toEqual({ infer_ip: 'never' })
  expect(event.exception?.values).toEqual([
    {
      type: 'TypeError',
      value: 'Toolbox error',
      mechanism: { type: 'generic', handled: true },
    },
  ])
  expect(event.user).toBeUndefined()
  expect(event.contexts).toBeUndefined()
})

it('retains only symbolication data for app bundles, even with forged stack frames and debug metadata', async () => {
  const url = filename + '?token=' + secret
  captureEvent({
    message: secret,
    transaction: secret,
    release: secret,
    fingerprint: [secret],
    tags: { source: 'window', path: '/' + secret },
    request: { url, headers: { authorization: secret }, data: secret },
    debug_meta: {
      images: [
        { type: 'sourcemap', code_file: filename, debug_id: debugId },
        { type: 'sourcemap', code_file: url, debug_id: debugId },
        {
          type: 'sourcemap',
          code_file: siteUrl + '/assets/app-abc123_X.js',
          debug_id: secret,
        },
      ],
    },
    exception: {
      values: [
        { value: secret },
        {
          type: secret,
          value: secret,
          mechanism: { type: secret, data: { secret } },
          stacktrace: {
            frames: [
              { filename: url },
              { filename: 'blob:' + url },
              { filename: 'data:text/plain,' + secret },
              { filename: 'file:///Users/' + secret },
              { filename: 'https://other.test/assets/app-abc123_X.js' },
              {
                filename,
                lineno: 2,
                colno: 42,
                function: secret,
                vars: { secret },
                abs_path: secret,
                context_line: secret,
              },
            ],
          },
        },
      ],
    },
  })
  const event = await envelope()
  expect(event.tags).toEqual({ source: 'window', route: 'unknown' })
  expect(event.exception?.values).toEqual([
    {
      type: 'Error',
      value: 'Toolbox error',
      mechanism: { type: 'generic', handled: false },
      stacktrace: {
        frames: [{ filename, lineno: 2, colno: 42, in_app: true }],
      },
    },
  ])
  expect(event.debug_meta?.images).toEqual([
    { type: 'sourcemap', code_file: filename, debug_id: debugId },
  ])
})

it('drops non-error envelopes and exceptions outside the reporting API', async () => {
  captureEvent({ message: secret })
  captureEvent({ exception: { values: [{ value: secret }] } })
  await getClient()!
    .getTransport()!
    .send([
      { event_id: secret, sent_at: secret },
      [
        [
          { type: 'user_report' },
          { event_id: secret, email: secret, name: secret, comments: secret },
        ],
      ],
    ])
  await flush()
  expect(send).not.toHaveBeenCalled()
})
