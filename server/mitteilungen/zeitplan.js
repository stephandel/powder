// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – zeitgesteuerte Mitteilungen (Bibliothek Web Apps, Stand 18.11.2026).
// Fällige Erinnerungen genau einmal senden, ausgelöst vom Wecker eines Durable Objects (Standard: Stephans Konto hat alle 5 kostenlosen
// Cron-Plätze belegt) oder von einem Cron. Uhr in Ortszeit Europe/Berlin (ortsZeit aus „Wer ist dran?“ regeln.js, Sommer- und Winterzeit).
//
//   ortsZeit(ms) → "JJJJ-MM-TTTHH:MM"           festeZeit("2026-11-18 18:05") → "2026-11-18T18:05" | null
//   imFenster(ortszeit, "18:00", 60)              liegt die Uhrzeit in [18:00, 19:00)? (für „ab 18 Uhr, notfalls nachholen“)
//   faelligeSenden({ speicher, env, faellige, zahl })   je Eintrag einmal(schluessel) → senden; scheitern alle Geräte vorübergehend
//                                                       (429/5xx/Netz), wird der Merker wieder freigegeben → nächster Lauf versucht es neu
//   weckerStellen(storage, taktMs) / weckerLauf(storage, taktMs, arbeit)  Durable-Object-Wecker statt Cron
import { mitteilen } from "./mitteilungen-kern.js";

export const ZEITZONE = "Europe/Berlin";

const formate = new Map();
function format(zone) {
  if (!formate.has(zone)) formate.set(zone, new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }));
  return formate.get(zone);
}
// Zeitpunkt (ms seit 1970, UTC) → Ortszeit "JJJJ-MM-TTTHH:MM"
export function ortsZeit(ms = Date.now(), zone = ZEITZONE) {
  const t = Object.fromEntries(format(zone).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${t.year}-${t.month}-${t.day}T${String(+t.hour % 24).padStart(2, "0")}:${t.minute}`;
}

export function istDatum(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// Feste Uhrzeit für Tests ("2026-11-16T18:05", Leerzeichen statt T geht auch) → "JJJJ-MM-TTTHH:MM" oder null
export function festeZeit(text) {
  const z = String(text).trim().replace(" ", "T").slice(0, 16);
  return istDatum(z.slice(0, 10)) && /^T([01]\d|2[0-3]):[0-5]\d$/.test(z.slice(10)) ? z : null;
}

// Liegt die Uhrzeit von ortszeit in [uhr, uhr + minuten)? Nicht über Mitternacht hinweg.
export function imFenster(ortszeit, uhr, minuten) {
  const m = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
  const jetzt = m(ortszeit.slice(11, 16));
  return jetzt >= m(uhr) && jetzt < m(uhr) + minuten;
}

// faellige: [{ schluessel, gruppe, titel, text, ziel, tag }] – schluessel eindeutig je Anlass, z. B. `erinnerung:${datum}:${gruppe}`
// → [{ schluessel, gesendet: bool, ergebnis }]
export async function faelligeSenden({ speicher, env, faellige, zahl, ttl = 3 * 3600, urgency = "high", holen }) {
  if (typeof zahl !== "number" && typeof zahl !== "function") throw new TypeError("zahl fehlt: auch Erinnerungen brauchen die Zahl am App-Symbol.");
  const aus = [];
  for (const f of faellige) {
    if (!(await speicher.einmal(f.schluessel))) { aus.push({ schluessel: f.schluessel, gesendet: false }); continue; }
    let ergebnis;
    try {
      ergebnis = await mitteilen({ speicher, env, gruppe: f.gruppe ?? null, zahl, ttl, urgency, inhalt: { titel: f.titel, text: f.text, ziel: f.ziel, tag: f.tag }, ...(holen ? { holen } : {}) });
    } catch (e) {
      await speicher.einmalFreigeben(f.schluessel);
      throw e;
    }
    // Alle Geräte vorübergehend nicht erreichbar → beim nächsten Lauf nochmal (Falle 543); angenommen oder kein Gerät → erledigt
    if (ergebnis.gesendet === 0 && ergebnis.fehler > 0) await speicher.einmalFreigeben(f.schluessel);
    aus.push({ schluessel: f.schluessel, gesendet: ergebnis.gesendet > 0, ergebnis });
  }
  return aus;
}

// ---- Wecker des Durable Objects (statt Cron) ----
// Im constructor (in blockConcurrencyWhile) und bei jeder Anfrage: weckerStellen – stellt ihn nur, wenn keiner gestellt ist.
export async function weckerStellen(storage, taktMs = 5 * 60_000) {
  if ((await storage.getAlarm()) == null) await storage.setAlarm(Date.now() + taktMs);
}
// In alarm(): erst den nächsten Wecker stellen, dann arbeiten – ein Fehler darf die Kette nicht abreißen lassen.
export async function weckerLauf(storage, taktMs, arbeit) {
  await storage.setAlarm(Date.now() + taktMs);
  try { return await arbeit(); } catch (e) { console.error("Fehler im Wecker:", e && e.message); return null; }
}
