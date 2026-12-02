import { useId, useState } from 'react'
import { Languages } from 'lucide-react'
import { useLocale, useTranslator } from '@/i18n/LocaleContext'
import { isLanguage, languages, supportedLanguages } from '@/i18n/locales'

export function LanguagePicker({
  disabled,
  compact = false,
}: {
  disabled: boolean
  compact?: boolean
}) {
  const id = useId()
  const t = useTranslator()
  const { language, selectLanguage } = useLocale()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div
      data-slot="language-picker"
      className={
        compact
          ? 'relative shrink-0 rounded-lg has-disabled:opacity-50 has-focus-visible:ring-2 has-focus-visible:ring-ring'
          : 'space-y-1'
      }
    >
      <label
        htmlFor={id}
        className={
          compact
            ? 'flex size-11 items-center justify-center rounded-lg border border-input bg-card'
            : 'block text-sm font-medium'
        }
      >
        {compact && <Languages aria-hidden="true" className="size-5" />}
        <span className={compact ? 'sr-only' : undefined}>
          {t('languageSettings')}
        </span>
      </label>
      <select
        id={id}
        value={language}
        disabled={disabled || pending}
        aria-busy={pending}
        onChange={(event) => {
          const choice = event.currentTarget.value
          if (!isLanguage(choice)) return
          setFailed(false)
          setPending(true)
          void selectLanguage(choice)
            .catch(() => setFailed(true))
            .finally(() => setPending(false))
        }}
        className={
          compact
            ? 'absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default'
            : 'h-10 w-full rounded-lg border border-input bg-card px-2 text-sm focus-ring'
        }
      >
        {supportedLanguages.map((option) => (
          <option key={option} lang={option} value={option}>
            {languages[option]}
          </option>
        ))}
      </select>
      {failed && (
        <p
          role="alert"
          className={
            compact
              ? 'fixed inset-x-4 top-16 rounded-lg border border-border bg-card p-3 text-sm text-destructive shadow-md'
              : 'text-sm text-destructive'
          }
        >
          {t('languageLoadFailed')}
        </p>
      )}
    </div>
  )
}
