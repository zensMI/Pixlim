const CACHE_NAME = 'pixlim-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './public/icons/icon.svg',
  './src/styles.css',
  './src/main.js',
  './src/core/compressor.js',
  './src/core/converter.js',
  './src/core/decoder.js',
  './src/core/resizer.js',
  './src/core/worker-client.js',
  './src/core/zip.js',
  './src/workers/compress.worker.js',
  './src/ui/comparator.js',
  './src/ui/dropzone.js',
  './src/ui/toast.js',
  './src/utils/download.js',
  './src/utils/exif.js',
  './src/utils/format-bytes.js',
  './src/utils/history.js'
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
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
