import type { makeFetchTransport } from '@sentry/browser'
import { redactRecording } from './sentryReplay'
import { toolPage, toolRoute } from './sentryUrl'
import { notFoundPath, siteUrl } from './seo'

type Envelope = Parameters<ReturnType<typeof makeFetchTransport>['send']>[0]
type Item = Envelope[1][number]

function isItem<T extends string>(
  item: Item | undefined,
  type: T,
): item is Extract<Item, [{ type: T }, unknown]> {
  return item?.[0].type === type
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value)
}

export function isSpanId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{16}$/u.test(value)
}

export function releaseId(value: unknown) {
  return typeof value === 'string' && /^[a-f0-9]{40}$/u.test(value)
    ? value
    : undefined
}

const ingest = { infer_ip: 'auto', infer_user_agent: 'never' } as const
const operations = new Set([
  'pageload',
  'navigation',
  'browser',
  'browser.domContentLoadedEvent',
  'browser.loadEvent',
  'ui.long-task',
  'ui.long-animation-frame',
  'ui.interaction',
  'resource.script',
  'resource.css',
  'resource.img',
  'resource.other',
  'resource.link',
  'resource.fetch',
  'resource.font',
  'mark',
  'measure',
  'paint',
  'web-vital',
])

// Engine output and console arguments can include EXIF, filenames and file
// contents. Retain only a known subsystem and the original log severity.
const labels = [
  'Metadata:',
  'ImageMagick:',
  'LibImageQuant:',
  'FFmpeg:',
  'FFmpeg progress:',
  'ArchiveProcessor:',
  'ArchiveTools:',
  'OfficeTools:',
  'ConvertTool:',
  'UtilitiesTools:',
  'VideoTools:',
  'PDF page count could not be read:',
]
function consoleLabel(message: string) {
  const label = labels.find((prefix) => message.includes(prefix))
  return label ? label.slice(0, -1) : 'Console'
}

// Rebuild each non-error envelope separately. In particular, the envelope's
// dynamic sampling context can carry an unsanitized URL even on a clean span.
export function redactTelemetry(items: Envelope[1]): Envelope | null {
  const [item, recording] = items
  const sent_at = new Date().toISOString()
  if (isItem(item, 'session') && 'sid' in item[1]) {
    const { sid, init, timestamp, started, duration, status, errors, attrs } =
      item[1]
    const release = releaseId(attrs?.release)
    if (!isId(sid) || !release) return null
    return [
      { sent_at },
      [
        [
          { type: 'session' },
          {
            sid,
            init,
            timestamp,
            started,
            duration,
            status,
            errors,
            attrs: {
              release,
              environment: 'production',
              ip_address: '{{auto}}',
            },
          },
        ],
      ],
    ]
  }
  if (isItem(item, 'log')) {
    const logs = item[1].items.map(
      ({ level, body, timestamp, trace_id, severity_number }) => ({
        level,
        body: consoleLabel(body),
        timestamp,
        trace_id: isId(trace_id) ? trace_id : undefined,
        severity_number,
        attributes: {
          'sentry.origin': {
            type: 'string' as const,
            value: 'auto.log.console',
          },
        },
      }),
    )
    return [
      { sent_at },
      [
        [
          {
            type: 'log',
            item_count: logs.length,
            content_type: 'application/vnd.sentry.items.log+json',
          },
          { version: 2, ingest_settings: ingest, items: logs },
        ],
      ],
    ]
  }
  if (isItem(item, 'span')) {
    const spans = item[1].items
      .filter(({ trace_id, span_id }) => isId(trace_id) && isSpanId(span_id))
      .map(
        ({
          trace_id,
          span_id,
          parent_span_id,
          start_timestamp,
          end_timestamp,
          status,
          is_segment,
          attributes,
        }) => {
          const op = attributes['sentry.op']?.value
          const operation =
            typeof op === 'string' && operations.has(op) ? op : 'browser'
          // Streamed browser spans can have generic pageload/navigation names.
          const segment =
            (is_segment ? attributes['url.path']?.value : undefined) ??
            attributes['sentry.segment.name']?.value
          const route =
            typeof segment === 'string' ? toolRoute(segment) : 'unknown'
          const page =
            is_segment && (op === 'pageload' || op === 'navigation')
              ? toolPage(attributes['url.full']?.value, route)
              : undefined
          const segmentId = attributes['sentry.segment.id']?.value
          const replay = attributes['sentry.replay_id']?.value
          return {
            trace_id,
            span_id,
            parent_span_id: isSpanId(parent_span_id)
              ? parent_span_id
              : undefined,
            start_timestamp,
            end_timestamp,
            status,
            is_segment,
            name: is_segment ? route : operation,
            attributes: {
              'sentry.op': { type: 'string' as const, value: operation },
              'sentry.segment.name': { type: 'string' as const, value: route },
              ...(page?.query && {
                'url.full': { type: 'string' as const, value: page.url },
                'url.query': { type: 'string' as const, value: page.query },
              }),
              ...(isSpanId(segmentId) && {
                'sentry.segment.id': {
                  type: 'string' as const,
                  value: segmentId,
                },
              }),
              ...(isId(replay) && {
                'sentry.replay_id': { type: 'string' as const, value: replay },
              }),
            },
          }
        },
      )
    if (!spans.length) return null
    return [
      { sent_at },
      [
        [
          {
            type: 'span',
            item_count: spans.length,
            content_type: 'application/vnd.sentry.items.span.v2+json',
          },
          { version: 2, ingest_settings: ingest, items: spans },
        ],
      ],
    ]
  }
  if (isItem(item, 'replay_event') && isItem(recording, 'replay_recording')) {
    const {
      replay_id,
      segment_id,
      replay_type,
      replay_start_timestamp,
      timestamp,
      urls,
      error_ids,
      trace_ids,
      release,
    } = item[1]
    if (
      !isId(replay_id) ||
      !Number.isSafeInteger(segment_id) ||
      typeof recording[1] !== 'string'
    )
      return null
    const data = redactRecording(recording[1], segment_id)
    if (!data) return null
    return [
      { sent_at, event_id: replay_id },
      [
        [
          { type: 'replay_event' },
          {
            type: 'replay_event',
            event_id: replay_id,
            replay_id,
            segment_id,
            replay_type,
            replay_start_timestamp,
            timestamp,
            urls: urls.map(
              (url) => toolPage(url)?.url ?? siteUrl + notFoundPath,
            ),
            segment_names: urls.map(toolRoute),
            error_ids: error_ids.filter(isId),
            trace_ids: trace_ids.filter(isId),
            release: releaseId(release),
            environment: 'production',
            platform: 'javascript',
            sdk: { settings: { infer_ip: 'auto' } },
          },
        ],
        [
          {
            type: 'replay_recording',
            length: new TextEncoder().encode(data).length,
          },
          data,
        ],
      ],
    ]
  }
  return null
}
