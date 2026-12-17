# Pixlim

**100% local-first, offline-capable, zero-backend image optimizer, editor, AI studio, and developer toolkit.**

Everything runs directly in your browser using Canvas API, `OffscreenCanvas`, `createImageBitmap`, Web Workers, WebAssembly codecs, and optional local ONNX Runtime WASM models.

> **Privacy by architecture:** Your images never leave your device. No servers, no uploads, no tracking.

---

## Table of Contents

- [Highlights](#highlights)
- [Quick Start](#quick-start)
- [20-Module Feature Overview](#20-module-feature-overview)
- [Architecture & Project Structure](#architecture--project-structure)
- [Local AI & Optional ONNX Models](#local-ai--optional-onnx-models)
- [Developer Tools & Embedding](#developer-tools--embedding)
- [Integrations & Packaging](#integrations--packaging)
- [Testing & Verification](#testing--verification)
- [License](#license)

---

## Highlights

- **Zero backend & 100% offline PWA**: Installable PWA with Service Worker precaching (`sw.js`, `pixlim-v54`), Share Target, File Handlers, and a self-contained single-file portable HTML build (`dist/pixlim-single.html`).
- **Smart Compression Engine**: Target file-size binary search, perceptual SSIM/PSNR-guided compression, region-of-interest selective quality, session caching, and never-larger-than-original protection.
- **Wide Format Support**: Import and export WebP, AVIF (lossy & lossless), JPEG (MozJPEG progressive + 4:4:4 / 4:2:2 / 4:2:0), JPEG XL, PNG / PNG-8, HEIC/HEIF (import), GIF, APNG, Animated WebP, TIFF, BMP, PSD (8-bit), DDS (DXT1/DXT5), ICO/CUR, TGA, QOI, PPM/PGM/PBM, SVG, and multi-page PDF.
- **Local AI Studio**: Background removal (U²-NetP), 2×/4× upscaling (Real-ESRGAN), depth maps & portrait blur (Depth Anything V2), click segmentation (MobileSAM), auto-orientation (Tinylens), semantic search (TinyCLIP), aesthetic scoring (NIMA), OCR (Portuguese & English), plus offline license-plate redaction, B&W colorization, night denoise, face restoration, harmonic inpainting, and OCR translation with optional ONNX Runtime WASM acceleration.
- **Ecosystem & Integrations**: Tauri desktop wrapper, VS Code extension (`.vsix`), WordPress & Ghost adapter (`.zip`), Raycast / Alfred / Apple Shortcuts bundle, Web Component, iframe API, and `.pixlimrc.json`.

For the complete 500-feature catalog, see [plano-500-features.md](plano-500-features.md).

---

## Quick Start

### Requirements

- Node.js 20+
- Optional: Python 3 + Playwright (`chromium`) for offline browser E2E suites

### Development Server

Pixlim uses native ES Modules and Web Workers, so serve it over local HTTP:

```bash
npm run dev
```

Or with any static file server:

```bash
python3 -m http.server 5173
```

### Production Builds

```bash
# 1. Build static PWA bundle into dist/
npm run build

# 2. Build self-contained single-file portable HTML (dist/pixlim-single.html)
node scripts/build-single.mjs

# 3. Build distributable integration packages into dist/packages/
node scripts/package-integrations.mjs

# 4. Run automated release verification suite
node scripts/verify-release.mjs
```

---

## 20-Module Feature Overview

| Module | Scope |
| --- | --- |
| **M1 — Advanced Formats** | Import/export raster, vector, PSD (8-bit), DDS, HEIC/HEIF, JPEG XL, MozJPEG chroma subsampling, multi-page PDF. |
| **M2 — Smart Compression** | Target-size binary search, SSIM/PSNR perceptual targets, ROI selective compression, ICC sRGB preservation, SVG/PNG optimization, LQIP / BlurHash / ThumbHash. |
| **M3 — Resizing & Framing** | Exact dimensions, %, megapixels, power-of-two, Bilinear/Bicubic/Lanczos3/Pixel-Art interpolation, cm/mm/in/DPI print sizing, borders, shadows, slices, grids, stitching. |
| **M4 — Crop & Geometry** | Interactive crop with composition guides, masks, free rotation, perspective correction, auto-document detection, 360° equirectangular-to-cubemap ZIP. |
| **M5 — Color & Tone** | RGB curves, live histogram levels, neutral-gray eyedropper, auto white balance, selective HSL, exposure/temperature, CLAHE, `.cube` 3D LUTs. |
| **M6 — Filters & Stylization** | Ordered effect stacks, saved local recipes, photographic/retro/blur filters, colorblindness simulation, mosaic/blur/frosted brushes, animation frame effects. |
| **M7 — Sharpening & Restoration** | Adaptive sharpening, noise reduction, click red-eye & spot healing, document restoration, HQX 2×–4× pixel-art upscaling. |
| **M8 — Transparency & Masks** | Chroma key, magic wand, white-background removal, erase/restore brushes, lasso/polygon, B&W mask import/export, 9:16 blur backgrounds, 512×512 WebP sticker packs. |
| **M9 — Watermarks & Signatures** | Text, PNG/SVG logos, local custom fonts, tiling, adaptive contrast, safe zones, QR codes, EXIF stamps, tutorial arrows/steps, LSB invisible PNG watermark, dual export (with/without watermark). |
| **M10 — Metadata & Privacy** | Side-by-side original vs. output metadata, GPS/serial privacy alerts, SHA-256 hashes, lossless JPEG tag editing, batch time-shift, EXIF 8-orientation preview, session memory wipe, Journalism Mode (neutral filenames, fixed ZIP timestamp, micro-noise, no history). |
| **M11 — Visual Analysis** | Worker RGB/luminance histograms, SSIM & PSNR, dominant color palettes (CSS/JSON), pixel inspector (800%), WCAG contrast & ruler, 4-format comparison, web health & load-time estimates. |
| **M12 — Comparator & Previews** | Vertical/horizontal curtain, side-by-side, synced zoom/pan, 200% loupe, draggable guides, interactive minimap, jump-to-max-diff, A/B file comparison, icon/avatar/Retina/store/social previews. |
| **M13 — Advanced Batch** | Up to 200 files, 24-card pagination, folder import preserving subfolders, 4-worker pool, pause/cancel/priority/reprocess, JSON workflows, SHA-256 dedup, perceptual grouping, ZIP/TAR/TAR.GZ with size budgets & splitting. |
| **M14 — Animations & Short Video** | GIF, APNG, Animated WebP conversion preserving frame delays/loops/transparency, PNG frame extraction ZIP, MP4/WebM (≤15s) to GIF/Animated WebP. |
| **M15 — Presets & Templates** | Platform presets (Instagram, Twitch, Favicons, e-commerce, 300 DPI print), custom JSON preset import/export. |
| **M16 — Local AI & Computer Vision** | U²-NetP bg removal, Real-ESRGAN 2×/4×, Depth Anything V2 (8/16-bit), MobileSAM click segmentation, Tinylens auto-orientation, TinyCLIP semantic search + IPTC keywords, NIMA aesthetic burst selection, local OCR (PT/EN), QR/barcode reader, plus optional-ONNX + pure-JS plate redaction, colorization, night denoise, face restore, inpainting, and OCR translation. |
| **M17 — UX Pro** | Command palette, Zen mode, Drop & Go, compact/grid view toggle, sample image loader, quality traffic light, contextual hints, clipboard copy/share, settings backup/restore & config diff. |
| **M18 — PWA & Performance** | Offline Service Worker precaching, storage & telemetry diagnostics, history compaction, Share Target, File Handlers, single-file portable HTML builder. |
| **M19 — Accessibility & i18n** | OLED/dark/light themes, `prefers-contrast` & `prefers-reduced-motion`, `:focus-visible`, 44×44px touch targets, ARIA live announcer, voice command parser, colorblind-safe palettes, glossary, multi-locale packs with RTL (`ar`) support. |
| **M20 — Developer & Ecosystem** | Responsive image packages (HTML/Astro/Next.js/CSS), sprite atlases, SVG→React/Vue, ASCII/Braille/C/JSON pixel exports, `.pixlimrc.json`, iframe API, `<pixlim-compressor>` Web Component, plugin lifecycle hooks, white-label config, sustainability CO₂ estimator, local codec benchmark, Tauri desktop, VS Code, WordPress/Ghost, Raycast/Alfred/Shortcuts. |

---

## Architecture & Project Structure

```text
Pixlim/
├── index.html                  # Main application UI
├── embed.html                  # Sandboxed iframe integration entry
├── manifest.json               # PWA manifest (share_target, file_handlers)
├── sw.js                       # Service Worker (offline precache pixlim-v54)
├── src/
│   ├── main.js                 # Application controller & UI wiring
│   ├── styles.css              # Design system, OLED, high-contrast, print & a11y styles
│   ├── ai/                     # Local AI modules & ONNX Runtime WASM bridge (onnx-m16.js)
│   ├── core/                   # Compression, codecs, metadata, batch, plugins, whitelabel, pwa-perf
│   ├── ui/                     # Comparator, batch grid, UX Pro, A11y tools, i18n packs
│   └── workers/                # Web Worker pool for non-blocking image processing
├── public/models/              # ONNX Runtime WASM + optional local AI model weights & licenses
├── integrations/
│   ├── web-component/          # <pixlim-compressor> custom element
│   ├── vscode/                 # VS Code extension (CommonJS, ^1.85.0)
│   ├── wordpress/              # WordPress PHP plugin & Ghost CMS adapter
│   ├── raycast/                # Raycast script command & Alfred workflow
│   └── shortcuts/              # Apple Shortcuts automation
├── desktop/                    # Tauri v2 desktop wrapper, OS context menus, updater
├── scripts/
│   ├── build.mjs               # Static dist/ builder
│   ├── build-single.mjs        # Self-contained single-file HTML bundler
│   ├── package-integrations.mjs# Generates .zip and .vsix integration packages
│   └── verify-release.mjs      # Release gate & integrity checker
└── tests/                      # 365 Node unit/integration tests + Python Playwright E2E suites
```

---

## Local AI & Optional ONNX Models

Pixlim ships with **ONNX Runtime WASM** (`public/models/ort.wasm.min.mjs`) and supports optional local model installation with **SHA-256 verification** and **Cache Storage** persistence so models work offline once installed.

For the six M16 enhancement modules (`plate-detect`, `colorize`, `night-denoise`, `face-restore`, `inpaint`, `ocr-translate`), [`src/ai/onnx-m16.js`](src/ai/onnx-m16.js) provides `runOptionalOnnxModel(...)`:

- When an ONNX model is installed (or an `onnxSession` is provided), it runs neural inference locally (`backend: 'onnx'`).
- When offline or uninstalled, it falls back deterministically to the built-in zero-dependency pure-JS implementation (`backend: 'js-fallback'`).

---

## Developer Tools & Embedding

### Project Config (`.pixlimrc.json`) & URL Presets

Export or import `.pixlimrc.json` from the Developer panel, or pass URL query parameters:

```text
?preset=ecommerce&format=webp
?maxWidth=1200&maxBytes=307200&format=webp
```

### Iframe PostMessage API

Embed `embed.html?parentOrigin=https%3A%2F%2Fcms.example` and send a local `File`:

```js
iframe.contentWindow.postMessage(
  { type: 'pixlim:convert', id: 'photo-1', file, config: { format: 'webp', maxWidth: 1200 } },
  pixlimOrigin
);
```

Responses emit `pixlim:result` (`{ id, blob, filename, width, height, format }`) or `pixlim:error` (`{ id, error }`). Always verify `event.origin` and `event.source` in your host listener.

### Web Component

```html
<script type="module" src="./integrations/web-component/pixlim-compressor.js"></script>
<pixlim-compressor target="300kb" format="image/webp" max-width="1920"></pixlim-compressor>
```

Listens for drag-and-drop or file selection and dispatches `pixlim:compressed` with `{ blob, filename, width, height, targetMet }`.

---

## Integrations & Packaging

Run `node scripts/package-integrations.mjs` to generate verified release archives in `dist/packages/`:

| Artifact | Target |
| --- | --- |
| `dist/packages/pixlim-optimizer-wp.zip` | WordPress plugin & Ghost CMS adapter |
| `dist/packages/pixlim-vscode.vsix` | VS Code extension (`^1.85.0`, CommonJS) |
| `dist/packages/pixlim-raycast-shortcuts.zip` | Raycast, Alfred & Apple Shortcuts |
| `dist/packages/pixlim-desktop-bundle.zip` | Tauri v2 desktop crate & OS context menus |

---

## Testing & Verification

### Unit & Integration Tests (Node.js)

```bash
npm test
```

Current status: **365 tests across 120 suites, 0 failures**.

### Offline Browser E2E Tests (Playwright + Chromium)

```bash
npm run build
python3 tests/browser_wired_modules.py
python3 tests/browser_batch.py
python3 tests/browser_metadata.py
```

---

## License

Released under the [MIT License](LICENSE).
