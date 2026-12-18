import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { routeTree } from '@/routeTree.gen'
import { ProcessingProvider } from '@/contexts/ProcessingContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { resetWorkspaceState } from '@/hooks/useWorkspaceState'
import '@/styles.css'

async function openApp(path = '/') {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultPendingMinMs: 0,
  })
  await router.load()
  render(
    <ThemeProvider>
      <ProcessingProvider>
        <RouterProvider router={router} />
      </ProcessingProvider>
    </ThemeProvider>,
  )
  await waitFor(() => expect(screen.getByRole('main')).toBeTruthy())
  return router
}
afterEach(() => {
  cleanup()
  resetWorkspaceState()
  vi.restoreAllMocks()
})

test('desktop PDF navigation keeps every category visible on a short viewport', async () => {
  await page.viewport(1280, 720)
  await openApp('/pdfs/to-word')
  const nav = screen.getByRole('navigation', { name: 'File tools' })
  const navBounds = nav.getBoundingClientRect()
  for (const name of [
    'Images',
    'Videos',
    'Audio',
    'PDFs',
    'Documents',
    'Archives',
    'Utilities',
  ]) {
    const bounds = screen
      .getByRole('link', { name: new RegExp(`^${name}$`) })
      .getBoundingClientRect()
    expect(bounds.top, name).toBeGreaterThanOrEqual(navBounds.top)
    expect(bounds.bottom, name).toBeLessThanOrEqual(navBounds.bottom)
  }
  const current = screen.getByRole('button', { name: 'PDF to editable Word' })
  const bounds = current.getBoundingClientRect()
  expect(
    document
      .elementFromPoint(bounds.left + 8, bounds.top + bounds.height / 2)
      ?.closest('button'),
  ).toBe(current)
  expect(nav.scrollTop).toBe(0)
})

test('client navigation updates search metadata for available tools', async () => {
  const router = await openApp()
  const canonical = () =>
    document.head.querySelectorAll('link[rel="canonical"]')
  const robots = () => document.head.querySelector('meta[name="robots"]')
  const description = () =>
    document.head
      .querySelector('meta[name="description"]')
      ?.getAttribute('content')
  expect(canonical()).toHaveLength(1)
  expect(canonical()[0].getAttribute('href')).toBe('https://toolbox.computer/')

  await act(() => router.navigate({ to: '/pdfs/split' }))
  expect(document.title).toBe('Split PDF Online or Extract Pages | Toolbox')
  expect(description()).toContain('Split a PDF into separate files')
  expect(canonical()).toHaveLength(1)
  expect(canonical()[0].getAttribute('href')).toBe(
    'https://toolbox.computer/pdfs/split',
  )
  expect(robots()).toBeNull()

  await act(() => router.navigate({ to: '/pdfs/merge' }))
  expect(document.title).toBe('Merge PDF Files Online into One PDF | Toolbox')
  expect(description()).toContain('Combine two or more PDFs into one document')
  expect(canonical()).toHaveLength(1)
  expect(canonical()[0].getAttribute('href')).toBe(
    'https://toolbox.computer/pdfs/merge',
  )
  expect(robots()).toBeNull()
})

