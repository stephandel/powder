// lawinen.mjs – amtliche Lawinenberichte holen, streng prüfen, verkleinern. Kein eigenes Urteil: Was nicht eindeutig lesbar ist, bekommt keine Stufe.
// Nur Länder mit freier Lizenz (CC BY 4.0): Tirol, Salzburg, Schweiz. Format der Berichte: CAAMLv6.
const eigen = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
class FormFehler extends Error {}   // Bericht da, aber nicht zuzuordnen: dann gilt auch der alte nicht mehr
const STUFEN = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 }, ZEIT = { all_day: '', earlier: 'frueh', later: 'spaet' };
const TAG = 864e5, STUNDE = 3600e3, SAMMLER = 'https://avalanche.report', SLF = 'https://aws.slf.ch';
export const ALLE = 30 * 60e3, BALD = 5 * 60e3, VERALTET = 3 * STUNDE;

const grenze = (v) => { if (v == null) return null; if (v === 'treeline') return 'wald'; const n = Number(v); if (!/^\d{3,4}$/.test(String(v)) || n < 200 || n > 5000) throw new Error('Höhe ' + v); return n; };
const zeit = (t) => { const ms = Date.parse(t); if (!Number.isFinite(ms)) throw new Error('Zeit ' + t); return ms; };
// Zu jeder Tageszeit muss eine Stufe für alle Höhen da sein: eine ohne Grenze oder je eine nach oben und nach unten offene, lückenlos
function vollstaendig(l) {
  return ['frueh', 'spaet'].every((z) => {
    const m = l.filter((s) => s.zeit === '' || s.zeit === z); if (m.some((s) => s.ab === null && s.unter === null)) return true;
    return m.some((s) => s.ab === null) && m.some((s) => s.unter === null) && m.every((s) => (s.ab === null || m.some((x) => x.unter === s.ab)) && (s.unter === null || m.some((x) => x.ab === s.unter)));
  });
}
// Ein Bericht → { von, bis, regionen, stufen: [{ s, ab, unter, zeit }], probleme }; stufen leer = nicht eindeutig lesbar
export function lesen(b, vorsatz) {
  const regionen = b.regions.map((r) => r.regionID).filter((id) => typeof id === 'string' && id.startsWith(vorsatz)); if (!regionen.length) return null;
  const von = zeit(b.validTime.startTime), bis = zeit(b.validTime.endTime); if (!(bis > von) || bis - von > 3 * TAG) throw new Error('Gültigkeit');
  let stufen = [];
  try {
    stufen = b.dangerRatings.map((d) => {
      const s = eigen(STUFEN, d.mainValue), z = eigen(ZEIT, d.validTimePeriod ?? 'all_day'), e = d.elevation || {}; if (!s || z === undefined) throw new Error('Stufe ' + d.mainValue + ' ' + d.validTimePeriod);
      return { s, ab: grenze(e.lowerBound), unter: grenze(e.upperBound), zeit: z };
    });
    if (!vollstaendig(stufen)) throw new Error('Höhenband fehlt');
  } catch (f) { console.error('Lawinenbericht nicht eindeutig:', f.message); stufen = []; }
  return { von, bis, regionen, stufen, probleme: [...new Set((b.avalancheProblems || []).map((p) => String(p.problemType)))].slice(0, 6) };
}
export function berichte(j, vorsatz) {
  if (!j || !Array.isArray(j.bulletins)) throw new FormFehler('Bericht hat falsche Form');
  const aus = new Map();   // gleiche Berichte (Schweiz: über 100) zusammenlegen
  for (const b of j.bulletins) { let x; try { x = lesen(b, vorsatz); } catch (e) {   // nur seine Regionen verlieren die Stufe
      const regionen = Array.isArray(b?.regions) ? b.regions.map((r) => r?.regionID) : []; if (!regionen.length || !regionen.every((r) => typeof r === 'string')) throw new FormFehler('Bericht ohne Region');
      console.error('Lawinenbericht unlesbar:', e.message); x = { von: 0, bis: 8.64e15, regionen: regionen.filter((r) => r.startsWith(vorsatz)), stufen: [], probleme: [] }; if (!x.regionen.length) x = null;
    }
    if (!x) continue; const { regionen, ...rest } = x, k = JSON.stringify(rest); if (aus.has(k)) aus.get(k).regionen.push(...regionen); else aus.set(k, x); }
  return [...aus.values()];
}
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
export function tage(ms) { const [d, h] = berlin.format(ms).split(/[ T]/); return +h.slice(0, 2) >= 15 ? [d, new Date(Date.parse(d + 'T12:00Z') + TAG).toISOString().slice(0, 10)] : [d]; }   // ab 15 Uhr kann der Bericht für morgen da sein
async function hol(url, holen) {   // null = (noch) nicht erschienen; eine Umleitung heißt: Adresse geändert, also Fehler
  const r = await holen(url, { redirect: 'manual', signal: AbortSignal.timeout(20e3), headers: { 'user-agent': 'powder-lawinen' } });
  if (r.status === 404) { await r.body?.cancel(); return null; } if (!r.ok) throw new Error('Antwort ' + r.status); return r.json();
}
const jeTag = (vorsatz, adresse) => async (ms, holen, basis) => { const t = await Promise.all(tage(ms).map((d) => hol((basis || SAMMLER) + adresse(d), holen))); return t.filter(Boolean).flatMap((j) => berichte(j, vorsatz)); };
export const QUELLEN = {
  tirol: jeTag('AT-07', (d) => `/bulletins/${d}/${d}_AT-07_de_CAAMLv6.json`),
  salzburg: jeTag('AT-05', (d) => `/eaws_bulletins/${d}/${d}-AT-05.json`),
  slf: async (ms, holen, basis) => { const j = await hol((basis || SLF) + '/api/bulletin/caaml/de/json', holen); return j ? berichte(j, 'CH-') : []; },
};
// Alle 30 Minuten neu; klappte es nicht oder lief der letzte Bericht gerade ab (höchstens 3 Stunden her), alle 5 Minuten. Im Sommer gibt es keine Berichte, dann reichen 30.
export function faellig(q, ms) {
  if (!q || ms - q.versuch >= ALLE - 1000) return true; if (ms - q.versuch < BALD - 1000) return false;
  return q.am !== q.versuch || (!q.berichte.some((b) => b.von <= ms && ms < b.bis) && (q.berichte.length > 0 || ms - (q.ende || 0) < VERALTET));
}
const ende = (l, alt) => Math.max(alt || 0, ...l.map((b) => b.bis).filter((t) => t < 8e15));   // wann der letzte bekannte Bericht abläuft; 8,64e15 steht für „unlesbar“
export async function auffrischen(stand, ms, holen = fetch, basis) {
  const neu = { ...stand }; let anders = false;
  await Promise.all(Object.keys(QUELLEN).filter((n) => faellig(stand[n], ms)).map(async (n) => {
    anders = true; const alt = stand[n];
    try { const l = await QUELLEN[n](ms, holen, basis); neu[n] = { am: ms, versuch: ms, ende: ende([...l, ...(alt?.berichte || [])], alt?.ende), berichte: l.filter((b) => b.bis > ms) }; }
    catch (e) { console.error('Lawinenbericht ' + n + ':', e.message); neu[n] = { am: e instanceof FormFehler ? 0 : alt?.am || 0, versuch: ms, ende: ende(alt?.berichte || [], alt?.ende), berichte: alt?.berichte || [] }; }   // am = letzter geglückter Abruf, danach richtet sich die App
  }));
  return anders ? neu : stand;
}
