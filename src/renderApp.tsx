import { createRoot, hydrateRoot, type RootOptions } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { RouterClient } from '@tanstack/react-router/ssr/client'
import { AppProviders, createAppRouter } from './app'

import { loadTranslator } from '@/i18n/catalogs'
import { splitLanguagePath } from '@/i18n/locales'

export async function renderApp(errorHandlers: RootOptions | undefined) {
  await loadTranslator(splitLanguagePath(window.location.pathname).language)

  const router = createAppRouter()

  const root = document.getElementById('root')!
  if (
    root.dataset.prerenderPath === window.location.pathname &&
    window.$_TSR?.router
  ) {
    hydrateRoot(
      root,
      <AppProviders router={router}>
        <RouterClient router={router} />
      </AppProviders>,
      errorHandlers,
    )
  } else {
    // Render from scratch when the HTML or router bootstrap cannot be hydrated.
    document.head
      .querySelectorAll('[data-toolbox-head]')
      .forEach((tag) => tag.remove())
    createRoot(root, errorHandlers).render(
      <AppProviders router={router}>
        <RouterProvider router={router} />
      </AppProviders>,
    )
  }
}
