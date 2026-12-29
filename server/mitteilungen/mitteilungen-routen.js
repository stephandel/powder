// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – fertige API-Routen (Bibliothek Web Apps, Stand 18.11.2026).
// Läuft dort, wo der Speicher liegt: im Durable Object (Variante a) oder in einer Pages Function / einem Worker mit D1 (Variante b).
//
//   GET    <api>/schluessel        öffentlicher VAPID-Schlüssel (503, solange der private fehlt → niemand abonniert ins Leere)
//   POST   <api>/abo               { subscription, gruppe } → 201 neu, 200 umgehängt (z. B. Wohnungswechsel), 403 fremd, 400 ungültig/voll
//   DELETE <api>/abo               { endpoint, auth } → 200
//   POST   <api>/probe             { endpoint, auth } → Probe-Mitteilung nur an dieses Gerät (200 / 404 / 502 / 503)
//   POST   <api>/verwaltung/test   { gruppe?, titel?, text? } mit Kopfzeile „Authorization: Bearer <MITTEILUNGEN_VERWALTUNG>“
//                                  → Test-Mitteilung an eine Gruppe oder alle (ohne Secret ≥ 24 Zeichen gibt es die Route nicht: 404)
//   GET    <api>/test/abos         nur mit MITTEILUNGEN_TESTBETRIEB=1: Liste der Abos ohne Schlüssel (für Tests)
//
// Aufruf:  const routen = mitteilungsRouten({ speicher, env, zahl: (abo) => offeneFuer(abo.gruppe) });
//          const teil = pfadTeilen(request);                // { pfad: "abo", start: "https://…/<geheim>/" } oder null
//          if (teil) return routen(request, teil);
// zahl ist Pflicht (Zahl am App-Symbol je Gerät). gruppeGueltig(gruppe) → true/false (Standard: Text mit 1–60 Zeichen).
import { aboPruefen, versenden, vapidAusEnv, testbetrieb, kuerzen } from "./mitteilungen-kern.js";

export const API = "api/mitteilungen/";
const MAX_RUMPF = 4096;

const json = (status, daten) => new Response(JSON.stringify(daten), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

// Vergleich in gleicher Zeit, egal wo sich die Texte unterscheiden (Secret nicht Zeichen für Zeichen erratbar)
export async function gleich(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(String(s)))));
  const ax = new Uint8Array(x), ay = new Uint8Array(y);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(ax, ay);   // Cloudflare
  let d = 0;
  for (let i = 0; i < ax.length; i++) d |= ax[i] ^ ay[i];
  return d === 0;
}

// Adresse zerlegen: …/<start>/api/mitteilungen/<pfad> → { pfad, start } (start = absolute Startadresse der App, mit geheimem Pfad)
export function pfadTeilen(request, api = API) {
  const url = new URL(request.url);
  const i = url.pathname.indexOf("/" + api);
  if (i < 0) return null;
  return { pfad: url.pathname.slice(i + 1 + api.length), start: url.origin + url.pathname.slice(0, i + 1) };
}

const standardGruppe = (g) => typeof g === "string" && g.trim().length > 0 && g.length <= 60;

