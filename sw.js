const CACHE_NAME = 'pixlim-v54';
const ASSETS = [
  './',
  './index.html',
  './embed.html',
  './integrations/web-component/pixlim-compressor.js',
  './manifest.json',
  './public/icons/icon.svg',
  './src/styles.css',
  './src/main.js',
  './src/embed.js',
  './src/core/project-settings.js',
  './src/core/compressor.js',
  './src/core/animation-input.js',
  './src/core/animation-job.js',
  './src/batch/archive-entries.js',
  './src/batch/folder-structure.js',
  './src/batch/rename-engine.js',
  './src/batch/workflow-runner.js',
  './src/batch/workflow-settings.js',
  './src/ui/batch-workflow.js',
  './src/batch/zip-splitter.js',
  './src/batch/fs-opfs.js',
  './src/batch/similarity.js',
  './src/ui/batch-grid.js',
  './src/core/preset-image.js',
  './src/presets/index.js',
  './src/presets/platforms.js',
  './src/presets/custom-presets.js',
  './src/devtools/markup-generators.js',
  './src/devtools/export-jobs.js',
  './src/devtools/inline-images.js',
  './src/devtools/perf-budget.js',
  './src/devtools/pixel-converters.js',
  './src/devtools/spritesheet.js',
  './src/devtools/svg-base64-config.js',
  './src/core/converter.js',
  './src/core/decoder.js',
  './src/core/resizer.js',
  './src/core/worker-client.js',
  './src/core/zip.js',
  './src/workers/compress.worker.js',
  './src/ui/comparator.js',
  './src/ui/comparison-tools.js',
  './src/ui/context-preview.js',
  './src/ui/dropzone.js',
  './src/ui/image-analysis.js',
  './src/ui/metadata-report.js',
  './src/ui/toast.js',
  './src/ui/platform-presets.js',
  './src/ui/developer-tools.js',
  './src/ui/svg-export.js',
  './src/ui/remote-image.js',
  './src/ui/video-input.js',
  './src/utils/download.js',
  './src/utils/session-urls.js',
  './src/ui/orientation-preview.js',
  './src/utils/exif.js',
  './src/utils/format-bytes.js',
  './src/core/process-image.js',
  './src/pipeline/color.js',
  './src/pipeline/filters.js',
  './src/pipeline/restoration.js',
  './src/ui/restoration.js',
  './src/pipeline/styles.js',
  './src/ui/effects.js',
  './src/ui/color-editor.js',
  './src/ui/framing.js',
  './src/ui/layout.js',
  './src/ui/adaptive.js',
  './src/core/adaptive.js',
  './src/core/source-preservation.js',
  './src/core/session-cache.js',
  './src/analysis/placeholders.js',
  './src/pipeline/layout.js',
  './src/pipeline/framing.js',
  './public/codecs/hqx/squooshhqx.js',
  './public/codecs/hqx/squooshhqx_bg.wasm',
  './src/pipeline/geometry.js',
  './src/pipeline/image-data.js',
  './src/pipeline/pipeline.js',
  './src/pipeline/transparency.js',
  './src/pipeline/watermark.js',
  './src/pipeline/stamps.js',
  './src/pipeline/cutout.js',
  './src/ui/cutout-editor.js',
  './src/ui/stamp-editor.js',
  './src/ui/annotations.js',
  './src/ai/vision.js',
  './src/ai/install.js',
  './src/ai/onnx.js',
  './src/ai/semantic.js',
  './src/ai/photo-quality.js',
  './src/ui/semantic.js',
  './src/ai/foreground.js',
  './src/ai/segment.js',
  './src/ai/depth.js',
  './src/ai/orientation.js',
  './src/ui/models.js',
  './src/ai/super-resolution.js',
  './src/ai/framing.js',
  './public/codecs/jsfeat/face.js',
  './src/ai/runtime.js',
  './src/analysis/color.js',
  './src/analysis/metadata.js',
  './src/analysis/tag-editor.js',
  './src/analysis/metrics.js',
  './src/analysis/visual-audit.js',
  './src/ui/visual-audit.js',
  './src/ui/ocr.js',
  './src/ui/pixel-inspector.js',
  './src/codecs/animation.js',
  './src/codecs/base64.js',
  './src/codecs/bmp.js',
  './src/codecs/formats.js',
  './src/codecs/heif.js',
  './src/codecs/ico.js',
  './src/codecs/index.js',
  './src/codecs/pdf.js',
  './src/codecs/png8.js',
  './src/codecs/pnm.js',
  './src/codecs/qoi.js',
  './src/codecs/raster-limits.js',
  './src/codecs/registry.js',
  './src/codecs/svg.js',
  './src/codecs/tar.js',
  './src/codecs/tga.js',
  './src/codecs/tiff.js',
  './src/codecs/tiff-lzw.js',
  './src/codecs/raster-wasm.js',
  './src/codecs/psd.js',
  './src/ui/svg-import.js',
  './src/ui/codec-settings.js',
  './public/codecs/zxing/reader.js',
  './public/codecs/zxing/zxing_reader.wasm',
  './public/codecs/psd/read.js',
  './public/codecs/raster/pixlim_raster.wasm',
  './src/codecs/wasm-codecs.js',
  './src/utils/history.js',
  './src/ai/onnx-m16.js',
  './src/ai/plate-detect.js',
  './src/ai/colorize.js',
  './src/ai/night-denoise.js',
  './src/ai/face-restore.js',
  './src/ai/inpaint.js',
  './src/ai/ocr-translate.js',
  './src/core/plugin-hooks.js',
  './src/core/whitelabel.js',
  './src/core/ecosystem-tools.js',
  './src/core/pwa-perf.js',
  './src/ui/ux-pro.js',
  './src/ui/a11y-tools.js',
  './src/ui/i18n-packs.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => /^pixlim-v[0-9]+$/.test(key) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const vendorPath = new URL('./public/codecs/', self.registration.scope).pathname;
  const path = new URL(event.request.url).pathname;
  if (path.startsWith(new URL('./public/models/', self.registration.scope).pathname)) {
    event.respondWith(caches.open('pixlim-onnx-v1').then(async cache =>
      await cache.match(event.request) || fetch(event.request)));
    return;
  }
  if (path.startsWith(new URL('./public/ocr/', self.registration.scope).pathname)) {
    event.respondWith(caches.open('pixlim-ocr-v1').then(async cache =>
      await cache.match(event.request) || fetch(event.request)));
    return;
  }
  const cacheOnDemand = path.startsWith(vendorPath) && !['hqx/','raster/','psd/','zxing/','jsfeat/'].some(dir => path.startsWith(vendorPath + dir));
  event.respondWith((async () => {
    const cache = await caches.open(cacheOnDemand ? 'pixlim-codec-assets-v1' : CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
    if (cached) return cached;
    const response = await fetch(event.request);
    if (cacheOnDemand && response.ok) await cache.put(event.request, response.clone());
    return response;
  })());
});