// Exercise the actual route tree, production CSS, and shared controls at every
// breakpoint from the design review instead of mirroring Tailwind class names.
test.each([
  [375, 667],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 900],
  [1440, 1000],
  [1920, 1080],
])('workspace and navigation stay usable at %s × %s', async (width, height) => {
  await page.viewport(width, height)
  const router = await openApp()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'Free online file tools',
  )
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'shrink photo' } })
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain('1 tool found'),
  )
  expect(
    screen
      .getByRole('region', { name: 'Search results' })
      .querySelectorAll('a.tool-card'),
  ).toHaveLength(1)
  for (const [query, destination] of [
    ['JPG to PNG', '/images/convert'],
    ['SHA-256', '/utilities/hash'],
    ['compres imgae', '/images/compress'],
    ['MP4 to GIF', '/videos/convert'],
    ['OCR PDF', '/pdfs/ocr'],
  ]) {
    fireEvent.change(search, { target: { value: query } })
    const results = screen
      .getByRole('region', { name: 'Search results' })
      .querySelectorAll('a.tool-card')
    expect(results).toHaveLength(1)
    expect(results[0].getAttribute('href')).toBe(destination)
    const request = screen.getByRole('link', { name: 'Request a tool' })
    const issue = new URL(request.getAttribute('href')!)
    expect(issue.origin + issue.pathname).toBe(
      'https://github.com/akshetpandey/toolbox/issues/new',
    )
    expect(issue.searchParams.get('title')).toBe(`Tool request: ${query}`)
    expect(request.getAttribute('target')).toBe('_blank')
    expect(request.getAttribute('rel')).toContain('noopener')
    expect(request.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  }
  fireEvent.change(search, { target: { value: 'PNG to SVG' } })
  expect(screen.getByRole('status').textContent).toContain('0 tools found')
  expect(screen.getByRole('heading', { name: 'No tools found' })).toBeTruthy()
  expect(
    new URL(
      screen
        .getByRole('link', { name: 'Request a tool' })
        .getAttribute('href')!,
    ).searchParams.get('body'),
  ).toContain('PNG to SVG')
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(document.activeElement).toBe(search)
  expect((search as HTMLInputElement).value).toBe('')
  expect(screen.queryByRole('link', { name: 'Request a tool' })).toBeNull()
  expect(
    screen.getByRole('region', { name: 'Popular tools' }).querySelectorAll('a'),
  ).toHaveLength(6)
  const routes = [
    ['/images/resize', 'Resize image'],
    ['/images/redact', 'Redact image'],
    ['/images/convert', 'Convert image'],
    ['/images/compress', 'Compress image'],
    ['/images/metadata', 'Image metadata'],
    ['/images/crop', 'Crop, rotate and flip image'],
    ['/images/batch', 'Batch resize or convert images'],
    ['/images/background', 'Remove image background'],
    ['/videos/compress', 'Compress video'],
    ['/videos/convert', 'Convert video'],
    ['/videos/trim', 'Trim video'],
    ['/videos/extract', 'Extract audio from video'],
    ['/videos/metadata', 'Video metadata'],
    ['/videos/join', 'Join videos'],
    ['/audio/convert', 'Convert audio'],
    ['/audio/trim', 'Trim audio'],
    ['/audio/join', 'Join audio'],
    ['/pdfs/merge', 'Merge PDFs'],
    ['/pdfs/edit', 'Edit PDF or fill a form'],
    ['/pdfs/compress', 'Compress PDF'],
    ['/pdfs/split', 'Split or extract PDF pages'],
    ['/pdfs/organize', 'Organize PDF pages'],
    ['/pdfs/from-images', 'Images to PDF'],
    ['/pdfs/to-images', 'PDF to images'],
    ['/pdfs/ocr', 'Make PDF searchable'],
    ['/pdfs/redact', 'Redact PDF'],
    ['/pdfs/sign', 'Sign a PDF'],
    ['/pdfs/watermark', 'Watermark PDF'],
    ['/pdfs/to-word', 'PDF to editable Word'],
    ['/office-documents/convert', 'Convert document to PDF'],
    ['/archives/extract', 'Unzip or extract an archive'],
    ['/archives/compress', 'Create a ZIP or other archive'],
    ['/utilities/hash', 'File hashes'],
    ['/utilities/metadata', 'File metadata'],
  ]
  const renderErrors = vi.spyOn(console, 'error')
  for (const [to, title] of routes) {
    await act(() => router.navigate({ to }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title),
    )
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    const upload = screen.getByRole('region', { name: 'Choose files' })
    const card = document.querySelector<HTMLElement>(
      '[data-slot="tool-controls"] [data-slot="card"]',
    )
    expect(document.querySelector('#tool-instructions')).toBeNull()
    if (!card) {
      expect([
        '/images/redact',
        '/images/crop',
        '/images/metadata',
        '/videos/metadata',
        '/utilities/metadata',
        '/utilities/hash',
        '/pdfs/edit',
        '/pdfs/organize',
        '/pdfs/redact',
        '/pdfs/sign',
        '/pdfs/watermark',
      ]).toContain(to)
    } else {
      const uploadBounds = upload.getBoundingClientRect()
      const cardBounds = card.getBoundingClientRect()
      const cardStyle = getComputedStyle(card)
      expect(
        parseFloat(cardStyle.borderTopWidth),
        `${title}: card border`,
      ).toBeGreaterThan(0)
      expect(cardStyle.backgroundColor, `${title}: card surface`).toBe(
        getComputedStyle(upload).backgroundColor,
      )
      expect(cardBounds.top, title).toBeGreaterThanOrEqual(uploadBounds.bottom)
      expect(cardBounds.left).toBeLessThanOrEqual(uploadBounds.left)
      expect(cardBounds.right).toBeGreaterThanOrEqual(uploadBounds.right)
    }
    expect(screen.queryByRole('combobox', { name: 'Tool' })).toBeNull()
    const toolChips = screen.queryByRole('navigation', { name: 'Tool' })
    if (toolChips && toolChips.getBoundingClientRect().width > 0) {
      const chips = toolChips.getBoundingClientRect()
      expect(chips.left, `${title}: tool chips left`).toBeGreaterThanOrEqual(0)
      expect(chips.right, `${title}: tool chips right`).toBeLessThanOrEqual(
        width,
      )
    }
    for (const button of screen.getAllByRole('button')) {
      const rect = button.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      // Sibling tool chips scroll sideways inside their own row.
      if (!button.closest('nav[aria-label="Tool"]')) {
        expect(
          rect.left,
          `${title}: ${button.textContent} left`,
        ).toBeGreaterThanOrEqual(0)
        expect(
          rect.right,
          `${title}: ${button.textContent} right`,
        ).toBeLessThanOrEqual(width)
      }
      expect(
        rect.height,
        `${title}: ${button.textContent} touch height`,
      ).toBeGreaterThanOrEqual(44)
    }
    expect(document.querySelectorAll('a button')).toHaveLength(0)
  }
  expect(
    renderErrors.mock.calls
      .flat()
      .map(String)
      .filter((message) => /must be used within a .*Provider/.test(message)),
  ).toEqual([])
  if (width < 1024) {
    const tools = screen.getByRole('button', { name: 'Tools' })
    await userEvent.click(tools)
    const dialog = screen.getByRole('dialog', { name: 'Choose a tool' })
    expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(width)
    expect(tools.getAttribute('aria-expanded')).toBe('true')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(tools)
    await userEvent.click(tools)
    await userEvent.click(screen.getByRole('link', { name: 'Images' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'Resize image',
      ),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  }
})

test.each([320, 375, 768, 1440])(
  'populated redaction shares the image workspace at %s px',
  async (width) => {
    await page.viewport(width, 1000)
    const router = await openApp('/images/redact')
    expect(screen.queryByText('Redaction settings')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add area' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Redaction mode' })).toBeNull()
    const response = await fetch(
      new URL('../lib/__tests__/fixtures/sample-real.png', import.meta.url),
    )
    const file = new File([await response.arrayBuffer()], 'photo.png', {
      type: 'image/png',
    })
    fireEvent.change(screen.getByLabelText('Upload file'), {
      target: { files: [file] },
    })
    await waitFor(
      () =>
        expect(
          screen.getByLabelText<HTMLCanvasElement>('Image redaction canvas')
            .width,
        ).toBe(350),
      { timeout: 10000 },
    )
    const upload = screen
      .getByRole('region', { name: 'Selected files' })
      .getBoundingClientRect()
    const canvas = screen
      .getByLabelText('Image redaction canvas')
      .getBoundingClientRect()
    const toolbar = screen.getByRole('group', { name: 'Redaction mode' })
    expect(screen.getByText('photo.png')).toBeTruthy()
    expect(toolbar.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.top,
    )
    expect(canvas.width).toBeLessThanOrEqual(width)
    expect(screen.queryByRole('button', { name: 'Add area' })).toBeNull()
    screen.getByLabelText('Image redaction canvas').focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('group', { name: 'Redaction areas' })).toBeTruthy()
    const actions = ['Download Without Metadata', 'Download'].map((name) => {
      const button = screen.getByRole<HTMLButtonElement>('button', { name })
      expect(button.closest('.studio-header')).toBeTruthy()
      expect(button.disabled).toBe(false)
      const bounds = button.getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(width)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth)
      if (name === 'Download') {
        const label = document.createRange()
        label.selectNodeContents(button.querySelector('span')!)
        expect(label.getClientRects()).toHaveLength(1)
      }
      return bounds
    })
    expect(actions[0].top).toBe(actions[1].top)
    expect(actions[0].right).toBeLessThanOrEqual(actions[1].left)
    if (width < 768) {
      expect(actions[0].top).toBeGreaterThanOrEqual(
        screen.getByText('photo.png').getBoundingClientRect().bottom,
      )
    }
    await act(() => router.navigate({ to: '/images/resize' }))
    const resizeUpload = screen
      .getByRole('region', { name: 'Selected files' })
      .getBoundingClientRect()
    expect(resizeUpload.width).toBeLessThanOrEqual(width)
    expect(upload.width).toBeLessThanOrEqual(width)
    await act(() => router.navigate({ to: '/images/redact' }))
    expect(screen.getByRole('button', { name: 'Area 1 · Box' })).toBeTruthy()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  },
)

