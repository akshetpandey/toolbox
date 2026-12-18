import { useLocale, useTranslator } from '@/i18n/LocaleContext'
import { Link, useLocation } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Hammer, Menu, X, ArrowUpRight, ShieldCheck } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button-variants'
import { ThemeToggle } from '@/components/ThemeToggle'
import { LanguagePicker } from '@/components/LanguagePicker'
import { useProcessing } from '@/contexts/ProcessingContext'
import { getToolCatalog } from '@/lib/toolCatalog'
import { cx as cn } from '@/lib/cx'

export function ToolSidebar() {
  const { language } = useLocale()
  const t = useTranslator()
  const { categories } = getToolCatalog(t)
  const pathname = useLocation().pathname.replace(/\/$/u, '') || '/'
  const { isProcessing } = useProcessing()
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const close = () => setOpen(false)

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  useEffect(() => {
    setOpen(false)
  }, [pathname])
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1280px)')
    const onResize = () => {
      if (media.matches) setOpen(false)
    }
    media.addEventListener('change', onResize)
    return () => media.removeEventListener('change', onResize)
  }, [])
  useLayoutEffect(() => {
    const current = sidebar.current?.querySelector('ul [aria-current="page"]')
    const submenu = current?.closest('ul')
    if (!current || !submenu) return
    const reveal = () => {
      if (!submenu.clientHeight) return
      const item = current.getBoundingClientRect()
      const viewport = submenu.getBoundingClientRect()
      submenu.scrollTop +=
        Math.max(0, item.bottom - viewport.bottom) +
        Math.min(0, item.top - viewport.top)
    }
    reveal()
    window.addEventListener('resize', reveal)
    return () => window.removeEventListener('resize', reveal)
  }, [pathname])

  const guard = (event: React.MouseEvent) => {
    if (isProcessing) event.preventDefault()
    else close()
  }

  const navigation = (drawer: boolean) => (
    <nav
      aria-label={t('toolSidebarFileTools')}
      className={cn(
        'min-h-0 flex-1 overflow-y-auto px-3',
        drawer ? 'py-3' : 'xl:flex xl:flex-col xl:py-2',
      )}
    >
      <p className="shrink-0 px-3 pt-1 pb-2 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase">
        {t('toolSidebarYourToolbox')}
      </p>
      <div
        className={cn(
          'space-y-0.5',
          !drawer &&
            'xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:gap-0.5 xl:space-y-0',
        )}
      >
        {categories.map((category) => {
          const active =
            pathname.startsWith(`${category.path}/`) ||
            pathname === category.path
          const expanded = category.tools.length > 1 && (drawer ? true : active)
          return (
            <div
              key={category.path}
              className={cn(
                drawer && 'pb-2',
                !drawer &&
                  (expanded
                    ? 'xl:flex xl:min-h-26 xl:flex-col'
                    : 'xl:shrink-0'),
              )}
            >
              <Link
                key={language}
                to={category.tools[0].route}
                aria-disabled={isProcessing || undefined}
                onClick={guard}
                className={cn(
                  'nav-link group flex min-h-11 shrink-0 items-center gap-3 rounded-lg px-2.5 py-1.5 text-[0.9375rem] font-medium transition-colors xl:min-h-10',
                  active
                    ? 'text-foreground'
                    : 'text-foreground/75 hover:bg-muted hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-md ring-1 ring-inset',
                    category.tile,
                  )}
                >
                  <category.icon aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate">{category.name}</span>
                {!expanded && (
                  <span
                    aria-hidden="true"
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {category.tools.length}
                  </span>
                )}
              </Link>
              {expanded && (
                <ul
                  className={cn(
                    'ms-[1.4rem] space-y-0.5 border-s border-border ps-2 pt-0.5 pb-1.5',
                    !drawer &&
                      'xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain xl:[scrollbar-gutter:stable]',
                  )}
                >
                  {category.tools.map((tool) => {
                    const current = pathname === tool.route
                    return (
                      <li key={tool.route}>
                        <Link
                          key={language}
                          to={tool.route}
                          aria-current={current ? 'page' : undefined}
                          aria-disabled={isProcessing || undefined}
                          onClick={guard}
                          className={cn(
                            'nav-link relative flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors',
                            current
                              ? 'bg-accent font-medium text-accent-foreground before:absolute before:inset-y-1.5 before:-start-[calc(0.5rem+1.5px)] before:w-0.5 before:rounded-full before:bg-primary'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                        >
                          {drawer && (
                            <tool.icon
                              aria-hidden="true"
                              className="size-4 shrink-0 opacity-70"
                            />
                          )}
                          {tool.name}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </nav>
  )
  const footer = (drawer: boolean) => (
    <div className="shrink-0 space-y-3 border-t border-border px-4 py-4 xl:py-3">
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-success"
        />
        {t('toolSidebarFilesStayOnYourDevice')}
      </p>
      {!drawer && <LanguagePicker disabled={isProcessing} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ThemeToggle />
        <a
          href="https://github.com/akshetpandey/toolbox"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('toolSidebarOpenSourceOnGitHub')}
          title={t('toolSidebarOpenSourceOnGitHub')}
          className="inline-flex min-h-11 items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-ring"
        >
          GitHub
          <ArrowUpRight aria-hidden="true" className="size-3" />
        </a>
      </div>
    </div>
  )
  const brand = (
    <Link
      key={language}
      to="/"
      aria-label={t('toolSidebarToolboxHome')}
      onClick={guard}
      className="flex min-h-11 items-center gap-2.5 rounded-lg text-lg font-semibold tracking-tight focus-ring"
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.45_0.2_280)] text-primary-foreground shadow-sm">
        <Hammer aria-hidden="true" className="size-4.5" />
      </span>
      Toolbox
    </Link>
  )
  return (
    <>
      <header className="mobile-app-bar fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/90 px-4 backdrop-blur-md xl:hidden">
        {brand}
        <div className="flex items-center gap-2">
          <LanguagePicker compact disabled={isProcessing} />
          <button
            type="button"
            className={buttonVariants({ variant: 'outline' })}
            aria-expanded={open}
            aria-controls="tools-drawer"
            onClick={(event) => {
              // Safari does not focus clicked buttons. Give the native dialog a
              // focused opener so Escape/close can restore keyboard focus.
              event.currentTarget.focus()
              setOpen(true)
            }}
          >
            <Menu aria-hidden="true" />
            {t('toolSidebarTools')}
          </button>
        </div>
      </header>
      <aside
        ref={sidebar}
        className="hidden h-dvh w-64 shrink-0 flex-col border-e border-border bg-sidebar xl:flex"
      >
        <div className="shrink-0 px-5 pt-4 pb-2">{brand}</div>
        {navigation(false)}
        {footer(false)}
      </aside>
      <dialog
        ref={dialog}
        id="tools-drawer"
        aria-labelledby={open ? 'tools-drawer-title' : undefined}
        onCancel={close}
        onClose={close}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          if (
            event.target === event.currentTarget &&
            (event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom)
          )
            close()
        }}
        className="tool-drawer fixed inset-y-0 start-0 m-0 h-dvh max-h-none w-80 max-w-[calc(100vw-24px)] border-0 border-e border-border bg-card p-0 text-foreground shadow-raised"
      >
        {open && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <h2 id="tools-drawer-title" className="text-lg font-semibold">
                {t('toolSidebarChooseATool')}
              </h2>
              <button
                type="button"
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                aria-label={t('toolSidebarCloseToolsMenu')}
                onClick={close}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            {navigation(true)}
            {footer(true)}
          </div>
        )}
      </dialog>
    </>
  )
}
