// Der ganze Mitteilungs-Dienst lokal (wrangler dev, nichts bei Cloudflare) mit nachgestelltem Push- und Wetterdienst und GitHub: node tests/dienst.test.mjs
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url'; import { starteEmpfaenger, testVapid } from './push-empfaenger.mjs'; import { START } from '../server/regeln.mjs';
const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), WR = process.env.WRANGLER || '/Users/stephanhandel/KI Projekte/Kühlschrank Eltern/seite/node_modules/.bin/wrangler';
const PORT = +process.env.PORT || 19860, H = 'http://localhost:8895', U = `http://127.0.0.1:${PORT}/api/`, GEHEIM = 'test-verwaltung-mit-genug-zeichen', vapid = testVapid(), tmp = mkdtempSync(path.join(os.tmpdir(), 'powder-dienst-'));
let cm = 30, kaputt = false, abrufe = 0;
const wetter = http.createServer((q, r) => { abrufe++; if (kaputt) { r.writeHead(429); return r.end('{}'); } const u = new URL(q.url, 'http://x'), n = u.searchParams.get('latitude').split(',').length, t0 = Date.UTC(2026, 11, 29) / 1000;
  r.end(JSON.stringify(Array.from({ length: n }, (_, i) => ({ hourly: { time: Array.from({ length: 96 }, (_, k) => t0 + k * 3600), snowfall: Array(96).fill(Math.max(0, cm - i) / 24 * 0.7 * (67.92 + 51.25 * Math.exp(-10 / 2.59)) / 100), temperature_2m: Array(96).fill(-10) } })))); });
