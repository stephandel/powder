// Rechentests ohne Browser: node --test tests/schnee.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../schnee.js');
require('../gebiete.js');
const sek = (iso) => Date.parse(iso) / 1000;
const JETZT = sek('2026-12-28T06:20:00+01:00');
const T0 = sek('2026-12-14T00:00:00+01:00');
// 720 Stunden lang je 1 cm
const einser = { t0: T0, berg: Array(720).fill(1), tal: Array(720).fill(0.5) };

test('gefallen zählt genau n × 24 Stunden bis zur vollen Stunde, kommt schließt lückenlos an', () => {
  for (const n of [1, 3, 14]) {
    const g = S.fenster('gefallen', n, JETZT), k = S.fenster('kommt', n, JETZT);
    assert.equal(g.bis, sek('2026-12-28T06:00:00+01:00')); assert.equal(k.von, g.bis);
    assert.equal(S.summe(T0, einser.berg, g.von, g.bis), n * 24);
    assert.equal(S.summe(T0, einser.berg, k.von, k.bis), n * 24);
  }
});
test('Stundenwert gehört zur Stunde davor: Wert um 00:00 zählt zum Vortag', () => {
  const w = Array(720).fill(0); w[24] = 7;   // Zeit 15.12. 00:00 = Schneefall 14.12. 23–24 Uhr
  const tage = S.tage({ t0: T0, berg: w }, JETZT);
  assert.equal(tage.find((t) => t.n === -14).cm, 7); assert.equal(tage.find((t) => t.n === -13).cm, 0);
});
test('Heute = bisher + kommt noch', () => {
  const f = S.fenster('heute', 5, JETZT), h = S.volleStunde(JETZT);
  assert.equal(S.summe(T0, einser.berg, f.von, h), 6); assert.equal(S.summe(T0, einser.berg, h, f.bis), 18);
});
test('Zeitumstellung: Tage haben 25 und 23 Stunden', () => {
  const herbst = S.tagFenster(sek('2026-10-25T12:00:00+01:00'), 0), fruehling = S.tagFenster(sek('2027-03-28T12:00:00+02:00'), 0);
  assert.equal(herbst.bis - herbst.von, 25 * 3600); assert.equal(fruehling.bis - fruehling.von, 23 * 3600);
  assert.equal(S.mitternacht(sek('2026-10-20T12:00:00+02:00'), 6), sek('2026-10-26T00:00:00+01:00'));
});
test('fehlende Werte sind nicht null Zentimeter', () => {
  assert.equal(S.summe(T0, [null, null], T0 - 3600, T0 + 7200), null); assert.equal(S.cmText(null), '–'); assert.equal(S.stufe(null), -1);
});
test('Anzeige und Farbstufe passen zusammen', () => {
  assert.deepEqual([0, 0.2, 0.6, 4.6, 19.4, 19.6, 130].map(S.cmText), ['0', '<1', '1', '5', '19', '20', '130']);
  assert.deepEqual([0, 0.2, 0.6, 4.6, 19.4, 19.6, 130].map(S.stufe), [0, 0, 1, 2, 4, 5, 11]);
});
test('Rangliste: meiste cm zuerst, ohne Daten ans Ende', () => {
  const g = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
  const r = S.rangliste(g, { a: { t0: T0, berg: Array(720).fill(0), tal: [] }, c: einser }, S.fenster('kommt', 2, JETZT));
  assert.deepEqual(r.map((x) => x.g.id), ['c', 'a', 'b']); assert.equal(r[0].berg, 48); assert.equal(r[2].berg, null);
});
test('stärkster Tag liegt im Fenster', () => {
  const w = Array(720).fill(0); w[14 * 24 + 72 + 10] = 30; w[14 * 24 + 240] = 99;
  const b = S.staerksterTag([{ id: 'x', name: 'x' }], { x: { t0: T0, berg: w } }, 5, JETZT);
  assert.equal(b.cm, 30); assert.equal(b.n, 3);
  assert.equal(S.staerksterTag([{ id: 'x' }], { x: { t0: T0, berg: Array(720).fill(0) } }, 5, JETZT), null);
});
test('Bündel verlieren kein Gebiet und zeigen den höchsten Wert', () => {
  const b = S.buendeln([{ x: 0, y: 0, cm: 3 }, { x: 10, y: 0, cm: 9 }, { x: 200, y: 0, cm: 1 }], 40);
  assert.equal(b.length, 2); assert.equal(b[0].cm, 9); assert.equal(b.reduce((s, x) => s + x.punkte.length, 0), 3);
});
test('kalter Schnee liegt lockerer: gleiche Wassermenge, mehr Zentimeter', () => {
  assert.ok(Math.abs(S.neuschnee(7, -10) - 14.5) < 0.2); assert.ok(Math.abs(S.neuschnee(7, 0) - 8.4) < 0.1);
  assert.equal(S.neuschnee(7, 9), S.neuschnee(7, 2)); assert.equal(S.neuschnee(0, -5), 0); assert.equal(S.neuschnee(null, -5), null);
});
test('Sonnentag mit ein paar Flocken bekommt kein Schneesymbol', () => {
  const d = { t0: T0, tag0: T0, berg: Array(720).fill(0), code: Array(30).fill(73), max: [], min: [], boe: [], sonne: Array(30).fill(8 * 3600) };
  assert.equal(S.tageswerte(d, T0).code, 0); d.berg.fill(1); assert.equal(S.tageswerte(d, T0).code, 73);
});
test('Gebietsliste: 20 Favoriten, eindeutige Kennungen, sinnvolle Werte', () => {
  assert.equal(GEBIETE_START.length, 20); assert.ok(GEBIETE_KATALOG.length > 800);
  assert.equal(new Set(GEBIETE_KATALOG.map((g) => g.id)).size, GEBIETE_KATALOG.length);
  for (const g of GEBIETE_KATALOG) assert.ok(g.lat > 45.7 && g.lat < 55.1 && g.lon > 5.9 && g.lon < 17.2 && g.berg >= g.tal && g.berg < 4000 && g.kurz, JSON.stringify(g));
});
test('Farbfläche: gleicher Zeitraum wie die Zahlen, Einzeltag am Datum erkannt, Veraltetes nicht', () => {
  const k = (art, n, f) => ({ art, n, von: f.von, bis: f.bis }), ix = { stand: JETZT, karten: [k('kommt', 3, S.fenster('kommt', 3, JETZT)), k('tag', 0, S.tagFenster(JETZT, 0)), k('tag', 1, S.tagFenster(JETZT, 1)), k('tag', 2, S.tagFenster(JETZT, 2))] };
  const w = (art, tage, tag) => ({ art, tage, tag: tag || 0 }), morgen = S.mitternacht(JETZT, 1);
  assert.equal(S.flaecheFuer(ix, w('kommt', 3), JETZT), ix.karten[0]); assert.equal(S.flaecheFuer(ix, w('kommt', 9), JETZT), null); assert.equal(S.flaecheFuer(ix, w('gefallen', 3), JETZT), null);
  assert.equal(S.flaecheFuer(ix, w('heute', 3), JETZT), ix.karten[1]); assert.equal(S.flaecheFuer(ix, w('kommt', 3, morgen), JETZT), ix.karten[2]);
  ix.stand = JETZT + 12 * 3600; const spaet = morgen + 3600;   // Tageswechsel: Karte von gestern Abend
  assert.equal(S.flaecheFuer(ix, w('heute', 3), spaet), ix.karten[2]); assert.equal(S.zeitraum(w('kommt', 3, morgen), spaet).bis - spaet > 2 * 86400, true);
  assert.equal(S.flaecheFuer(ix, w('kommt', 3), JETZT + 27 * 3600), null); assert.equal(S.flaecheFuer(null, w('heute', 3), JETZT), null);
});
