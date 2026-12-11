// The build replaces this revision with a hash of the complete application.
const REVISION = '0.2.1-dev';
const CACHE_PREFIX = `life:${new URL(self.registration.scope).pathname}:`;
const CACHE_NAME = `${CACHE_PREFIX}${REVISION}`;
const APP_FILES = [
  './', './index.html', './styles.css', './src/app.js', './src/calendar.js', './src/storage.js', './src/timeline.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];
const APP_URLS = new Set(APP_FILES.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)));
  // Wait for existing windows to close before activating an updated app shell.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const canonical = new URL(url.href);
  canonical.search = '';
  const isAppNavigation = event.request.mode === 'navigate' && (canonical.href === self.registration.scope || canonical.href === new URL('./index.html', self.registration.scope).href);
  if (!APP_URLS.has(url.href) && !isAppNavigation) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(isAppNavigation ? new URL('./index.html', self.registration.scope).href : event.request);
    return cached || fetch(event.request);
  })());
});
