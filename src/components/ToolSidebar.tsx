import { useLocale, useTranslator } from '@/i18n/LocaleContext'
import { Link, useLocation } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  BriefcaseBusiness,
  LayoutGrid,
  Menu,
  X,
  ArrowUpRight,
  ShieldCheck,
} from 'lucide-react'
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
  const close = () => setOpen(false)

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  useEffect(() => {
    setOpen(false)
  }, [pathname])
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const onResize = () => {
      if (media.matches) setOpen(false)
    }
    media.addEventListener('change', onResize)
    return () => media.removeEventListener('change', onResize)
  }, [])
  const guard = (event: React.MouseEvent) => {
    if (isProcessing) event.preventDefault()
    else close()
  }

  const navigation = (drawer: boolean) => (
    <nav
      aria-label={t('toolSidebarFileTools')}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
    >
      <Link
        key={language}
        to="/"
        onClick={guard}
        className="nav-link mb-2 flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"
      >
        <LayoutGrid className="size-[18px] shrink-0" aria-hidden="true" />
        {t('shellBrowseAllTools')}
      </Link>
      <div className="space-y-1">
        {categories.map((category) => {
          const active =
            pathname.startsWith(`${category.path}/`) ||
            pathname === category.path
          const expanded = category.tools.length > 1 && drawer
          return (
            <div key={category.path} className={drawer ? 'pb-2' : undefined}>
              <Link
                key={language}
                to={category.tools[0].route}
                aria-disabled={isProcessing || undefined}
                onClick={guard}
                className={cn(
                  'nav-link flex min-h-11 items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-muted',
                )}
              >
                <category.icon
                  aria-hidden="true"
                  className="size-[18px] shrink-0"
                />
                <span className="min-w-0 break-words">{category.name}</span>
              </Link>
              {expanded && (
                <ul className="ms-5 space-y-0.5 border-s ps-2 pt-1">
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
    <div className="shrink-0 space-y-3 border-t border-border px-4 py-4 lg:py-3">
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
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <BriefcaseBusiness aria-hidden="true" className="size-4.5" />
      </span>
      Toolbox
    </Link>
  )
  return (
    <>
      <header className="mobile-app-bar fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/90 px-4 backdrop-blur-md lg:hidden">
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
      <aside className="hidden h-dvh w-52 shrink-0 flex-col border-e border-border bg-sidebar lg:flex">
        <div className="shrink-0 flex h-16 items-center border-b px-5">
          {brand}
        </div>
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
