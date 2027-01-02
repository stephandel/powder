// worker.js – Mitteilungs-Dienst von Powder (Cloudflare Worker + Durable Object). Prüft je Gerät einmal am Tag zur gewählten Uhrzeit, ob in einem seiner
// Gebiete in den nächsten 24 Stunden mindestens die gewählte Menge Neuschnee fällt, und schickt dann eine Mitteilung.
// Dazu holt er die amtlichen Lawinenberichte (lawinen.mjs) und gibt sie verkleinert an die App weiter.
// Mit Schlüssel stößt er außerdem bei GitHub das Rechnen der Schneekarten an (karten-wecker.mjs); ohne ist das aus.
// Gespeichert wird je Gerät: Push-Adresse mit Schlüsseln, Menge, Uhrzeit, Gebiete und eine zufällige Kennung. Sonst nichts über den Menschen.
// Öffentlich erreichbar, darum: nur Aufrufe von der Seite der App (Herkunft), Obergrenze der Geräte, Bremse je Anschluss (Cloudflare, ohne eigene Speicherung).
// Muster: Bibliothek module/mitteilungen (M217) und Rauhnächte/server/worker.js.
import { DurableObject } from 'cloudflare:workers';
import { speicherObjekt } from './mitteilungen/speicher-objekt.js';
import { mitteilungsRouten, gleich, API } from './mitteilungen/mitteilungen-routen.js';
import { ortsZeit, imFenster, faelligeSenden, weckerStellen, weckerLauf } from './mitteilungen/zeitplan.js';
import { GRENZEN } from './mitteilungen/mitteilungen-kern.js';
import { auffrischen } from './lawinen.mjs';
import { wecken } from './karten-wecker.mjs';
import { pruefeWahl, abrufAdresse, reihen, nachricht, FENSTER, START } from './regeln.mjs';

