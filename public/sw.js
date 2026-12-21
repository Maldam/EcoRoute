const CACHE_NAME = 'ecoroute-app-v2';
const APP_PATH = '/EcoRoute/';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const indexResponse = await fetch(APP_PATH);
      if (!indexResponse.ok) throw new Error('EcoRoute app shell could not be cached.');
      const html = await indexResponse.clone().text();
      await cache.put(APP_PATH, indexResponse.clone());
      await cache.put(`${APP_PATH}index.html`, indexResponse);

      const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => new URL(match[1], self.location.origin).href)
        .filter((url) => new URL(url).origin === self.location.origin);
      await cache.addAll([...assets, `${self.location.origin}${APP_PATH}valhalla.js`,
        `${self.location.origin}${APP_PATH}valhalla.wasm`]);

      for (const asset of assets.filter((url) => url.endsWith('.js'))) {
        const script = await cache.match(asset);
        const source = script ? await script.text() : '';
        const worker = source.match(/\/EcoRoute\/assets\/offline-router\.worker-[\w-]+\.js/);
        if (worker) {
          await cache.add(new URL(worker[0], self.location.origin).href);
        }
      }
    })(),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith('ecoroute-app-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(`${APP_PATH}offline-data/`)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      }).catch(async () =>
        (await caches.match(request)) || (await caches.match(`${APP_PATH}index.html`)),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
