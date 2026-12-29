// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – Kern für den Server (Bibliothek Web Apps, Stand 18.11.2026).
// Web Push ohne Zusatzpaket: Verschlüsselung nach RFC 8291 (aes128gcm) und VAPID-Unterschrift nach RFC 8292, nur mit WebCrypto.
// Läuft im Cloudflare Worker, in Pages Functions und in Node (Tests). Herkunft: „Wer ist dran?“ (Mietshaus Manager/app/online/webpush.js, M213)
// und module/push (M71, Fehlercodes, Nutzlast). Neu: Die Zahl am App-Symbol (app_badge) ist Pflicht – ohne Zahl wird nichts gebaut (Falle 674).
//
// Was hier drin ist:
//   nachrichtBauen   Nutzlast { web_push: 8030, notification: {…}, app_badge } – wirft ohne app_badge
//   versenden        an eine Liste von Abos, je Gerät eigene Zahl, räumt tote Geräte im Speicher weg
//   mitteilen        an alle Geräte einer Gruppe (oder alle) aus dem Speicher
//   aboPruefen, statusAuswerten, sendePush, verschluesseln, vapidKopf – Bausteine darunter

const enc = new TextEncoder();

export const GRENZEN = {
  titel: 60,           // Zeichen; längere Titel werden mit … gekürzt
  text: 200,           // Zeichen
  ttl: 6 * 3600,       // Sekunden, die der Push-Dienst eine Nachricht für ein ausgeschaltetes Handy aufhebt (ohne Angabe oft nur 60 s)
  fehlerGrenze: 5,     // Fehlversuche in Folge (429/5xx/Netz), danach wird das Abo gelöscht
  block: 20,           // so viele Geräte gleichzeitig beliefern, Blöcke nacheinander
  vapidMs: 3600 * 1000 // VAPID-Kopfzeile je Push-Dienst höchstens stündlich neu unterschreiben (Apple, M71)
};

// ---- Hilfen ----
export function b64uZuBytes(s) {
  const t = String(s);
  const b = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((t.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
export function bytesZuB64u(bytes) {
  let s = "";
  for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const verbinden = (...teile) => {
  const aus = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
  let i = 0;
  for (const t of teile) { aus.set(t, i); i += t.length; }
  return aus;
};
// Text auf höchstens max Zeichen kürzen (Umlaute und Emoji zählen als ein Zeichen)
export const kuerzen = (t, max) => {
  const z = [...String(t ?? "").trim()];
  return z.length > max ? z.slice(0, max - 1).join("").trimEnd() + "…" : z.join("");
};

async function hkdf(salt, ikm, info, laenge) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, laenge * 8));
}

// ---- Verschlüsselung (RFC 8291, ein Datensatz) ----
// abo: { p256dh, auth } (base64url aus PushSubscription.toJSON().keys); klartext: Uint8Array (höchstens ~3990 Byte)
export async function verschluesseln(abo, klartext, { salt = crypto.getRandomValues(new Uint8Array(16)), schluesselpaar } = {}) {
  const uaOeffentlich = b64uZuBytes(abo.p256dh);
  const authGeheimnis = b64uZuBytes(abo.auth);
  if (uaOeffentlich.length !== 65 || authGeheimnis.length !== 16) throw new Error("Abo-Schlüssel haben die falsche Länge");
  const paar = schluesselpaar || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asOeffentlich = new Uint8Array(await crypto.subtle.exportKey("raw", paar.publicKey));
  const uaSchluessel = await crypto.subtle.importKey("raw", uaOeffentlich, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaSchluessel }, paar.privateKey, 256));
  const ikm = await hkdf(authGeheimnis, ecdh, verbinden(enc.encode("WebPush: info\0"), uaOeffentlich, asOeffentlich), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const rs = 4096;
  if (klartext.length + 17 > rs) throw new Error("Nutzlast zu groß");
  const schluessel = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const geheim = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, schluessel, verbinden(klartext, new Uint8Array([2]))));
  const kopf = new Uint8Array(21);
  kopf.set(salt, 0);
  new DataView(kopf.buffer).setUint32(16, rs);
  kopf[20] = asOeffentlich.length;
  return verbinden(kopf, asOeffentlich, geheim);
}

// ---- VAPID (RFC 8292): JWT mit ES256, Empfänger = Herkunft des Push-Dienstes, 12 Stunden gültig ----
export async function vapidKopf({ endpoint, subject, publicKey, privateKey, jetztMs = Date.now() }) {
  const pub = b64uZuBytes(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY ist kein P-256-Schlüssel");
  if (!/^(https:|mailto:)/.test(subject || "")) throw new Error("VAPID_SUBJECT muss mit https: oder mailto: beginnen");
  const jwk = { kty: "EC", crv: "P-256", d: privateKey, x: bytesZuB64u(pub.slice(1, 33)), y: bytesZuB64u(pub.slice(33, 65)), ext: true };
  const k = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const teil = (o) => bytesZuB64u(enc.encode(JSON.stringify(o)));
  const roh = `${teil({ typ: "JWT", alg: "ES256" })}.${teil({ aud: new URL(endpoint).origin, exp: Math.floor(jetztMs / 1000) + 12 * 3600, sub: subject })}`;
  const unterschrift = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(roh));
  return `vapid t=${roh}.${bytesZuB64u(unterschrift)}, k=${publicKey}`;
}

