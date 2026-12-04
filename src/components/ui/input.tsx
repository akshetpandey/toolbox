import * as React from 'react'

import { cn } from '@/lib/utils'

function rangeFill(props: React.ComponentProps<'input'>) {
  const min = Number(props.min ?? 0)
  const max = Number(props.max ?? 100)
  const value = Number(props.value ?? props.defaultValue ?? min)
  if (!Number.isFinite(value) || max <= min) return undefined
  const percent = Math.min(
    100,
    Math.max(0, ((value - min) / (max - min)) * 100),
  )
  return `${percent}%`
}

function Input({
  className,
  type,
  style,
  ...props
}: React.ComponentProps<'input'>) {
  if (type === 'range')
    return (
      <input
        type="range"
        data-slot="input"
        className={cn('w-full', className)}
        style={
          {
            '--range-fill': rangeFill(props),
            ...style,
          } as React.CSSProperties
        }
        {...props}
      />
    )
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'file:text-foreground placeholder:text-muted-foreground/80 selection:bg-primary selection:text-primary-foreground border-input bg-card shadow-card flex h-11 w-full min-w-0 rounded-lg border px-3 py-1 text-base transition-[color,border-color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium hover:border-foreground/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 read-only:bg-muted/60',
        'focus-visible:border-ring focus-visible:ring-ring/25 focus-visible:ring-[3px] focus-visible:hover:border-ring',
        'aria-invalid:ring-destructive/15 dark:aria-invalid:ring-destructive/30 aria-invalid:border-destructive aria-invalid:ring-[3px]',
        className,
      )}
      style={style}
      {...props}
    />
  )
}

export { Input }