export function mitteilungsRouten({ speicher, env, zahl, appName, gruppeGueltig = standardGruppe, probeText, holen }) {
  if (!speicher || typeof speicher.aboSpeichern !== "function") throw new TypeError("speicher fehlt (speicherObjekt oder speicherD1)");
  if (typeof zahl !== "number" && typeof zahl !== "function") {
    throw new TypeError("zahl fehlt: die Routen brauchen die Zahl am App-Symbol (Zahl oder Funktion abo → Zahl).");
  }
  const name = () => appName || env.MITTEILUNGEN_APPNAME || "Mitteilung";
  // Probe und Verwaltungs-Test: mindestens 1, damit man die rote Zahl am Symbol auch sieht; die App rechnet beim Öffnen richtig nach
  const zahlMindestensEins = async (abo) => Math.max(1, typeof zahl === "function" ? await zahl(abo) : zahl);
  const senden = (abos, inhalt, extra = {}) => versenden({ env, speicher, abos, inhalt, zahl: zahlMindestensEins, appName: name(), ...(holen ? { holen } : {}), ...extra });

  async function eigenesAbo({ endpoint, auth }) {
    if (typeof endpoint !== "string" || endpoint.length > 1000 || typeof auth !== "string") return { antwort: json(400, { fehler: "Ungültige Anfrage." }) };
    const a = await speicher.aboHolen(endpoint);
    if (a && !(await gleich(a.auth, auth))) return { antwort: json(403, { fehler: "Dieses Gerät ist mit anderen Schlüsseln angemeldet." }) };
    return { a };
  }

  const routen = {
    "GET schluessel": () => vapidAusEnv(env)
      ? json(200, { publicKey: env.VAPID_PUBLIC_KEY })
      : json(503, { fehler: "Mitteilungen sind auf dem Server noch nicht eingerichtet." }),

    "POST abo": async ({ subscription, gruppe }, { start }) => {
      const abo = aboPruefen(subscription, testbetrieb(env));
      if (!abo) return json(400, { fehler: "Ungültige Anmeldung für Mitteilungen." });
      if (!(await gruppeGueltig(gruppe))) return json(400, { fehler: "Unbekannte Gruppe." });
      if (!/^https?:\/\/[^/]+\/(.*\/)?$/.test(start || "")) return json(400, { fehler: "Ungültige Anfrage." });
      const r = await speicher.aboSpeichern(abo, { gruppe, start });
      if (r === "fremd") return json(403, { fehler: "Dieses Gerät ist schon mit anderen Schlüsseln angemeldet." });
      if (r === "voll") return json(400, { fehler: "Es sind schon zu viele Geräte angemeldet." });
      return json(r === "neu" ? 201 : 200, { ok: true, gruppe });
    },

    "DELETE abo": async (eingabe) => {
      const { antwort, a } = await eigenesAbo(eingabe);
      if (antwort) return antwort;
      if (a) await speicher.aboLoeschen(a.endpoint);
      return json(200, { ok: true });
    },

    "POST probe": async (eingabe) => {
      if (!vapidAusEnv(env)) return json(503, { fehler: "Mitteilungen sind auf dem Server noch nicht eingerichtet." });
      const { antwort, a } = await eigenesAbo(eingabe);
      if (antwort) return antwort;
      if (!a) return json(404, { fehler: "Dieses Gerät ist nicht für Mitteilungen angemeldet." });
      const text = probeText ? probeText(a) : "So kommen die Mitteilungen auf diesem Gerät an.";
      const r = await senden([a], { titel: "Probe-Mitteilung", text, tag: "probe" }, { ttl: 600, urgency: "high" });
      return r.gesendet ? json(200, { ok: true }) : json(502, { fehler: "Die Probe-Mitteilung ist nicht angekommen. Bitte später nochmal versuchen." });
    },

    "POST verwaltung/test": async ({ gruppe = null, titel, text }, { request }) => {
      const geheim = env.MITTEILUNGEN_VERWALTUNG || "";
      if (geheim.length < 24) return json(404, { fehler: "Unbekannt." });
      const kopf = request.headers.get("authorization") || "";
      if (!kopf.startsWith("Bearer ") || !(await gleich(kopf.slice(7), geheim))) return json(403, { fehler: "Nicht erlaubt." });
      if (!vapidAusEnv(env)) return json(503, { fehler: "Mitteilungen sind auf dem Server noch nicht eingerichtet." });
      if (gruppe != null && !(await gruppeGueltig(gruppe))) return json(400, { fehler: "Unbekannte Gruppe." });
      const abos = await speicher.abosVon(gruppe);
      const r = await senden(abos, {
        titel: kuerzen(titel, 60) || "Test-Mitteilung",
        text: kuerzen(text, 200) || (gruppe == null ? "Test an alle Geräte." : `Test an ${gruppe}.`),
        tag: "verwaltung-test",
      }, { ttl: 3600, urgency: "high" });
      return json(200, { ok: true, gruppe, ...r });
    },
  };
  if (testbetrieb(env)) {
    routen["GET test/abos"] = async () => json(200, {
      abos: (await speicher.abosVon(null)).map(({ endpoint, gruppe, fehler, start }) => ({ endpoint, gruppe, fehler, start })),
    });
  }

  return async function behandeln(request, { pfad, start }) {
    const route = routen[`${request.method} ${pfad}`];
    if (!route) {
      const bekannt = Object.keys(routen).some((k) => k.endsWith(" " + pfad));
      return bekannt ? json(405, { fehler: "Methode nicht erlaubt." }) : json(404, { fehler: "Unbekannt." });
    }
    let eingabe = {};
    if (request.method !== "GET") {
      // Nur JSON: zwingt fremde Seiten zu einer Vorabfrage (CORS), die hier nie erlaubt wird
      if (!(request.headers.get("content-type") || "").startsWith("application/json")) return json(415, { fehler: "Bitte als JSON senden." });
      const text = await request.text();
      if (text.length > MAX_RUMPF) return json(413, { fehler: "Anfrage zu groß." });
      try { eingabe = text ? JSON.parse(text) : {}; } catch { return json(400, { fehler: "Ungültige Daten." }); }
      if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) return json(400, { fehler: "Ungültige Daten." });
    }
    try {
      return await route(eingabe, { start, request });
    } catch (e) {
      console.error("Fehler in", pfad, e && e.message);
      return json(500, { fehler: "Interner Fehler. Bitte nochmal versuchen." });
    }
  };
}
