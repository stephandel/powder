// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – Browser-Teil (Bibliothek Web Apps, Stand 18.11.2026). Kopie aus Bibliothek module/mitteilungen.
// Mitteilungen ein-/ausschalten, Abo still erneuern, Probe-Mitteilung – und die Zahl am App-Symbol.
// Herkunft: „Wer ist dran?“ push.js + app.js zaehlerSetzen, module/push (M71), M205.
// Alle Adressen relativ: läuft auch unter einem geheimen Pfad (https://…/<geheim>/).
//
//   import * as mt from "./mitteilungen.js";
//   mt.einrichten({ zahl: () => offeneAufgaben().length });   // beim Laden: Service Worker anmelden, Schlüssel holen, Zahl setzen
//   mt.zahlAktualisieren();                                    // nach jeder Änderung, die die „wartet auf dich“-Zahl ändert
//   mt.einschalten(gruppe)  – NUR im Tipp-Handler aufrufen       mt.erneuern(gruppe) – beim Start und nach einem Gruppenwechsel
//   mt.ausschalten()        mt.probe()        await mt.zustand() → siehe ZUSTAND_TEXT        await mt.serverBereit()
//
// Zustände: "nicht-installiert" (iPhone im Safari-Tab: Push gibt es nur in der App vom Home-Bildschirm), "nicht-unterstuetzt",
//           "blockiert" (Erlaubnis verweigert), "aus", "an".

let einstellungen = { api: "api/mitteilungen", sw: "sw-mitteilungen.js", merkSchluessel: "mitteilungen-abo", zahl: null, beiZiel: null };
let schluessel = null;      // öffentlicher Schlüssel, vorab geladen: Apple will subscribe direkt im Tipp, ohne Serverrunde davor
let registrierung = null;
let mitternacht = null;

export const ZUSTAND_TEXT = {
  "nicht-installiert": "Nur in der App vom Home-Bildschirm",
  "nicht-unterstuetzt": "Auf diesem Gerät nicht möglich",
  "blockiert": "Vom Gerät blockiert",
  "aus": "Aus",
  "an": "An",
};

export const installiert = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
export const unterstuetzt = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
function merkLesen() { try { return JSON.parse(localStorage.getItem(einstellungen.merkSchluessel)) || null; } catch { return null; } }
function merken(w) { try { w ? localStorage.setItem(einstellungen.merkSchluessel, JSON.stringify(w)) : localStorage.removeItem(einstellungen.merkSchluessel); } catch { /* privat */ } }

async function anfrage(methode, pfad, daten) {
  let r;
  try {
    r = await fetch(einstellungen.api + pfad, {
      method: methode, cache: "no-store",
      headers: daten ? { "Content-Type": "application/json" } : {},
      body: daten ? JSON.stringify(daten) : undefined,
    });
  } catch {
    throw new Error("Keine Verbindung zum Server. Bitte gleich nochmal versuchen.");
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.fehler || "Der Server antwortet nicht."), { status: r.status });
  return d;
}

// ---- Zahl am App-Symbol ----
// n > 0 setzt die rote Zahl, 0 löscht sie. Nur wo es das gibt (App vom Home-Bildschirm, Chrome); iOS lehnt ohne
// Mitteilungs-Erlaubnis ab → Fehler still. Nach Mitternacht oder Zurückkommen neu rechnen lassen: siehe einrichten({ zahl }).
export function zahlAmSymbol(n) {
  if (!("setAppBadge" in navigator)) return Promise.resolve(false);
  const zahl = Number.isInteger(n) && n > 0 ? n : 0;
  const p = zahl ? navigator.setAppBadge(zahl) : ("clearAppBadge" in navigator ? navigator.clearAppBadge() : navigator.setAppBadge(0));
  return Promise.resolve(p).then(() => true, () => false);
}

// Rechnet die Zahl mit der Funktion aus einrichten({ zahl }) neu und setzt sie
export async function zahlAktualisieren() {
  if (typeof einstellungen.zahl !== "function") return false;
  let n;
  try { n = await einstellungen.zahl(); } catch { return false; }
  if (n == null) return false;   // null = „noch nicht bekannt“ (Daten laden noch) – Zahl nicht anfassen
  return zahlAmSymbol(n);
}

// Kurz nach Mitternacht (00:01 Ortszeit des Geräts) neu rechnen – „heute offen“ wird dann zu „gestern“
function mitternachtStellen() {
  clearTimeout(mitternacht);
  const jetzt = new Date();
  const morgen = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + 1, 0, 1, 0);
  mitternacht = setTimeout(() => { zahlAktualisieren(); mitternachtStellen(); }, morgen - jetzt);
}

