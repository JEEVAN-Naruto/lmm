const RAW_CACHE_NAME = '__SW_CACHE_NAME__';
const CACHE_NAME = RAW_CACHE_NAME.includes('SW_CACHE_NAME') ? 'lm-scanner-offline-v3-dev' : RAW_CACHE_NAME;

const PRECACHE_URLS = /* __SW_PRECACHE_URLS__ */ [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/logo.png',
  '/ocr/worker.min.js',
  '/ocr/eng.traineddata.gz',
  '/ocr/tesseract-core-relaxedsimd-lstm.wasm.js',
  '/ocr/tesseract-core-relaxedsimd-lstm.wasm',
  '/ocr/tesseract-core-simd-lstm.wasm.js',
  '/ocr/tesseract-core-simd-lstm.wasm',
  '/ocr/tesseract-core-lstm.wasm.js',
  '/ocr/tesseract-core-lstm.wasm',
]; /* __END_SW_PRECACHE_URLS__ */

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/ocr/') ||
    /\.(js|mjs|css|wasm|gz|map|json|png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(pathname)
  );
}

function isHtmlPoisonedAsset(pathname, response) {
  if (!response) return false;
  if (!/\.(js|mjs|css|wasm|gz|json)$/i.test(pathname)) return false;
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/html');
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        PRECACHE_URLS.map((url) =>
          fetch(url, { cache: 'reload' })
            .then((res) => {
              if (res.ok && !isHtmlPoisonedAsset(url, res)) {
                return cache.put(url, res);
              }
            })
            .catch(() => {})
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Only handle same-origin requests
  if (url.origin !== self.location.origin) return;

  // Never cache live API endpoints
  if (url.pathname.startsWith('/api/')) return;

  // If browser address bar navigated directly to a stale /assets/* URL, redirect cleanly to '/'
  if (req.mode === 'navigate' && url.pathname.startsWith('/assets/')) {
    event.respondWith(Response.redirect('/', 302));
    return;
  }

  const staticAsset = isStaticAssetPath(url.pathname);

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !isHtmlPoisonedAsset(url.pathname, res)) {
          const clone = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, clone))
            .catch(() => {});
          return res;
        }
        // If server returned 404 or poisoned HTML for a static asset, try cache before returning 404
        if (staticAsset) {
          return caches.match(req).then((cached) => {
            if (cached && !isHtmlPoisonedAsset(url.pathname, cached)) return cached;
            return new Response('Static asset not found', {
              status: 404,
              headers: { 'Content-Type': 'text/plain' },
            });
          });
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached && !isHtmlPoisonedAsset(url.pathname, cached)) {
          return cached;
        }
        if (staticAsset) {
          return new Response('Offline asset not available in cache', {
            status: 404,
            headers: { 'Content-Type': 'text/plain' },
          });
        }
        return (await caches.match('/index.html')) || (await caches.match('/')) || new Response('Offline', { status: 503 });
      })
  );
});
