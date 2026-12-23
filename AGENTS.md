# Repository guidance

This is the shared source of repository instructions for coding agents. Keep
project guidance here so agents and editors follow the same conventions.

## Project Overview

This is an open-source SPA web application that provides browser-based file processing tools for non-technical users. All processing happens client-side using JavaScript and WebAssembly packages, ensuring privacy and offline capability. The application offers tools for image/video processing, PDF manipulation, archive handling, and office document conversion.

## Common Commands

### Development

```bash
pnpm dev            # Start development server on port 5050
pnpm build          # Build the Worker and client with cf build
pnpm serve          # Preview production build with Vite on port 4173
```

The developer normally keeps a development server running. Check for an existing
server before starting another; the browser test command manages its own server.

Use pnpm. Node.js must satisfy `package.json`'s `engines` range. Type checking
uses TypeScript 7 directly. Oxlint's type-aware rules use `oxlint-tsgolint`.

### Code Quality

```bash
pnpm lint           # Run Oxlint, including type-aware rules
pnpm lint:fix       # Apply safe Oxlint fixes
pnpm format         # Format with Oxfmt
pnpm format:check   # Check formatting without writing files
pnpm typecheck      # Check types with TypeScript 7
pnpm check          # Format, lint fix, and check types
pnpm test           # Run Node and complete browser suites/workflows in Chromium and WebKit
pnpm test:unit      # Run unit and real-WASM integration tests in Node
pnpm test:onnx      # Compare the profiled and stock ONNX outputs on representative shapes
pnpm test:onnx:preview # Check the built profile, forced misses and recovery in Chromium and WebKit
pnpm profile:engines # Train and replay document, image, archive and metadata profiles in both browsers
pnpm profile:ffmpeg # Compare whole media jobs across all threads, including a forced miss
pnpm profile:mp3    # Verify the embedded LAME encoder with mono and stereo audio
pnpm test:engines:preview # Exercise built profiles, missing downloads and forced traps
pnpm profile:onnx   # Regenerate the trace after checking all supported model input sizes
pnpm test:browser   # Run all browser tests in Chromium and WebKit
pnpm test:workflows # Run all tools in Chromium and verify their results with representative files
                    # Add --preview to check production bundles and optional --screenshots <dir>
pnpm test:workflows:webkit # Run all tools and verify their results in WebKit
```

Before the first browser test run (and after Playwright upgrades), install its
matching browsers with `pnpm exec playwright install chromium webkit`.

### Deployment

```bash
pnpm preview        # Preview the built Worker with the Cloudflare Vite plugin on port 8787
pnpm run deploy     # Build and deploy with the Cloudflare CLI (cf)
```

### UI Components

```bash
pnpx shadcn@latest add button    # Add new Shadcn components
```

## Architecture

### Tech Stack

- **Framework**: React 19 with TypeScript 7 (strict mode)
- **Routing**: TanStack Router with file-based routing; Vite splits route components and loads them on navigation
- **Styling**: Tailwind CSS v4 with Shadcn/ui components (Radix UI primitives)
- **Build Tool**: Vite 8 (target: Chrome 135+, Safari 26+, Firefox 140+)
- **Deployment**: Cloudflare Workers with static assets
- **Icons**: Lucide React
- **Drag & Drop**: @dnd-kit (used for PDF page reordering)
- **Processing Libraries** (all WASM, all client-side):
  - `mediabunny` + WebCodecs - audio and video processing in a dedicated worker, with lazy local `@mediabunny/mp3-encoder`
  - `@ffmpeg/ffmpeg` + `@ffmpeg/core-mt` - Audio and video fallback (loaded from local package assets)
  - `@imagemagick/magick-wasm` - Image processing
  - `pdf-lib` - PDF manipulation
  - `7z-wasm` - Archive compression/extraction
  - `pandoc-wasm` + `@bjorn3/browser_wasi_shim` - Document conversion via WASI
  - `@myriaddreamin/typst.ts` - Typst WASM compiler for PDF generation (used with pandoc)
  - `libimagequant-wasm` - PNG compression/quantization
  - `@uswriting/exiftool` - EXIF metadata extraction
  - `hash-wasm` - File hashing (MD5, SHA1, SHA256)
  - `wasmagic` - MIME type detection

### Directory Structure

```
src/
├── routes/           # File-based routing with TanStack Router (33 route files)
├── contexts/         # React contexts for tool-specific state management (8 contexts)
├── lib/              # Core processing libraries and utilities (14 files)
├── components/       # Reusable UI components
│   └── ui/           # Shadcn/ui components (13 primitives)
├── hooks/            # Custom React hooks for WASM library initialization
├── main.tsx          # Application entry point
├── routeTree.gen.ts  # Auto-generated route tree (do not edit manually)
└── styles.css        # Global styles
```

