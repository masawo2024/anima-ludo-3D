// あにまるどう(Animaludo) — Offline-Ready Service Worker
const CACHE_NAME = 'animaludo-cache-v44';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png?v=6',
  './icons/icon-512.png?v=6',
  './icons/icon-maskable-512.png?v=6',
  './icons/apple-touch-icon.png?v=6',
  './models/cat.glb?v=7',
  './models/dog.glb',
  './models/rabbit.glb',
  './models/frog.glb',
  './models/ghost.glb',
  './models/bear.glb',
  './models/shimaenaga.glb',
  './models/panda.glb?v=4',
  './models/sheep.glb?v=3',
  './models/monkey.glb',
  './models/mouse.glb',
  './models/eel.glb',
  './models/squid.glb',
  './models/calico.glb',
  './models/chihuahua.glb',
  './models/seal.glb',
  './models/die.glb',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // HTML navigations: Network-First so new deployments load immediately when online,
  // while seamlessly falling back to cached index.html when offline!
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Static assets (hashed JS/CSS, GLB 3D models, icons): Cache-First with network fill
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
