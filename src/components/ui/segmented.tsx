import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface SegmentedOption<T extends string | number> {
  value: T
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

/**
 * A row of mutually exclusive buttons. Each option stays a real button with
 * aria-pressed so it reads as a toggle and can be activated with one tap.
 */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  labelId,
  disabled = false,
  className,
  size = 'default',
}: {
  options: SegmentedOption<T>[]
  value: T | undefined
  onChange: (value: T) => void
  label?: string
  labelId?: string
  disabled?: boolean
  className?: string
  size?: 'default' | 'stretch'
}) {
  return (
    <div
      role="group"
      aria-label={labelId ? undefined : label}
      aria-labelledby={labelId}
      className={cn(
        'inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-border bg-muted/70 p-1',
        size === 'stretch' && 'flex w-full',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={active}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex min-h-11 min-w-0 flex-1 basis-auto flex-col items-center justify-center rounded-lg px-3 py-1.5 text-center text-sm font-medium whitespace-normal transition-[color,background-color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
              active
                ? 'bg-card text-foreground shadow-[0_1px_3px_oklch(0.25_0.03_264/0.14)] ring-1 ring-border dark:bg-accent dark:text-accent-foreground'
                : 'text-muted-foreground hover:bg-card/60 hover:text-foreground',
            )}
          >
            <span>{option.label}</span>
            {option.description && (
              <span className="text-xs font-normal text-muted-foreground">
                {option.description}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
