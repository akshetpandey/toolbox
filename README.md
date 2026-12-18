# Toolbox

Free, open-source file tools that run in your browser. Resize images, edit PDFs,
trim media, convert documents, and open archives without uploading your files
for processing.

[Use Toolbox](https://toolbox.computer)

## Available tools

| Category  | Tools                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Images    | Resize, compress, convert, crop, rotate, flip, batch process, remove backgrounds, redact, and inspect or remove metadata                                                         |
| Videos    | Compress, convert, trim, join clips, extract audio, and inspect or remove metadata                                                                                               |
| Audio     | Convert, trim, and join recordings                                                                                                                                               |
| PDFs      | Merge, compress, split, organize pages, convert to and from images, recognize English text with OCR, redact, add visible signatures, watermark, and export editable text to Word |
| Documents | Convert Word (DOCX), Excel (XLSX), and PowerPoint (PPTX) files to PDF                                                                                                            |
| Archives  | Create ZIP, 7z, TAR, and TAR.GZ archives; extract ZIP, RAR, 7z, TAR, and GZIP files, including supported password-protected archives                                             |
| Utilities | Calculate and verify MD5, SHA-1, and SHA-256 checksums; detect file types and inspect metadata                                                                                   |

PDF-to-Word conversion is experimental and focuses on selectable text. Review
converted document layouts before sharing.

## How it works

Choose a tool, select or drop your files, adjust the settings, and download the
result. Processing uses JavaScript and WebAssembly on your device. Heavy engines
load as needed. Audio and video tools use a local worker with Mediabunny and
WebCodecs, with multithreaded FFmpeg as a fallback.

Files, edits, and results stay in browser memory as you move between tools.
Refreshing or closing the page clears that workspace; download any results you
want to keep.

### Analytics, diagnostics, and file privacy

On `https://toolbox.computer`, Google Tag Manager loads Google Analytics
to measure page views, including navigation between tools. Toolbox adds
only the initialization timestamp to the data layer. The container manages
analytics events. Local previews and self-hosted copies skip the container.

Sentry starts before React to report startup failures on the production site.
It enables IP address inference, session tracking, console logging, and
performance tracing for all page loads and navigations. It samples 10% of
sessions for replay and buffers the rest locally for replay if an error occurs.

The client filters each report before sending it. Errors include a category,
known tool route, release, and locations in the app's JavaScript bundles.
Errors, page traces, and replay metadata include page query parameters.
Sentry filters values for sensitive keys such as `token` and `password`.
Page URLs omit fragments, and route names omit query strings.
Console logs retain severity and a subsystem label. Replays show layout and
interactions with text and inputs masked and file previews and media blocked.
Raw error messages, console arguments, filenames, file contents, metadata,
request bodies, and attachments are excluded.

Development, local previews, and self-hosted copies do not send diagnostics
to the Toolbox project.

## Getting started

Use pnpm and Node.js 22.23.0+, 24.22.0+, or 26.12.0+ within the supported ranges in
[package.json](./package.json).

```bash
git clone https://github.com/akshetpandey/toolbox.git
cd toolbox
pnpm install
pnpm dev
```

Open [localhost:5050](http://localhost:5050). If a development server is already
running, reuse it.

The build targets Chrome 135+, Safari 26+, and Firefox 140+. Multithreaded
processing requires `SharedArrayBuffer` and cross-origin isolation. The local
server and deployed app supply the required COOP and COEP headers.

## Development commands

| Command             | Purpose                                                              |
| ------------------- | -------------------------------------------------------------------- |
| `pnpm dev`          | Start the development server on port 5050                            |
| `pnpm build`        | Build the Worker and compressed browser assets with `cf build`       |
| `pnpm serve`        | Preview the production build with Vite on port 4173                  |
| `pnpm preview`      | Preview the production build with the Cloudflare Worker on port 8787 |
| `pnpm lint`         | Run Oxlint, including type-aware rules                               |
| `pnpm lint:fix`     | Apply safe lint fixes                                                |
| `pnpm format`       | Format files with Oxfmt                                              |
| `pnpm format:check` | Check formatting without changing files                              |
| `pnpm typecheck`    | Check types with TypeScript 7                                        |
| `pnpm check`        | Apply lint fixes, format files, and check types                      |

Linting and formatting are configured in `.oxlintrc.json` and `.oxfmtrc.json`.

## Testing

Install the matching Playwright browsers before the first browser test run and
after Playwright upgrades:

```bash
pnpm exec playwright install chromium webkit
```

Run the full validation before submitting code changes:

```bash
pnpm check
pnpm test
pnpm build
```

`pnpm test` runs the Node suite, browser tests, and complete tool workflows in
Chromium and WebKit. The browser commands manage their own local servers.

| Command                      | Scope                                                         |
| ---------------------------- | ------------------------------------------------------------- |
| `pnpm test:unit`             | Node tests, including real-WASM integration tests             |
| `pnpm test:browser`          | Browser tests in Chromium and WebKit                          |
| `pnpm test:workflows`        | Complete tool workflows with representative files in Chromium |
| `pnpm test:workflows:webkit` | Complete tool workflows in WebKit                             |
| `pnpm test:watch`            | Run the Node suite in watch mode                              |

To focus on one tool, append `--only` and its path, for example
`pnpm test:workflows --only /pdfs/sign`. Add `--preview` to a workflow command to
test production bundles after building, and `--screenshots <dir>` to save
screenshots. Test artifacts are written under `.vitest/` and ignored by Git.

## Project structure

The interface uses React, TypeScript, Tailwind CSS, and Shadcn/ui components.
Category contexts manage tool state, while shared hooks retain session work and
track processing results.

```text
src/
├── components/      # Shared layouts, file pickers, results, and UI primitives
├── contexts/        # Category state, processing status, and theme
├── hooks/           # Session workspaces, engine loading, and prefetching
├── lib/             # File processing, tool catalog, and shared utilities
├── routes/          # Homepage, category layouts, and individual tool pages
├── main.tsx         # Browser startup and error reporting
├── renderApp.tsx    # React hydration and client rendering
└── worker.ts        # Static asset serving, redirects, and WASM response headers
scripts/             # WASM compression, bundle checks, and workflow tests
public/              # Static assets, models, and security headers
```

Processing engines include ImageMagick and libimagequant for images, Mediabunny
and FFmpeg for video and audio, pdf-lib and PDF.js for PDFs, SumoOCR Tiny for
OCR, 7z-wasm for archives, and Pandoc with Typst for document conversion.

[Mediabunny](https://mediabunny.dev/) reads local media containers and can reuse
compatible tracks without re-encoding. Video trims always re-encode the selected
interval so removed frames cannot be recovered by ignoring an MP4 edit list.
The MP3 encoder loads on demand. Toolbox falls back to local FFmpeg for
unsupported inputs and codecs, animation exports, custom encoding presets,
or a file size limit the browser encoder could not meet. You can inspect
common media containers even if your browser cannot play them.

Image OCR and searchable PDFs share a browser worker running [SumoOCR Tiny](https://huggingface.co/docsumo/sumoOCR-tiny)
with ONNX Runtime Web (WASM). The detector, recognizer and character map ship
with the app. PDF OCR adds invisible text to scanned pages and skips pages
that already contain selectable text. See [model attribution](./public/models/SUMOOCR-NOTICE.txt).

When adding a tool, use the existing layouts and category contexts, keep file
processing in the browser, and register it in `src/lib/tools.ts`. Keep heavy
engines lazy-loaded and update `vite-plugin-tool-prefetch.ts` when a tool's
engine dependencies change. Do not edit `src/routeTree.gen.ts` manually.

[AGENTS.md](./AGENTS.md) contains the detailed architecture and repository
conventions for coding agents. `CLAUDE.md` imports the same guidance.

## Production and deployment

```bash
pnpm build
pnpm serve
```

The build prerenders each tool landing page, then the browser hydrates the
interface for navigation and file processing. New pages must support rendering
in Node; use browser APIs in effects or event handlers.

The [Cloudflare CLI](https://developers.cloudflare.com/cf/) and Vite plugin
build the Worker and static assets together in `.cloudflare/output/v1/`.
[cloudflare.config.ts](./cloudflare.config.ts) configures the Worker and its
`ASSETS` binding. File processing stays in the browser.

`pnpm serve` previews the static assets with Vite. After building, run
`pnpm preview` to check redirects, cache headers, compressed WASM and 404s
through the Worker on port 8787. To validate the production build without
publishing it, run

```bash
pnpm exec cf deploy --prebuilt --mode production --dry-run
```

For an interactive deployment, sign in with `pnpm exec cf auth login` first.
In CI, configure `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
`pnpm run deploy` runs `cf deploy`, which builds and deploys the project.

Production builds publish client source maps alongside the JavaScript bundles
for debugging in browser DevTools. To also upload them to Sentry, set
`SENTRY_AUTH_TOKEN` in the build environment. Keep this secret out of `VITE_*`
variables and client code. The browser uses only the public project DSN.

## License

[MIT](./LICENSE)
