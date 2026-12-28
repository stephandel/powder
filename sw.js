/* sw.js – Service Worker: Hülle der App offline bereithalten. Die Build-Nummer erhöht tools/bauen.js.
   Unter stephandel.github.io liegen mehrere Apps: es werden nur Zwischenspeicher mit „powder-“ gelöscht. */
const BUILD = 4;
const CACHE = 'powder-' + BUILD;
const HUELLE = ['./', 'index.html', 'base.css', 'tokens.css', 'app.css', 'powder.css', 'lib/leaflet.css', 'symbole.js', 'ikonen.js', 'lib/leaflet.min.js',
  'gemeinsam.js', 'gebiete.js', 'schnee.js', 'version.js', 'app.js', 'manifest.json', 'apple-touch-icon.png', 'app-symbol-512.png'];

// Alle Dateien oder keine: so mischen sich nie zwei Fassungen
self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(HUELLE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('powder-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // fremde Server: nur Netz
  ev.respondWith(caches.open(CACHE).then((c) => c.match(req.mode === 'navigate' ? 'index.html' : req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
});
