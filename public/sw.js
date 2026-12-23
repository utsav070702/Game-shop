// Lets the site be installed like an app. Always prefers the server; the copy is only for when it can't be reached.
// Prices are never stored here, so an old price can't pass for a live one.
const CACHE = 'shell-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy))); }
    return res;
  }).catch(async () => (await caches.match(url.pathname)) ?? Response.error()));
});
