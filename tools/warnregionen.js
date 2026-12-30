/* warnregionen.js – ordnet jedem Skigebiet die amtliche Lawinen-Warnregion zu und schreibt ../warnregionen.js und die Grenzen für die Karte (../warnflaechen.json).
   Von Hand vor jedem Winter: node tools/warnregionen.js   Grenzen und Namen: EAWS (regions.avalanches.org, CC0). */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const BASIS = 'https://regions.avalanches.org/', UMKREIS = 3;   // km: große Gebiete reichen über den Punkt in unserer Liste hinaus
const ring = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
const drin = (g, x, y) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some((p) => ring(p[0], x, y) && !p.slice(1).some((l) => ring(l, x, y)));
const rahmen = new WeakMap();   // Rechteck je Region: spart fast alle genauen Prüfungen
function imRahmen(f, x, y) {
  let r = rahmen.get(f); if (!r) { r = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) for (const [a, b] of p[0]) { r[0] = Math.min(r[0], a); r[1] = Math.min(r[1], b); r[2] = Math.max(r[2], a); r[3] = Math.max(r[3], b); } rahmen.set(f, r); }
  return x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
}
function gueltige(geo, tag) { return geo.features.filter((f) => (!f.properties.end_date || f.properties.end_date > tag) && (!f.properties.start_date || f.properties.start_date <= tag)); }
// Erste Region = die am Punkt des Gebiets, danach die im Umkreis
function regionenVon(g, regionen) {
  const bei = (lat, lon) => regionen.filter((f) => imRahmen(f, lon, lat) && drin(f.geometry, lon, lat)).map((f) => f.properties.id), aus = new Set(bei(g.lat, g.lon));
  for (const r of [UMKREIS / 2, UMKREIS]) for (let w = 0; w < 360; w += 15) { const a = w * Math.PI / 180; for (const id of bei(g.lat + r * Math.cos(a) / 111.2, g.lon + r * Math.sin(a) / (111.32 * Math.cos(g.lat * Math.PI / 180)))) aus.add(id); }
  return { am: bei(g.lat, g.lon)[0] || null, alle: [...aus] };
}
// ---------- Grenzen für die Karte ----------
const LAENDER = /^(AT-07|AT-05|AT-08|CH-|DE-BY)/, FEIN = 1000, TOLERANZ = 0.0015;   // Grad, gut 100 m: für die Übersicht, nicht fürs Gelände. Bei 0.0025 lagen 4 von 570 Gebieten in der Nachbarfläche
// Nachbarn teilen sich dieselben Punkte. Vereinfacht wird darum je Grenzstück zwischen zwei Knoten, in beiden Regionen gleich: so entstehen innerhalb eines Warndienstes weder Lücken noch Überlappungen (zwischen den Diensten passen schon die Originallinien nicht genau)
function vereinfachen(features, tol = TOLERANZ) {
  const nach = new Map(), fertig = new Map(), k = (p) => p.join(), teile = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
  for (const f of features) for (const r of teile(f.geometry).flat()) for (let i = 0; i < r.length - 1; i++) for (const [a, b] of [[r[i], r[i + 1]], [r[i + 1], r[i]]]) { if (!nach.has(k(a))) nach.set(k(a), new Set()); nach.get(k(a)).add(k(b)); }
  const knoten = (p) => nach.get(k(p)).size > 2;
  function duenn(l) {   // Douglas-Peucker
    if (l.length < 3) return l; const [a, b] = [l[0], l.at(-1)], c = Math.cos(47 * Math.PI / 180), dx = (b[0] - a[0]) * c, dy = b[1] - a[1], q = dx * dx + dy * dy; let weit = 0, wo = 0;
    for (let i = 1; i < l.length - 1; i++) { const px = (l[i][0] - a[0]) * c, py = l[i][1] - a[1], t = q ? Math.max(0, Math.min(1, (px * dx + py * dy) / q)) : 0, d = Math.hypot(px - t * dx, py - t * dy); if (d > weit) { weit = d; wo = i; } }
    return weit <= tol ? [a, b] : [...duenn(l.slice(0, wo + 1)), ...duenn(l.slice(wo)).slice(1)];
  }
  function stueck(l) {   // unabhängig von der Laufrichtung
    const um = k(l[0]) > k(l.at(-1)) || (k(l[0]) === k(l.at(-1)) && k(l[1]) > k(l.at(-2))), v = um ? l.slice().reverse() : l, s = v.map(k).join(';'); if (!fertig.has(s)) fertig.set(s, duenn(v)); const d = fertig.get(s); return um ? d.slice().reverse() : d;
  }
  function ring(r) {
    const o = r.slice(0, -1); let start = o.findIndex(knoten); if (start < 0) start = o.reduce((m, p, i) => (k(p) < k(o[m]) ? i : m), 0);
    const l = [...o.slice(start), ...o.slice(0, start), o[start]], aus = []; let von = 0;
    for (let i = 1; i < l.length; i++) if (i === l.length - 1 || knoten(l[i])) { aus.push(...stueck(l.slice(von, i + 1)).slice(0, -1)); von = i; }
    const e = aus.map(([x, y]) => [Math.round(y * FEIN), Math.round(x * FEIN)]).filter((p, i, a) => k(p) !== k(a[(i + a.length - 1) % a.length])); return e.length >= 3 ? e : null;
  }
  // je Region: Vielecke aus Ringen (erster außen, weitere Löcher); Ring = Breite, Länge in Tausendstel Grad, ab dem zweiten Punkt nur der Abstand zum vorigen
  return Object.fromEntries(features.map((f) => [f.properties.id, teile(f.geometry).map((p) => p.map(ring)).filter((p) => p[0]).map((p) => p.filter(Boolean).map((r) => r.flatMap(([a, b], i) => (i ? [a - r[i - 1][0], b - r[i - 1][1]] : [a, b]))))]));
}
async function los() {
  const hol = async (d) => { const r = await fetch(BASIS + d); if (!r.ok) throw new Error(d + ' ' + r.status); return r.json(); };
  const [geo, namen] = await Promise.all([hol('micro-regions.geojson'), hol('micro-regions_names/de.json')]), w = {}, tag = new Date().toISOString().slice(0, 10);
  new Function('window', fs.readFileSync(path.join(__dirname, '../gebiete.js'), 'utf8'))(w);
  const regionen = gueltige(geo, tag), gebiet = {}, name = {};
  for (const g of w.GEBIETE_KATALOG) { const r = regionenVon(g, regionen); if (!r.am) continue; gebiet[g.id] = [r.am, ...r.alle.filter((x) => x !== r.am)]; for (const x of gebiet[g.id]) name[x] = namen[x] || ''; }
  fs.writeFileSync(path.join(__dirname, '../warnregionen.js'), '/* Erzeugt von tools/warnregionen.js am ' + tag + '. Skigebiet → Lawinen-Warnregionen (erste: am Ort, weitere: im Umkreis von ' + UMKREIS + ' km). Quelle: EAWS, CC0. */\n(function (w) {\n  w.WARNREGIONEN = ' + JSON.stringify(gebiet) + ';\n  w.WARNREGION_NAMEN = ' + JSON.stringify(name) + ';\n})(typeof window !== \'undefined\' ? window : globalThis);\n');
  const k = regionen.filter((f) => LAENDER.test(f.properties.id)), v = vereinfachen(k), flaechen = Object.fromEntries(Object.entries(v).map(([id, p]) => [id, { n: namen[id] || '', p }]));
  fs.writeFileSync(path.join(__dirname, '../warnflaechen.json'), JSON.stringify({ stand: tag, quelle: 'EAWS, CC0', regionen: flaechen })); console.log(k.length + ' Regionen für die Karte');
  console.log(Object.keys(gebiet).length + ' von ' + w.GEBIETE_KATALOG.length + ' Gebieten zugeordnet'); for (const g of w.GEBIETE_START) console.log(g.kurz.padEnd(18), (gebiet[g.id] || ['–']).map((x) => x + ' ' + (name[x] || '')).join(' | '));
}
module.exports = { regionenVon, gueltige, vereinfachen };
if (require.main === module) los().catch((e) => { console.error(e.message); process.exit(1); });
