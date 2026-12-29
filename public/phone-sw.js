/* U1 AI Phone Companion — Minimal Same-Origin Offline Shell Service Worker */

const CACHE_PREFIX = 'u1-phone-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;

const SHELL_ASSETS = [
  '/phone.html',
  '/phone-manifest.webmanifest',
  '/u1-mark.svg',
  '/u1-monochrome.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isHtmlRequest(request, url) {
  if (request.mode === 'navigate') return true;
  if (url.pathname === '/phone.html' || url.pathname === '/') return true;
  const accept = request.headers.get('accept') || '';
  return accept.includes('text/html');
}

function isStaticShellAsset(url) {
  if (SHELL_ASSETS.includes(url.pathname)) return true;
  if (url.pathname.startsWith('/assets/')) return true;
  return /\.(?:css|js|mjs|svg|png|ico|woff2?|webmanifest)$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle safe idempotent GET requests.
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Enforce strict same-origin handling.
  if (url.origin !== self.location.origin) return;

  // Never cache /api/* responses — always go straight to the network.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return;
  }

  // Network-first for HTML navigations with offline fallback to cached /phone.html.
  if (isHtmlRequest(request, url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match('/phone.html'))
            .then(
              (fallback) =>
                fallback ||
                new Response('Offline — U1 AI Companion is waiting for LAN reconnection.', {
                  status: 503,
                  headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                }),
            ),
        ),
    );
    return;
  }

  // Cache-first fallback for static shell and built assets.
  if (isStaticShellAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      }),
    );
  }
});
