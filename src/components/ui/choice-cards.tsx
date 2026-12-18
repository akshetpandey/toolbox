import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface Choice<T extends string> {
  value: T
  label: ReactNode
  description?: ReactNode
  badge?: ReactNode
  disabled?: boolean
}

/**
 * Radio buttons presented as cards. Each card shows what a choice means so
 * people can pick a format without knowing its technical name.
 */
export function ChoiceCards<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  disabled = false,
  columns = 3,
  className,
}: {
  legend: ReactNode
  name?: string
  value: T
  options: Choice<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  columns?: 2 | 3 | 4
  className?: string
}) {
  const generated = useId()
  const group = name ?? generated
  return (
    <fieldset
      className={cn('@container min-w-0', className)}
      disabled={disabled}
    >
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div
        className={cn(
          'grid gap-2',
          columns === 2 && '@xs:grid-cols-2',
          columns === 3 && '@xs:grid-cols-2 @xl:grid-cols-3',
          columns === 4 && 'grid-cols-2 @2xl:grid-cols-4',
        )}
      >
        {options.map((option) => {
          const id = `${group}-${option.value}`
          const checked = option.value === value
          return (
            <label
              key={option.value}
              htmlFor={id}
              className={cn(
                'relative flex min-h-11 min-w-0 cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 shadow-card transition-[border-color,background-color,box-shadow] has-focus-visible:ring-[3px] has-focus-visible:ring-ring/30 has-disabled:cursor-not-allowed has-disabled:opacity-60',
                checked
                  ? 'border-primary bg-accent/60 ring-1 ring-primary'
                  : 'border-input hover:border-primary/40 hover:bg-muted/40',
              )}
            >
              <input
                id={id}
                type="radio"
                name={group}
                value={option.value}
                checked={checked}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
                // Name the choice by its label; the explanation is a
                // description so the option keeps a short accessible name.
                aria-labelledby={`${id}-label`}
                aria-describedby={
                  option.description ? `${id}-description` : undefined
                }
                className="mt-0.5 focus-visible:outline-none"
              />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                  <span id={`${id}-label`}>{option.label}</span>
                  {option.badge && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {option.badge}
                    </span>
                  )}
                </span>
                {option.description && (
                  <span
                    id={`${id}-description`}
                    className="mt-0.5 block text-sm leading-snug text-muted-foreground"
                  >
                    {option.description}
                  </span>
                )}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
