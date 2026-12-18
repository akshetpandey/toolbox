import { siteUrl } from './seo'
import { isToolboxPagePath } from './toolPaths'
import { splitLanguagePath } from '@/i18n/locales'

export function toolRoute(url: string) {
  const parsed = URL.parse(url, siteUrl)
  if (parsed?.origin !== siteUrl || parsed.protocol !== 'https:')
    return 'unknown'
  const { path } = splitLanguagePath(parsed.pathname)
  return isToolboxPagePath(path) ? path : 'unknown'
}

export function replayUrl(url: string) {
  const route = toolRoute(url)
  return siteUrl + (route === 'unknown' ? '/404' : route)
}

// Only use CSS from the deployed app. A document preview or inline style can
// contain a local URL, an embedded image, or text from an uploaded file.
let styles: string | undefined
const publicClasses = new Map<string, boolean>()
function appStyles() {
  if (styles !== undefined) return styles
  const sheet = Array.from(document.styleSheets).find(
    ({ href }) =>
      href?.startsWith(siteUrl) &&
      /^\/assets\/bootstrap-[\w-]{8}\.css$/u.test(href.slice(siteUrl.length)),
  )
  if (sheet) {
    styles = Array.from(sheet.cssRules, (rule) => rule.cssText)
      .join('\n')
      .replace(/url\([^)]*\)/giu, 'none')
  }
  return styles
}

function isPublicClass(name: string) {
  const css = appStyles()
  if (!name || !css) return false
  if (!publicClasses.has(name))
    publicClasses.set(name, css.includes('.' + CSS.escape(name)))
  return publicClasses.get(name)
}

// Sentry's beforeAddRecordingEvent applies only to custom events. The raw
// rrweb snapshots and DOM mutations also contain URLs and arbitrary attributes.
// Keep numeric interaction data, structure and styling, never arbitrary strings.
export function redactRecording(recording: string, segment: number) {
  try {
    const newline = recording.indexOf('\n')
    if (newline < 0) return null
    const events: unknown = JSON.parse(recording.slice(newline + 1))
    if (!Array.isArray(events)) return null
    const frames = events.filter(
      (frame: unknown) =>
        typeof frame === 'object' &&
        frame !== null &&
        'type' in frame &&
        typeof frame.type === 'number' &&
        frame.type >= 0 &&
        frame.type <= 4,
    )
    const data = JSON.stringify(frames, (key, value: unknown) => {
      if (key === 'style') return undefined
      if (typeof value !== 'string') return value
      switch (key) {
        case 'href':
          return replayUrl(value)
        case 'tagName':
          return /^[a-z][a-z0-9]*$/u.test(value) ? value : 'div'
        case 'name':
          return value === 'html' ? value : undefined
        case 'text':
        case 'textContent':
        case 'value':
          return value ? '***' : ''
        case 'class':
          return value.split(/\s+/u).filter(isPublicClass).join(' ')
        case '_cssText':
          return appStyles()
        case 'rr_width':
        case 'rr_height':
          return /^\d+(\.\d+)?px$/u.test(value) ? value : undefined
        default:
          return undefined
      }
    })
    return JSON.stringify({ segment_id: segment }) + '\n' + data
  } catch {
    // Drop an unreadable segment rather than passing through raw data.
    return null
  }
}
