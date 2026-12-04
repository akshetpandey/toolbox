import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useTranslator as useShellTranslator } from '@/i18n/LocaleContext'
import { useLayoutEffect, useRef } from 'react'
import { useLocation } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import { getToolCatalog } from '@/lib/toolCatalog'
import { cn } from '@/lib/utils'

interface TabItem {
  value: string
  label: string
  icon: LucideIcon
  disabled?: boolean
}
interface ResponsiveTabsProps {
  tabs: TabItem[]
  currentTab: string
  onTabChange: (value: string) => void
  isProcessing?: boolean
  className?: string
}

/**
 * Sibling tools as a scrollable row of chips on phones and tablets. The
 * desktop sidebar already lists them, so the row hides at xl.
 */
export function ResponsiveTabs({
  tabs,
  currentTab,
  onTabChange,
  isProcessing = false,
  className = '',
}: ResponsiveTabsProps) {
  const t = useTranslator()
  const shellT = useShellTranslator()
  const list = useRef<HTMLDivElement>(null)
  // Match the sidebar: same order and icons as the tool catalog.
  const category = `/${useLocation().pathname.split('/')[1] ?? ''}`
  const catalog =
    getToolCatalog(shellT).categories.find((item) => item.path === category)
      ?.tools ?? []
  const position = (value: string) => {
    const index = catalog.findIndex(
      (tool) => tool.route === `${category}/${value}`,
    )
    return index === -1 ? catalog.length : index
  }
  const ordered = [...tabs]
    .sort((a, b) => position(a.value) - position(b.value))
    .map((tab) => ({
      ...tab,
      icon: catalog[position(tab.value)]?.icon ?? tab.icon,
    }))
  useLayoutEffect(() => {
    const scroller = list.current
    const current = scroller?.querySelector<HTMLElement>('[aria-current]')
    if (!scroller || !current) return
    const start = current.offsetLeft - scroller.offsetLeft
    const end = start + current.offsetWidth
    if (
      start < scroller.scrollLeft ||
      end > scroller.scrollLeft + scroller.clientWidth
    )
      scroller.scrollLeft = start - 16
  }, [currentTab])
  if (tabs.length < 2) return null
  return (
    <nav
      aria-label={t('responsiveTabsTool')}
      className={`relative -mx-4 sm:-mx-6 lg:-mx-8 xl:hidden ${className}`}
    >
      <div
        ref={list}
        className="scrollbar-hide flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:px-6 lg:px-8"
      >
        {ordered.map((tab) => {
          const active = tab.value === currentTab
          return (
            <button
              key={tab.value}
              type="button"
              aria-current={active ? 'page' : undefined}
              disabled={(tab.disabled ?? false) || (isProcessing && !active)}
              onClick={() => {
                if (!active) onTabChange(tab.value)
              }}
              className={cn(
                'inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50',
                active
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card text-muted-foreground shadow-card hover:border-primary/40 hover:text-foreground',
              )}
            >
              <tab.icon aria-hidden="true" className="size-4" />
              {tab.label}
              {tab.disabled ? ' · ' + t('responsiveTabsComingSoon') : ''}
            </button>
          )
        })}
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 w-8 bg-gradient-to-l from-background to-transparent rtl:bg-gradient-to-r"
      />
    </nav>
  )
}
