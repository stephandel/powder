// Gemessene Schneehöhen ohne Netz: node --test tests/stationen.test.js
const test = require('node:test'), assert = require('node:assert/strict'), zlib = require('node:zlib');
const S = require('../tools/stationen.js');
const J = Date.parse('2026-12-29T06:30:00+01:00') / 1000, G = [{ id: 'a', lat: 47, lon: 10, tal: 1500, berg: 2500 }];
const st = (o) => ({ name: 'S', lat: 47.01, lon: 10, hoehe: 2100, cm: 80, zeit: J - 600, quelle: 'tirol', ...o });
const cm = (...l) => S.zuordnen(G, l, J).a?.cm;
test('Nächste Station auf passender Höhe gewinnt', () => {
  assert.equal(cm(st({ lat: 47.05, cm: 90 }), st({ cm: 80 })), 80);
  assert.equal(cm(st({ hoehe: 1900 })), undefined, 'Talstation'); assert.equal(cm(st({ hoehe: 2750 })), undefined, 'zu hoch'); assert.equal(cm(st({ lat: 47.12 })), undefined, 'zu weit');
  assert.equal(cm(st({ hoehe: 1950 })), 80); assert.equal(cm(st({ hoehe: 2700 })), 80);
});
test('Veraltet, ohne Wert, ohne Ort oder aus der Zukunft zählt nicht', () => {
  for (const o of [{ zeit: J - S.FRISCH }, { zeit: J + 7200 }, { zeit: NaN }, { cm: null }, { lat: undefined }, { name: '' }]) assert.equal(cm(st(o)), undefined, JSON.stringify(o));
  assert.equal(cm(st({ zeit: J - 80 * 3600, tag: true })), 80); assert.equal(cm(st({ zeit: J - S.FRISCH_DWD, tag: true })), undefined);
});
test('Messrauschen wird 0, Unsinn fällt weg', () => { assert.deepEqual([-0.4, -999, 1200, null, '80', NaN, 143.1].map(S.hoehe), [0, null, null, null, null, null, 143]); });
test('Abgeblasene Station: die nächste gilt, ringsum wenig Schnee ist aber kein Fehler', () => {
  const um = (v) => v.map((c, i) => st({ lat: 47.03 + i / 100, cm: c }));
  assert.equal(cm(st({ cm: 2 }), ...um([60, 70, 80, 90])), 60); assert.equal(cm(st({ cm: 400 }), ...um([60, 70, 80, 90])), 60);
  assert.equal(cm(st({ cm: 0 }), ...um([5, 8, 10, 12])), 0); assert.equal(cm(st({ cm: 2 }), ...um([60, 70, 80])), 2, 'zu wenige Nachbarn');
});
test('Zwei Stationen am selben Ort widersprechen sich: keine von beiden, die nächste gilt', () => {
  const zwei = (a, b, o) => cm(st({ cm: a }), st({ lat: 47.013, cm: b, ...o }), st({ lat: 47.06, cm: 90 }));
  assert.equal(zwei(167, 60), 90); assert.equal(zwei(60, 167), 90); assert.equal(zwei(100, 60), 100, 'kleiner Unterschied'); assert.equal(zwei(5, 20), 5, 'wenig Schnee');
  assert.equal(zwei(167, 60, { zeit: J - 80 * 3600, tag: true }), 167, 'alter Tageswert hebelt die frische Station nicht aus');
  assert.equal(cm(st({ cm: 80 }), st({ lat: 47.013, cm: 2 }), ...[70, 75, 80, 90].map((c, i) => st({ lat: 47.05 + i / 100, cm: c }))), 80, 'defekter Zwilling fällt allein weg');
  assert.equal(zwei(167, 60, { lat: 47.03 }), 167, 'nicht derselbe Ort'); assert.equal(zwei(167, 60, { hoehe: 2250 }), 167, 'andere Höhe');
});
// ---------- Quellen mit nachgestellten Antworten ----------
function zip(name, text) {
  const n = Buffer.from(name), d = zlib.deflateRawSync(Buffer.from(text, 'latin1')), k = Buffer.alloc(30), z = Buffer.alloc(46), e = Buffer.alloc(22);
  k.writeUInt16LE(n.length, 26); z.writeUInt16LE(8, 10); z.writeUInt32LE(d.length, 20); z.writeUInt16LE(n.length, 28); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([k, n, d, z, n, e]);
}
const LISTE = 'Stations_id von_datum bis_datum Stationshoehe geoBreite geoLaenge Stationsname\n-----\n' + ['00001 19500101 20261227           2100     47.0100   10.0000 Bergstation                              Bayern   Frei', '00002 19500101 20091231           2100     47.0000   10.0000 Aufgelassen                              Bayern   Frei'].join('\n');
const NETZ = {
  'ogd.geojson': JSON.stringify({ features: [{ geometry: { coordinates: [10, 47.02, 2200] }, properties: { name: 'Tiroler', HS: 77.7, date: '2026-12-29T06:20:00+01:00' } }, { geometry: { coordinates: [10, 47, 2200] }, properties: { name: 'Nur Wind', date: '2026-12-29T06:20:00+01:00' } }] }),
  stations_sbg: JSON.stringify({ features: [['LWD Salzburg', 'Salzburger', 1.234], ['LWD Salzburg', 'Ohne Schnee', undefined], ['WLV Salzburg', 'Fremder Betreiber', 1.5]].map(([operator, name, HS]) => ({ geometry: { coordinates: [10, 47.05, 2200] }, properties: { operator, name, HS, date: '2026-12-29 05:20:00+00:00' } })) }),
  'imis/stations': JSON.stringify([{ code: 'X', label: 'Schweizer', lat: 47.03, lon: 10, elevation: 2200 }]), 'study-plot/stations': '[]', 'study-plot/measurements': '[]',
  'imis/measurements': JSON.stringify([50, 51, 52, 53, 400].map((HS, i) => ({ station_code: 'X', HS, measure_date: new Date((J - 9000 + i * 1800) * 1000).toISOString() }))),
  metadata: JSON.stringify({ stations: [{ id: '9', name: 'ST.ANTON/ARLBERG', lat: 47.04, lon: 10, altitude: 2200 }] }),
  'parameters=SCHNEE': JSON.stringify({ timestamps: ['2026-12-29T05:20+00:00', '2026-12-29T05:30+00:00'], features: [{ properties: { station: '9', parameters: { SCHNEE: { data: [33, null] } } } }] }),
  'Beschreibung': LISTE, 'KL_00001_akt': zip('produkt_klima_tag_1.txt', 'STATIONS_ID;MESS_DATUM;SHK_TAG;eor\n1;20261226; 31;eor\n1;20261227; 30;eor\n1;20261228;-999;eor\n')
};
const hol = (aus = []) => async (u) => { const k = Object.keys(NETZ).find((x) => u.includes(x)); if (!k || aus.some((a) => u.includes(a))) throw new Error('aus: ' + u); return Buffer.from(NETZ[k]); };
test('Alle fünf Quellen werden gelesen', async () => {
  const q = async (n) => (await S.QUELLEN[n](hol(), G, J)).filter((s) => s.cm !== null).map((s) => [s.name, s.cm, s.zeit]);
  assert.deepEqual(await q('tirol'), [['Tiroler', 78, J - 600]]); assert.deepEqual(await q('salzburg'), [['Salzburger', 123, J - 600]], 'Meter in Zentimeter, nur eigene Stationen des Landes'); assert.deepEqual(await q('slf'), [['Schweizer', 52, J - 1800]], 'einzelner Ausreißer zählt nicht');
  assert.deepEqual(await q('geosphere'), [['St.Anton/Arlberg', 33, J - 600]]); assert.deepEqual(await q('dwd'), [['Bergstation', 30, Date.parse('2026-12-27T06:00Z') / 1000]]);
});
test('Salzburger Namen mit Umlauten; was kein bekanntes Wort ist, bleibt wie geliefert', () => {
  for (const [roh, soll] of [['Schmittenhoehe Schneemessfeld', 'Schmittenhöhe Schneemessfeld'], ['Koenigsleiten Berg', 'Königsleiten Berg'], ['Steinwaendhorn Windstation', 'Steinwändhorn Windstation'], ['Zauchensee/Gamskogelhuette', 'Zauchensee/Gamskogelhütte'], ['Zwoelferhorn/Bergstation', 'Zwölferhorn/Bergstation'], ['Neukirchen/Wildkogel', 'Neukirchen/Wildkogel'], ['Michaela-Bauer-Aue', 'Michaela-Bauer-Aue'], ['Schmittenhöhe', 'Schmittenhöhe']]) assert.equal(S.umlaute(roh), soll);
});
test('Salzburg: der Name kommt mit Umlauten in die App', async () => {
  const j = JSON.parse(NETZ.stations_sbg); j.features[0].properties.name = 'Schmittenhoehe Schneemessfeld'; assert.equal((await S.QUELLEN.salzburg(async () => Buffer.from(JSON.stringify(j))))[0].name, 'Schmittenhöhe Schneemessfeld');
  delete j.features[0].properties.name; assert.equal((await S.QUELLEN.salzburg(async () => Buffer.from(JSON.stringify(j)))).length, 2, 'eine Station ohne Namen reißt die anderen nicht mit');
});
test('Ausfall einer Quelle: ihr letzter frischer Wert gilt weiter, alte nicht', async () => {
  const alt = (o) => ({ a: { name: 'Vorher', cm: 70, bis: J + 60, quelle: 'tirol', ...o } }), r = (a, aus = ['ogd']) => S.rechnen(G, hol(aus), J, a).then((x) => x.gebiete.a.name);
  assert.equal(await r(alt()), 'Vorher'); assert.equal(await r(alt({ bis: J })), 'Bergstation'); assert.equal(await r(alt({ quelle: 'slf' })), 'Bergstation'); assert.equal(await r(alt(), []), 'Bergstation');
  const haengt = await Promise.race([S.rechnen(G, (u) => u.includes('ogd') ? new Promise(() => { }) : hol(['ogd'])(u), J, alt(), 60), new Promise((f) => setTimeout(f, 1500, null))]); assert.ok(haengt, 'eine hängende Quelle hält alles auf'); assert.equal(haengt.gebiete.a.name, 'Vorher'); assert.ok(haengt.weg.includes('tirol'));
  const leer = await S.rechnen(G, hol(['']), J); assert.deepEqual(leer.gebiete, {}); assert.equal(leer.weg.length, 5);
  const fremd = JSON.stringify({ features: [{ geometry: { coordinates: [10, 47, 2200] }, properties: { operator: 'Andere', name: 'X', HS: 1, date: '2026-12-29 05:20:00+00:00' } }] }); await assert.rejects(S.QUELLEN.salzburg(async () => Buffer.from(fremd)), /keine eigene Station/, 'umbenannter Betreiber gilt als Ausfall');
});
