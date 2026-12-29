// Lawinenberichte ohne Netz: node --test tests/lawinen.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import * as D from '../server/lawinen.mjs'; import warn from '../tools/warnregionen.js';
globalThis.window = globalThis; for (const f of ['gemeinsam', 'warnregionen', 'lawinen']) await import('../' + f + '.js');
const FIX = Object.fromEntries(['tirol', 'salzburg', 'slf'].map((n) => [n, JSON.parse(fs.readFileSync(new URL('./fixturen/lawinen/' + n + '.json', import.meta.url)))]));
const T = (s) => Date.parse(s + '+01:00'), J = T('2026-12-29T10:00'), kopie = (x) => JSON.parse(JSON.stringify(x));
const antwort = (s, d) => ({ status: s, ok: s === 200, json: async () => d, body: null });
const netz = (aus = {}) => async (u) => { const n = u.includes('slf.ch') ? 'slf' : u.includes('AT-07') ? 'tirol' : 'salzburg'; if (n in aus) { if (aus[n] instanceof Error) throw aus[n]; return antwort(...aus[n]); } return n !== 'slf' && !u.includes('2026-12-29') ? antwort(404) : antwort(200, FIX[n]); };
const w = (id, stand, ms = J) => globalThis.Lawinen.auswahl(globalThis.WARNREGIONEN[id], { quellen: stand }, ms), kurz = (a) => a.stufen?.map((s) => [s.s, s.ab, s.unter].join());
const stand = await D.auffrischen({}, J, netz());