// ---- Einrichten (beim Laden jeder Seite) ----
// optionen: { api, sw, merkSchluessel, zahl: () => Zahl (Pflicht, wenn die App etwas „wartet auf dich“ hat), beiZiel(adresse) }
let eingerichtet = false;
export function einrichten(optionen = {}) {
  einstellungen = { ...einstellungen, ...optionen };
  if (typeof einstellungen.zahl === "function") {
    zahlAktualisieren();
    mitternachtStellen();
  }
  if (eingerichtet) return serverBereit();   // zweiter Aufruf: nur Einstellungen übernehmen, keine doppelten Empfänger
  eingerichtet = true;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { zahlAktualisieren(); mitternachtStellen(); } });
  if ("serviceWorker" in navigator) {
    // Tipp auf eine Mitteilung bei offener App: der Service Worker schickt das Ziel (navigate() lädt in iOS bei gleicher Seite nicht neu, Falle 275)
    navigator.serviceWorker.addEventListener("message", (ev) => {
      if (!ev.data || ev.data.typ !== "mitteilung-ziel") return;
      if (typeof einstellungen.beiZiel === "function") einstellungen.beiZiel(ev.data.adresse);
      else if (ev.data.adresse && ev.data.adresse !== location.href) location.href = ev.data.adresse;
      zahlAktualisieren();
    });
  }
  return serverBereit();
}

// Bietet der Server Mitteilungen an? → "ja" | "nein" (keine Route) | "nicht-eingerichtet" (Schlüssel fehlt, 503) | "fehler"
export async function serverBereit() {
  try {
    const d = await anfrage("GET", "/schluessel");
    schluessel = d.publicKey || null;
    if (schluessel) vorbereiten();   // Service Worker schon jetzt anmelden: beim Tipp auf „Einschalten“ muss er bereitstehen
    return schluessel ? "ja" : "nein";
  } catch (e) {
    if (e.status === 404) return "nein";
    if (e.status === 503) return "nicht-eingerichtet";
    return "fehler";
  }
}

// Service Worker anmelden (nur für Mitteilungen, ohne Zwischenspeicher); Fehler bleiben still
export function vorbereiten() {
  if (!unterstuetzt()) return Promise.resolve(null);
  if (!registrierung) registrierung = navigator.serviceWorker.register(einstellungen.sw, { updateViaCache: "none" }).catch(() => null);
  return registrierung;
}

async function abo() {
  const reg = await vorbereiten();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function zustand() {
  if (!unterstuetzt()) return installiert() ? "nicht-unterstuetzt" : "nicht-installiert";
  if (Notification.permission === "denied") return "blockiert";
  if (Notification.permission !== "granted") return "aus";
  try { return (await abo()) ? "an" : "aus"; } catch { return "aus"; }
}

async function melden(sub, gruppe) {
  await anfrage("POST", "/abo", { subscription: sub.toJSON(), gruppe });
  merken({ endpoint: sub.endpoint, gruppe, am: Date.now() });
}

// Nur aus einem Tipp aufrufen: erst Erlaubnis, dann Abo, dann dem Server melden → neuer Zustand
export async function einschalten(gruppe) {
  if (!unterstuetzt()) return zustand();
  const erlaubnis = await Notification.requestPermission();
  if (erlaubnis !== "granted") return erlaubnis === "denied" ? "blockiert" : "aus";
  vorbereiten();   // falls noch nicht angemeldet – sonst wartet ready für immer
  const reg = await navigator.serviceWorker.ready;
  if (!schluessel) schluessel = (await anfrage("GET", "/schluessel")).publicKey;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(schluessel) });
  await melden(sub, gruppe);
  zahlAktualisieren();   // iOS erlaubt die Zahl erst mit Erlaubnis – jetzt gleich setzen
  return "an";
}

export async function ausschalten() {
  const sub = await abo();
  if (sub) {
    try { await anfrage("DELETE", "/abo", { endpoint: sub.endpoint, auth: sub.toJSON().keys.auth }); } catch { /* Server vergisst es spätestens beim nächsten 410 */ }
    await sub.unsubscribe();
  }
  merken(null);
  return zustand();
}

// Beim Start und nach einem Gruppenwechsel: besteht ein Abo, dem Server melden – bei Änderung sofort, sonst einmal am Tag
// (fängt auch ein vom Browser getauschtes Abo auf; pushsubscriptionchange gibt es nicht überall)
export async function erneuern(gruppe) {
  try {
    if (!unterstuetzt() || Notification.permission !== "granted") return false;
    const sub = await abo();
    if (!sub) return false;
    const alt = merkLesen();
    if (alt && alt.endpoint === sub.endpoint && alt.gruppe === gruppe && Date.now() - alt.am < 24 * 3600 * 1000) return false;
    await melden(sub, gruppe);
    return true;
  } catch { return false; /* nächster Versuch beim nächsten Öffnen */ }
}

// Probe-Mitteilung an dieses Gerät; wirft mit verständlichem Text
export async function probe() {
  const sub = await abo();
  if (!sub) throw new Error("Mitteilungen sind auf diesem Gerät aus.");
  return anfrage("POST", "/probe", { endpoint: sub.endpoint, auth: sub.toJSON().keys.auth });
}
