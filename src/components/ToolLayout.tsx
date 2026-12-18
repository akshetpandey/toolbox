import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { type ReactNode, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Lightbulb, ShieldCheck } from 'lucide-react'
import { useLocale } from '@/i18n/LocaleContext'
import { PageHead } from '@/components/PageHead'
import { useToolPrefetch } from '@/hooks/useToolPrefetch'
import { canonicalUrl } from '@/lib/seo'
import { useHydrated, useLocation } from '@tanstack/react-router'
import { getToolCatalog } from '@/lib/toolCatalog'
import { WorkspaceSlots } from './WorkspaceSlots'

interface ToolLayoutProps {
  title: string
  icon: LucideIcon
  iconColor: string
  iconBgColor: string
  fileUploadComponent: ReactNode
  navigationComponent?: ReactNode
  preparing?: boolean
  children?: ReactNode
}

export function ToolLayout({
  title,
  icon: Icon,
  fileUploadComponent,
  navigationComponent,
  preparing,
  children,
}: ToolLayoutProps) {
  const t = useTranslator()
  const { pathname } = useLocation()
  const hydrated = useHydrated()
  useToolPrefetch(hydrated ? pathname : '')
  const { language } = useLocale()
  const tool = getToolCatalog(t).tools.find(
    (item) => item.route === pathname.replace(/\/$/, ''),
  )
  const ToolIcon = tool?.icon ?? Icon
  const [source, setSource] = useState<HTMLDivElement | null>(null)
  const [action, setAction] = useState<HTMLDivElement | null>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  return (
    <WorkspaceSlots.Provider value={{ source, action, stage }}>
      <div
        className="studio flex h-full min-w-0 flex-col"
        data-tool={tool?.route}
      >
        {tool && (
          <PageHead
            page={{
              path: tool.route,
              title: `${tool.pageTitle} | Toolbox`,
              description: tool.instructions,
              canonical: canonicalUrl(tool.route, language),
            }}
            t={t}
          />
        )}
        <header className="studio-header">
          <div ref={setSource} className="source-slot empty:hidden" />
          <h1 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold sm:text-base">
            <ToolIcon
              aria-hidden="true"
              className="size-5 shrink-0 text-primary"
            />
            {tool?.name ?? title}
          </h1>
          <p className="hidden items-center gap-1 text-xs font-medium text-success md:flex">
            <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
            {t('toolLayoutProcessedHereNeverUploaded')}
          </p>
          <div
            inert={preparing}
            className="action-slot empty:hidden"
            ref={setAction}
          />
        </header>
        <div
          data-slot="tool-scroll"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto"
          key={tool?.route}
        >
          {navigationComponent}
          <div
            data-slot="tool-workspace"
            className="flex min-w-0 flex-1 flex-col"
          >
            {fileUploadComponent && (
              <div data-slot="tool-files">{fileUploadComponent}</div>
            )}
            <div
              inert={preparing}
              ref={setStage}
              className="studio-preview empty:hidden"
            />
            <div data-slot="tool-controls">{children}</div>
          </div>
          {tool && (
            <section
              aria-labelledby="tool-instructions"
              className="mt-auto border-t bg-card px-4 py-3 sm:px-6"
            >
              <div className="mx-auto flex max-w-5xl gap-3">
                <Lightbulb
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-warning"
                />
                <div>
                  <h2 id="tool-instructions" className="text-sm font-semibold">
                    {t('toolLayoutHowToUseThisTool')}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {tool.instructions}
                  </p>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </WorkspaceSlots.Provider>
  )
}
