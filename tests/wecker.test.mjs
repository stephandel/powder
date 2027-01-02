// Wecker für die Schneekarten gegen ein nachgestelltes GitHub (eigener kleiner Server, nichts geht hinaus): node --test tests/wecker.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { wecken, ALT, PAUSE, NOCHMAL, SPERRE } from '../server/karten-wecker.mjs';
const T = Date.UTC(2027, 0, 2, 3), MIN = 60e3, KEY = 'github_pat_nur_ein_test';
// → { an(optionen), rufe, srv }; lauf = wann die Karten zuletzt gerechnet wurden
async function github(f) {
  const g = { lauf: T - 3 * 3600e3, seite: 200, antwort: 200, rufe: [], geholt: 0 };
  const srv = http.createServer((q, r) => {
    if (q.method === 'GET') { g.geholt++; r.writeHead(g.seite); return r.end(g.roh ?? JSON.stringify({ stand: Math.floor(g.lauf / 3600e3) * 3600, lauf: Math.floor(g.lauf / 1000).toString(36) })); }
    let b = ''; q.on('data', (x) => b += x).on('end', () => { g.rufe.push({ url: q.url, art: q.method, kopf: q.headers, daten: JSON.parse(b) }); if (g.haengt) return q.socket.destroy(); r.writeHead(g.antwort, g.antwort === 307 ? { location: '/anderswo' } : {}); r.end('{}'); });
  });
  await new Promise((x) => srv.listen(0, '127.0.0.1', x)); const basis = 'http://127.0.0.1:' + srv.address().port;
  g.stand = undefined; g.gemerkt = []; g.an = async (ms, schluessel = KEY) => { g.stand = await wecken(g.stand, ms, { schluessel, seite: basis + '/powder/', github: basis, merken: async (z) => { g.gemerkt.push({ z, rufe: g.rufe.length }); } }); return g.stand; };
  const laut = [], echt = console.error; console.error = (...a) => laut.push(a.join(' ')); g.laut = laut;
  try { await f(g); } finally { console.error = echt; srv.close(); srv.closeAllConnections(); }
  assert.ok(!JSON.stringify([laut, g.stand, g.gemerkt]).includes(KEY), 'Schlüssel in Protokoll oder Speicher');
}
test('Ohne Schlüssel passiert nichts, nicht einmal eine Nachfrage', () => github(async (g) => { for (const k of [undefined, '', '  ']) { assert.equal(await g.an(T, k ?? null), undefined); } assert.equal(g.geholt + g.rufe.length, 0); }));
test('Alte Karten: genau ein Anstoß, richtig adressiert, vorher gemerkt', () => github(async (g) => {
  assert.equal((await g.an(T, KEY + '\n')).ergebnis, 'angestoßen'); const [r, ...mehr] = g.rufe; assert.equal(mehr.length, 0);
  assert.equal(r.url, '/repos/stephandel/powder/actions/workflows/karten.yml/dispatches'); assert.equal(r.art, 'POST'); assert.deepEqual(r.daten, { ref: 'main' }); assert.equal(r.kopf.authorization, 'Bearer ' + KEY); assert.ok(r.kopf['user-agent']); assert.equal(r.kopf['x-github-api-version'], '2026-03-10');
  assert.equal(g.gemerkt[0].rufe, 0, 'erst merken, dann anstoßen'); assert.ok(g.gemerkt[0].z.naechst > T);
  for (let m = 5; m < 360; m += 5) await g.an(T + m * MIN); assert.equal(g.rufe.length, 1, 'Lauf brachte nichts: kein Dauerfeuer'); await g.an(T + 360 * MIN); assert.equal(g.rufe.length, 2);
}));
test('Frische Karten (GitHub war pünktlich oder es wurde hochgeladen): kein Anstoß, erst 130 Minuten nach dem letzten Lauf', () => github(async (g) => {
  g.lauf = T - 50 * MIN; for (let m = 0; m < 80; m += 5) await g.an(T + m * MIN); assert.equal(g.rufe.length, 0); assert.equal(g.geholt, 1, 'fragt nicht alle fünf Minuten nach');
  await g.an(T + 80 * MIN); assert.equal(g.rufe.length, 1); assert.equal(ALT, 130 * MIN);
}));
test('Ein Tag mit einem Lauf kurz nach jedem Anstoß: 10 oder 11 Anstöße, nie zwei dicht hintereinander', () => github(async (g) => {
  const wann = []; for (let m = 0; m < 1440; m += 5) { const n = g.rufe.length; await g.an(T + m * MIN); if (g.rufe.length > n) { wann.push(m); g.lauf = T + (m + 2) * MIN; } }
  assert.ok(wann.length >= 10 && wann.length <= 11, wann.length + ' Anstöße'); for (let i = 1; i < wann.length; i++) { const d = wann[i] - wann[i - 1]; assert.ok(d >= 130 && d <= 140, 'Abstand ' + d); }
}));
test('Läufe scheitern dauerhaft: 6 Stunden Pause, dann nur noch einmal am Tag; kommen wieder Karten, gilt der normale Takt', () => github(async (g) => {
  const wann = []; let m = 0; const bis = async (ende) => { for (; m < ende; m += 5) { const n = g.rufe.length; await g.an(T + m * MIN); if (g.rufe.length > n) wann.push(m / 60); } };
  await bis(77 * 60); assert.match(g.stand.ergebnis, /keine neuen Karten/); await bis(80 * 60); assert.deepEqual(wann, [0, 6, 30, 54, 78]); g.lauf = T + 80 * 3600e3; wann.length = 0; await bis(83 * 60);
  assert.equal(wann.length, 1, 'merkt binnen einer Stunde, dass es wieder geht'); assert.ok(wann[0] >= 82 && wann[0] <= 82.5, wann[0]); wann.length = 0; await bis(89 * 60); assert.equal(wann.length, 1, 'neue Störung beginnt wieder bei 6 Stunden');
}));
test('GitHubs eigener Zeitplan ist pünktlich (alle zwei Stunden, nach 2 Minuten online): bei keinem Versatz ein überzähliger Anstoß', () => github(async (g) => {
  for (let v = 0; v < 5; v++) { g.stand = undefined; for (let m = 0; m < 1440; m += 5) { g.lauf = T + (Math.floor((m + v - 2) / 120) * 120 - v) * MIN; await g.an(T + m * MIN); } assert.equal(g.rufe.length, 0, 'Versatz ' + v); }
}));
test('Seite nicht lesbar, leer oder mit Zukunftsdatum: kein Anstoß, später neuer Versuch', () => github(async (g) => {
  let ms = T; for (const o of [{ seite: 503 }, { seite: 404 }, { roh: '<html>' }, { roh: '{}' }, { roh: 'null' }, { roh: '{"lauf":5}' }, { lauf: T + 864e5 }]) { Object.assign(g, { seite: 200, roh: undefined, lauf: T - 3 * 3600e3 }, o); assert.match((await g.an(ms)).ergebnis, /nicht lesbar/, JSON.stringify(o)); assert.equal(g.stand.naechst, ms + NOCHMAL); ms += NOCHMAL; }
  assert.equal(g.rufe.length, 0); Object.assign(g, { roh: undefined, lauf: T - 3 * 3600e3 }); await g.an(ms); assert.equal(g.rufe.length, 1);
}));
test('GitHub gestört oder Verbindung weg: nach einer Viertelstunde noch einmal', () => github(async (g) => {
  g.antwort = 503; await g.an(T); await g.an(T + 5 * MIN); assert.equal(g.rufe.length, 1); g.antwort = 200; g.haengt = true; await g.an(T + NOCHMAL); assert.equal(g.rufe.length, 2); assert.equal(g.stand.naechst, T + 2 * NOCHMAL); g.haengt = false; g.antwort = 204; assert.equal((await g.an(T + 2 * NOCHMAL)).ergebnis, 'angestoßen'); assert.equal(g.rufe.length, 3); assert.equal(g.laut.length, 2);
}));
test('Schlüssel abgelaufen oder Ablauf abgeschaltet: höchstens stündlich, mit Grund; einer Umleitung wird nicht gefolgt', () => github(async (g) => {
  let ms = T; for (const a of [401, 403, 404, 422, 307]) { g.antwort = a; const n = g.rufe.length; assert.equal((await g.an(ms)).ergebnis, 'abgelehnt: ' + a); assert.equal(g.rufe.length, n + 1); await g.an(ms + SPERRE - MIN); assert.equal(g.rufe.length, n + 1); ms += SPERRE; }
  assert.ok(g.rufe.every((r) => !r.url.includes('anderswo')));
}));
test('Verstellte Uhr sperrt den Wecker nicht für immer', () => github(async (g) => { g.stand = { naechst: T + 90 * 864e5, ergebnis: 'angestoßen' }; await g.an(T); assert.equal(g.rufe.length, 1); }));
