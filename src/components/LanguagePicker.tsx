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
          : 'relative has-disabled:opacity-50'
      }
    >
      <label
        htmlFor={id}
        className={
          compact
            ? 'flex size-11 items-center justify-center rounded-lg border border-input bg-card shadow-card'
            : 'pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground'
        }
      >
        <Languages
          aria-hidden="true"
          className={compact ? 'size-5' : 'size-4'}
        />
        <span className="sr-only">{t('languageSettings')}</span>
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
            : 'h-11 w-full min-w-0 cursor-pointer truncate rounded-lg border border-input bg-card ps-9 pe-2 text-sm shadow-card outline-none hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25'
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
              ? 'fixed inset-x-4 top-16 rounded-lg border border-border bg-card py-3 ps-9 pe-3 text-sm text-destructive shadow-md'
              : 'text-sm text-destructive'
          }
        >
          {t('languageLoadFailed')}
        </p>
      )}
    </div>
  )
}
