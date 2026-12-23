import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { captureEvent, flush, getClient, withScope } from '@sentry/browser'
import { captureError, initSentry } from '../sentry'
import { siteUrl } from '../seo'

// Exercise the actual SDK and envelope serialization without any network I/O.
const send = vi.hoisted(() =>
  vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}'))),
)
vi.mock('@sentry/browser', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@sentry/browser')>()
  return {
    ...sdk,
    makeFetchTransport: (
      options: Parameters<typeof sdk.makeFetchTransport>[0],
    ) => sdk.makeFetchTransport(options, send),
  }
})

beforeAll(initSentry)

afterEach(() => {
  send.mockClear()
})

const secret = 'PRIVATE-person@example.com-passphrase.pdf'
const query = 'mode=A%2BB&mode=C&t%6Fken=' + secret + '&from=demo#' + secret
const filteredQuery = 'mode=A%2BB&mode=C&t%6Fken=[Filtered]&from=demo'
const filename = siteUrl + '/assets/pdfs.edit-abc123_X.js'
const debugId = '12345678-1234-1234-1234-123456789abc'

function sentLines() {
  expect(send).toHaveBeenCalledOnce()
  const [, request] = send.mock.calls[0]
  expect(request).toMatchObject({
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  const body = request?.body
  if (typeof body !== 'string') throw new Error('Expected a text envelope')
  expect(body).not.toContain('PRIVATE')
  return body.split('\n')
}

async function envelope() {
  await flush()
  const lines = sentLines()
  expect(lines).toHaveLength(3)
  expect(Object.keys(JSON.parse(lines[0]) as object).sort()).toEqual([
    'event_id',
    'sent_at',
  ])
  expect(JSON.parse(lines[1])).toEqual({ type: 'event' })
  return JSON.parse(lines[2]) as import('@sentry/browser').Event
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
  expect(event.tags).toMatchObject({
    source: 'processing',
    route: '/pdfs/edit',
  })
  expect(event.sdk?.settings).toEqual({ infer_ip: 'auto' })
  expect(event.exception?.values).toEqual([
    {
      type: 'TypeError',
      value: 'Toolbox error',
      mechanism: { type: 'generic', handled: true },
    },
  ])
  expect(event.user).toBeUndefined()
  expect(Object.keys(event.contexts ?? {})).toEqual(['trace'])
  expect(event.contexts?.trace?.span_id).toMatch(/^[a-f0-9]{16}$/u)
  expect(event.contexts?.trace?.trace_id).toMatch(/^[a-f0-9]{32}$/u)
})

it('retains page query parameters without changing route grouping or passing through request data', async () => {
  expect(getClient()?.getDataCollectionOptions().urlQueryParams).toBe(true)
  captureEvent({
    tags: { source: 'window', path: '/pdfs/edit' },
    exception: { values: [{ value: secret }] },
    request: {
      url: siteUrl + '/pt-br/pdfs/edit?' + query,
      headers: { authorization: secret },
      data: secret,
    },
  })
  const event = await envelope()
  expect(event.request).toEqual({
    url: siteUrl + '/pdfs/edit?' + filteredQuery,
  })
  expect(event.tags?.route).toBe('/pdfs/edit')
  expect(event.fingerprint).toEqual(['window', '/pdfs/edit', 'Error'])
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
  expect(event.tags).toMatchObject({ source: 'window', route: 'unknown' })
  expect(event.request).toBeUndefined()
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

it('drops unsupported envelopes and exceptions outside the reporting API', async () => {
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

const traceId = 'a'.repeat(32)
const spanId = 'b'.repeat(16)
const release = 'c'.repeat(40)
const timestamp = new Date().toISOString()

it('tracks sessions with IP inference and drops user identifiers', async () => {
  await getClient()!
    .getTransport()!
    .send([
      { sent_at: secret },
      [
        [
          { type: 'session' },
          {
            sid: traceId,
            did: secret,
            init: true,
            status: 'ok',
            errors: 0,
            timestamp,
            started: timestamp,
            attrs: { release, user_agent: secret, ip_address: secret },
          },
        ],
      ],
    ])
  expect(JSON.parse(sentLines()[2])).toMatchObject({
    sid: traceId,
    attrs: { release, ip_address: '{{auto}}' },
  })
})

it('preserves console severity and subsystem without console arguments', async () => {
  await getClient()!
    .getTransport()!
    .send([
      { sent_at: secret },
      [
        [
          {
            type: 'log',
            item_count: 2,
            content_type: 'application/vnd.sentry.items.log+json',
          },
          {
            items: [
              {
                level: 'info',
                timestamp: 1,
                trace_id: traceId,
                body: '📋 Metadata: ' + secret,
                attributes: { filename: { type: 'string', value: secret } },
              },
              { level: 'error', timestamp: 2, body: secret },
            ],
          },
        ],
      ],
    ])
  expect(JSON.parse(sentLines()[2])).toMatchObject({
    ingest_settings: { infer_ip: 'auto' },
    items: [
      { level: 'info', body: 'Metadata', trace_id: traceId },
      { level: 'error', body: 'Console' },
    ],
  })
})

it('keeps trace timings and known tool routes without file URLs or descriptions', async () => {
  const span = {
    trace_id: traceId,
    span_id: spanId,
    status: 'ok' as const,
    start_timestamp: 1,
    end_timestamp: 2,
    name: secret,
    is_segment: true,
    attributes: {
      'url.path': {
        type: 'string' as const,
        value: '/pt-br/pdfs/edit?name=' + secret,
      },
      'sentry.op': { type: 'string' as const, value: 'pageload' },
      'url.full': {
        type: 'string' as const,
        value: 'blob:' + siteUrl + '/' + secret,
      },
    },
  }
  await getClient()!
    .getTransport()!
    .send([
      {
        sent_at: secret,
        trace: { transaction: secret, trace_id: traceId, public_key: secret },
      },
      [
        [
          {
            type: 'span',
            item_count: 3,
            content_type: 'application/vnd.sentry.items.span.v2+json',
          },
          {
            items: [
              span,
              {
                ...span,
                span_id: '2'.repeat(16),
                attributes: {
                  ...span.attributes,
                  'url.full': {
                    type: 'string',
                    value: siteUrl + '/pt-br/pdfs/edit?' + query,
                  },
                },
              },
              {
                ...span,
                span_id: '1'.repeat(16),
                is_segment: false,
                parent_span_id: spanId,
                attributes: { 'sentry.op': { type: 'string', value: secret } },
              },
            ],
          },
        ],
      ],
    ])
  expect(JSON.parse(sentLines()[2])).toMatchObject({
    ingest_settings: { infer_ip: 'auto' },
    items: [
      {
        name: '/pdfs/edit',
        trace_id: traceId,
        span_id: spanId,
        start_timestamp: 1,
        end_timestamp: 2,
      },
      {
        name: '/pdfs/edit',
        attributes: {
          'url.full': { value: siteUrl + '/pdfs/edit?' + filteredQuery },
          'url.query': { value: filteredQuery },
        },
      },
      { name: 'browser', parent_span_id: spanId },
    ],
  })
})

it('masks replay snapshots, mutations and input while retaining interactions', async () => {
  const url = siteUrl + '/images/resize?name=' + secret
  const recording =
    secret +
    '\n' +
    JSON.stringify([
      { type: 4, data: { href: url } },
      {
        type: 2,
        data: {
          node: {
            tagName: 'a',
            attributes: {
              title: secret,
              href: 'blob:' + url,
              src: 'data:image/jpeg;base64,' + secret,
              download: secret,
              'aria-label': secret,
              class: secret,
              style: 'url(' + secret + ')',
            },
            childNodes: [{ textContent: secret }],
          },
        },
      },
      {
        type: 3,
        data: {
          source: 0,
          texts: [{ value: secret }],
          attributes: [
            {
              attributes: {
                style: { background: secret },
                'data-file': secret,
              },
            },
          ],
        },
      },
      { type: 3, data: { source: 5, text: secret } },
      { type: 3, data: { source: 2, x: 21, y: 42 } },
      { type: 5, data: { tag: 'console', payload: secret } },
    ])
  await getClient()!
    .getTransport()!
    .send([
      { sent_at: secret },
      [
        [
          { type: 'replay_event' },
          {
            replay_id: traceId,
            segment_id: 1,
            replay_type: 'buffer',
            urls: [siteUrl + '/images/resize?' + query, 'file:///' + secret],
            segment_names: [secret],
            error_ids: [secret],
            trace_ids: [traceId],
            user: { email: secret },
            request: { url },
            tags: { filename: secret },
          },
        ],
        [{ type: 'replay_recording', length: recording.length }, recording],
      ],
    ])
  const lines = sentLines()
  expect(lines.join('\n')).not.toMatch(/blob:|data:image|file:\/\//u)
  expect(JSON.parse(lines[2])).toMatchObject({
    urls: [siteUrl + '/images/resize?' + filteredQuery, siteUrl + '/404'],
    segment_names: ['/images/resize', 'unknown'],
    trace_ids: [traceId],
    error_ids: [],
    sdk: { settings: { infer_ip: 'auto' } },
  })
  expect(JSON.parse(lines[3])).toEqual({
    type: 'replay_recording',
    length: new TextEncoder().encode(lines.slice(4).join('\n')).length,
  })
  expect(JSON.parse(lines[4])).toEqual({ segment_id: 1 })
  expect(JSON.parse(lines[5])).toMatchObject([
    { data: { href: siteUrl + '/images/resize' } },
    { data: { node: { childNodes: [{ textContent: '***' }] } } },
    { data: { texts: [{ value: '***' }] } },
    { data: { text: '***' } },
    { data: { source: 2, x: 21, y: 42 } },
  ])
})

it('reports the ONNX recovery stage without sending file or model output', async () => {
  captureError(new Error(secret), 'onnx.profile.run', '/images/ocr')
  const event = await envelope()
  expect(event.tags).toMatchObject({
    source: 'onnx.profile.run',
    route: '/images/ocr',
  })
  expect(event.fingerprint).toEqual([
    'onnx.profile.run',
    '/images/ocr',
    'Error',
  ])
  expect(event.exception?.values?.[0]).toMatchObject({
    value: 'Toolbox error',
    mechanism: { handled: true },
  })
})

it('reports a handled WASM fallback without worker inputs or diagnostics', async () => {
  captureError(new Error(secret), 'wasm.typst', '/office-documents/convert')
  const event = await envelope()
  expect(event.tags).toMatchObject({
    source: 'wasm.typst',
    route: '/office-documents/convert',
  })
  expect(event.fingerprint).toEqual([
    'wasm.typst',
    '/office-documents/convert',
    'Error',
  ])
  expect(event.exception?.values?.[0]).toMatchObject({
    value: 'Toolbox error',
    mechanism: { handled: true },
  })
  expect(JSON.stringify(event)).not.toContain(secret)
})
