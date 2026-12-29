/* sw.js – Service Worker: Hülle der App offline bereithalten. Die Build-Nummer erhöht tools/bauen.js.
   Unter stephandel.github.io liegen mehrere Apps: es werden nur Zwischenspeicher mit „powder-“ gelöscht. */
const BUILD = 11;
const CACHE = 'powder-' + BUILD;
const KARTEN = 'powder-karten';   // Farbflächen: neueste aus dem Netz, sonst die zuletzt geladenen
const HUELLE = ['./', 'index.html', 'base.css', 'tokens.css', 'app.css', 'powder.css', 'lib/leaflet.css', 'symbole.js', 'ikonen.js', 'lib/leaflet.min.js',
  'gemeinsam.js', 'gebiete.js', 'schnee.js', 'version.js', 'karte-grund.js', 'karte-grund.jpg', 'flaeche.js', 'warnregionen.js', 'lawinen.js', 'app.js', 'meldung.js', 'mitteilungen.js', 'sw-mitteilungen.js', 'manifest.json', 'apple-touch-icon.png', 'app-symbol-512.png'];

self.MITTEILUNGEN = { appName: 'Powder', symbol: 'apple-touch-icon.png', eingebunden: true };
importScripts('sw-mitteilungen.js');

// Alle Dateien oder keine: so mischen sich nie zwei Fassungen
self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(HUELLE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('powder-') && k !== CACHE && k !== KARTEN).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // fremde Server: nur Netz
  if (new URL(req.url).pathname.includes('/karten/')) { ev.respondWith(karte(ev)); return; }
  ev.respondWith(caches.open(CACHE).then((c) => c.match(req.mode === 'navigate' ? 'index.html' : req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
});
async function karte(ev) {
  const c = await caches.open(KARTEN), hit = await c.match(ev.request); if (hit && ev.request.url.includes('?s=')) return hit;   // ?s= nennt den Stand: gleiche Adresse, gleiches Bild
  try {
    const r = await fetch(ev.request);
    if (r.ok) { const kopie = r.clone(); ev.waitUntil(c.delete(ev.request, { ignoreSearch: true }).then(() => c.put(ev.request, kopie)).catch(() => { })); }
    return r;
  } catch (e) { return hit || (await c.match(ev.request)) || Response.error(); }
}
