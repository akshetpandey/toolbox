import { useTranslator } from '@/i18n/LocaleContext'
import { Sun, Moon, Monitor } from 'lucide-react'
import { useTheme } from '@/contexts/ThemeContext'

export function ThemeToggle() {
  const t = useTranslator()
  const { theme, setTheme } = useTheme()
  const options = [
    { value: 'light', icon: Sun, label: t('themeToggleLightMode') },
    { value: 'dark', icon: Moon, label: t('themeToggleDarkMode') },
    { value: 'system', icon: Monitor, label: t('themeToggleSystemMode') },
  ] as const
  return (
    <div
      role="group"
      aria-label={t('themeToggleAppearance')}
      className="inline-flex shrink-0 rounded-lg border border-border bg-muted p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={option.label}
          aria-pressed={theme === option.value}
          title={option.label}
          onClick={() => setTheme(option.value)}
          className={`flex h-11 w-10 items-center justify-center rounded-md transition-colors focus-ring ${theme === option.value ? 'bg-card text-foreground shadow-[0_1px_3px_oklch(0.25_0.03_264/0.14)] ring-1 ring-border' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <option.icon aria-hidden="true" className="size-4" />
        </button>
      ))}
    </div>
  )
}
