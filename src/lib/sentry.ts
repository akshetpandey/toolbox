import {
  browserSessionIntegration,
  browserTracingIntegration,
  captureException,
  consoleLoggingIntegration,
  createUrlRouteProvider,
  httpContextIntegration,
  init,
  makeFetchTransport,
  replayIntegration,
  SDK_VERSION,
} from '@sentry/browser'
import type {
  BrowserOptions,
  Event,
  ExhaustiveDataCollection,
  StackFrame,
} from '@sentry/browser'
import { splitLanguagePath } from '@/i18n/locales'
import { siteUrl } from './seo'
import { isToolboxPagePath } from './toolPaths'
import { isId, isSpanId, redactTelemetry, releaseId } from './sentryTelemetry'
import { toolPage, toolRoute } from './sentryUrl'

const dsn =
  'https://38d29462f035766236e6351eab93e25d@o4509596293726208.ingest.us.sentry.io/4509596298575872'
const sources = [
  'window',
  'rejection',
  'react.uncaught',
  'react.caught',
  'react.recoverable',
  'processing',
  'onnx.profile.load',
  'onnx.profile.run',
  'onnx.full',
  'wasm.pandoc',
  'wasm.typst',
  'wasm.archive',
  'wasm.magick',
  'wasm.exif',
  'wasm.magic',
  'wasm.png',
  'wasm.lame',
  'wasm.ffmpeg',
] as const
export type ErrorSource = (typeof sources)[number]
const errorTypes = new Set([
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'AggregateError',
  'DOMException',
  'RuntimeError',
  'CompileError',
  'LinkError',
])

// A stack can contain user input in its function names, paths and even
// apparent frames inside a multiline message. Keep only our instrumented JS.
function appStack(event: Event, frames: StackFrame[]) {
  const files = new Map<string, string>()
  for (const image of event.debug_meta?.images ?? []) {
    if (
      image.type === 'sourcemap' &&
      image.code_file.startsWith(siteUrl + '/assets/') &&
      /^\/assets\/[\w.-]+-[\w-]{8}\.js$/u.test(
        image.code_file.slice(siteUrl.length),
      ) &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(image.debug_id)
    )
      files.set(image.code_file, image.debug_id)
  }
  const safeFrames: StackFrame[] = []
  for (const { filename, lineno, colno } of frames) {
    if (!filename || !files.has(filename)) continue
    safeFrames.push({
      filename,
      lineno: Number.isSafeInteger(lineno) ? lineno : undefined,
      colno: Number.isSafeInteger(colno) ? colno : undefined,
      in_app: true,
    })
  }
  const images = Array.from(files, ([code_file, debug_id]) => ({
    type: 'sourcemap' as const,
    code_file,
    debug_id,
  }))
  return { frames: safeFrames, images }
}

function redactEvent(event: Event) {
  const exception = event.exception?.values?.at(-1)
  const source = sources.find((value) => value === event.tags?.source)
  if (!source || !exception || !isId(event.event_id)) return null

  const path = event.tags?.path
  const route =
    typeof path === 'string' && isToolboxPagePath(path) ? path : 'unknown'
  const page = toolPage(event.request?.url, route)
  const type =
    exception.type && errorTypes.has(exception.type) ? exception.type : 'Error'
  const { frames, images } = appStack(event, exception.stacktrace?.frames ?? [])
  const replayId = event.tags?.replayId
  const trace = event.contexts?.trace
  return {
    event_id: event.event_id,
    timestamp: Number.isFinite(event.timestamp) ? event.timestamp : undefined,
    platform: 'javascript',
    environment: 'production',
    release: releaseId(event.release),
    level: 'error',
    sdk: {
      name: 'sentry.javascript.browser',
      version: SDK_VERSION,
      settings: { infer_ip: 'auto' },
    },
    tags: { source, route, ...(isId(replayId) && { replayId }) },
    request: page ? { url: page.url } : undefined,
    contexts:
      isId(trace?.trace_id) && isSpanId(trace?.span_id)
        ? { trace: { trace_id: trace.trace_id, span_id: trace.span_id } }
        : undefined,
    exception: {
      values: [
        {
          type,
          value: 'Toolbox error',
          mechanism: {
            type: 'generic',
            handled:
              source === 'processing' ||
              source.startsWith('onnx.') ||
              source.startsWith('wasm.') ||
              source === 'react.caught' ||
              source === 'react.recoverable',
          },
          stacktrace: frames.length ? { frames } : undefined,
        },
      ],
    },
    debug_meta: images.length ? { images } : undefined,
    fingerprint:
      frames.length &&
      !source.startsWith('onnx.') &&
      !source.startsWith('wasm.')
        ? undefined
        : [source, route, type],
  } satisfies Event
}

// Rebuild the envelope at the transport boundary. Attachments, trace headers
// and SDK-internal events can bypass the normal beforeSend callback.
const redactingTransport: NonNullable<BrowserOptions['transport']> = (
  options,
) => {
  const transport = makeFetchTransport({
    ...options,
    fetchOptions: { credentials: 'omit', referrerPolicy: 'no-referrer' },
  })
  return {
    flush: (timeout) => transport.flush(timeout),
    send([, items]) {
      const item = items[0]
      if (item?.[0].type !== 'event') {
        const envelope = redactTelemetry(items)
        return envelope ? transport.send(envelope) : Promise.resolve({})
      }
      if (typeof item[1] !== 'object' || !('exception' in item[1]))
        return Promise.resolve({})
      const event = redactEvent(item[1])
      if (!event) return Promise.resolve({})
      return transport.send([
        { event_id: event.event_id, sent_at: new Date().toISOString() },
        [[{ type: 'event' }, event]],
      ])
    },
  }
}

export function initSentry() {
  init({
    dsn,
    routeProvider: createUrlRouteProvider(({ pathname }) =>
      toolRoute(pathname),
    ),
    defaultIntegrations: false,
    integrations: [
      browserSessionIntegration(),
      httpContextIntegration(),
      browserTracingIntegration({
        traceFetch: false,
        traceXHR: false,
      }),
      consoleLoggingIntegration(),
      replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
        block: [
          '.source-slot',
          '[data-slot="tool-files"]',
          '.studio-preview',
          'canvas',
          'iframe',
          'object',
          'embed',
          'input',
          'textarea',
          '[contenteditable]',
          'a[download]',
        ],
        networkCaptureBodies: false,
        beforeAddRecordingEvent: () => null,
        // The transport inspects the uncompressed DOM before sending it.
        useCompression: false,
      }),
    ],
    tracesSampleRate: 1,
    tracePropagationTargets: [],
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    dataCollection: {
      userInfo: true,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: true,
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      stackFrameVariables: false,
      frameContextLines: 0,
    } satisfies ExhaustiveDataCollection,
    transport: redactingTransport,
  })
}

export function captureError(
  error: unknown,
  source: ErrorSource,
  pathname: string,
) {
  const { path } = splitLanguagePath(pathname)
  captureException(error instanceof Error ? error : 'Non-error thrown', {
    tags: { source, path },
  })
}
