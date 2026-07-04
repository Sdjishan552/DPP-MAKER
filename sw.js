// Math Print Studio — Service Worker
// Versioned cache: bump CACHE_NAME whenever shipped files change so old
// clients pick up the new build instead of serving stale assets forever.
const CACHE_NAME = 'math-print-studio-v7';

const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Stale-while-revalidate: serve instantly from cache when available, and
// quietly refresh the cache in the background from the network. This keeps
// the app usable offline while still picking up updates (fonts, CDN libs,
// core files) whenever a connection is present.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(event.request);

      const networkFetch = fetch(event.request)
        .then((response) => {
          // Only cache valid responses (opaque cross-origin responses are
          // still cacheable and useful offline, so we don't filter those out).
          if (response && (response.ok || response.type === 'opaque')) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});