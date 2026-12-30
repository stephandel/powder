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
const ber = (r, stufen, x) => ({ von: J - 1, bis: J + 1e7, regionen: [r], stufen: stufen.map(([s, ab = null, unter = null, zeit = '']) => ({ s, ab, unter, zeit })), probleme: [], ...x });
const ort = (eigen, nachbar, mehr = []) => globalThis.Lawinen.auswahl(['AT-05-1', 'AT-07-1', ...mehr.map((b) => b.regionen[0])], { quellen: { salzburg: { am: J, berichte: [ber('AT-05-1', eigen)] }, tirol: { am: J, berichte: [...(nachbar ? [ber('AT-07-1', nachbar)] : []), ...mehr] } } }, J);
test('Nachbarregion im Umkreis: die eigene Stufe bleibt immer ganz stehen, eine höhere kommt mit Namen dazu', () => {
  const text = (a) => globalThis.Lawinen.html(a, J).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const [eigen, nachbar] of [[[[2]], [[3]]], [[[3]], [[4, 2400], [2, null, 2400]]], [[[3]], [[2, null, null, 'frueh'], [4, null, null, 'spaet']]], [[[3, 2400], [2, null, 2400]], [[3, 1800], [2, null, 1800]]], [[[2, 'wald'], [1, null, 'wald']], [[2]]]]) {
    const a = ort(eigen, nachbar); assert.equal(a.region, 'AT-05-1'); assert.deepEqual(kurz(a).sort(), eigen.map(([s, ab, unter]) => [s, ab, unter].join()).sort()); assert.deepEqual(a.hoeher.map((h) => h.region), ['AT-07-1'], JSON.stringify(nachbar));
  }
  const t = text(ort([[3]], [[4, 2400], [2, null, 2400]])); assert.match(t, /^ ?3 Erheblich für die ganze Region .*Im Umkreis höher: AT-07-1.* 4 Groß über 2\.400 m 2 Mäßig unter 2\.400 m/);
  for (const [eigen, nachbar] of [[[[3]], [[2]]], [[[3]], [[3]]], [[[3]], [[3, 2000], [1, null, 2000]]]]) assert.deepEqual(ort(eigen, nachbar).hoeher, []);
  const m = ort([[1]], [[2]], [ber('AT-07-2', [[4]]), ber('AT-07-3', [[3]])]); assert.deepEqual(m.hoeher.map((h) => h.region), ['AT-07-2', 'AT-07-3', 'AT-07-1']); assert.match(text(m), /Im Umkreis höher: AT-07-2.*4 Groß.*Auch höher: AT-07-3, AT-07-1/);
});
test('Nachbarregion ohne gültigen Bericht wird genannt, nicht verschwiegen', () => {
  const a = ort([[2]], null), h = globalThis.Lawinen.html(a, J); assert.equal(a.art, 'stufe'); assert.deepEqual(a.leer, ['AT-07-1']); assert.match(h, /AT-07-1.*keinen gültigen Bericht/); assert.deepEqual(ort([[2]], [[1]]).leer, []);
});
test('Alle fünf Stufen: Zahl und Wort stimmen', async () => {
  for (const [wort, s, name] of [['low', 1, 'Gering'], ['moderate', 2, 'Mäßig'], ['considerable', 3, 'Erheblich'], ['high', 4, 'Groß'], ['very_high', 5, 'Sehr groß']]) {
    const f = kopie(FIX.tirol); for (const b of f.bulletins) b.dangerRatings = [{ mainValue: wort }]; const a = w('hintertux', await D.auffrischen({}, J, netz({ tirol: [200, f] }))); assert.deepEqual(kurz(a), [s + ',,']); assert.match(globalThis.Lawinen.html(a, J), new RegExp('data-law="' + s + '">' + s + '</b><span><strong>' + name + '<'));
  }
});
test('Kurzfassung für die Übersicht: eigene Stufe, höherer Nachbar getrennt, + bei unbekanntem Nachbarn, sonst keine Angabe', () => {
  const k = (a) => { const { stufe, nah, plus } = globalThis.Lawinen.kurzfassung(a); return [stufe, nah, plus]; }; assert.deepEqual(k(ort([[2]], [[1]])), [2, 0, false]); assert.deepEqual(k(ort([[3]], [[4, 2400], [2, null, 2400]])), [3, 4, false]); assert.deepEqual(k(ort([[3, 2400], [2, null, 2400]], [[3]])), [3, 0, false]);
  assert.deepEqual(k(ort([[1, null, null, 'frueh'], [3, null, null, 'spaet']], [[1]])), [3, 0, false]); assert.deepEqual(k(ort([[2]], null)), [2, 0, true]); assert.deepEqual(k(w('stanton', stand)), [2, 0, true]);
  for (const id of ['lech', 'garmisch', 'feldberg']) assert.deepEqual(k(w(id, stand)), [0, 0, false], id); assert.deepEqual(k(w('hintertux', stand, T('2026-12-29T17:00'))), [0, 0, false]);
});
test('Abrufzeit steht dabei', () => { assert.match(globalThis.Lawinen.html(w('hintertux', stand), J), /abgerufen 10:00/); });
test('Ohne Berichte (Sommer) nur alle 30 Minuten fragen; kurz nach dem Ablauf weiter alle 5', async () => {
  const leer = { bulletins: [] }, n = netz({ tirol: [200, leer], slf: [200, leer], salzburg: [404] }), sommer = await D.auffrischen({}, J, n); assert.equal(D.faellig(sommer.tirol, J + 5 * 60e3), false); assert.equal(D.faellig(sommer.tirol, J + 30 * 60e3), true);
  const S = T('2026-12-29T17:01'), k = await D.auffrischen(stand, S, n); assert.deepEqual(k.tirol.berichte, []); assert.equal(D.faellig(k.tirol, S + 5 * 60e3), true); const k2 = await D.auffrischen(k, S + 5 * 60e3, n); assert.equal(D.faellig(k2.tirol, S + 10 * 60e3), true);
  assert.equal(D.faellig((await D.auffrischen(k2, S + 4 * 3600e3, n)).tirol, S + 4 * 3600e3 + 5 * 60e3), false);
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
test('Vereinfachte Grenzen: Nachbarn behalten dieselbe Linie, keine Region geht verloren', () => {
  const zick = Array.from({ length: 21 }, (_, i) => [11 + (i % 2 ? 0.0008 : 0) + (i === 10 ? 0.05 : 0), 47 + i / 100]), f = (id, r) => ({ properties: { id }, geometry: { type: 'Polygon', coordinates: [r] } });
  const v = warn.vereinfachen([f('A', [[10, 47], ...zick, [10, 47.2], [10, 47]]), f('B', [...zick.slice().reverse(), [12, 47], [12, 47.2], zick.at(-1)])]), punkte = (r) => { const p = []; for (let i = 0; i < r.length; i += 2) p.push(i ? [p.at(-1)[0] + r[i], p.at(-1)[1] + r[i + 1]] : [r[0], r[1]]); return p.map(String); };
  const a = punkte(v.A[0][0]), b = punkte(v.B[0][0]), gemein = a.filter((x) => b.includes(x)); assert.ok(gemein.includes('47100,11050'), 'Knick fehlt'); assert.ok(gemein.length >= 4 && gemein.length < 12, String(gemein.length)); assert.deepEqual(a.filter((x) => +x.split(',')[1] > 10900 && !b.includes(x)), []);
});
test('Kartendatei passt zur Zuordnung: jede genannte Region ist da, der Ort liegt in seiner Region', async () => {
  const j = JSON.parse(fs.readFileSync(new URL('../warnflaechen.json', import.meta.url))), alle = new Set(Object.values(globalThis.WARNREGIONEN).flat().filter((r) => /^(AT-07|AT-05|AT-08|CH-|DE-BY)/.test(r))); for (const r of alle) assert.ok(j.regionen[r]?.p.length, r);
  await import('../gebiete.js'); await import('../lawinenkarte.js'); for (const g of globalThis.GEBIETE_KATALOG) { const r = globalThis.WARNREGIONEN[g.id]?.[0]; if (!r || !j.regionen[r]) continue; const drin = j.regionen[r].p.some((p) => { const l = globalThis.LawinenKarte.punkte(p[0]); let c = false; for (let i = 0, k = l.length - 1; i < l.length; k = i++) if (l[i][0] > g.lat !== l[k][0] > g.lat && g.lon < (l[k][1] - l[i][1]) * (g.lat - l[i][0]) / (l[k][0] - l[i][0]) + l[i][1]) c = !c; return c; }); assert.ok(drin, g.id); }
});
