const CACHE = 'tejam-shell-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/responsive.css',
  './js/app.js',
  './js/config.js',
  './js/supabase.js',
  './js/utils.js',
  './js/i18n.js',
  './js/auth.js',
  './js/products.js',
  './js/orders.js',
  './js/seller.js',
  './js/admin.js',
  './js/motion.js',
  './locales/uz.json',
  './locales/ru.json',
  './assets/icons/icon.svg',
  './assets/icons/icon-maskable.svg',
  './assets/icons/logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache API, storage or auth traffic: data must always be live.
  if (url.hostname.endsWith('.supabase.co')) return;

  // Shell files: network first so updates arrive, cache as fallback for offline use.
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
  }
});
