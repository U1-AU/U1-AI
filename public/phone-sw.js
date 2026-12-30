/* U1 AI Phone Companion — Same-Origin Offline Shell Service Worker */

const CACHE_PREFIX = 'u1-phone-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;

const SHELL_ASSETS = [
  '/phone.html',
  '/phone-manifest.webmanifest',
  '/u1-mark.svg',
  '/u1-monochrome.svg',
];

const OFFLINE_SHELL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <title>U1 AI — Offline</title>
    <style>
      body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#171717;color:#ededed;font:16px/1.5 system-ui,sans-serif;text-align:center}
      main{max-width:360px;display:grid;gap:12px;justify-items:center}
      h1{margin:0;font-size:22px}
      p{margin:0;color:#a9a9a9}
      button{min-height:44px;padding:0 18px;border:0;border-radius:12px;background:#fff;color:#111;font:600 15px/1 system-ui,sans-serif;cursor:pointer}
    </style>
  </head>
  <body>
    <main>
      <h1>Offline</h1>
      <p>U1 AI Companion is waiting for your computer on the same Wi-Fi network.</p>
      <button type="button" onclick="location.reload()">Try again</button>
    </main>
  </body>
</html>`;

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

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isBypassedApiRequest(url) {
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return true;
  if (url.pathname === '/phone' || url.pathname.startsWith('/phone/')) return true;
  return false;
}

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

  // Never cache /api/* or dynamic /phone/* API responses — always go straight to the network.
  if (isBypassedApiRequest(url)) {
    return;
  }

  // Network-first for HTML navigations with graceful offline shell fallback.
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
                new Response(OFFLINE_SHELL_HTML, {
                  status: 503,
                  headers: { 'Content-Type': 'text/html; charset=utf-8' },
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
