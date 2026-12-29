/* warnregionen.js – ordnet jedem Skigebiet die amtliche Lawinen-Warnregion zu und schreibt ../warnregionen.js.
   Von Hand vor jedem Winter: node tools/warnregionen.js   Grenzen und Namen: EAWS (regions.avalanches.org, CC0). */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const BASIS = 'https://regions.avalanches.org/', UMKREIS = 3;   // km: große Gebiete reichen über den Punkt in unserer Liste hinaus
const ring = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
const drin = (g, x, y) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some((p) => ring(p[0], x, y) && !p.slice(1).some((l) => ring(l, x, y)));
function gueltige(geo, tag) { return geo.features.filter((f) => (!f.properties.end_date || f.properties.end_date > tag) && (!f.properties.start_date || f.properties.start_date <= tag)); }
// Erste Region = die am Punkt des Gebiets, danach die im Umkreis
function regionenVon(g, regionen) {
  const bei = (lat, lon) => regionen.filter((f) => drin(f.geometry, lon, lat)).map((f) => f.properties.id), aus = new Set(bei(g.lat, g.lon));
  for (const r of [UMKREIS / 2, UMKREIS]) for (let w = 0; w < 360; w += 15) { const a = w * Math.PI / 180; for (const id of bei(g.lat + r * Math.cos(a) / 111.2, g.lon + r * Math.sin(a) / (111.32 * Math.cos(g.lat * Math.PI / 180)))) aus.add(id); }
  return { am: bei(g.lat, g.lon)[0] || null, alle: [...aus] };
}
async function los() {
  const hol = async (d) => { const r = await fetch(BASIS + d); if (!r.ok) throw new Error(d + ' ' + r.status); return r.json(); };
  const [geo, namen] = await Promise.all([hol('micro-regions.geojson'), hol('micro-regions_names/de.json')]), w = {}, tag = new Date().toISOString().slice(0, 10);
  new Function('window', fs.readFileSync(path.join(__dirname, '../gebiete.js'), 'utf8'))(w);
  const regionen = gueltige(geo, tag), gebiet = {}, name = {};
  for (const g of w.GEBIETE_KATALOG) { const r = regionenVon(g, regionen); if (!r.am) continue; gebiet[g.id] = [r.am, ...r.alle.filter((x) => x !== r.am)]; for (const x of gebiet[g.id]) name[x] = namen[x] || ''; }
  fs.writeFileSync(path.join(__dirname, '../warnregionen.js'), '/* Erzeugt von tools/warnregionen.js am ' + tag + '. Skigebiet → Lawinen-Warnregionen (erste: am Ort, weitere: im Umkreis von ' + UMKREIS + ' km). Quelle: EAWS, CC0. */\n(function (w) {\n  w.WARNREGIONEN = ' + JSON.stringify(gebiet) + ';\n  w.WARNREGION_NAMEN = ' + JSON.stringify(name) + ';\n})(typeof window !== \'undefined\' ? window : globalThis);\n');
  console.log(Object.keys(gebiet).length + ' von ' + w.GEBIETE_KATALOG.length + ' Gebieten zugeordnet'); for (const g of w.GEBIETE_START) console.log(g.kurz.padEnd(18), (gebiet[g.id] || ['–']).map((x) => x + ' ' + (name[x] || '')).join(' | '));
}
module.exports = { regionenVon, gueltige };
if (require.main === module) los().catch((e) => { console.error(e.message); process.exit(1); });