// Kopfzeile je Push-Dienst eine Stunde merken (nur je laufender Instanz)
const vapidMerker = new Map();
async function vapidKopfGemerkt(endpoint, vapid) {
  const schluessel = `${new URL(endpoint).origin}|${vapid.publicKey}|${vapid.subject}`;
  const alt = vapidMerker.get(schluessel);
  if (alt && alt.bis > Date.now()) return alt.kopf;
  const kopf = await vapidKopf({ endpoint, ...vapid });
  vapidMerker.set(schluessel, { kopf, bis: Date.now() + GRENZEN.vapidMs });
  return kopf;
}

// ---- Ein Abo beliefern → HTTP-Status des Push-Dienstes ----
// 201 = angenommen, 404/410 = Abo gibt es nicht mehr, 0 = Netzfehler (wirft nicht).
// Keine Topic-Kopfzeile: Apple lehnt sie teils mit 400 BadWebPushTopic ab (Falle 98).
export async function sendePush({ abo, nachricht, vapid, ttl = GRENZEN.ttl, urgency = "normal", holen = fetch }) {
  // Schlüssel-Fehler werfen hier (vor dem Netz) – sie sind kein Netzfehler und dürfen das Abo nicht „krank“ zählen
  const rumpf = await verschluesseln(abo, enc.encode(JSON.stringify(nachricht)));
  const authorization = await vapidKopfGemerkt(abo.endpoint, vapid);
  let antwort;
  try {
    antwort = await holen(abo.endpoint, {
      method: "POST",
      headers: {
        authorization,
        ttl: String(ttl), urgency,
        "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
      },
      body: rumpf,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (f) {
    console.log("Mitteilung nicht gesendet (Netz):", f && f.message);
    return 0;
  }
  if (antwort.status >= 400) {
    // Begründung des Push-Dienstes protokollieren, nie die ganze Adresse des Abos (enthält eine Geräte-Kennung)
    const grund = (await antwort.text().catch(() => "")).slice(0, 200);
    console.log("Push-Antwort", antwort.status, new URL(abo.endpoint).hostname, grund);
  }
  return antwort.status;
}

// ---- Abo aus dem Browser prüfen ----
// Nur an diese Push-Dienste wird gesendet (Host gleich oder Unteradresse, nur https). Im Testbetrieb zusätzlich http://127.0.0.1.
export const DIENSTE = ["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.samsungosp.com"];
export function aboPruefen(s, testbetrieb = false) {
  if (!s || typeof s !== "object" || !s.keys || typeof s.keys !== "object") return null;
  const { endpoint } = s;
  const { p256dh, auth } = s.keys;
  if (typeof endpoint !== "string" || endpoint.length > 1000) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  const bekannt = url.protocol === "https:" && DIENSTE.some((d) => url.hostname === d || url.hostname.endsWith("." + d));
  const test = testbetrieb && url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (!bekannt && !test) return null;
  const b64u = /^[A-Za-z0-9_-]+$/;
  if (typeof p256dh !== "string" || !b64u.test(p256dh) || p256dh.length < 86 || p256dh.length > 88) return null;
  if (typeof auth !== "string" || !b64u.test(auth) || auth.length < 21 || auth.length > 24) return null;
  return { endpoint, p256dh, auth };
}

// ---- Antwort des Push-Dienstes → was mit dem Abo passiert ----
// "ok" (2xx) | "loeschen" (404/410 oder Fehlergrenze erreicht) | "fehler" (429/5xx/Netz, Zähler + 1) | "abgelehnt" (400/403/413: Schlüssel-
// oder Programmfehler; Abo bleibt, sonst würde ein falscher Schlüssel auf dem Server alle Geräte löschen)
export function statusAuswerten(status, bisherigeFehler = 0, grenze = GRENZEN.fehlerGrenze) {
  if (status >= 200 && status < 300) return "ok";
  if (status === 404 || status === 410) return "loeschen";
  if (status === 429 || status >= 500 || status === 0) return bisherigeFehler + 1 >= grenze ? "loeschen" : "fehler";
  return "abgelehnt";
}

// ---- Nutzlast ----
// Deklarativ (web_push 8030): Safari ab 18.4 zeigt sie selbst an, ohne den Service Worker zu wecken; Chrome, Firefox und ältere iPhones
// zeigen dieselbe Nutzlast über sw-mitteilungen.js. app_badge steht OBEN, nicht in notification (WebKit 293457).
// app_badge ist Pflicht: Ohne Zahl kommt bei geschlossener App am iPhone keine rote Zahl ans Symbol (Falle 634, 674).
//   inhalt: { titel, text, ziel, tag }   ziel = Pfad relativ zur Startadresse der App ("", "?aufgabe=3") oder absolute Adresse
//   start:  absolute Startadresse der App (https://…/<geheimer Pfad>/) – Safari braucht navigate absolut
export function nachrichtBauen({ titel, text, ziel = "", tag, app_badge } = {}, { start, appName = "Mitteilung" } = {}) {
  if (!Number.isInteger(app_badge) || app_badge < 0) {
    throw new TypeError("app_badge fehlt oder ist keine ganze Zahl ≥ 0 – die Zahl am App-Symbol ist Pflicht (0 löscht sie).");
  }
  let navigate;
  try { navigate = new URL(ziel || "", start).href; } catch { throw new TypeError("start muss eine absolute Adresse sein (https://…/)"); }
  if (!/^https?:\/\//.test(navigate)) throw new TypeError("navigate muss mit http(s):// beginnen");
  const notification = { title: kuerzen(titel, GRENZEN.titel) || appName, navigate, lang: "de" };
  if (text) notification.body = kuerzen(text, GRENZEN.text);
  if (tag) notification.tag = String(tag).slice(0, 64);
  return { web_push: 8030, notification, app_badge };
}

// Zahl je Gerät ermitteln: zahl ist eine Zahl oder eine Funktion (abo) → Zahl (auch async). Jedes Gerät kann eine andere Zahl haben (Falle 99).
export async function zahlFuer(zahl, abo) {
  if (typeof zahl !== "number" && typeof zahl !== "function") {
    throw new TypeError("zahl fehlt: gib die Zahl am App-Symbol an (Zahl oder Funktion abo → Zahl).");
  }
  const n = typeof zahl === "function" ? await zahl(abo) : zahl;
  if (!Number.isInteger(n) || n < 0) throw new TypeError(`zahl ergab ${JSON.stringify(n)} – erwartet eine ganze Zahl ≥ 0`);
  return n;
}

// VAPID-Werte aus env; null, wenn ein Schlüssel fehlt
export function vapidAusEnv(env) {
  if (!env || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT };
}
export const testbetrieb = (env) => !!env && env.MITTEILUNGEN_TESTBETRIEB === "1";

// ---- An eine Liste von Abos senden und aufräumen ----
// abos: Einträge aus dem Speicher ({ endpoint, p256dh, auth, gruppe, start, fehler })
// inhalt: { titel, text, ziel, tag } · zahl: Zahl oder Funktion (abo) → Zahl · speicher: siehe speicher-*.js (ergebnisMerken)
// → { geraete, gesendet, geloescht, fehler, abgelehnt, nichtEingerichtet }
export async function versenden({ env, speicher, abos, inhalt, zahl, ttl = GRENZEN.ttl, urgency = "normal", holen = fetch, appName = env && env.MITTEILUNGEN_APPNAME }) {
  if (typeof zahl !== "number" && typeof zahl !== "function") {
    throw new TypeError("zahl fehlt: jede Mitteilung braucht die Zahl am App-Symbol (Zahl oder Funktion abo → Zahl).");
  }
  const ergebnis = { geraete: abos.length, gesendet: 0, geloescht: 0, fehler: 0, abgelehnt: 0, nichtEingerichtet: false };
  if (!abos.length) return ergebnis;
  const vapid = vapidAusEnv(env);
  if (!vapid) {
    // Ohne Schlüssel nichts senden und nichts zählen – sonst wären alle Abos nach 5 Versuchen still gelöscht (M71 Fix M1)
    console.log("Mitteilung nicht gesendet: VAPID_PUBLIC_KEY oder VAPID_PRIVATE_KEY fehlt");
    ergebnis.nichtEingerichtet = true;
    return ergebnis;
  }
  const beliefern = async (abo) => {
    // Fehler beim Bauen (Zahl fehlt, Startadresse fehlt) sind Programmfehler: sie brechen den Versand sichtbar ab.
    const nachricht = nachrichtBauen({ ...inhalt, app_badge: await zahlFuer(zahl, abo) }, { start: abo.start || (env && env.MITTEILUNGEN_START), appName });
    let status;
    try {
      status = await sendePush({ abo, nachricht, vapid, ttl, urgency, holen });
    } catch (f) {
      // Fehler vor dem Netz (Schlüssel kaputt, VAPID_SUBJECT falsch): wie „abgelehnt“ behandeln – nicht zählen, nicht löschen
      console.log("Mitteilung nicht gesendet (Schlüssel/Einrichtung):", f && f.message);
      status = -1;
    }
    const was = statusAuswerten(status, abo.fehler || 0);
    if (was === "abgelehnt") { ergebnis.abgelehnt++; console.log("Mitteilung abgelehnt:", status); return; }
    if (was === "ok") ergebnis.gesendet++;
    else if (was === "loeschen") ergebnis.geloescht++;
    else ergebnis.fehler++;
    await speicher.ergebnisMerken(abo, was);
  };
  for (let i = 0; i < abos.length; i += GRENZEN.block) await Promise.all(abos.slice(i, i + GRENZEN.block).map(beliefern));
  return ergebnis;
}

// An alle Geräte einer Gruppe (gruppe = null → alle Geräte)
export async function mitteilen({ speicher, gruppe = null, ...rest }) {
  const abos = await speicher.abosVon(gruppe);
  return versenden({ speicher, abos, ...rest });
}
