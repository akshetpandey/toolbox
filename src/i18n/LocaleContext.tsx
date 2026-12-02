import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react'
import type { ReactNode } from 'react'
import type { RouterHistory } from '@tanstack/react-router'
import { loadTranslator, translatorFor } from './catalogs'
import { languageDirection, languagePath, splitLanguagePath } from './locales'
import type { Language } from './locales'

interface LocaleState {
  language: Language
  selectLanguage: (language: Language) => Promise<void>
}
const LocaleContext = createContext<LocaleState>({
  language: 'en',
  selectLanguage: () => Promise.resolve(),
})

export function useLocale() {
  return useContext(LocaleContext)
}

export function useTranslator() {
  return translatorFor(useLocale().language)
}

export function LocaleProvider({
  history,
  children,
}: {
  history: RouterHistory
  children: ReactNode
}) {
  const pathname = useSyncExternalStore(
    history.subscribe,
    () => history.location.pathname,
    () => history.location.pathname,
  )
  const { language } = splitLanguagePath(pathname)
  const request = useRef(0)

  async function selectLanguage(next: Language) {
    const version = ++request.current
    const { language: current } = splitLanguagePath(history.location.pathname)
    if (next === current) return
    await loadTranslator(next)
    if (version !== request.current) return
    // The user may have opened a different tool while the catalog loaded.
    const latest = history.location
    const { path, language: latestLanguage } = splitLanguagePath(
      latest.pathname,
    )
    if (latestLanguage !== next) {
      history.replace(languagePath(next, path) + latest.search + latest.hash)
    }
  }

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = languageDirection(language)
  }, [language])

  return (
    <LocaleContext value={{ language, selectLanguage }}>
      {children}
    </LocaleContext>
  )
}
