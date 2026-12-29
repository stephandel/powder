// Rechenwerk der Farbflächen ohne Netz: node --test tests/karten.test.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const K = require('../tools/karten.js'), lesen = require('../tools/grib.js'), S = require('../schnee.js');
const JETZT = Date.parse('2026-12-28T06:20:00+01:00') / 1000, STD = 3600;
const stueck = (von, std, cm) => ({ von, bis: von + std * STD, cm: new Float32Array(K.N).fill(cm), l: new Float32Array(K.N).fill(1) });

test('DWD-Datei wird vollständig entpackt', () => {
  const r = lesen(fs.readFileSync(path.join(__dirname, 'fixturen/snow_con.grib2')));
  assert.equal(r.werte.length, 542040); assert.equal(r.belegt, r.m); assert.ok(r.rest >= 0 && r.rest < 8);
  let max = 0; for (const v of r.werte) { assert.ok(!(v < 0)); if (v > max) max = v; } assert.ok(max > 0.5 && max < 20, 'max ' + max);
});
test('abgeschnittene DWD-Datei fällt auf', () => {
  const b = fs.readFileSync(path.join(__dirname, 'fixturen/snow_con.grib2')); assert.throws(() => lesen(b.subarray(0, 40000)));
});
test('Plan: Fenster wie in der App, Tage ab Mitternacht', () => {
  const p = K.plan(JETZT); assert.equal(p.length, 26);
  for (const x of p) assert.deepEqual([x.von, x.bis], Object.values(x.art === 'tag' ? S.tagFenster(JETZT, x.n) : S.fenster(x.art, x.n, JETZT)), x.art + x.n);
});
test('Stücke zählen anteilig, Lücken fallen auf', () => {
  const p = { von: 1000 * STD, bis: 1024 * STD }; for (let h = 998; h < 1026; h += 3) K.dazu(p, stueck(h * STD, 3, 3));
  assert.ok(Math.abs(p.cm[5] - 24) < 1e-3); assert.equal(K.vollstaendig(p), true);
  const q = { von: 1000 * STD, bis: 1024 * STD }; for (let h = 1000; h < 1018; h += 3) K.dazu(q, stueck(h * STD, 3, 3)); assert.equal(K.vollstaendig(q), false);
});
test('Speicherform hält die Werte auf wenige Prozent', () => {
  for (const v of [0, 1, 4.9, 33, 120, 400]) assert.ok(Math.abs(K.auspacken(K.packen(v)) - v) <= 0.05 + Math.sqrt(v) / 11, String(v));
  const s = stueck(0, 3, 12.3); s.cm[7] = 50; const r = K.stueckLesen(K.stueckPacken(s), 0); assert.ok(Math.abs(r.cm[7] - 50) < 0.7 && Math.abs(r.l[7] - 1) < 0.1);
  assert.throws(() => K.stueckLesen(zlib.gzipSync(Buffer.alloc(9)), 0));
});
test('Gitter: gleichmäßiges Feld bleibt gleichmäßig, Ort stimmt', () => {
  const lat = [], lon = []; for (let a = 43.8; a < 51; a += 0.05) for (let o = 5; o < 18; o += 0.07) { lat.push(a); lon.push(o); }
  const nz = K.netz(lat, lon, 11), eins = K.flaeche(new Float32Array(lat.length).fill(7), nz), la = K.flaeche(Float32Array.from(lat), nz);
  assert.ok(Math.abs(eins[0] - 7) < 1e-3 && Math.abs(eins[K.N - 1] - 7) < 1e-3); assert.ok(Math.abs(la[0] - K.G.n) < 0.05 && Math.abs(la[K.N - 1] - K.G.s) < 0.05);
});
test('Kartenverzeichnis fehlt: nur eine App vor Build 5 gilt als erster Lauf, sonst Abbruch', async () => {
  const echt = global.fetch, os = require('node:os'); const probe = async (build) => { const rufe = []; global.fetch = async (u) => { rufe.push(u); if (u.includes('version.js')) return new Response('var PW_VERSION = { app: "0", build: ' + build + ' };'); if (u.includes('index.json')) return new Response('', { status: 404 }); return new Response('', { status: 404 }); };
    const e = await K.los(fs.mkdtempSync(path.join(os.tmpdir(), 'powder-')), 'http://app/').catch((x) => x); return { e, dwd: rufe.some((u) => u.includes('dwd.de')) }; };
  try { const alt = await probe(4), neu = await probe(5); assert.equal(alt.dwd, true); assert.equal(neu.dwd, false); assert.match(neu.e.message, /Schutz des Gesammelten/); } finally { global.fetch = echt; }
});