### Key Architecture Patterns

**Tool Categories**: The app is organized into 6 tool categories, each with their own:

- Route group in `src/routes/[category]/`
- Context provider in `src/contexts/[Category]ToolsContext.tsx`
- Processing functions in `src/lib/`

| Category             | Tools                                            | Context               | Lib files                                                             |
| -------------------- | ------------------------------------------------ | --------------------- | --------------------------------------------------------------------- |
| **Images**           | resize, convert, compress, metadata, redact      | `ImageToolsContext`   | `imagemagick.ts`, `libimagequant.ts`                                  |
| **Videos**           | convert, compress, trim, extract audio, metadata | `VideoToolsContext`   | `mediaJobs.ts`, `media.worker.ts`, `ffmpeg.ts`, `videoToolsUtils.tsx` |
| **PDFs**             | merge, split (WIP), compress (WIP)               | `PDFToolsContext`     | `pdf.ts`                                                              |
| **Archives**         | compress (zip/7z/tar/gzip), extract              | `ArchiveToolsContext` | `archive.ts`                                                          |
| **Office Documents** | convert to PDF                                   | `OfficeToolsContext`  | `pandoc.ts`, `typst.ts`                                               |
| **Utilities**        | file hashes, file metadata                       | `UtilitiesContext`    | `metadata.ts`                                                         |

**WASM Lazy Loading Pattern**: Heavy WASM libraries use a singleton pattern with module-level promises to prevent duplicate initialization:

- `mediaJobs.ts` starts a local Mediabunny worker per job. Only prefetch the worker. Keep FFmpeg on demand, treat missing tracks as a fallback, and never copy packets when trimming. Tests must inspect hidden frames as well as playback duration.
- `useInitFFmpeg` hook - loads fallback FFmpeg assets with a progress callback; Vite emits the multi-threaded core files with hashed URLs
- `vite-plugin-pandoc-wasm.ts` keeps Pandoc's WASM import as an asset URL for its browser WASI shim under Vite 8.3+
- `vite-plugin-wasm-assets.ts` emits Brotli and gzip for client WASM. The Worker and static preview negotiate encoding at the same hashed URL.
- `vite-plugin-engine-profiles.ts` checks `scripts/profiles/` against exact input and output fingerprints. Run the matching profile command after a binary upgrade, then build and run `pnpm test:engines:preview`. Keep inputs available for a single replay with a fresh engine. Keep the shared video processor and PDF.js decoders on stock. Set `TOOLBOX_DISABLE_PROFILES=pandoc,typst` for per-engine rollback or `all` to disable these profiles and run `pnpm test:engines:preview --stock`. ONNX has its own switch.
- `vite-plugin-onnx.ts` uses a pinned wasmshake function profile only for the three local single-threaded models. Refresh `scripts/onnx-profile.json` with `pnpm profile:onnx` after changing models, runtime, shapes or session setup. Build and run `pnpm test:onnx:preview` before shipping. A profile miss retries once in a fresh worker with the original runtime. Keep that fallback out of prefetch hints. To disable profiling, build with `TOOLBOX_ONNX_PROFILE=0` and run `pnpm test:onnx:preview --stock`.
- `imagemagick.ts` - initializes ImageMagick on the first operation that needs it
- `metadata.ts`, `pandoc.ts`, `typst.ts` - inline lazy loading with cached instances

**State Management**: React Context API with typed hooks:

- `ProcessingContext` - Global `isProcessing` flag and `processingMessage` for progress UI
- `ThemeContext` - Dark/light/system theme management
- Per-category contexts manage file selection, processing state, and results

**File Processing Flow**:

1. File upload via `FileUpload` component (drag-and-drop supported)
2. Category context provider manages tool state
3. Processing functions in `src/lib/` handle WASM operations
4. Progress tracked via `ProcessingContext` (videos also track time estimates)
5. Results downloaded to user's device

### Route Structure

Routes follow TanStack Router file-based conventions:

- `__root.tsx` - Root layout with `ToolSidebar`
- `index.tsx` - Task search, popular tools, and category directory
- `[category].tsx` - Category layout (wraps child routes in context provider)
- `[category].index.tsx` - Category overview page
- `[category].[tool].tsx` - Individual tool page
- Each route exports a `head()` function for SEO metadata

### Component Patterns

