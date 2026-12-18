import { filterCollectedUrlQuery } from '@sentry/core'
import { splitLanguagePath } from '@/i18n/locales'
import { siteUrl } from './seo'
import { isToolboxPagePath } from './toolPaths'

function parseToolUrl(url: unknown) {
  if (typeof url !== 'string') return
  const parsed = URL.parse(url, siteUrl)
  if (parsed?.origin !== siteUrl || parsed.protocol !== 'https:') return
  const { path } = splitLanguagePath(parsed.pathname)
  if (isToolboxPagePath(path)) return { path, search: parsed.search }
}

// Keep grouping independent of the locale and query string.
export function toolRoute(url: string) {
  return parseToolUrl(url)?.path ?? 'unknown'
}

// Only page URLs can contribute query parameters. Never copy the query from
// a resource, download link, file preview, or other DOM attribute.
export function toolPage(url: unknown, expectedRoute?: string) {
  const page = parseToolUrl(url)
  if (!page || (expectedRoute && page.path !== expectedRoute)) return
  const query = filterCollectedUrlQuery(page.search.slice(1))
  return { url: siteUrl + page.path + (query ? '?' + query : ''), query }
}