const json = (status, daten) => new Response(JSON.stringify(daten), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const GERAET = /^[a-f0-9]{32}$/, WAHL = 'wahl:', GEPRUEFT = 'geprueft:', FEHLERTAG = 'fehlertag:';
const TAKT = 5 * 60e3, STUNDE = 3600e3, TAG = 864e5, FRISCH = STUNDE, BLOCK = 100;

export class Schneemelder extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.mt = speicherObjekt(ctx.storage, { maxAbos: 1000 }); this.werte = new Map();
    this.routen = mitteilungsRouten({ speicher: this.mt, env, appName: 'Powder', gruppeGueltig: (g) => typeof g === 'string' && GERAET.test(g), zahl: 1, probeText: () => 'So meldet sich Powder, wenn viel Neuschnee kommt.' });
    ctx.blockConcurrencyWhile(async () => { this.testUhr = this.test ? (await ctx.storage.get('testUhr')) || null : null; this.lawinen = (await ctx.storage.get('lawinen')) || {}; await weckerStellen(ctx.storage, TAKT); });
  }
  get test() { return this.env.MITTEILUNGEN_TESTBETRIEB === '1'; }
  jetzt() { return this.testUhr || Date.now(); }

  // Werte holen, höchstens stündlich neu; wirft bei Ausfall, dann versucht es der nächste Wecker
  async wetter(ids) {
    const alt = this.jetzt() - FRISCH, fehlt = ids.filter((id) => !(this.werte.get(id)?.am > alt));
    for (let i = 0; i < fehlt.length; i += BLOCK) {
      const teil = fehlt.slice(i, i + BLOCK), r = await fetch(abrufAdresse(teil, this.test ? this.env.WETTER_BASIS : undefined), { signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw new Error('Wetterdienst ' + r.status);
      for (const [id, d] of reihen(teil, await r.json())) this.werte.set(id, { ...d, am: this.jetzt() });
    }
    return this.werte;
  }

  // Lawinenberichte: höchstens ein Abruf zugleich; auffrischen entscheidet selbst, was fällig ist
  lawinenHolen() {
    return this.lawinenLauf ||= (async () => {
      const neu = await auffrischen(this.lawinen, this.jetzt(), fetch, this.test ? this.env.LAWINEN_BASIS : undefined);
      if (neu !== this.lawinen) { this.lawinen = neu; await this.ctx.storage.put('lawinen', neu); }
    })().finally(() => { this.lawinenLauf = null; });
  }
  // Schneekarten: höchstens ein Anstoß zugleich; wecken entscheidet selbst, was fällig ist
  kartenWecken() {
    return this.kartenLauf ||= (async () => {
      const st = this.ctx.storage, alt = await st.get('karten'), merken = (z) => st.put('karten', z), test = this.test ? { seite: this.env.KARTEN_BASIS, github: this.env.GITHUB_BASIS || 'fehlt:' } : {};
      const neu = await wecken(alt, this.jetzt(), { schluessel: this.env.GITHUB_KARTEN, seite: this.env.MITTEILUNGEN_START, ...test, merken }); if (neu !== alt) await merken(neu);
    })().finally(() => { this.kartenLauf = null; });
  }
  async alarm() {   // alles unabhängig: ein Fehler beim einen hält das andere nicht auf
    await weckerLauf(this.ctx.storage, TAKT, async () => { for (const r of await Promise.allSettled([this.pruefen(), this.lawinenHolen(), this.kartenWecken()])) if (r.status === 'rejected') console.error('Fehler im Wecker:', r.reason?.message); });
  }
  async pruefen() {
    const ms = this.jetzt(), ort = ortsZeit(ms), datum = ort.slice(0, 10), st = this.ctx.storage;
    const abos = await this.mt.abosVon(null), wahlen = await st.list({ prefix: WAHL }), geprueft = await st.list({ prefix: GEPRUEFT });
    // Ohne Auswahl nach einer Stunde, ohne Gebiete nach einem Tag: verwaist oder erfunden. Die App meldet sich bei der nächsten Änderung neu an.
    for (const a of abos) if (ms - a.seit > (wahlen.has(WAHL + a.gruppe) ? wahlen.get(WAHL + a.gruppe).gebiete.length ? Infinity : TAG : STUNDE)) await this.mt.aboLoeschen(a.endpoint);
    const geraete = new Set(abos.map((a) => a.gruppe)), dran = [];
    for (const [k, w] of wahlen) {
      const id = k.slice(WAHL.length); if (!geraete.has(id)) { await st.delete([k, GEPRUEFT + id]); continue; }   // abgemeldet: Auswahl geht mit
      const marke = datum + JSON.stringify(w); if (w.gebiete.length && imFenster(ort, w.uhr, FENSTER) && geprueft.get(GEPRUEFT + id) !== marke) dran.push({ id, w, marke });
    }
    if (ort.slice(11, 13) === '03') { await this.mt.einmalAufraeumen(3 * TAG); for (const k of (await st.list({ prefix: FEHLERTAG })).keys()) await st.delete(k); this.werte.clear(); }
    if (!dran.length) return [];
    const werte = await this.wetter([...new Set(dran.flatMap((d) => d.w.gebiete))]), faellige = [];
    for (const d of dran) { const m = nachricht(d.w, werte, ms / 1000); if (m) faellige.push({ schluessel: `schnee:${datum}:${d.id}`, gruppe: d.id, ...m, ziel: '', tag: 'neuschnee' }); else await st.put(GEPRUEFT + d.id, d.marke); }
    // Ein Ausfall des Push-Dienstes zählt je Gerät nur einmal am Tag, sonst wäre es nach fünf Weckern (25 Minuten) stumm abgemeldet
    const speicher = { ...this.mt, ergebnisMerken: async (abo, was, ...rest) => {
      const k = FEHLERTAG + abo.endpoint, heute = (await st.get(k)) === datum;
      if (was === 'fehler') { if (heute) return; await st.put(k, datum); }
      if (was === 'loeschen' && heute && (abo.fehler || 0) >= GRENZEN.fehlerGrenze - 1) return;
      return this.mt.ergebnisMerken(abo, was, ...rest);
    } };
    const raus = [];   // einzeln, damit ein Fehler bei einem Gerät die anderen nicht aufhält
    for (const f of faellige) try { raus.push(...await faelligeSenden({ speicher, env: this.env, faellige: [f], zahl: 1, ttl: 4 * 3600 })); } catch (e) { console.error('Senden:', e.message); }
    for (const r of raus) if (!(r.ergebnis && !r.gesendet && r.ergebnis.fehler)) { const d = dran.find((x) => r.schluessel.endsWith(x.id)); await st.put(GEPRUEFT + d.id, d.marke); }
    return raus;
  }

  async fetch(request) {
    const pfad = new URL(request.url).pathname.slice(1), kopf = request.headers;
    await weckerStellen(this.ctx.storage, TAKT);
    if (pfad.startsWith(API)) return this.routen(request, { pfad: pfad.slice(API.length), start: this.env.MITTEILUNGEN_START });
    if (pfad === 'api/lawinen' && request.method === 'GET') {
      if (!Object.keys(this.lawinen).length) try { await this.lawinenHolen(); } catch (e) { console.error('Lawinen:', e.message); }
      return json(200, { jetzt: this.jetzt(), quellen: this.lawinen });
    }
    if (request.method !== 'POST') return json(404, { fehler: 'Unbekannt.' });
    if (!(kopf.get('content-type') || '').startsWith('application/json')) return json(415, { fehler: 'Bitte als JSON senden.' });
    const roh = await request.text(); let e = null; if (roh.length > 6000) return json(413, { fehler: 'Anfrage zu groß.' });
    try { e = JSON.parse(roh); } catch { /* unten abgelehnt */ }
    if (!e || typeof e !== 'object') return json(400, { fehler: 'Ungültige Daten.' });
    if (pfad === 'api/wahl') {
      const w = pruefeWahl(e.wahl); if (!w || typeof e.geraet !== 'string' || !GERAET.test(e.geraet)) return json(400, { fehler: 'Ungültige Daten.' });
      if (!(await this.mt.abosVon(e.geraet)).length) return json(404, { fehler: 'Dieses Gerät ist nicht für Mitteilungen angemeldet.' });
      await this.ctx.storage.put(WAHL + e.geraet, w); return json(200, { ok: true });
    }
    if (pfad === 'api/verwaltung/wetter' || pfad === 'api/verwaltung/karten') {   // Diagnose vom Mac: Nimmt der Wetterdienst Anfragen von hier an? Was tat der Kartenwecker zuletzt? Schickt nichts.
      const geheim = this.env.MITTEILUNGEN_VERWALTUNG || ''; if (geheim.length < 24 || !(await gleich(kopf.get('authorization') || '', 'Bearer ' + geheim))) return json(403, { fehler: 'Nicht erlaubt.' });
      if (pfad.endsWith('karten')) return json(200, { an: !!(this.env.GITHUB_KARTEN || '').trim(), ...(await this.ctx.storage.get('karten')) });
      this.werte.clear();
      try { const w = await this.wetter(START); return json(200, { gebiete: w.size, geraete: (await this.mt.abosVon(null)).length, nachricht: nachricht({ schwelle: 1, gebiete: START }, w, this.jetzt() / 1000) }); } catch (f) { return json(502, { fehler: f.message }); }
    }
    if (this.test && pfad === 'api/test/uhr') { this.testUhr = e.jetzt; this.werte.clear(); await this.ctx.storage.put('testUhr', e.jetzt); return json(200, {}); }
    if (this.test && pfad === 'api/test/lawinen') { await this.lawinenHolen(); return json(200, {}); }
    if (this.test && pfad === 'api/test/wecker') { await this.alarm(); return json(200, {}); }
    if (this.test && pfad === 'api/test/lauf') { let raus; try { raus = await this.pruefen(); } catch (f) { raus = f.message; } return json(200, { raus, wahlen: Object.fromEntries(await this.ctx.storage.list({ prefix: WAHL })) }); }
    return json(404, { fehler: 'Unbekannt.' });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), pfad = url.pathname, herkunft = request.headers.get('origin'), eigen = herkunft === env.HERKUNFT;
    if (!pfad.startsWith('/api/')) return json(404, { fehler: 'Unbekannt.' });
    // Verwaltung kommt vom Mac (ohne Herkunft, mit Schlüssel), alles andere nur von der Seite der App
    if (pfad.includes('/verwaltung/') ? herkunft : !eigen) return json(403, { fehler: 'Nicht erlaubt.' });
    const cors = eigen ? { 'Access-Control-Allow-Origin': env.HERKUNFT, Vary: 'Origin' } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    const probe = env.MITTEILUNGEN_TESTBETRIEB === '1' && pfad.startsWith('/api/test/');
    if (!probe && request.method !== 'GET' && !(await env.BREMSE.limit({ key: request.headers.get('cf-connecting-ip') || '?' })).success) return new Response(JSON.stringify({ fehler: 'Zu viele Anfragen. Bitte in einer Minute noch einmal.' }), { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors } });
    const a = await env.MELDER.get(env.MELDER.idFromName('powder')).fetch(new Request('https://objekt.intern' + pfad, { method: request.method, headers: request.headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body }));
    const h = new Headers(a.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(a.body, { status: a.status, headers: h });
  },
};
