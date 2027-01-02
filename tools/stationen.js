/* stationen.js – gemessene Schneehöhe je Skigebiet aus offenen Stationsdaten. Läuft bei GitHub nach karten.js.
   Aufruf: node tools/stationen.js <Zielordner> [Adresse der laufenden App]
   Je Gebiet gilt die nächste Station auf passender Höhe; umgerechnet oder gemittelt wird nichts. Rohdaten, von den Diensten nicht geprüft. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const STD = 3600, WEIT = 12, FRISCH = 24 * STD, FRISCH_DWD = 84 * STD;   // km; der DWD liefert Tageswerte erst am übernächsten Tag
const TIROL = 'https://lawine.tirol.gv.at/data/produkte/ogd.geojson', SLF = 'https://measurement-api.slf.ch/public/api/';
const SALZBURG = 'https://lawinen.at/smet/sbg/stations_sbg.geojson';
const GEO = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min', DWD = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/kl/recent/';

async function holen(url) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(40000), headers: { 'user-agent': 'powder-karten' } }); if (r.status === 404) return null; if (!r.ok) throw new Error('Antwort ' + r.status); return Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i >= 3) throw new Error(url.slice(0, 90) + ': ' + e.message); await new Promise((f) => setTimeout(f, 1500 * i)); }
  }
}
const json = async (url, hol) => { const b = await hol(url); if (!b) throw new Error('fehlt: ' + url.slice(0, 90)); return JSON.parse(b); };
const sek = (t) => Math.floor(Date.parse(t) / 1000);
const hoehe = (v) => typeof v === 'number' && v >= -5 && v <= 900 ? Math.max(0, Math.round(v)) : null;   // knapp unter 0 ist Messrauschen auf aperem Boden

// ---------- Quellen: je eine Liste { name, lat, lon, hoehe, cm, zeit } ----------
async function tirol(hol) {
  return (await json(TIROL, hol)).features.map((f) => { const p = f.properties, c = f.geometry.coordinates; return { name: p.name, lat: c[1], lon: c[0], hoehe: c[2], cm: hoehe(p.HS), zeit: sek(p.date) }; });
}
async function slf(hol) {
  const teile = await Promise.all(['imis', 'study-plot'].map(async (art) => {
    const [orte, werte] = await Promise.all([json(SLF + art + '/stations', hol), json(SLF + art + '/measurements', hol)]), je = new Map();
    for (const w of werte) if (hoehe(w.HS) !== null) { const l = je.get(w.station_code) || []; l.push({ v: w.HS, t: sek(w.measure_date) }); je.set(w.station_code, l); }
    return orte.filter((o) => je.has(o.code)).map((o) => {   // Mittlerer der letzten fünf Werte: einzelne Ausreißer fallen heraus
      const l = je.get(o.code).sort((a, b) => b.t - a.t).slice(0, 5), neu = l[0].t, v = l.filter((x) => neu - x.t <= 3 * STD).map((x) => x.v).sort((a, b) => a - b);
      return { name: o.label, lat: o.lat, lon: o.lon, hoehe: o.elevation, cm: hoehe(v[v.length >> 1]), zeit: neu };
    });
  }));
  return teile.flat();
}
async function geosphere(hol) {
  const orte = new Map((await json(GEO + '/metadata', hol)).stations.map((s) => [String(s.id), s]));
  const j = await json(GEO + '?parameters=SCHNEE&station_ids=' + [...orte.keys()].join(','), hol);
  return j.features.map((f) => {
    const o = orte.get(String(f.properties.station)), d = f.properties.parameters.SCHNEE.data; let i = d.length - 1; while (i >= 0 && hoehe(d[i]) === null) i--;
    return o && i >= 0 ? { name: schoen(o.name), lat: o.lat, lon: o.lon, hoehe: o.altitude, cm: hoehe(d[i]), zeit: sek(j.timestamps[i]) } : null;
  }).filter(Boolean);
}
// Frei sind nur die eigenen Stationen des Landes (Impressum lawine.salzburg.at); in der Datei stehen auch die anderer Betreiber
async function salzburg(hol) {
  const l = (await json(SALZBURG, hol)).features.filter((f) => f.properties.operator === 'LWD Salzburg'); if (!l.length) throw new Error('Salzburg: keine eigene Station erkannt');
  return l.map((f) => { const p = f.properties, c = f.geometry.coordinates; return { name: umlaute(p.name || ''), lat: c[1], lon: c[0], hoehe: c[2], cm: typeof p.HS === 'number' ? hoehe(p.HS * 100) : null, zeit: sek(p.date) }; });   // Schneehöhe in Metern
}
// Salzburg schreibt ohne Umlaute. Nur bekannte Wörter (Liste vom 02.01.2027): blindes Ersetzen machte aus „Bauer“ „Baür“
const UMLAUT = [[/hoehe/gi, 'höhe'], [/koenig/gi, 'könig'], [/huette/gi, 'hütte'], [/waend/gi, 'wänd'], [/zwoelf/gi, 'zwölf']];
const umlaute = (s) => UMLAUT.reduce((t, [von, zu]) => t.replace(von, (m) => m[0] === m[0].toUpperCase() ? zu[0].toUpperCase() + zu.slice(1) : zu), s);
const schoen = (s) => s.toLowerCase().replace(/(^|[\s/.\-(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());   // GeoSphere schreibt alles groß
function entpacken(b, muster) {   // eine Datei aus einem ZIP
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('kein ZIP');
  for (let n = b.readUInt16LE(e + 10), p = b.readUInt32LE(e + 16); n--;) {
    const lang = b.readUInt16LE(p + 28), name = b.toString('latin1', p + 46, p + 46 + lang);
    if (muster.test(name)) { const k = b.readUInt32LE(p + 42), von = k + 30 + b.readUInt16LE(k + 26) + b.readUInt16LE(k + 28), roh = b.subarray(von, von + b.readUInt32LE(p + 20)); return (b.readUInt16LE(p + 10) ? zlib.inflateRawSync(roh) : roh).toString('latin1'); }
    p += 46 + lang + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  throw new Error('Datei fehlt im ZIP');
}
async function dwd(hol, gebiete, jetzt) {   // je Station eine Datei: nur die holen, die für ein Gebiet in Frage kommen
  const liste = await hol(DWD + 'KL_Tageswerte_Beschreibung_Stationen.txt'); if (!liste) throw new Error('DWD: Stationsliste fehlt');
  const orte = liste.toString('latin1').split('\n').map((z) => /^(\d{5}) (\d{8}) (\d{8})\s+(-?\d+)\s+([\d.]+)\s+([\d.]+) (.{40})/.exec(z)).filter(Boolean)
    .map((m) => ({ nr: m[1], bis: sek(m[3].replace(/(....)(..)(..)/, '$1-$2-$3')), hoehe: +m[4], lat: +m[5], lon: +m[6], name: m[7].trim() }))
    .filter((o) => jetzt - o.bis < 10 * 86400 && gebiete.some((g) => passt(g, o))), aus = [];
  if (!orte.length) throw new Error('DWD: keine Station erkannt');
  let kaputt = 0; await Promise.all(Array.from({ length: 6 }, async () => {
    while (orte.length) {
      const o = orte.shift(); try {
        const b = await hol(DWD + 'tageswerte_KL_' + o.nr + '_akt.zip'); if (!b) continue;
        const z = entpacken(b, /^produkt_klima_tag/).trim().split('\n').map((x) => x.split(';').map((y) => y.trim())), s = z[0].indexOf('SHK_TAG'), d = z[0].indexOf('MESS_DATUM'); if (s < 0 || d < 0) throw new Error('Spalte fehlt');
        const l = z.slice(1).reverse().find((x) => hoehe(+x[s]) !== null && x[s] !== ''); if (l) aus.push({ name: o.name, lat: o.lat, lon: o.lon, hoehe: o.hoehe, cm: hoehe(+l[s]), zeit: sek(l[d].replace(/(....)(..)(..)/, '$1-$2-$3') + 'T06:00:00Z'), tag: true });
      } catch (e) { kaputt++; console.log('::warning::DWD-Station ' + o.nr + ': ' + e.message); }
    }
  }));
  if (kaputt && !aus.length) throw new Error('DWD: keine Station lesbar'); return aus;
}
const QUELLEN = { tirol, salzburg, slf, geosphere, dwd };

// ---------- Zuordnung ----------
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.32 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180));
// Höchstens 12 km entfernt und in der oberen Hälfte des Gebiets: eine Talstation sagt nichts über die Piste
const passt = (g, s) => s.hoehe >= (g.tal + g.berg) / 2 - 50 && s.hoehe <= g.berg + 200 && km(g, s) <= WEIT;
// Abgeblasene oder defekte Stationen: ringsum liegt Schnee, nur hier fast nichts (oder ein Vielfaches). Braucht vier Nachbarn auf ähnlicher Höhe.
function auffaellig(s, alle) {
  const v = alle.filter((x) => x !== s && Math.abs(x.hoehe - s.hoehe) < 350 && km(x, s) < 25).map((x) => x.cm).sort((a, b) => a - b), m = v[v.length >> 1];
  return v.length >= 4 && m >= 30 && (s.cm < m / 4 || s.cm > m * 3);
}
// Zwei am selben Ort, und die eine meldet mehr als doppelt so viel wie die andere: keine gilt, welche stimmt, ist nicht zu sehen (Wildkogel, 31.12.2026: 167 und 60 cm).
// Erst nach auffaellig(), sonst risse eine defekte ihren guten Zwilling mit; Werte mit über 12 Stunden Abstand sind nicht vergleichbar.
const widerspruch = (s, alle) => alle.some((x) => x !== s && Math.abs(x.hoehe - s.hoehe) <= 100 && km(x, s) <= 1 && Math.abs(x.zeit - s.zeit) <= 12 * STD && Math.max(x.cm, s.cm) >= 30 && Math.max(x.cm, s.cm) > 2 * Math.min(x.cm, s.cm));
function zuordnen(gebiete, stationen, jetzt) {
  const frisch = stationen.filter((s) => s.name && s.cm !== null && [s.lat, s.lon, s.hoehe, s.zeit].every(Number.isFinite) && s.zeit <= jetzt + STD && jetzt < s.zeit + (s.tag ? FRISCH_DWD : FRISCH)), heil = frisch.filter((s) => !auffaellig(s, frisch)), gut = heil.filter((s) => !widerspruch(s, heil)), aus = {};
  for (const g of gebiete) {
    let b = null, weit = Infinity; for (const s of gut) if (passt(g, s)) { const d = km(g, s); if (d < weit) { b = s; weit = d; } }
    if (b) aus[g.id] = { name: b.name, hoehe: Math.round(b.hoehe), km: Math.round(weit), cm: b.cm, zeit: b.zeit, bis: b.zeit + (b.tag ? FRISCH_DWD : FRISCH), quelle: b.quelle, ...(b.tag ? { tag: true } : {}) };
  }
  return aus;
}
// Eine Quelle, die hängt, gilt nach 75 Sekunden als ausgefallen: der ganze Schritt hat bei GitHub nur 3 Minuten
function mitFrist(arbeit, ms) { let t; return Promise.race([arbeit, new Promise((_, f) => { t = setTimeout(() => f(new Error('keine Antwort in ' + ms / 1000 + ' s')), ms); })]).finally(() => clearTimeout(t)); }
async function rechnen(gebiete, hol, jetzt, alt = {}, frist = 75e3) {
  const weg = [], alle = [];
  await Promise.all(Object.keys(QUELLEN).map(async (q) => { try { for (const s of await mitFrist(QUELLEN[q](hol, gebiete, jetzt), frist)) alle.push({ ...s, quelle: q }); } catch (e) { weg.push(q); console.log('::warning::Stationen ' + q + ' fehlen: ' + e.message); } }));
  const neu = zuordnen(gebiete, alle, jetzt);   // fällt eine Quelle aus, gelten ihre letzten Werte weiter, solange sie frisch sind
  for (const g of gebiete) { const a = alt[g.id]; if (a && weg.includes(a.quelle) && jetzt < a.bis) neu[g.id] = a; }
  return { stand: jetzt, gebiete: neu, weg };
}
function katalog() { const w = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../gebiete.js'), 'utf8'))(w); return w; }
async function los(ziel, adresse) {
  const jetzt = Math.floor(Date.now() / 1000); let alt = {};
  if (adresse) try { const b = await holen(adresse + 'karten/stationen.json?t=' + jetzt); if (b) alt = JSON.parse(b).gebiete || {}; } catch (e) { console.log('::warning::Alte Stationswerte nicht lesbar: ' + e.message); }
  const w = katalog(), r = await rechnen(w.GEBIETE_KATALOG, holen, jetzt, alt), { weg, ...aus } = r;
  fs.mkdirSync(path.join(ziel, 'karten'), { recursive: true }); fs.writeFileSync(path.join(ziel, 'karten/stationen.json'), JSON.stringify(aus));
  console.log(Object.keys(r.gebiete).length + ' von ' + w.GEBIETE_KATALOG.length + ' Gebieten mit Messstation, Startgebiete:');
  for (const g of w.GEBIETE_START) { const s = r.gebiete[g.id]; console.log('  ' + g.kurz.padEnd(18) + (s ? s.cm + ' cm, ' + s.name + ', ' + s.hoehe + ' m, ' + s.km + ' km, ' + s.quelle + ', ' + new Date(s.zeit * 1000).toISOString().slice(0, 16) : '–')); }
}
module.exports = { rechnen, zuordnen, passt, hoehe, entpacken, schoen, umlaute, QUELLEN, FRISCH, FRISCH_DWD };
if (require.main === module) los(process.argv[2], process.argv[3]).then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
