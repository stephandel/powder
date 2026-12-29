// regeln.mjs – Regeln des Mitteilungs-Dienstes, ohne Netz und Speicher, darum mit Node prüfbar. Gerechnet wird mit demselben schnee.js wie in der App.
import Schnee from '../schnee.js';
import '../gebiete.js';

const KATALOG = new Map(globalThis.GEBIETE_KATALOG.map((g) => [g.id, g]));
export const SCHWELLEN = [5, 10, 15, 20, 30, 40, 50], FENSTER = 180, MAX_GEBIETE = 60;   // FENSTER: so viele Minuten ab der Uhrzeit wird bei Ausfällen nachgeholt
export const UHREN = Array.from({ length: 16 }, (_, i) => String(i + 6).padStart(2, '0') + ':00');   // 6 bis 21 Uhr: das Fenster endet vor Mitternacht oder genau dann
export const START = globalThis.GEBIETE_START.map((g) => g.id);

// Auswahl eines Geräts { schwelle, uhr, gebiete } prüfen; unbekannte Gebiete fallen weg, sonst Falsches → null
export function pruefeWahl(w) {
  if (!w || typeof w !== 'object' || !SCHWELLEN.includes(w.schwelle) || !UHREN.includes(w.uhr) || !Array.isArray(w.gebiete) || w.gebiete.length > MAX_GEBIETE) return null;
  return { schwelle: w.schwelle, uhr: w.uhr, gebiete: [...new Set(w.gebiete)].filter((id) => typeof id === 'string' && KATALOG.has(id)) };
}
// Abruf-Adresse bei Open-Meteo: gleiche Punkte und Höhen wie die Zahl „Berg“ in der App
export function abrufAdresse(ids, basis = 'https://api.open-meteo.com') {
  const g = ids.map((id) => KATALOG.get(id)), l = (k) => g.map((x) => x[k]).join(',');
  return `${basis}/v1/forecast?latitude=${l('lat')}&longitude=${l('lon')}&elevation=${l('berg')}&forecast_days=3&timezone=GMT&timeformat=unixtime&hourly=snowfall,temperature_2m`;
}
// Antwort → Map Gebiet → { t0, berg[] }
export function reihen(ids, antwort) {
  const a = Array.isArray(antwort) ? antwort : [antwort]; if (a.length !== ids.length) throw new Error('Wetterdienst: unvollständige Antwort');
  return new Map(ids.map((id, i) => { const h = a[i].hourly; return [id, { t0: h.time[0], berg: h.snowfall.map((s, k) => Schnee.neuschnee(s, h.temperature_2m[k])) }]; }));
}
// Mitteilung für ein Gerät oder null, wenn kein Gebiet die Schwelle erreicht. Verglichen wird die gerundete Zahl, die auch die App zeigt.
export function nachricht(wahl, werte, sek) {
  const f = Schnee.fenster('kommt', 1, sek), viel = [];
  for (const id of wahl.gebiete) { const d = werte.get(id), cm = d ? Schnee.summe(d.t0, d.berg, f.von, f.bis) : null; if (cm != null && Math.round(cm) >= wahl.schwelle) viel.push([KATALOG.get(id).kurz, cm]); }
  if (!viel.length) return null;
  viel.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  const n = ([name, cm]) => `${name} ${Math.round(cm)} cm`, rest = viel.length - 4;
  return { titel: 'Neuschnee: ' + n(viel[0]), text: `Nächste 24 Stunden am Berg: ${viel.slice(0, 4).map(n).join(', ')}${rest > 0 ? ` und ${rest} ${rest === 1 ? 'weiteres' : 'weitere'}` : ''}.` };
}
