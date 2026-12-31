// Sperre gegen vergessene Build-Nummern, ohne Netz: node --test tests/build.test.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { pruefen } = require('../tools/pruefbuild.js');
const app = (n, js = 'a', v = n) => ({ 'sw.js': `const BUILD = ${n};\nconst HUELLE = ['./', 'index.html',\n  'version.js', 'app.js'];`, 'version.js': `x = { build: ${v} };`, 'index.html': 'i', 'app.js': js });
async function lauf(hier, dort) {
  const o = fs.mkdtempSync(path.join(os.tmpdir(), 'powder-build-')); for (const [d, t] of Object.entries(hier)) fs.writeFileSync(path.join(o, d), t);
  try { return await pruefen(o, 'https://x/', async (u) => { if (!dort) throw new Error('Netz weg'); const d = /x\/([^?]+)\?t=/.exec(u)[1]; return d in dort ? Buffer.from(dort[d]) : null; }); } finally { fs.rmSync(o, { recursive: true }); }
}
test('Gleiche Fassung und neue Build-Nummer gehen durch', async () => { assert.equal(await lauf(app(5), app(5)), ''); assert.equal(await lauf(app(6, 'neu'), app(5)), ''); });
test('Geänderte Datei ohne neue Nummer wird genannt', async () => { assert.match(await lauf(app(5, 'neu'), app(5)), /noch Build 5: app\.js\./); const ohne = app(5); delete ohne['app.js']; assert.match(await lauf(app(5), ohne), /app\.js/); });
test('Ältere Nummer als online, verschiedene Nummern oder unlesbare Liste: Abbruch', async () => { assert.match(await lauf(app(4), app(5)), /Online ist schon Build 5/); assert.match(await lauf(app(5, 'a', 4), app(5)), /version\.js 4/); assert.match(await lauf({ ...app(5), 'sw.js': 'leer' }, app(5)), /nicht gefunden/); });
test('Laufende App nicht erreichbar oder noch nicht da: Karten laufen weiter', async () => { assert.equal(await lauf(app(5), null), ''); assert.equal(await lauf(app(5), {}), ''); assert.equal(await lauf(app(5), { ...app(5), 'sw.js': '<html>Fehlerseite' }), ''); });
test('Die echte Dateiliste ist lesbar und vollständig vorhanden', async () => { const w = path.join(__dirname, '..'), gelesen = []; assert.equal(await pruefen(w, 'https://x/', async (u) => { const d = /x\/([^?]+)\?t=/.exec(u)[1]; gelesen.push(d); return fs.readFileSync(path.join(w, d)); }), ''); assert.ok(gelesen.length > 25, String(gelesen.length)); });