- **ToolLayout** - Task heading and shared responsive workspace; files beside controls with aligned card tops on wide desktops, stacked on phones/tablets. Redaction uses the same columns with a responsive canvas. Keep mobile navigation in `navigationComponent` so hidden selectors cannot leave desktop spacing; controls belong in `children`
- **FileUpload** - Keyboard-accessible picker and drop target; compact selected-file summary, explicit Add/Change/Clear actions, and disabled state
- **ToolSidebar** - Desktop category navigation and a native modal Tools menu on phones/tablets
- **Tool catalog** - `src/lib/tools.ts` supplies task names, homepage links, and navigation; `src/lib/toolSearchKeywords.ts` keeps search aliases in the lazy search bundle. Only advertise available tools
- **Session workspaces** - `useWorkspaceState` retains files, settings, and edits in browser memory across route changes. Clear/replacement must release previews and call `invalidateWorkspaceState` for dependent settings/results, including unmounted tools. Preserve provider-owned keys only when explicitly resetting their values. Invalidation replaces setter generations to reject obsolete async completions; include workspace setters in memoized callback/effect dependencies. Do not persist file contents to local storage
- **Results** - `ResultCard` and `useToolResult` retain output blobs for Download again, show output details and size comparisons, and bind results to the source file and any edits that affect the output. Guard async downloads and shared processing ownership with `useFileOperation` or the equivalent context-specific lifecycle checks
- **ThemeToggle** - Light/dark/system theme switcher
- All UI primitives are Shadcn/ui in `src/components/ui/`

### Shared Utilities (`src/lib/shared.ts`)

- `formatFileSize()` - Bytes to human-readable (KB, MB, GB, TB)
- `formatDuration()` - Seconds to HH:MM:SS
- `truncateFilename()` - Smart truncation preserving file extension
- `downloadBlob()` / `downloadMultipleFiles()` - Trigger file downloads
- File validation helpers

## Important Notes

### Development Guidelines

- Always prefer WASM packages over server-side processing
- Process files entirely in the browser for privacy
- Use existing tool contexts and processing patterns when adding new tools
- Follow Shadcn component patterns and Tailwind styling
- Install new Shadcn components with `pnpx shadcn@latest add <component>`
- Maintain responsive design with mobile support
- `routeTree.gen.ts` is auto-generated by TanStack Router plugin - do not edit manually
- **After making code changes, always run `pnpm check`, `pnpm test`, and `pnpm build` to verify formatting, linting, types, Node/browser tests, and production bundling**
- During dependency upgrades, review official release notes for major and pre-1.0 breaking changes and keep paired packages compatible. Preserve client-side processing and lazy WASM loading.
- Linting is configured in `.oxlintrc.json`; formatting is configured in `.oxfmtrc.json`. Preserve migrated rule severities and type-aware checks.
- Use `oxlint-disable` directives with `typescript/*` rule names for narrow exceptions. Generated `src/routeTree.gen.ts` is excluded from linting and formatting.

### Build Configuration

- `cloudflare.config.ts` defines the Worker and its ASSETS binding. `pnpm build` creates Cloudflare Build Output in `.cloudflare/output/v1/`. Validate it locally with `pnpm exec cf deploy --prebuilt --mode production --dry-run`
- Vite minifies bundles and splits route components and dynamically imported engines
- `vite-plugin-tool-prefetch.ts` records engine assets by tool; `useToolPrefetch` hints them after paint using browser-managed prefetch, and skips hints when data saving is enabled
- Keep tool imports lazy and update the engine manifest when adding a tool or changing its dependencies
- All WASM packages are excluded from Vite's `optimizeDeps` pre-bundling
- COOP/COEP headers required for SharedArrayBuffer support (needed by FFmpeg multi-threading)
- Source maps enabled for production debugging
- WASM files included via `assetsInclude: ['**/*.wasm']`
- Web workers use ES module format

### Testing

- Tests run with Vitest and JSDOM environment
- Uses Testing Library for React component testing
- Test files should follow the pattern `*.test.ts` or `*.test.tsx`
- Real-WASM integration tests use `// @vitest-environment node`; browser tests use `*.browser.test.ts` and Playwright Chromium
- Resolve package assets through public exports instead of hard-coding `node_modules` layouts
- Vitest artifacts are written under `.vitest/` and are ignored by Git

### Security Headers

Development server includes required headers for WASM:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`

These headers enable SharedArrayBuffer, required by FFmpeg's multi-threaded WASM core.

### Adding a New Tool

To add a new tool to an existing category:

1. Create route file: `src/routes/[category].[tool].tsx`
2. Add processing logic to the appropriate `src/lib/` file
3. Add state management to the category's context in `src/contexts/`
4. Add the tool to the sidebar navigation in `src/components/ToolSidebar.tsx`
5. Use `ToolLayout` and `FileUpload` components for consistent UI
