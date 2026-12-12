self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data?.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith('http')) return;

  try {
    const reqUrl = new URL(event.request.url);
    const isNavigation =
      event.request.mode === 'navigate' ||
      event.request.destination === 'document' ||
      reqUrl.pathname === '/' ||
      reqUrl.pathname === '/index.html' ||
      reqUrl.pathname === '/sw.js' ||
      reqUrl.pathname === '/version.json';

    if (isNavigation) {
      event.respondWith(fetch(event.request, { cache: 'no-store' }));
      return;
    }

    if (reqUrl.pathname.startsWith('/assets/') || /\.(?:mjs|js|css|wasm)$/i.test(reqUrl.pathname)) {
      return;
    }
  } catch (_) {}

  event.respondWith(fetch(event.request));
});