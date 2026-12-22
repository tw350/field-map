/* Service worker: keeps the app and the saved map working with no signal. */
const SHELL = 'fm-shell-v57';
const MAPDATA = 'fm-mapdata-v1';
const FILES = ['./', 'index.html', 'servant.html', 'app.css', 'common.js', 'config.js', 'app.js', 'servant.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/jspdf.umd.min.js', 'manifest.webmanifest', 'servant.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-servant-192.png', 'icon-servant-512.png'];

self.addEventListener('install', e => {
  // cache: 'reload' gets the new files from the site, not an older copy the phone kept.
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('fm-shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Map tiles, fonts and icons: use the saved copy first, otherwise fetch and save it.
  if (url.hostname.endsWith('openfreemap.org')) {
    e.respondWith(caches.open(MAPDATA).then(async c => {
      const hit = await c.match(req.url);
      if (hit) return hit;
      try { const r = await fetch(req); if (r.ok) c.put(req.url, r.clone()); return r; }
      catch (err) { return new Response('', { status: 504 }); }
    }));
    return;
  }

  // App files: answer at once from the saved copy (fast with weak signal), and refresh it in the background.
  if (url.origin === self.location.origin) {
    e.respondWith(caches.open(SHELL).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      const r = await net;
      return r || (await c.match('index.html')) || new Response('Offline', { status: 503 });
    }));
  }
});