await new Promise((r) => wetter.listen(PORT + 2, '127.0.0.1', r)); const push = await starteEmpfaenger(PORT + 1, { vapidOeffentlich: vapid.publicKey });
let lawAus = false; const lawBericht = (n) => readFileSync(path.join(W, 'tests/fixturen/lawinen', n + '.json'));
const lawinen = http.createServer((q, r) => { if (lawAus) { r.writeHead(500); return r.end(); } const n = q.url.includes('caaml/de') ? 'slf' : !q.url.includes('2026-12-29') ? '' : q.url.includes('AT-07') ? 'tirol' : 'salzburg'; if (!n) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'application/json' }); r.end(lawBericht(n)); });
await new Promise((r) => lawinen.listen(PORT + 4, '127.0.0.1', r));
let kartenLauf = 0, githubAntwort = 200; const anstoesse = [], GITHUB = 'github-test-schluessel';   // die Seite mit den Karten und GitHub in einem
const github = http.createServer((q, r) => { if (q.method === 'GET') return r.end(JSON.stringify({ lauf: Math.floor(kartenLauf / 1000).toString(36) })); q.resume().on('end', () => { anstoesse.push([q.url, q.headers.authorization]); r.writeHead(githubAntwort); r.end('{}'); }); });
await new Promise((r) => github.listen(PORT + 5, '127.0.0.1', r));
const k = JSON.parse(readFileSync(path.join(W, 'server/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')); k.main = path.join(W, 'server/worker.js'); Object.assign(k.vars, { VAPID_PUBLIC_KEY: vapid.publicKey, HERKUNFT: H, WETTER_BASIS: `http://127.0.0.1:${PORT + 2}`, LAWINEN_BASIS: `http://127.0.0.1:${PORT + 4}`, KARTEN_BASIS: `http://127.0.0.1:${PORT + 5}/`, GITHUB_BASIS: `http://127.0.0.1:${PORT + 5}`, MITTEILUNGEN_TESTBETRIEB: '1' });
writeFileSync(path.join(tmp, 'wrangler.json'), JSON.stringify(k)); writeFileSync(path.join(tmp, 'test.env'), `VAPID_PRIVATE_KEY=${vapid.privateKey}\nMITTEILUNGEN_VERWALTUNG=${GEHEIM}\nGITHUB_KARTEN=${GITHUB}\n`, { mode: 0o600 });
const p = spawn(WR, ['dev', '--config', path.join(tmp, 'wrangler.json'), '--port', String(PORT), '--ip', '127.0.0.1', '--inspector-port', String(PORT + 3), '--persist-to', path.join(tmp, 'z'), '--env-file', path.join(tmp, 'test.env'), '--show-interactive-dev-session=false'], { cwd: tmp, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' } });
let aus = ''; p.stdout.on('data', (x) => aus += x); p.stderr.on('data', (x) => aus += x); const ende = new Promise((f) => p.on('exit', f));
let ip = 1;
const ruf = async (m, pfad, daten, kopf = {}) => { const r = await fetch(U + pfad, { method: m, headers: { origin: H, 'cf-connecting-ip': '10.0.0.' + ip, ...(daten ? { 'content-type': 'application/json' } : {}), ...kopf }, body: daten && JSON.stringify(daten) }); return { s: r.status, h: r.headers, d: await r.json().catch(() => null) }; };
const uhr = (t) => ruf('POST', 'test/uhr', { jetzt: Date.parse(t + '+01:00') }), lauf = async () => (await ruf('POST', 'test/lauf', {})).d;
const id = (n) => String(n).repeat(32).slice(0, 32), wahl = (schwelle, uhr = '18:00', gebiete = START.slice(0, 3)) => ({ schwelle, uhr, gebiete });
const an = async (n, w, name = 'g' + n) => { const s = push.geraet(name); assert.equal((await ruf('POST', 'mitteilungen/abo', { subscription: s, gruppe: id(n) })).s, 201); if (w) assert.equal((await ruf('POST', 'wahl', { geraet: id(n), wahl: w })).s, 200); return s; };
let gut = 0, schlecht = 0; async function test(name, f) { ip++; try { await f(); gut++; console.log('✔ ' + name); } catch (e) { schlecht++; console.log('✖ ' + name + '\n   ' + String(e.message).slice(0, 500)); } }
try {
  for (let i = 0; ; i++) { try { if ((await ruf('GET', 'mitteilungen/schluessel')).s === 200) break; } catch { /* startet */ } if (i > 120 || p.exitCode !== null) throw new Error('wrangler nicht bereit: ' + aus.slice(-1500)); await new Promise((f) => setTimeout(f, 250)); }
  await test('Nur die Seite der App darf anfragen; Vorabfrage erlaubt, Verwaltung nur mit Schlüssel', async () => {
    const r = await ruf('OPTIONS', 'wahl'); assert.equal(r.s, 204); assert.equal(r.h.get('access-control-allow-origin'), H);
    for (const o of ['https://boese.example', 'null']) { const x = await ruf('POST', 'wahl', {}, { origin: o }); assert.equal(x.s, 403); assert.equal(x.h.get('access-control-allow-origin'), null); }
    const v = (kopf) => fetch(U + 'verwaltung/wetter', { method: 'POST', headers: { 'content-type': 'application/json', ...kopf }, body: '{}' }); assert.equal((await v({})).status, 403); assert.equal((await v({ authorization: 'Bearer falsch' })).status, 403); assert.equal((await v({ origin: H, authorization: 'Bearer ' + GEHEIM })).status, 403);
    const g = await v({ authorization: 'Bearer ' + GEHEIM }); assert.equal(g.status, 200); assert.equal((await g.json()).gebiete, 20);
  });
  await test('Auswahl ohne Anmeldung 404, falsche Auswahl 400, zu groß 413', async () => {
    assert.equal((await ruf('POST', 'wahl', { geraet: id(9), wahl: wahl(20) })).s, 404); assert.equal((await ruf('POST', 'wahl', { geraet: id(9), wahl: wahl(21) })).s, 400); assert.equal((await ruf('POST', 'wahl', { geraet: 'x', wahl: wahl(20) })).s, 400); assert.equal((await ruf('POST', 'wahl', { x: 'y'.repeat(7000) })).s, 413);
  });
  await test('Zur Uhrzeit genau eine Mitteilung, mit roter Zahl 1 und Ziel Powder; davor und danach keine', async () => {
    await an(1, wahl(20)); await uhr('2026-12-29T17:55'); await lauf(); assert.equal(push.an('g1').length, 0);
    await uhr('2026-12-29T18:02'); await Promise.all([lauf(), lauf()]); await lauf(); const [m, ...mehr] = push.an('g1'); assert.equal(mehr.length, 0); assert.equal(m.nutzlast.app_badge, 1); assert.equal(m.nutzlast.notification.navigate, 'https://stephandel.github.io/powder/');
    assert.match(m.nutzlast.notification.title, /^Neuschnee: .+ 30 cm$/); assert.match(m.nutzlast.notification.body, /30 cm, .+ 29 cm, .+ 28 cm\.$/);
    await uhr('2026-12-30T18:02'); await lauf(); assert.equal(push.an('g1').length, 2, 'am nächsten Tag wieder');
  });
  await test('Unter der Schwelle nichts und kein zweiter Abruf; nach dem Senken der Schwelle doch', async () => {
    await an(2, wahl(50, '12:00')); await uhr('2026-12-29T12:01'); await lauf(); const n = abrufe; await uhr('2026-12-29T13:01'); await lauf(); assert.equal(abrufe, n); assert.equal(push.an('g2').length, 0);
    await ruf('POST', 'wahl', { geraet: id(2), wahl: wahl(30, '12:00') }); await lauf(); assert.equal(push.an('g2').length, 1);
    await ruf('POST', 'wahl', { geraet: id(2), wahl: wahl(10, '12:00') }); await lauf(); assert.equal(push.an('g2').length, 1, 'höchstens eine am Tag');
  });
  await test('Wetterdienst gesperrt: später nachgeholt, nach drei Stunden nicht mehr', async () => {
    await an(3, wahl(20, '07:00')); kaputt = true; await uhr('2026-12-29T07:00'); assert.match((await lauf()).raus, /429/); await uhr('2026-12-29T09:55'); kaputt = false; await lauf(); assert.equal(push.an('g3').length, 1);
    kaputt = true; await uhr('2026-12-30T07:00'); await lauf(); kaputt = false; await uhr('2026-12-30T10:01'); await lauf(); assert.equal(push.an('g3').length, 1);
  });
  await test('Push-Dienst gestört: neuer Versuch, das Gerät bleibt; abgemeldetes Gerät (410) verschwindet mit Auswahl', async () => {
    await an(4, wahl(20, '08:00')); push.geraet('g4', 503); await uhr('2026-12-29T08:00'); for (let i = 0; i < 7; i++) await lauf(); push.geraet('g4', 201); await lauf(); assert.equal(push.an('g4').length, 1);
    push.geraet('g4', 410); await uhr('2026-12-30T08:00'); await lauf(); const w = (await lauf()).wahlen; assert.equal(w['wahl:' + id(4)], undefined);
  });
  await test('Probe kommt an; Ausschalten löscht Anmeldung und Auswahl', async () => {
    const s = await an(5, wahl(20)); assert.equal((await ruf('POST', 'mitteilungen/probe', { endpoint: s.endpoint, auth: s.keys.auth })).s, 200); assert.equal(push.an('g5')[0].nutzlast.notification.title, 'Probe-Mitteilung');
    assert.equal((await ruf('DELETE', 'mitteilungen/abo', { endpoint: s.endpoint, auth: 'x'.repeat(22) })).s, 403); assert.equal((await ruf('DELETE', 'mitteilungen/abo', { endpoint: s.endpoint, auth: s.keys.auth })).s, 200); assert.equal((await lauf()).wahlen['wahl:' + id(5)], undefined);
  });
  await test('Lawinenberichte: nur für die App; bei Ausfall bleibt der letzte Stand mit seinem alten Abrufzeitpunkt', async () => {
    const lw = async (t) => { await uhr(t); await ruf('POST', 'test/lawinen', {}); return (await ruf('GET', 'lawinen')).d; };
    const a = await lw('2026-12-29T10:00'), t = Date.parse('2026-12-29T10:00+01:00'); assert.deepEqual(Object.keys(a.quellen).sort(), ['salzburg', 'slf', 'tirol']); for (const q of Object.values(a.quellen)) { assert.equal(q.am, t); assert.ok(q.berichte.length); } assert.equal(a.jetzt, t);
    assert.equal((await ruf('GET', 'lawinen', null, { origin: 'https://boese.example' })).s, 403);
    lawAus = true; const b = await lw('2026-12-29T11:00'); assert.equal(b.quellen.tirol.am, t); assert.ok(b.quellen.tirol.berichte.length); lawAus = false; assert.equal((await lw('2026-12-29T11:05')).quellen.tirol.am, t + 65 * 60e3);
  });
  await test('Wecker: Wetterdienst gestört hält die Lawinenberichte nicht auf, Lawinendienst gestört nicht die Mitteilung, nichts doppelt', async () => {
    await an(8, wahl(20, '14:00')); kaputt = true; await uhr('2026-12-29T14:00'); await ruf('POST', 'test/wecker', {}); assert.equal((await ruf('GET', 'lawinen')).d.quellen.tirol.am, Date.parse('2026-12-29T14:00+01:00')); assert.equal(push.an('g8').length, 0);
    kaputt = false; lawAus = true; await uhr('2026-12-29T14:35'); await ruf('POST', 'test/wecker', {}); await ruf('POST', 'test/wecker', {}); lawAus = false; assert.equal(push.an('g8').length, 1);
  });
  await test('Kartenwecker: alte Karten einmal anstoßen, frische nicht; GitHub gestört hält die Mitteilung nicht auf; Stand nur mit Schlüssel', async () => {
    const zustand = async (kopf = { authorization: 'Bearer ' + GEHEIM }) => { const r = await fetch(U + 'verwaltung/karten', { method: 'POST', headers: { 'content-type': 'application/json', ...kopf }, body: '{}' }); return r.status === 200 ? r.json() : r.status; }; assert.equal(await zustand({}), 403); const um = async (t) => { await uhr(t); await ruf('POST', 'test/wecker', {}); return Date.parse(t + '+01:00'); };
    anstoesse.length = 0; kartenLauf = Date.parse('2026-12-31T06:00+01:00'); let t = await um('2026-12-31T07:30'); assert.equal(anstoesse.length, 0); assert.equal((await zustand()).ergebnis, 'Karten frisch');
    await uhr('2026-12-31T08:10'); await Promise.all([ruf('POST', 'test/wecker', {}), ruf('POST', 'test/wecker', {})]); await um('2026-12-31T08:15'); assert.deepEqual(anstoesse, [['/repos/stephandel/powder/actions/workflows/karten.yml/dispatches', 'Bearer ' + GITHUB]]); const z = await zustand(); assert.equal(z.an, true); assert.equal(z.ergebnis, 'angestoßen'); assert.ok(!JSON.stringify(z).includes(GITHUB));
    kartenLauf = Date.parse('2026-12-31T08:12+01:00'); githubAntwort = 401; await an(9, wahl(20, '11:00')); t = await um('2026-12-31T11:00'); assert.equal(anstoesse.length, 2); assert.equal((await zustand()).ergebnis, 'abgelehnt: 401'); assert.equal((await zustand()).angestossen, Date.parse('2026-12-31T08:10+01:00')); assert.equal(push.an('g9').length, 1); assert.ok(!aus.includes(GITHUB), 'Schlüssel im Protokoll');
  });
  await test('Bremse: ein Anschluss kommt nicht über 20 Schreibzugriffe je Minute hinaus, ein anderer geht weiter', async () => {
    const s = []; for (let i = 0; i < 45; i++) s.push((await ruf('POST', 'wahl', {})).s); assert.equal(s[0], 400); assert.ok(s.includes(429)); assert.ok(s.filter((x) => x === 400).length <= 40); ip++; assert.equal((await ruf('POST', 'wahl', {})).s, 400);
  });
  await test('Anmeldung ohne Gebiete verschwindet nach einem Tag, eine mit Gebieten bleibt', async () => {
    await an(6, wahl(20, '18:00', [])); await an(7, wahl(50)); await ruf('POST', 'test/uhr', { jetzt: Date.now() + 23 * 3600e3 }); await lauf(); assert.ok((await lauf()).wahlen['wahl:' + id(6)]);
    await ruf('POST', 'test/uhr', { jetzt: Date.now() + 25 * 3600e3 }); await lauf(); const w = (await lauf()).wahlen; assert.equal(w['wahl:' + id(6)], undefined); assert.ok(w['wahl:' + id(7)]);
  });
  assert.deepEqual(push.fehler, []);
} catch (e) { schlecht++; console.log('ABBRUCH ' + e.message); }
p.kill(); await ende; await push.stopp(); wetter.close(); wetter.closeAllConnections(); lawinen.close(); lawinen.closeAllConnections(); github.close(); github.closeAllConnections(); rmSync(tmp, { recursive: true, force: true }); console.log(`${gut} bestanden, ${schlecht} fehlgeschlagen`); process.exit(schlecht ? 1 : 0);