test.each([375, 1440])(
  'prepared video keeps its settings card aligned at %s px',
  async (width) => {
    await page.viewport(width, 1000)
    await openApp('/videos/compress')
    const response = await fetch(
      new URL('../lib/__tests__/fixtures/sample.webm', import.meta.url),
    )
    const file = new File([await response.arrayBuffer()], 'clip.webm', {
      type: 'video/webm',
    })
    fireEvent.change(screen.getByLabelText('Upload file'), {
      target: { files: [file] },
    })
    const mode = await screen.findByLabelText<HTMLSelectElement>('Compress by')
    await waitFor(
      () => {
        expect(screen.getByText('clip.webm')).toBeTruthy()
        expect(mode.disabled).toBe(false)
      },
      { timeout: 20000 },
    )
    const upload = screen
      .getByRole('region', { name: 'Selected files' })
      .getBoundingClientRect()
    const card = mode.closest('[data-slot="card"]')!.getBoundingClientRect()
    if (width >= 1152) {
      expect(card.left).toBeGreaterThanOrEqual(upload.right)
      expect(card.top).toBeLessThanOrEqual(upload.top)
    } else {
      expect(card.top).toBeGreaterThanOrEqual(upload.bottom)
    }
    await userEvent.click(screen.getByRole('radio', { name: /Smaller file/ }))
    await userEvent.click(
      screen.getByText('Advanced settings', { exact: true }),
    )
    expect(screen.getByLabelText<HTMLInputElement>('Quality (CRF)').value).toBe(
      '32',
    )
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  },
)

