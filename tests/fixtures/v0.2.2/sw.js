// The build replaces this revision with a hash of the complete application.
const REVISION = "0.2.2-1dc506ef73ec8e7f";
const CACHE_PREFIX = `life:${new URL(self.registration.scope).pathname}:`;
const CACHE_NAME = `${CACHE_PREFIX}${REVISION}`;
const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=0.2.2-1dc506ef73ec8e7f",
  "./manifest.webmanifest?v=0.2.2-1dc506ef73ec8e7f",
  "./src/app.js?v=0.2.2-1dc506ef73ec8e7f",
  "./src/calendar.js?v=0.2.2-1dc506ef73ec8e7f",
  "./src/pwa.js?v=0.2.2-1dc506ef73ec8e7f",
  "./src/storage.js?v=0.2.2-1dc506ef73ec8e7f",
  "./src/timeline.js?v=0.2.2-1dc506ef73ec8e7f",
  "./icons/apple-touch-icon.png?v=0.2.2-1dc506ef73ec8e7f",
  "./icons/icon-192.png?v=0.2.2-1dc506ef73ec8e7f",
  "./icons/icon-512.png?v=0.2.2-1dc506ef73ec8e7f",
  "./icons/icon-maskable-512.png?v=0.2.2-1dc506ef73ec8e7f",
  "./icons/icon.svg?v=0.2.2-1dc506ef73ec8e7f"
];
const APP_URLS = new Set(APP_FILES.map((path) => new URL(path, self.registration.scope).href));
const CACHE_KEYS = new Map(APP_FILES.map((path) => {
  const full = new URL(path, self.registration.scope);
  const canonical = new URL(full);
  canonical.search = '';
  return [canonical.href, full.href];
}));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Bypass the HTTP cache, including GitHub Pages' max-age, for the complete new shell.
    await cache.addAll(APP_FILES.map((path) => new Request(new URL(path, self.registration.scope), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const previous = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(previous.map((name) => caches.delete(name)));
    await self.clients.claim();
    if (previous.length) {
      const scopeURL = new URL(self.registration.scope);
      const indexURL = new URL('./index.html', scopeURL);
      for (const client of windows) {
        const url = new URL(client.url);
        if (url.origin === scopeURL.origin && (url.pathname === scopeURL.pathname || url.pathname === indexURL.pathname)) {
          // Start navigation once per activation, also for 0.2.0/0.2.1 pages.
          // Do not await it inside activate: its fetch may wait for activation to finish.
          client.navigate(client.url).catch(() => {});
        }
      }
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const canonical = new URL(url.href);
  canonical.search = '';
  const isAppNavigation = event.request.mode === 'navigate' && (canonical.href === self.registration.scope || canonical.href === new URL('./index.html', self.registration.scope).href);
  const assetKey = APP_URLS.has(url.href) ? url.href : CACHE_KEYS.get(canonical.href);
  if (!assetKey && !isAppNavigation) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(isAppNavigation ? new URL('./index.html', self.registration.scope).href : assetKey);
    return cached || fetch(event.request);
  })());
});
