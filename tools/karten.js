/* karten.js – rechnet die farbigen Schneekarten aus den offenen Modelldaten des DWD. Läuft bei GitHub nach Zeitplan.
   Aufruf: node tools/karten.js <Zielordner> [Adresse der laufenden App]
   Der DWD hält nur etwa einen Tag vor. Was gefallen ist, sammelt darum die App selbst: je Modelllauf ein 3-Stunden-Stück.
   Die Stücke liegen bei der App; jeder Lauf übernimmt sie von dort und ergänzt neue. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const lesen = require('./grib.js'), Schnee = require('../schnee.js');
const DWD = 'https://opendata.dwd.de/weather/nwp/v1/m/', STD = 3600, TAG = 86400;
const G = { w: 5.8, e: 17.2, s: 44.3, n: 50.5, b: 1000 };
const my = (la) => Math.asinh(Math.tan(la * Math.PI / 180));
G.h = Math.round(G.b * (my(G.n) - my(G.s)) / ((G.e - G.w) * Math.PI / 180));
const N = G.b * G.h, FELDER = ['SNOW_GSP', 'SNOW_CON', 'TOT_PREC', 'T_2M'];
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 13), schritt = (h) => 'PT' + String(h).padStart(3, '0') + 'H00M.grib2';

// ---------- Netz ----------
// Eine Datei dauert sonst 0,5 bis 3 Sekunden. Hängt eine Verbindung, hilft ein neuer Versuch mehr als langes Warten
async function holen(url, versuche = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(60, 20 * i) * 1000), headers: { 'user-agent': 'powder-karten' } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('Antwort ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (i >= versuche) throw new Error(url + ': ' + e.message); console.log('Versuch ' + i + ' ' + url.slice(-90) + ': ' + e.message); await new Promise((f) => setTimeout(f, 1500 * i)); }
  }
}
async function reihum(liste, n, tun) { const l = liste.slice(); await Promise.all(Array.from({ length: n }, async () => { while (l.length) await tun(l.shift()); })); }
async function ordner(p) { const b = await holen(DWD + p); return b ? [...b.toString().matchAll(/href="([^"./][^"]*)"/g)].map((m) => decodeURIComponent(m[1]).replace(/\/$/, '')) : []; }
const datei = (modell, feld, lauf, h) => modell + '/p/' + feld + '/r/' + encodeURIComponent(iso(lauf) + ':00') + '/s/' + (h == null ? '' : schritt(h));
const laeufe = async (modell) => (await ordner(modell + '/p/SNOW_GSP/r/')).map((x) => Date.parse(x + ':00Z') / 1000).filter(Boolean).sort((a, b) => b - a);
async function fertigBis(modell, lauf, h) { return (await Promise.all(FELDER.map((f) => ordner(datei(modell, f, lauf))))).every((l) => l.includes(schritt(h))); }
async function neuesterLauf(modell, h) { for (const l of await laeufe(modell)) if (await fertigBis(modell, l, h)) return l; throw new Error(modell + ': kein vollständiger Lauf'); }
async function feld(modell, f, lauf, h) { const b = await holen(DWD + datei(modell, f, lauf, h)); if (!b) throw new Error('fehlt: ' + datei(modell, f, lauf, h)); const r = lesen(b); if (r.rest < 0 || r.rest > 7 || r.belegt !== r.m) throw new Error('beschädigt: ' + datei(modell, f, lauf, h)); return r.werte; }

// ---------- Modellgitter (Dreiecke) → Kartenpunkte ----------
// Gewichtetes Mittel der Zellen im Umkreis; weite = Umkreis in km, etwas größer als der Zellabstand
function netz(lat, lon, weite) {
  const kx = 111.32 * Math.cos(47.4 * Math.PI / 180), ky = 111.32, nx = Math.ceil((G.e - G.w) * kx / weite) + 4, ny = Math.ceil((G.n - G.s) * ky / weite) + 4, faecher = new Map();
  const X = (lo) => (lo - G.w) * kx, Y = (la) => (la - G.s) * ky;
  for (let i = 0; i < lat.length; i++) {
    const a = Math.floor(X(lon[i]) / weite) + 2, b = Math.floor(Y(lat[i]) / weite) + 2; if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
    const k = b * nx + a; let f = faecher.get(k); if (!f) faecher.set(k, f = []); f.push(i);
  }
  const ab = new Uint32Array(N + 1), zelle = [], gew = [];
  for (let y = 0, o = 0; y < G.h; y++) {
    const la = Math.atan(Math.sinh(my(G.n) - (y + 0.5) / G.h * (my(G.n) - my(G.s)))) * 180 / Math.PI, py = Y(la), b = Math.floor(py / weite) + 2;
    for (let x = 0; x < G.b; x++, o++) {
      const px = (x + 0.5) / G.b * (G.e - G.w) * kx, a = Math.floor(px / weite) + 2, von = gew.length; let s = 0;
      for (let v = b - 1; v <= b + 1; v++) for (let u = a - 1; u <= a + 1; u++) for (const i of faecher.get(v * nx + u) || []) {
        const d = Math.hypot(X(lon[i]) - px, Y(lat[i]) - py) / weite; if (d < 1) { const w = (1 - d) ** 2; zelle.push(i); gew.push(w); s += w; }
      }
      if (!s) throw new Error('Kartenpunkt ohne Modellwert'); for (let j = von; j < gew.length; j++) gew[j] /= s; ab[o + 1] = gew.length;
    }
  }
  return { ab, zelle: Uint32Array.from(zelle), gew: Float32Array.from(gew) };
}
function flaeche(w, nz) { const aus = new Float32Array(N); for (let o = 0; o < N; o++) { let s = 0; for (let j = nz.ab[o]; j < nz.ab[o + 1]; j++) s += (w[nz.zelle[j]] || 0) * nz.gew[j]; aus[o] = s; } return aus; }
const WEITE = { 'icon-d2': 3.7, 'icon-eu': 11, icon: 22 }, netze = {};
async function netzVon(modell, lauf) { return netze[modell] || (netze[modell] = (async () => netz(await feld(modell, 'CLAT', lauf, 0), await feld(modell, 'CLON', lauf, 0), WEITE[modell]))()); }

// Umrechnung auf die echte Geländehöhe: Das Modell kennt nur geglättete Berge. Temperatur um 0,65 °C je 100 m verschieben,
// danach den Schneeanteil des Niederschlags; die Niederschlagsmenge selbst bleibt, wie das Modell sie rechnet.
let gelaende = null;
function hoehen() { if (!gelaende) { const b = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'hoehe.gz'))); if (b.length !== N) throw new Error('hoehe.gz passt nicht zur Karte'); gelaende = Float32Array.from(b, (v) => v * 20); } return gelaende; }
const anteilSchnee = (t) => Math.max(0, Math.min(1, (2 - t) / 1.5));   // ab 2 °C Regen, bis 0,5 °C Schnee
function verfeinern(schnee, regen, grad, modellhoehe, echt) {   // Liter, Liter, °C, m, m → { cm, l }
  const p = schnee + regen; if (p <= 0) return { cm: 0, l: 0 };
  const t = grad - 0.0065 * (echt - modellhoehe), a = Math.max(0, Math.min(1, schnee / p + anteilSchnee(t) - anteilSchnee(grad)));
  return { cm: Schnee.neuschnee(p * a * 0.7, t), l: p * (1 - a) };
}
const modellhoehen = {};
async function ersterErfolg(liste, holen) { let f; for (const x of liste) try { return await holen(x); } catch (e) { f = e; } throw f; }
// Die Geländehöhe eines Modells ist in jedem Lauf gleich: fehlt sie in einem, gilt die aus einem anderen
function hoeheVon(modell, lauf, nz) { return modellhoehen[modell] || (modellhoehen[modell] = (async () => flaeche(await ersterErfolg([lauf, ...(await laeufe(modell)).filter((l) => l !== lauf)], (l) => feld(modell, 'HSURF', l, 0)), nz))()); }

// Aus den aufsummierten Feldern eines Laufs die Mengen zwischen zwei Zeitschritten: Schnee in cm, Regen in Litern
async function abschnitte(modell, lauf, schritte, tun) {
  const nz = await netzVon(modell, lauf), hm = await hoeheVon(modell, lauf, nz), echt = hoehen(); let vor = null;
  for (const h of schritte) {
    const [gsp, con, ges, t] = await Promise.all(FELDER.map((f) => feld(modell, f, lauf, h)));
    if (vor) {
      const w = new Float32Array(gsp.length), l = new Float32Array(gsp.length), g = new Float32Array(gsp.length);
      for (let i = 0; i < gsp.length; i++) { w[i] = Math.max(0, gsp[i] + con[i] - vor.gsp[i] - vor.con[i]) || 0; l[i] = Math.max(0, ges[i] - vor.ges[i] - w[i]) || 0; g[i] = (t[i] + vor.t[i]) / 2 - 273.15; }
      const W = flaeche(w, nz), L = flaeche(l, nz), T = flaeche(g, nz);
      for (let o = 0; o < N; o++) { const r = verfeinern(W[o], L[o], T[o], hm[o], echt[o]); W[o] = r.cm; L[o] = r.l; }
      await tun({ von: lauf + vor.h * STD, bis: lauf + h * STD, cm: W, l: L });
    }
    vor = { h, gsp, con, ges, t };
  }
}

// ---------- Speicherform: Wurzel × 12 in einem Byte, 1 bis 450 ----------
const packen = (v) => Math.min(255, Math.round(Math.sqrt(Math.max(0, v)) * 12)), auspacken = (b) => (b / 12) ** 2;
function stueckPacken(s) { const b = Buffer.alloc(2 * N); for (let i = 0; i < N; i++) { b[i] = packen(s.cm[i]); b[N + i] = packen(s.l[i]); } return zlib.gzipSync(b, { level: 9 }); }
function stueckLesen(buf, von) { const b = zlib.gunzipSync(buf); if (b.length !== 2 * N) throw new Error('Stück hat falsche Größe'); const cm = new Float32Array(N), l = new Float32Array(N); for (let i = 0; i < N; i++) { cm[i] = auspacken(b[i]); l[i] = auspacken(b[N + i]); } return { von, bis: von + 3 * STD, cm, l }; }
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; }
function png(cm, l) {   // Rot = Schnee, Grün = Regen
  const z = 1 + 3 * G.b, roh = Buffer.alloc(z * G.h);
  for (let y = 0, i = 0; y < G.h; y++) { roh[y * z] = 2; for (let x = 0; x < G.b; x++, i++) { const o = y * z + 1 + 3 * x; roh[o] = packen(cm[i]) - (y ? packen(cm[i - G.b]) : 0); roh[o + 1] = packen(l[i]) - (y ? packen(l[i - G.b]) : 0); } }
  const teil = (typ, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(typ, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(G.b, 0); kopf.writeUInt32BE(G.h, 4); kopf[8] = 8; kopf[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), teil('IHDR', kopf), teil('IDAT', zlib.deflateSync(roh, { level: 9 })), teil('IEND', Buffer.alloc(0))]);
}

// ---------- Welche Karten es gibt ----------
function plan(jetzt) {
  const j = Schnee.volleStunde(jetzt), p = [];
  for (let n = 1; n <= 14; n++) p.push({ art: 'gefallen', n, von: j - n * TAG, bis: j });
  for (let n = 1; n <= 7; n++) p.push({ art: 'kommt', n, von: j, bis: j + n * TAG });
  for (let n = 0; n <= 4; n++) p.push({ art: 'tag', n, ...Schnee.tagFenster(j, n) });
  return p;
}
const anteil = (s, p) => Math.max(0, Math.min(s.bis, p.bis) - Math.max(s.von, p.von)) / (s.bis - s.von);
function dazu(p, s) { const a = anteil(s, p); if (!a) return; p.da = (p.da || 0) + a * (s.bis - s.von); if (!p.cm) { p.cm = new Float32Array(N); p.l = new Float32Array(N); } for (let i = 0; i < N; i++) { p.cm[i] += a * s.cm[i]; p.l[i] += a * s.l[i]; } }
const vollstaendig = (p) => (p.da || 0) >= p.bis - p.von - 3 * STD - 1;   // höchstens ein Stück darf fehlen

// ---------- Ablauf ----------
const KARTEN_AB = 5;   // erster Build der App mit Karten
async function uebernehmen(ziel, adresse) {   // Stand der laufenden App holen; ohne ihn ginge das Gesammelte verloren, darum im Zweifel abbrechen
  const frisch = '?t=' + Date.now(), b = await holen(adresse + 'karten/index.json' + frisch);
  if (!b) {
    const v = /build: (\d+)/.exec(await holen(adresse + 'version.js' + frisch) || ''); if (!v || +v[1] >= KARTEN_AB) throw new Error('Kartenverzeichnis der laufenden App fehlt, Abbruch zum Schutz des Gesammelten');
    console.log('Noch keine Karten: erster Lauf'); return { stuecke: [], karten: [] };
  }
  const ix = JSON.parse(b);
  await reihum([...ix.stuecke.map((s) => 'stuecke/' + iso(s) + '.gz'), ...ix.karten.map((k) => k.datei)], 8, async (d) => { const x = await holen(adresse + 'karten/' + d + '?s=' + ix.lauf); if (!x) throw new Error('fehlt in der App: ' + d); fs.writeFileSync(path.join(ziel, d), x); });
  return ix;
}
// Neue 3-Stunden-Stücke holen; ein fehlendes hält die anderen nicht auf und kommt beim nächsten Lauf dran
async function sammeln(ziel, ix, jetzt) {
  const da = new Set(ix.stuecke.filter((s) => s >= jetzt - 15 * TAG));
  await reihum((await laeufe('icon-d2')).filter((l) => !da.has(l)), 2, async (l) => {
    try { if (await fertigBis('icon-d2', l, 3)) await abschnitte('icon-d2', l, [0, 3], (s) => { fs.writeFileSync(path.join(ziel, 'stuecke', iso(l) + '.gz'), stueckPacken(s)); da.add(l); ix.stuecke = [...da].sort((a, b) => a - b); }); }   // sofort ins Verzeichnis: läuft die Frist ab, ist das Stück trotzdem genannt
    catch (e) { console.log('::warning::Stück ' + iso(l) + ' fehlt noch: ' + e.message); }
  });
  ix.stuecke = [...da].sort((a, b) => a - b);
  for (const f of fs.readdirSync(path.join(ziel, 'stuecke'))) if (!ix.stuecke.some((l) => iso(l) + '.gz' === f)) fs.unlinkSync(path.join(ziel, 'stuecke', f));
}
async function rechnen(ziel, ix, jetzt) {
  const p = plan(jetzt), d2 = await neuesterLauf('icon-d2', 48), eu = await neuesterLauf('icon-eu', 120), welt = await neuesterLauf('icon', 180);
  const reihe = (a, b, s) => { const r = []; for (let h = a; h < b; h += s) r.push(h); return r.concat(b); };
  for (const l of ix.stuecke) if (l <= d2) { const s = stueckLesen(fs.readFileSync(path.join(ziel, 'stuecke', iso(l) + '.gz')), l); p.forEach((x) => dazu(x, s)); }
  const add = (s) => p.forEach((x) => dazu(x, s)), endeD2 = d2 + 48 * STD, endeEU = eu + 120 * STD;
  await Promise.all([abschnitte('icon-d2', d2, reihe(3, 48, 3), add), abschnitte('icon-eu', eu, reihe((endeD2 - eu) / STD, 120, 6), add)]);
  await abschnitte('icon', welt, reihe((endeEU - welt) / STD, 180, 12), add);
  const fertig = p.filter(vollstaendig); if (fertig.filter((k) => k.art === 'kommt').length < 5) throw new Error('Vorhersage unvollständig');
  const karten = fertig.map((x) => ({ art: x.art, n: x.n, von: x.von, bis: x.bis, datei: x.art + '-' + x.n + '.png' })), bilder = fertig.map((x) => png(x.cm, x.l));
  for (const f of fs.readdirSync(ziel)) if (f.endsWith('.png')) fs.unlinkSync(path.join(ziel, f));   // erst wenn alles gerechnet ist
  karten.forEach((k, i) => { fs.writeFileSync(path.join(ziel, k.datei), bilder[i]); let m = 0; for (const v of fertig[i].cm) if (v > m) m = v; console.log(k.datei, iso(k.von), '→', iso(k.bis), 'höchstens', Math.round(m), 'cm'); });
  return { stand: Schnee.volleStunde(jetzt), lauf: jetzt.toString(36), laeufe: { d2, eu, welt }, grenzen: G, stuecke: ix.stuecke, karten };   // lauf: neue Adresse je Rechnung, sonst bleiben alte Bilder im Zwischenspeicher
}
// Am 30.12.2026 hing der DWD, ein Lauf brauchte 11 von 15 erlaubten Minuten. Nach der Frist bleiben die alten Karten, damit die App trotzdem veröffentlicht wird.
const FRIST = 6 * 60e3;
function mitFrist(arbeit, ms) { let t; arbeit.catch(() => { }); return Promise.race([arbeit, new Promise((_, f) => { t = setTimeout(() => f(new Error('nicht fertig in ' + ms / 1000 + ' s')), ms); })]).finally(() => clearTimeout(t)); }
async function los(ziel, adresse, frist = FRIST) {
  ziel = path.join(ziel, 'karten'); fs.mkdirSync(path.join(ziel, 'stuecke'), { recursive: true });
  let ix = adresse ? await uebernehmen(ziel, adresse) : { stuecke: [], karten: [] }; const jetzt = Math.floor(Date.now() / 1000);
  try { ix = await mitFrist((async () => { await sammeln(ziel, ix, jetzt); return rechnen(ziel, ix, jetzt); })(), frist); }
  catch (e) { if (!ix.karten.length) throw e; console.log('::warning::Karten nicht erneuert, die alten bleiben, Gesammeltes ist dabei: ' + e.message); }
  fs.writeFileSync(path.join(ziel, 'index.json'), JSON.stringify(ix));
}
module.exports = { holen, ersterErfolg, hoehen, verfeinern, los, G, N, plan, dazu, anteil, vollstaendig, packen, auspacken, stueckPacken, stueckLesen, png, netz, flaeche };
if (require.main === module) los(process.argv[2], process.argv[3]).then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
