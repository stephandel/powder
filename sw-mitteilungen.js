// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – Service Worker (Bibliothek Web Apps, Stand 18.11.2026). Kopie aus Bibliothek module/mitteilungen.
// Allein benutzen (die App meldet „sw-mitteilungen.js“ an) oder in einen vorhandenen Service Worker einbinden:
//   self.MITTEILUNGEN = { appName: "Meine App", symbol: "icon-180.png", eingebunden: true };
//   importScripts("sw-mitteilungen.js");
// Je Adresse gibt es nur EINEN Service Worker (Falle 77) – also nie zwei anmelden.
// Absichtlich ohne fetch-Handler und ohne Zwischenspeicher: nie ein alter Stand.
// Herkunft: „Wer ist dran?“ sw.js, module/push sw-push.js (M71), Fenstersuche im eigenen Bereich (Falle 542).

const MT = Object.assign({ appName: "Mitteilung", symbol: "icon-180.png", eingebunden: false }, self.MITTEILUNGEN || {}); // ANPASSEN

if (!MT.eingebunden) {
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
}

// Eigener Bereich der App, z. B. https://…/<geheimer Pfad>/ – nie Fenster oder Adressen außerhalb davon anfassen
const MT_START = () => self.registration.scope;

// Ziel einer Mitteilung: nur innerhalb des eigenen Bereichs, sonst der Start der App.
// Lokal (http://localhost) kommt navigate mit der Live-Adresse → Pfad auf die eigene Adresse übertragen.
function mtZiel(navigate) {
  const start = MT_START();
  try {
    const u = new URL(navigate || start, start);
    const eigen = new URL(u.pathname + u.search + u.hash, start).href;
    return eigen.startsWith(start) ? eigen : start;
  } catch { return start; }
}

// Zahl am Symbol setzen (0 löscht) – nur wo es das gibt, Fehler still
function mtZahl(n) {
  const nav = self.navigator;
  if (!Number.isInteger(n) || n < 0 || !nav || !nav.setAppBadge) return Promise.resolve();
  return (n === 0 && nav.clearAppBadge ? nav.clearAppBadge() : nav.setAppBadge(n)).catch(() => {});
}

self.addEventListener("push", (e) => {
  // Safari ab 18.4 zeigt die deklarative Nutzlast (web_push 8030) selbst an und weckt diesen Handler gar nicht (Falle 634).
  // Kommt er doch mit fertiger Mitteilung (nur bei mutable), nichts doppelt zeigen.
  if (e.notification) return;
  let d = null;
  try { d = e.data ? e.data.json() : null; } catch { /* kein JSON */ }
  // Immer etwas zeigen: ein unsichtbarer Push kostet in Safari die Erlaubnis
  const n = (d && d.notification) || { title: MT.appName };
  const arbeit = [self.registration.showNotification(n.title || MT.appName, {
    body: n.body, tag: n.tag, lang: n.lang || "de",
    icon: new URL(MT.symbol, MT_START()).href,
    data: { ziel: mtZiel(n.navigate) },
  })];
  // Zeigt der Service Worker selbst an (Chrome, Android, ältere iPhones), wirkt app_badge nicht von allein → hier setzen
  if (d && Number.isInteger(d.app_badge)) arbeit.push(mtZahl(d.app_badge));
  e.waitUntil(Promise.all(arbeit));
});

// Antippen: offenes Fenster dieser App nach vorn holen und das Ziel melden, sonst die App öffnen – nur im eigenen Bereich
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ziel = (e.notification.data && e.notification.data.ziel) || MT_START();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenster) => {
    const offen = fenster.find((f) => f.url.startsWith(MT_START()));
    if (!offen) return self.clients.openWindow(ziel);
    // Nachricht statt navigate(): navigate() lädt in iOS bei gleicher Seite mit anderem # nicht neu (Falle 275); die Seite springt selbst
    offen.postMessage({ typ: "mitteilung-ziel", adresse: ziel });
    return offen.focus().catch(() => self.clients.openWindow(ziel));
  }));
});
