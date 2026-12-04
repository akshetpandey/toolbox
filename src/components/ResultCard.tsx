import { renderMessage } from '@/i18n/messages'
import type { LocalizedMessage } from '@/i18n/messages'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { useCallback, useEffect, useRef } from 'react'
import { CheckCircle2, Download, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { downloadBlob, formatFileSize } from '@/lib/shared'
import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { cn } from '@/lib/utils'

export interface ToolResult {
  blob: Blob
  filename: string
  sourceSize?: number
  details?: (string | LocalizedMessage)[]
}

export function useToolResult(sourceKey: unknown, workspaceKey = 'current') {
  const current = useRef({ sourceKey, mounted: true })
  current.current.sourceKey = sourceKey
  useEffect(() => {
    current.current.mounted = true
    return () => {
      current.current.mounted = false
    }
  }, [])
  const [state, setState] = useWorkspaceState<{
    sourceKey: unknown
    result: ToolResult | null
  }>(`result.${workspaceKey}`, { sourceKey, result: null })
  useEffect(() => {
    if (state.sourceKey !== sourceKey) setState({ sourceKey, result: null })
  }, [sourceKey, state.sourceKey, setState])
  const setResult = useCallback(
    (result: ToolResult | null) => {
      if (current.current.mounted && current.current.sourceKey === sourceKey)
        setState({ sourceKey, result })
    },
    [sourceKey, setState],
  )
  const clearResult = useCallback(() => setResult(null), [setResult])
  return {
    result: state.sourceKey === sourceKey ? state.result : null,
    setResult,
    clearResult,
  }
}

function extension(filename: string, type: string) {
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(filename)?.[1]
  return (fromName ?? type.split('/').pop() ?? '').toUpperCase()
}

export function ResultCard({
  result,
  onReset,
  disabled = false,
  autoDownloaded = true,
}: {
  result: ToolResult | null
  onReset?: () => void
  disabled?: boolean
  /** Whether the tool already started a download for this result. */
  autoDownloaded?: boolean
}) {
  const t = useTranslator()
  const card = useRef<HTMLElement>(null)
  const blob = result?.blob
  useEffect(() => {
    // Bring a new result into view so phone users see that the work finished.
    if (!blob) return
    const element = card.current
    if (!element) return
    const bounds = element.getBoundingClientRect()
    if (bounds.top > window.innerHeight - 96 || bounds.bottom < 0)
      element.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [blob])
  if (!result) return null
  const { filename, sourceSize, details } = result
  const size = result.blob.size
  const difference =
    sourceSize && sourceSize > 0
      ? ((size - sourceSize) / sourceSize) * 100
      : null
  const larger = difference !== null && difference > 0
  const largest = Math.max(size, sourceSize ?? 0, 1)
  const type = extension(filename, result.blob.type)
  return (
    <section
      ref={card}
      aria-label={t('resultCardResult')}
      className="result-card scroll-mb-6 overflow-hidden rounded-xl border border-success/30 bg-card shadow-card"
    >
      <div role="status" aria-live="polite">
        <div className="flex items-start gap-3 border-b border-success/15 bg-success-soft px-4 py-3.5 sm:px-5">
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-success"
          />
          <div className="min-w-0">
            <h2 className="text-base font-semibold">
              {t('resultCardYourFileIsReady')}
            </h2>
            {autoDownloaded && (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {t('resultCardDownloadStarted')}
              </p>
            )}
          </div>
        </div>
        <div className="space-y-4 px-4 pt-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-12 w-10 shrink-0 items-end justify-center rounded-md border border-border bg-muted pb-1.5 text-[0.625rem] font-bold tracking-wide text-muted-foreground"
            >
              {type.slice(0, 4)}
            </span>
            <div className="min-w-0">
              <p className="font-medium break-all">{filename}</p>
              <p className="text-sm text-muted-foreground">
                {formatFileSize(size, t)}
                {type && ` · ${type}`}
              </p>
            </div>
          </div>
          {sourceSize !== undefined && sourceSize > 0 && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">
                  {t('resultCardOriginalSize')}
                </dt>
                <dd className="h-2 overflow-hidden rounded-full bg-border/70">
                  <span
                    className="block h-full rounded-full bg-muted-foreground/50"
                    style={{ width: `${(sourceSize / largest) * 100}%` }}
                  />
                </dd>
                <dd className="text-end tabular-nums text-muted-foreground">
                  {formatFileSize(sourceSize, t)}
                </dd>
                <dt className="font-medium">{t('resultCardNewSize')}</dt>
                <dd className="h-2 overflow-hidden rounded-full bg-border/70">
                  <span
                    className={cn(
                      'block h-full rounded-full',
                      larger ? 'bg-warning' : 'bg-success',
                    )}
                    style={{
                      width: `${Math.max(1, (size / largest) * 100)}%`,
                    }}
                  />
                </dd>
                <dd className="text-end font-medium tabular-nums">
                  {formatFileSize(size, t)}
                </dd>
              </dl>
              {difference !== null && (
                <p
                  className={cn(
                    'text-sm font-semibold',
                    larger
                      ? 'text-warning'
                      : difference < 0
                        ? 'text-success'
                        : 'text-muted-foreground',
                  )}
                >
                  {difference === 0
                    ? t('resultCardSameSizeAsOriginal')
                    : t(
                        larger
                          ? 'resultCardPercentLarger'
                          : 'resultCardPercentSmaller',
                        { percent: Math.abs(difference).toFixed(1) },
                      )}
                </p>
              )}
              {larger && (
                <p className="text-sm text-muted-foreground">
                  {t('resultCardTheOutputIsLargerThanThe')}
                </p>
              )}
            </div>
          )}
          {details && details.length > 0 && (
            <ul className="space-y-1 text-sm text-muted-foreground">
              {details.map((detail, index) => (
                <li key={index} className="break-words">
                  {renderMessage(t, detail)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 p-4 sm:px-5">
        <Button
          disabled={disabled}
          onClick={() => downloadBlob(result.blob, filename)}
          className="flex-1 sm:flex-none"
        >
          <Download aria-hidden="true" />
          {t('resultCardDownloadAgain')}
        </Button>
        {onReset && (
          <Button
            variant="outline"
            disabled={disabled}
            onClick={onReset}
            className="flex-1 sm:flex-none"
          >
            <RotateCcw aria-hidden="true" />
            {t('resultCardStartAnotherFile')}
          </Button>
        )}
      </div>
    </section>
  )
}
