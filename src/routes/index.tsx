import { useLocale, useTranslator } from '@/i18n/LocaleContext'
import { languagePath } from '@/i18n/locales'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Search, ShieldCheck, X, ArrowUpRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button-variants'
import { getToolCatalog } from '@/lib/toolCatalog'
import type { findTools } from '@/lib/toolSearch'
import { getHomePage } from '@/lib/seo'
import { getToolRequestUrl } from '@/lib/toolRequests'
import { cx as cn } from '@/lib/cx'

export const Route = createFileRoute('/')({
  // The homepage is part of the app shell. Tools keep their split routes.
  codeSplitGroupings: [],
  component: App,
})

function App() {
  const { language } = useLocale()
  const t = useTranslator()
  const { tools: allTools, categories: toolCategories } = getToolCatalog(t)
  const homePage = getHomePage(t)
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<
    'idle' | 'loading' | 'unavailable' | typeof findTools
  >('idle')
  const searchInput = useRef<HTMLInputElement>(null)

  // Directory links have fixed destinations and are never active on the homepage.
  // Build their localized hrefs without subscribing every row to route changes.
  function toolLink(to: (typeof allTools)[number]['route']) {
    return {
      href: languagePath(language, to),
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey
        )
          return
        event.preventDefault()
        void navigate({ to })
      },
    }
  }

  const loadSearch = () => {
    if (search === 'loading' || typeof search === 'function') return
    setSearch('loading')
    void import('@/lib/toolSearch').then(
      (module) => setSearch(() => module.findTools),
      () => setSearch('unavailable'),
    )
  }
  const clearSearch = () => {
    setQuery('')
    searchInput.current?.focus()
  }
  useEffect(() => {
    // "/" jumps to search, as on many sites, unless the person is typing.
    const focusSearch = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return
      event.preventDefault()
      searchInput.current?.focus()
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])
  const hasQuery = Boolean(query.trim())
  const matches =
    hasQuery && typeof search === 'function' ? search(query, t, language) : null
  const popularRoutes = [
    '/images/resize',
    '/images/compress',
    '/pdfs/merge',
    '/office-documents/convert',
    '/videos/trim',
    '/archives/extract',
  ]
  const popular = popularRoutes.flatMap((route) =>
    allTools.filter((tool) => tool.route === route),
  )
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12 lg:py-16">
        <header className="max-w-3xl">
          <p className="mb-5 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 text-sm font-medium text-success">
            <ShieldCheck aria-hidden="true" className="size-4" />
            {t('indexPrivateByDesign')}
          </p>
          <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-tight sm:text-5xl lg:text-[3.5rem]">
            {homePage.heading}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {homePage.intro}
          </p>
        </header>
        <div className="relative mt-8 max-w-2xl">
          <label
            htmlFor="tool-search"
            className="mb-2 block text-sm font-medium"
          >
            {t('indexWhatWouldYouLikeToDo')}
          </label>
          <div className="group relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-primary"
            />
            <input
              ref={searchInput}
              id="tool-search"
              type="search"
              aria-describedby="tool-search-hint"
              autoComplete="off"
              enterKeyHint="search"
              value={query}
              onFocus={loadSearch}
              onChange={(event) => {
                setQuery(event.target.value)
                if (event.target.value.trim()) loadSearch()
              }}
              className="flex h-14 w-full min-w-0 rounded-xl border border-input bg-card py-1 ps-12 pe-12 text-base shadow-card outline-none transition-[border-color,box-shadow] selection:bg-primary selection:text-primary-foreground hover:border-foreground/25 focus-visible:border-ring focus-visible:shadow-raised focus-visible:ring-4 focus-visible:ring-ring/15 disabled:pointer-events-none disabled:opacity-50 [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                aria-label={t('indexClearSearch')}
                onClick={clearSearch}
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'icon',
                  className: 'absolute end-1.5 top-1.5',
                })}
              >
                <X aria-hidden="true" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute end-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground [@media(hover:hover)]:block"
              >
                /
              </kbd>
            )}
          </div>
          <p
            id="tool-search-hint"
            className="mt-2 text-sm text-muted-foreground"
          >
            {t('indexTryJPGToPNGOrMerge')}
          </p>
        </div>
        <section aria-labelledby="popular-tools" className="mt-10 sm:mt-12">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="popular-tools" className="text-lg font-semibold">
              {hasQuery ? t('indexSearchResults') : t('indexPopularTools')}
            </h2>
            {hasQuery && (
              <p role="status" className="text-sm text-muted-foreground">
                {matches
                  ? t('indexFound', { count: matches.length }, matches.length)
                  : search === 'unavailable'
                    ? t('indexSearchCouldNotLoadTryTyping')
                    : t('indexLoadingSearch')}
              </p>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">
            {(hasQuery ? (matches ?? []) : popular).map((tool) => (
              <a
                key={tool.route}
                {...toolLink(tool.route)}
                className="tool-card group flex min-w-0 items-start gap-3.5 rounded-xl border border-border bg-card p-4 shadow-card transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-raised focus-ring sm:flex-col sm:gap-0 sm:p-5"
              >
                <span className="flex shrink-0 items-center justify-between sm:mb-4 sm:w-full">
                  <span
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
                      tool.tile,
                    )}
                  >
                    <tool.icon aria-hidden="true" className="size-5" />
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="hidden size-4 text-muted-foreground transition-[transform,color] group-hover:translate-x-1 group-hover:text-primary sm:block rtl:rotate-180 rtl:group-hover:-translate-x-1"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <h3 className="font-semibold">{tool.name}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {tool.description}
                  </p>
                </span>
              </a>
            ))}
          </div>
          {matches?.length === 0 && (
            <div className="rounded-xl border border-border bg-card p-6 shadow-card">
              <h3 className="font-medium">{t('indexNoToolsFound')}</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {t('indexTryAFileTypeSuchAs')}
              </p>
              <button
                type="button"
                className={buttonVariants({
                  variant: 'outline',
                  className: 'mt-4',
                })}
                onClick={clearSearch}
              >
                {t('indexShowPopularTools')}
              </button>
            </div>
          )}
          {hasQuery && (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {t('indexMissingTheToolYouNeed')}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('indexSuggestAFeatureOnGitHubYour')}
                </p>
              </div>
              <a
                className={buttonVariants({
                  variant: 'outline',
                  className: 'w-full sm:w-auto',
                })}
                href={getToolRequestUrl(query)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('indexRequestATool')}
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            </div>
          )}
        </section>
        <section aria-labelledby="all-tools" className="mt-14">
          <h2 id="all-tools" className="mb-5 text-lg font-semibold">
            {t('indexExploreAllTools')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {toolCategories.map((category) => (
              <div
                key={category.path}
                id={category.path.slice(1)}
                className="scroll-mt-6 rounded-xl border border-border bg-card p-2 shadow-card"
              >
                <h3 className="flex items-center gap-2.5 px-2.5 pt-2 pb-2 text-sm font-semibold">
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-lg ring-1 ring-inset',
                      category.tile,
                    )}
                  >
                    <category.icon aria-hidden="true" className="size-4" />
                  </span>
                  {category.name}
                </h3>
                <ul>
                  {category.tools.map((tool) => (
                    <li key={tool.route}>
                      <a
                        {...toolLink(tool.route)}
                        className="tool-directory-link group flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-ring"
                      >
                        <tool.icon
                          aria-hidden="true"
                          className="size-4 shrink-0 opacity-60 group-hover:opacity-100"
                        />
                        <span className="min-w-0 flex-1">{tool.name}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-sm text-muted-foreground">
          <p>{t('indexNoSignupNoAdsYourFiles')}</p>
          <div className="flex flex-wrap gap-5">
            <a
              className="inline-flex min-h-11 items-center gap-1 hover:text-foreground"
              href="https://github.com/akshetpandey/toolbox"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('indexGitHub')}
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </a>
            <a
              className="inline-flex min-h-11 items-center hover:text-foreground"
              href="https://github.com/akshetpandey/toolbox/issues"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('indexReportAnIssue')}
            </a>
          </div>
        </footer>
      </div>
    </div>
  )
}
