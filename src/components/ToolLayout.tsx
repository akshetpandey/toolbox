import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Lightbulb, ShieldCheck } from 'lucide-react'
import { useLocale } from '@/i18n/LocaleContext'
import { PageHead } from '@/components/PageHead'
import { useToolPrefetch } from '@/hooks/useToolPrefetch'
import { canonicalUrl } from '@/lib/seo'
import { useHydrated, useLocation } from '@tanstack/react-router'
import { getToolCatalog } from '@/lib/toolCatalog'
import { cn } from '@/lib/utils'

interface ToolLayoutProps {
  title: string
  icon: LucideIcon
  iconColor: string
  iconBgColor: string
  fileUploadComponent: ReactNode
  navigationComponent?: ReactNode
  children?: ReactNode
}

export function ToolLayout({
  title,
  icon: Icon,
  fileUploadComponent,
  navigationComponent,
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
  return (
    <div data-slot="tool-scroll" className="h-full min-w-0 overflow-y-auto">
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
      <div className="mx-auto flex min-h-full max-w-7xl min-w-0 flex-col px-4 pb-10 sm:px-6 lg:px-8">
        <header className="pt-5 pb-5 sm:pt-8 sm:pb-6">
          <div className="flex items-start gap-3.5 sm:gap-4">
            <span
              className={cn(
                'mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset sm:size-12',
                tool?.tile ?? 'bg-muted text-primary ring-border',
              )}
            >
              <ToolIcon aria-hidden="true" className="size-5 sm:size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="mb-0.5 text-xs font-medium text-muted-foreground sm:text-sm">
                {tool?.category ?? t('toolLayoutFileTools')}
              </p>
              <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-[1.875rem]">
                {tool?.name ?? title}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground sm:text-base">
                {tool?.description}
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
                <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t('toolLayoutProcessedHereNeverUploaded')}</span>
              </p>
            </div>
          </div>
        </header>
        {navigationComponent && (
          <div className="mb-5 xl:hidden">{navigationComponent}</div>
        )}
        <div
          data-slot="tool-workspace"
          className={cn(
            'grid min-w-0 items-start gap-4 sm:gap-5',
            fileUploadComponent &&
              'xl:grid-cols-[minmax(18rem,23rem)_minmax(0,1fr)]',
          )}
        >
          {fileUploadComponent && (
            <div
              data-slot="tool-files"
              className="min-w-0 xl:sticky xl:top-6 xl:self-start"
            >
              {fileUploadComponent}
            </div>
          )}
          <div
            data-slot="tool-controls"
            className="flex min-w-0 flex-col gap-4 sm:gap-5"
          >
            {children}
          </div>
        </div>
        {tool && (
          <section
            aria-labelledby="tool-instructions"
            className="mt-auto pt-10"
          >
            <div className="flex max-w-3xl gap-3 rounded-xl border border-dashed border-border p-4 sm:p-5">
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
  )
}