test('Echte Berichte vom 29.12.2026: Stufen wie in den amtlichen Dateien', () => {
  assert.deepEqual(kurz(w('hintertux', stand)), ['3,2400,', '2,,2400']); assert.deepEqual(kurz(w('stanton', stand)), ['2,2400,', '1,,2400']); assert.deepEqual(kurz(w('kitzsteinhorn', stand)), ['2,1600,', '1,,1600']);
  assert.deepEqual(kurz(w('laax', stand)), ['2,,']); assert.deepEqual(kurz(w('titlis', stand)), ['2,,']); assert.equal(w('hintertux', stand).bis, T('2026-12-29T17:00'));
});
test('Länder ohne Erlaubnis oder ohne Bericht: nie eine Stufe', () => {
  for (const id of ['lech', 'warth', 'montafon', 'walmendingerhorn', 'garmisch', 'zugspitze']) assert.equal(w(id, stand).art, 'link', id); for (const id of ['feldberg', 'seibelseckle', 'beerfelden']) assert.equal(w(id, stand).art, 'ohne', id);
  for (const q of Object.values(stand)) for (const b of q.berichte) for (const r of b.regionen) assert.match(r, /^(AT-07|AT-05|CH-)/);
});
test('Abgelaufen, noch nicht gültig oder Abruf hängt: keine Stufe', () => {
  assert.equal(w('hintertux', stand, T('2026-12-29T12:59')).art, 'stufe'); assert.equal(w('hintertux', stand, T('2026-12-29T13:00')).art, 'fehlt', 'drei Stunden ohne geglückten Abruf');
  const s = kopie(stand); s.tirol.am = T('2026-12-29T17:00'); assert.equal(w('hintertux', s, T('2026-12-29T16:59')).art, 'stufe'); assert.equal(w('hintertux', s, T('2026-12-29T17:00')).art, 'kein');
  s.slf.am = T('2026-12-29T07:00'); assert.equal(w('laax', s, T('2026-12-29T07:59')).art, 'kein'); assert.equal(w('hintertux', {}).art, 'fehlt'); assert.equal(globalThis.Lawinen.auswahl(['AT-07-22'], null, J).art, 'laedt');
});
test('Unbekannte Stufe, Tageszeit oder Höhe: ganzer Bericht ohne Stufe statt halber Angabe', async () => {
  for (const [k, v] of [['mainValue', 'no_rating'], ['mainValue', 'constructor'], ['validTimePeriod', 'toString'], ['validTimePeriod', 'abends'], ['elevation', { lowerBound: '24oo' }], ['elevation', { upperBound: '-1' }]]) {
    const f = kopie(FIX.tirol); for (const b of f.bulletins) b.dangerRatings[0][k] = v; const s = await D.auffrischen({}, J, netz({ tirol: [200, f] })); assert.equal(w('hintertux', s).art, 'unklar', k + JSON.stringify(v));
  }
});
test('Vormittag, Nachmittag und Waldgrenze stehen beide da', async () => {
  const f = kopie(FIX.tirol); for (const b of f.bulletins) b.dangerRatings = [{ mainValue: 'considerable', validTimePeriod: 'later', elevation: { upperBound: 'treeline' } }, { mainValue: 'moderate', validTimePeriod: 'later', elevation: { lowerBound: 'treeline' } }, { mainValue: 'low', validTimePeriod: 'earlier' }];
  const a = w('hintertux', await D.auffrischen({}, J, netz({ tirol: [200, f] }))), h = globalThis.Lawinen.html(a, J); assert.deepEqual(kurz(a), ['1,,', '2,wald,', '3,,wald']); assert.match(h, /Gering.*zunächst.*Erheblich.*unter der Waldgrenze, im Tagesverlauf/);
});
test('Nachbarregion im Umkreis: höhere Stufe geht vor und steht mit Namen da, niedrigere nicht', () => {
  const b = (r, s) => ({ von: J - 1, bis: J + 1e6, regionen: [r], stufen: [{ s, ab: null, unter: null, zeit: '' }], probleme: [] }), f = (x, y) => globalThis.Lawinen.auswahl(['AT-05-1', 'AT-07-1', 'AT-08-1'], { quellen: { salzburg: { am: J, berichte: [b('AT-05-1', x)] }, tirol: { am: J, berichte: [b('AT-07-1', y)] } } }, J);
  assert.deepEqual([f(2, 3).region, f(2, 3).umkreis, f(2, 3).stufen[0].s], ['AT-07-1', true, 3]); assert.deepEqual([f(3, 2).region, f(3, 2).umkreis, f(3, 2).stufen[0].s], ['AT-05-1', undefined, 3]);
});
test('Ausfall: Berichte bleiben, der Abrufzeitpunkt bleibt alt; Umleitung zählt als Fehler', async () => {
  const S = J + 31 * 60e3; for (const f of [new Error('Netz'), [500], [301]]) { const s = await D.auffrischen(stand, S, netz({ tirol: f })); assert.equal(s.tirol.am, J); assert.deepEqual(s.tirol.berichte, stand.tirol.berichte); assert.equal(s.slf.am, S); }
});
test('Ein kaputter Bericht trifft nur seine Regionen; nicht zuzuordnen: keine Stufe statt der alten', async () => {
  const S = J + 31 * 60e3, r = async (f) => (await D.auffrischen(stand, S, netz({ tirol: [200, f] }))); let f = kopie(FIX.tirol); const i = f.bulletins.findIndex((b) => b.regions.some((x) => x.regionID === 'AT-07-07')); f.bulletins[i].validTime.startTime = 'x';
  let s = await r(f); assert.equal(w('stanton', s, S).art, 'unklar'); assert.deepEqual(kurz(w('hintertux', s, S)), ['3,2400,', '2,,2400']); assert.equal(s.tirol.am, S);
  f = kopie(FIX.tirol); delete f.bulletins[i].regions; for (const x of [f, { x: 1 }]) { s = await r(x); assert.equal(w('hintertux', s, S).art, 'fehlt'); assert.equal(w('laax', s, S).art, 'stufe'); }
});
test('Fehlt ein Höhenband, gibt es keine halbe Angabe', async () => {
  for (const n of [0, 1]) { const f = kopie(FIX.tirol); for (const b of f.bulletins) if (b.dangerRatings.length > 1) b.dangerRatings.splice(n, 1); assert.equal(w('hintertux', await D.auffrischen({}, J, netz({ tirol: [200, f] }))).art, 'unklar'); }
});
test('Nachbarregion, deren Stufe wir nicht zeigen oder nicht kennen, wird genannt', () => {
  const a = w('stanton', stand), h = globalThis.Lawinen.html(a, J); assert.deepEqual(a.offen.map((l) => l.name), ['Lawinenwarndienst Vorarlberg']); assert.match(h, /Lawinenwarndienst Vorarlberg<\/a>\. Dort kann eine höhere Stufe gelten/);
  assert.deepEqual(w('hintertux', stand).offen, []); assert.deepEqual(w('hochkrimml', { ...stand, tirol: undefined }).offen.map((l) => l.name), ['Land Tirol']);
});
test('Unbekannte Probleme erscheinen nicht', async () => {
  const f = kopie(FIX.tirol); for (const b of f.bulletins) b.avalancheProblems = [{ problemType: 'constructor' }, { problemType: '<img src=x>' }]; const h = globalThis.Lawinen.html(w('hintertux', await D.auffrischen({}, J, netz({ tirol: [200, f] }))), J); assert.doesNotMatch(h, /Problem|function|img/);
});
test('Abruf: alle 30 Minuten, nach Fehler oder Ablauf alle 5; ab 15 Uhr auch der Bericht für morgen', async () => {
  assert.equal(D.faellig(stand.tirol, J + 10 * 60e3), false); assert.equal(D.faellig(stand.tirol, J + 30 * 60e3), true); assert.equal(D.faellig({ ...stand.tirol, am: 1 }, J + 5 * 60e3), true); assert.equal(D.faellig({ ...stand.tirol, versuch: T('2026-12-29T16:58'), am: T('2026-12-29T16:58') }, T('2026-12-29T17:03')), true);
  assert.deepEqual(D.tage(T('2026-12-29T14:59')), ['2026-12-29']); assert.deepEqual(D.tage(T('2026-12-31T15:00')), ['2026-12-31', '2027-01-01']); assert.deepEqual(D.tage(Date.parse('2027-03-28T15:00+02:00')), ['2027-03-28', '2027-03-29']);
  assert.equal(await D.auffrischen(stand, J + 60e3, netz()), stand);
});
test('Zuordnung: Region am Ort zuerst, Umkreis dazu, abgelaufene Grenzen zählen nicht', () => {
  const q = (id, w, o, x = {}) => ({ properties: { id, ...x }, geometry: { type: 'Polygon', coordinates: [[[w, 46], [o, 46], [o, 48], [w, 48], [w, 46]]] } }), r = warn.gueltige({ features: [q('A', 10, 11), q('B', 11, 12), q('ALT', 10, 12, { end_date: '2025-01-01' })] }, '2026-12-29');
  assert.deepEqual(warn.regionenVon({ lat: 47, lon: 10.99 }, r), { am: 'A', alle: ['A', 'B'] }); assert.deepEqual(warn.regionenVon({ lat: 47, lon: 10.5 }, r), { am: 'A', alle: ['A'] }); assert.equal(warn.regionenVon({ lat: 47, lon: 9.99 }, r).am, null);
});
