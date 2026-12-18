import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useTranslator as useShellTranslator } from '@/i18n/LocaleContext'
import { useLayoutEffect, useRef } from 'react'
import { useLocation } from '@tanstack/react-router'
import { ChevronDown, type LucideIcon } from 'lucide-react'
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
    const bounds = current.getBoundingClientRect()
    const row = scroller.getBoundingClientRect()
    if (bounds.left < row.left || bounds.right > row.right)
      scroller.scrollLeft +=
        bounds.left - row.left - (row.width - bounds.width) / 2
  }, [currentTab])
  if (tabs.length < 2) return null
  return (
    <nav
      aria-label={t('responsiveTabsTool')}
      className={`relative flex items-center border-b bg-card ${className}`}
    >
      <div
        ref={list}
        className="flex flex-1 gap-1 overflow-x-auto px-2 py-1 [scrollbar-width:thin] sm:px-4"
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
                'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50',
                active
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <tab.icon aria-hidden="true" className="size-4" />
              {tab.label}
              {tab.disabled ? ' · ' + t('responsiveTabsComingSoon') : ''}
            </button>
          )
        })}
      </div>
      {ordered.length > 4 && (
        <label className="relative grid size-11 shrink-0 cursor-pointer place-items-center border-s text-muted-foreground focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
          <ChevronDown aria-hidden="true" className="size-4" />
          <select
            aria-label={shellT('toolSidebarChooseATool')}
            title={shellT('toolSidebarChooseATool')}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            disabled={isProcessing}
            value={currentTab}
            onChange={(e) => onTabChange(e.target.value)}
          >
            {ordered.map((tab) => (
              <option key={tab.value} value={tab.value} disabled={tab.disabled}>
                {tab.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </nav>
  )
}
