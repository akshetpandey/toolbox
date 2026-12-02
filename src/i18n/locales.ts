export const languages = {
  en: 'English',
  es: 'Español',
  ja: '日本語',
  ru: 'Русский',
  ar: 'العربية',
  nl: 'Nederlands',
  pl: 'Polski',
  id: 'Bahasa Indonesia',
  de: 'Deutsch',
  fr: 'Français',
  'pt-BR': 'Português (Brasil)',
} as const

export type Language = keyof typeof languages
export const supportedLanguages = Object.keys(languages) as Language[]

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value)
}

export function splitLanguagePath(pathname: string) {
  const segment = pathname.split('/')[1]
  const language = segment === 'pt-br' ? 'pt-BR' : segment
  if (isLanguage(language) && language !== 'en') {
    return {
      language,
      path: pathname.slice(segment.length + 1) || '/',
    }
  }
  return { language: 'en' as const, path: pathname }
}

export function languagePath(language: Language, path: string) {
  return language === 'en'
    ? path
    : '/' + language.toLowerCase() + (path === '/' ? '' : path)
}

export function languageDirection(language: Language) {
  return language === 'ar' ? 'rtl' : 'ltr'
}