test('a populated phone workspace stays compact and survives Home and Back', async () => {
  await page.viewport(375, 812)
  const router = await openApp('/images/resize')
  const response = await fetch(
    new URL('../lib/__tests__/fixtures/sample-real.png', import.meta.url),
  )
  const file = new File([await response.arrayBuffer()], 'photo.png', {
    type: 'image/png',
  })
  fireEvent.change(screen.getByLabelText('Upload file'), {
    target: { files: [file] },
  })
  await waitFor(
    () =>
      expect(screen.getByLabelText<HTMLInputElement>('Width (px)').value).toBe(
        '350',
      ),
    { timeout: 10000 },
  )
  expect(screen.getByLabelText<HTMLInputElement>('Height (px)').value).toBe(
    '208',
  )
  const thumbnail = screen
    .getByRole('img', { name: 'photo.png' })
    .getBoundingClientRect()
  expect(thumbnail.width).toBeGreaterThan(250)
  expect(thumbnail.height).toBeGreaterThan(120)
  expect(
    screen
      .getByRole('region', { name: 'Selected files' })
      .getBoundingClientRect().height,
  ).toBeLessThan(300)
  fireEvent.change(screen.getByLabelText('Width (px)'), {
    target: { value: '700' },
  })
  await act(() => router.navigate({ to: '/' }))
  act(() => router.history.back())
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>('Width (px)').value).toBe(
      '700',
    ),
  )
  expect(screen.getByLabelText<HTMLInputElement>('Height (px)').value).toBe(
    '416',
  )
  expect(screen.getByRole('img', { name: 'photo.png' })).toBeTruthy()
  expect(document.documentElement.scrollWidth).toBe(375)
})
