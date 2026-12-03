/* JSK Gaming service worker.
 * Caches ONLY the app's own static files (hashed /assets/*, fonts, images, icons, manifest) and the offline page.
 * It NEVER handles or caches: server functions (/_serverFn), the API (/api), other websites (Supabase, payment gateway),
 * non-GET requests, or any request that carries sign-in headers. Pages (HTML) always come from the network; only when the
 * network is down does a page navigation show /offline.html. Wallet and account data are therefore never stored. */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const STATIC_CACHE = 'jsk-static-' + VERSION;
const PRECACHE = ['/offline.html', '/manifest.webmanifest', '/icons/icon-192.png'];

/** Is this a request the worker may answer from / store in the cache? */
function isCacheableStatic(url, request) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (request.headers.has('authorization') || request.headers.has('x-csrf-token')) return false;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/api' || p.includes('_serverFn') || p.startsWith('/_server')) return false;
  if (url.search.includes('_serverFn')) return false;
  return p.startsWith('/assets/') || p.startsWith('/icons/') || p === '/manifest.webmanifest' || p === '/offline.html' || p === '/favicon.png' || /\.(?:woff2?|webp|png|jpe?g|svg|ico)$/i.test(p);
}
self.JSK_SW_RULES = { isCacheableStatic };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('jsk-static-') && k !== STATIC_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// The page asks for the update to take over only after the player taps "Update available".
self.addEventListener('message', (event) => { if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    if (url.origin !== self.location.origin) return;
    // pages: always the network; the offline page only when there is no connection
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (!isCacheableStatic(url, request)) return; // not ours: the browser handles it normally, nothing is stored
  event.respondWith(
    caches.open(STATIC_CACHE).then(async (cache) => {
      const hit = await cache.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok && res.type === 'basic') cache.put(request, res.clone());
      return res;
    }),
  );
});
