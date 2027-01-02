// Ablauf-Tests im Browser (WebKit, 402 × 874), ohne echtes Netz: node tests/app.test.js
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { webkit } = require('playwright');
const W = path.join(__dirname, '..'), PORT = +process.env.PORT || 8894, U = 'http://localhost:' + PORT + '/';
const F = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixturen/werte.json')));
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Künstliche Farbflächen: Westhälfte 25 cm Schnee, Osthälfte 8 l Regen
const Karten = require('../tools/karten.js'), GR = Karten.G, JETZT = Math.floor(F.jetzt / 1000), KARTE = Karten.png(Float32Array.from({ length: Karten.N }, (_, i) => i % GR.b < GR.b / 2 ? 25 : 0), Float32Array.from({ length: Karten.N }, (_, i) => i % GR.b < GR.b / 2 ? 0 : 8));
const INDEX = (alter) => JSON.stringify({ stand: JETZT - alter * 3600, grenzen: GR, stuecke: [], karten: Karten.plan(JETZT).filter((k) => k.art !== 'gefallen' || k.n < 3).map((k) => ({ ...k, datei: k.art + '-' + k.n + '.png' })) });
const ORT = (id, o) => ({ [id]: { name: 'Teststation', hoehe: 2205, km: 8, cm: 143, zeit: JETZT - 1800, bis: JETZT + 80000, quelle: 'tirol', ...o } });
const STATIONEN = JSON.stringify({ stand: JETZT - 3600, gebiete: { ...ORT('lech'), ...ORT('titlis', { name: '<b>Lange-Stationsbezeichnung</b> am Gletscher', km: 0, quelle: 'slf' }), ...ORT('feldberg', { cm: 30, zeit: JETZT - 170000, bis: JETZT + 9000, tag: true, quelle: 'dwd' }), ...ORT('laax', { bis: JETZT - 60 }) } });
let fassung = 0, versionAlt = 0;   // Tests zur Aktualisierung: diese Build-Nummer ausliefern
const srv = http.createServer((q, r) => { let p = new URL(q.url, U).pathname; if (p === '/') p = '/index.html'; if (p === '/karten/stationen.json') { r.writeHead(200); return r.end(STATIONEN); } if (p.startsWith('/karten/')) { r.writeHead(200); return r.end(p.endsWith('.json') ? INDEX(2) : KARTE); } try { let b = fs.readFileSync(path.join(W, p)); if (fassung && (p === '/sw.js' || p === '/version.js')) b = String(b).replace(/(BUILD = |build: )\d+/, '$1' + (p === '/version.js' && versionAlt || fassung)); r.writeHead(200, { 'content-type': T[path.extname(p)] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
const LAWINEN = (o = {}) => { const ms = JETZT * 1000, b = (regionen, stufen, x) => ({ von: ms - 3600e3, bis: ms + 3600e3, regionen, stufen, probleme: ['wind_slab', 'persistent_weak_layers'], ...x });
  return { jetzt: ms, quellen: { tirol: { am: ms - 60e3, versuch: ms, berichte: [b(['AT-07-23-02', 'AT-07-15'], [{ s: 2, ab: null, unter: 2400, zeit: '' }, { s: 3, ab: 2400, unter: null, zeit: '' }])] }, slf: { am: ms - 60e3, versuch: ms, berichte: [b(['CH-5124'], [{ s: 4, ab: null, unter: null, zeit: '' }])] }, salzburg: { am: ms - 4 * 3600e3, versuch: ms, berichte: [b(['AT-05-10'], [{ s: 1, ab: null, unter: null, zeit: '' }])] }, ...o } }; };
// Lädt die App sich neu, während noch ein eigener Abruf läuft, bricht WebKit ihn ab und meldet das so. Nur bei „Aktualisieren“ erlaubt.
const ABBRUCH = /^\/localhost:\d+\/karten\/\S+ due to access control checks\.$/;
let gut = 0, schlecht = 0, b;
async function seite(opt = {}, init) {
  const c = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ...opt });
  const st = { netz: 'gut', law: LAWINEN(), abrufe: [], fehler: [] };
  await c.route((u) => u.hostname !== 'localhost', async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === 'tile.openstreetmap.org') return r.fulfill({ contentType: 'image/png', body: PNG });
    if (u.pathname === '/api/lawinen') { st.lawAbrufe = (st.lawAbrufe || 0) + 1; return st.law ? r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: st.law }) : r.abort(); }
    if (u.hostname === 'powder-mitteilungen.stephanhandel.workers.dev') return r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, json: {} });   // Tests mit Mitteilungen stellen den Dienst selbst nach
    if (u.hostname !== 'api.open-meteo.com') { st.fehler.push('fremd: ' + u.hostname); return r.abort(); }
    st.abrufe.push(u); const kopf = { 'access-control-allow-origin': '*' };
    if (st.netz === 'aus') return r.abort('internetdisconnected');
    if (st.netz === '429') return r.fulfill({ status: 429, headers: kopf, body: '{}' });
    const n = u.searchParams.get('latitude').split(',').length, q = u.searchParams.has('daily') ? F.berg : F.tal;
    return r.fulfill({ headers: kopf, json: n === 1 ? q[4] : Array.from({ length: n }, (_, i) => q[i % 20]) });
  });
  await c.clock.install({ time: F.jetzt }); if (init) await c.addInitScript(init);
  const p = await c.newPage(); p.on('pageerror', (e) => st.fehler.push(e.message));
  await p.goto(U); await p.clock.runFor(1200); return { p, st, c };
}
const warte = (p, f, a) => p.waitForFunction(f, a, { timeout: 8000, polling: 50 });
const fertig = (p) => warte(p, () => /^Stand \d\d:\d\d$/.test(document.getElementById('stand').textContent));
// Bis zu 5 Tests laufen nebeneinander (eigene Browser-Kontexte); allein = true wartet, bis alle anderen fertig sind
const laufend = new Set(), [TEIL, TEILE] = (process.env.TEIL || '1/1').split('/').map(Number); let lfd = 0;   // TEIL=2/3: nur jeder dritte Test, mit eigenem PORT nebeneinander
async function test(name, f, opt, init, allein) {
  if (process.argv[2] && !name.includes(process.argv[2])) return; if (lfd++ % TEILE !== TEIL - 1) return;
  while (laufend.size >= (allein ? 1 : 5)) await Promise.race(laufend);
  const l = einTest(name, f, opt, init).finally(() => laufend.delete(l)); laufend.add(l);
}
async function einTest(name, f, opt, init) {
  let s; try { s = await seite(opt, init); await f(s.p, s.st, s.c); assert.deepEqual(s.st.fehler.filter((x) => !(name.startsWith('Aktualisieren') && ABBRUCH.test(x))), []); gut++; console.log('✔ ' + name); }
  catch (e) { schlecht++; console.log('✖ ' + name + '\n   ' + String(e.message).split('\n').slice(0, 6).join('\n   ')); } finally { if (s) await s.c.close(); }
}
(async () => {
  await new Promise((r) => srv.listen(PORT, r)); b = await webkit.launch();
  await test('Start: Karte, nächste 3 Tage, alle 20 Gebiete in den Marken, nur 2 Abrufe', async (p, st) => {
    await fertig(p); assert.equal(st.abrufe.length, 2); assert.equal(await p.textContent('#tage-text'), 'Nächste 3 Tage');
    const n = await p.$$eval('.marke-punkt', (m) => m.reduce((s, x) => s + 1 + +(x.querySelector('.marke-mehr')?.textContent || 0), 0)); assert.equal(n, 20);
    assert.ok(await p.$$eval('.marke-punkt', (m) => { const k = document.getElementById('karte').getBoundingClientRect(); return m.every((x) => { const r = x.getBoundingClientRect(); return r.left >= k.left && r.right <= k.right && r.top >= k.top && r.bottom <= document.getElementById('legende').getBoundingClientRect().top; }); }), 'Marke liegt außerhalb der Karte oder unter der Skala');
    assert.equal(await p.$$eval('.leaflet-relief-pane img', (k) => k.length), 1, 'Gelände fehlt');
  });
  const farbe = (p, x, y) => p.evaluate(([a, b]) => { const c = document.querySelector('.leaflet-schnee-pane canvas'); if (!c || c.style.visibility === 'hidden') return null; return [...c.getContext('2d').getImageData(c.width * a, c.height * b, 1, 1).data].join(); }, [x, y]);
  const flaeche = async (p) => { for (let i = 0; i < 60; i++) { await p.clock.runFor(150); if (await farbe(p, .2, .5)) return; await p.waitForTimeout(50); } assert.fail('Farbfläche fehlt: ' + await p.textContent('#karte-hinweis')); };
  await test('Farbfläche: Schnee und Regen in den Farben der Skala, Tipp zeigt die Zentimeter', async (p) => {
    await fertig(p); await flaeche(p); const rgb = (s) => p.$eval(s, (e) => getComputedStyle(e).backgroundColor.match(/\d+/g).join() + ',255');
    assert.equal(await farbe(p, .2, .5), await rgb('.legende [data-stufe="5"]')); assert.equal(await farbe(p, .8, .5), await rgb('.legende [data-regen="2"]')); assert.equal(await p.isVisible('#karte-hinweis'), false);
    const k = await p.locator('#karte').boundingBox(); await p.touchscreen.tap(k.x + 40, k.y + 150); await p.clock.runFor(600); assert.match(await p.textContent('.leaflet-popup-content'), /^25 cm Neuschnee/);
  });
  await test('Ohne passende Fläche steht der Grund da, die Zahlen bleiben', async (p) => {
    await fertig(p); await flaeche(p); await p.fill('#tage', '9'); await p.clock.runFor(400); await warte(p, () => /nächsten 7 Tage/.test(document.getElementById('karte-hinweis').textContent)); assert.equal(await farbe(p, .2, .5), null);
    await p.tap('[data-art=gefallen]'); await p.clock.runFor(400); await warte(p, () => /letzten 2 Tage/.test(document.getElementById('karte-hinweis').textContent)); await p.fill('#tage', '2'); await flaeche(p); assert.ok((await p.$$('.marke-punkt')).length > 5);
  });
  for (const [was, antwort, text] of [['veraltet', { body: INDEX(15) }, /nicht aktuell/], ['fehlt', { status: 404, body: '' }, /nicht erreichbar/], ['kaputt', { body: '{"karten":1}' }, /nicht erreichbar/]]) await test('Kartenverzeichnis ' + was + ': App läuft weiter', async (p, st, c) => {
    await c.route('**/karten/index.json', (r) => r.fulfill(antwort)); await p.reload(); await fertig(p); await p.clock.runFor(400); for (let i = 0; i < 40 && !text.test(await p.textContent('#karte-hinweis')); i++) { await p.clock.runFor(150); await p.waitForTimeout(40); }
    assert.match(await p.textContent('#karte-hinweis'), text); assert.ok((await p.$$('.marke-punkt')).length > 5);
  });
  await test('Langsames Verzeichnis: keine falsche Fehlermeldung, wenn währenddessen umgestellt wird', async (p, st, c) => {
    let los; const tor = new Promise((r) => { los = r; }); await c.route('**/karten/index.json', async (r) => { await tor; await r.fulfill({ body: INDEX(2) }); }); await p.reload(); await fertig(p); await p.clock.runFor(400);
    await p.tap('[data-art=heute]'); await p.clock.runFor(400); await p.waitForTimeout(150); const zwischen = await p.isVisible('#karte-hinweis'); los(); await flaeche(p); assert.equal(zwischen, false, 'Fehlermeldung während des Ladens');
    assert.match(await p.textContent('.leaflet-control-attribution'), /DWD, Stand \d\d:\d\d/);
  });
  await test('Einzelner Tag gilt für Karte, Satz und Übersicht; Summe bringt den Regler zurück', async (p) => {
    await fertig(p); assert.deepEqual(await p.$$eval('#tag button', (b) => b.map((x) => x.textContent)), ['Summe', 'Di', 'Mi', 'Do', 'Fr']); await p.locator('#tag button').nth(3).tap();
    assert.equal(await p.isVisible('#tage'), false); assert.match(await p.textContent('#satz'), /^Donnerstag, 31\.12\.: /); await flaeche(p); await p.tap('#tab-liste');
    const erst = await p.$eval('.rang li button', (b) => b.getAttribute('aria-label')); assert.match(erst, /Donnerstag: Berg/); assert.equal(await p.$$eval('.rang li:first-child .an', (a) => a.length) <= 1, true);
    await p.locator('#tag button').first().tap(); assert.equal(await p.isVisible('#tage'), true); await p.tap('[data-art=heute]'); assert.equal(await p.isVisible('#tag'), false);
  });
  await test('Zeitraum wirkt auf Karte und Übersicht gleich, Reihenfolge stimmt', async (p) => {
    await fertig(p); await p.tap('[data-art=gefallen]'); await p.fill('#tage', '14');
    assert.equal(await p.textContent('#tage-text'), 'Letzte 14 Tage'); const satz = await p.textContent('#satz');
    const max = Math.max(...await p.$$eval('.marke-punkt', (m) => m.map((x) => parseInt(x.firstChild.textContent) || 0)));
    await p.tap('#tab-liste'); const cm = await p.$$eval('.rang-cm', (x) => x.map((y) => parseInt(y.firstChild.textContent) || 0));
    assert.equal(cm.length, 20); assert.deepEqual(cm, [...cm].sort((a, c) => c - a)); assert.equal(cm[0], max); assert.ok(satz.includes(cm[0] + ' cm'));
    const paare = await p.$$eval('.rang li', (l) => l.map((x) => [parseInt(x.querySelector('.rang-cm').textContent) || 0, parseInt(x.querySelector('.rang-tal').textContent.slice(4)) || 0]));
    assert.ok(paare.every(([o, u]) => u <= o) && paare[0][1] < paare[0][0] / 2, 'Tal und Berg vertauscht oder gleich: ' + JSON.stringify(paare));
    await p.tap('[data-art=heute]'); assert.equal(await p.isVisible('#tage'), false);
  });
  await test('Gebiet: drei Summen, Tage, Tippen auf Balken, Fertig schließt', async (p) => {
    await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=kitzsteinhorn]');
    assert.equal(await p.textContent('#gebiet-titel'), 'Kitzsteinhorn / Kaprun'); assert.equal(await p.$$eval('.tg details', (d) => d.length), 14);
    await p.locator('.spalte').nth(11).tap(); assert.match(await p.textContent('#balken-wert'), /25\.12\.: Berg \d+ cm/);
    await p.locator('.tg summary').first().tap(); assert.equal(await p.locator('.tg-teile').first().isVisible(), true);
    await p.tap('#blatt-gebiet [data-zu]'); await warte(p, () => document.getElementById('blatt-gebiet').hidden);
  });
  const lawine = async (p, id) => { await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=' + id + ']'); await warte(p, () => !/geladen/.test(document.getElementById('lawinen').textContent)); return p.textContent('#lawinen'); };
  await test('Lawinen: Stufe oben und unten, Problem, Gültigkeit, Link; Abruf erst im Gebiet', async (p, st) => {
    await fertig(p); assert.equal(st.lawAbrufe, undefined); assert.match(await lawine(p, 'hintertux'), /^3Erheblichüber 2\.400 m2Mäßigunter 2\.400 mProbleme: Triebschnee, AltschneeGilt bis heute \d\d:\d\d · Zillertaler Alpen Nordwest · Land Tirol, abgerufen \d\d:\d\dGanzen Lawinenbericht öffnen$/);
    assert.equal(await p.getAttribute('#lawinen .law-link', 'href'), 'https://lawinen.report/bulletin/latest?region=AT-07-23-02');
    st.law = null; await p.clock.runFor(1201e3); assert.match(await p.textContent('#lawinen'), /^3Erheblich/, 'kurzer Ausfall'); await p.clock.runFor(2600e3); assert.match(await p.textContent('#lawinen'), /^(Die Stufe ist gerade nicht erreichbar|Für diese Region gibt es gerade keinen)/, 'nach einer Stunde keine alte Stufe');
  });
  const lange = (versatz = 0) => { const l = LAWINEN(); l.jetzt += versatz; for (const q of Object.values(l.quellen)) { q.am += versatz; for (const x of q.berichte) { x.von += versatz; x.bis += versatz + 10 * 3600e3; } } return l; };
  await test('Lawinen: lange gültiger Bericht, aber eine Stunde nichts Neues: keine Stufe', async (p, st) => {
    st.law = lange(); assert.match(await lawine(p, 'hintertux'), /^3Erheblich/); st.law = null; await p.clock.runFor(3000e3); assert.match(await p.textContent('#lawinen'), /^3Erheblich/); await p.clock.runFor(1300e3); assert.match(await p.textContent('#lawinen'), /^Die Stufe ist gerade nicht erreichbar/);
  });
  for (const h of [-3, 3]) await test('Lawinen: Uhr am Gerät geht ' + h + ' Stunden falsch, es gilt die des Dienstes', async (p, st) => { st.law = lange(-h * 3600e3); for (const x of st.law.quellen.tirol.berichte) x.bis = x.von + 2 * 3600e3; assert.match(await lawine(p, 'hintertux'), /^3Erheblich/); });
  await test('Lawinen: Uhr zurückgestellt und Dienst weg: keine Stufe; Dienst wieder da: neu geholt', async (p, st) => {
    const neu = async () => { await p.tap('#blatt-gebiet [data-zu]'); await warte(p, () => document.getElementById('blatt-gebiet').hidden); await p.tap('[data-id=hintertux]'); await p.waitForTimeout(150); return p.textContent('#lawinen'); };
    st.law = lange(); assert.match(await lawine(p, 'hintertux'), /^3Erheblich/); await p.clock.runFor(1900e3); st.law = null; await p.clock.setSystemTime(F.jetzt + 900e3); assert.match(await neu(), /nicht erreichbar/); st.law = lange(); await p.clock.setSystemTime(F.jetzt + 200e3); await neu(); assert.match(await neu(), /^3Erheblich/);
  });
  const felder = (p) => p.$$eval('.rang li button', (l) => Object.fromEntries(l.map((x) => [x.dataset.id, x.querySelector('.rang-law')?.textContent || '']))), uebersicht = async (p) => { await fertig(p); await p.tap('#tab-liste'); await warte(p, () => document.querySelector('.rang-law [data-law]')); };
  // Alle Warnregionen der Startgebiete mit einer Stufe; nur Regionen aus „anders“ weichen ab
  const ueberall = async (p, st, s, anders = {}) => { const alle = [...new Set([].concat(...await p.evaluate(() => GEBIETE_START.map((g) => WARNREGIONEN[g.id] || []))))]; for (const q of Object.values(st.law.quellen)) { const v = q.berichte[0]; q.am = st.law.jetzt - 60e3; q.berichte = alle.map((r) => ({ ...v, regionen: [r], stufen: [{ s: anders[r] || s, ab: null, unter: null, zeit: '' }] })); } };
  const vor = (p, id) => p.getAttribute('.rang [data-id=' + id + ']', 'aria-label');
  await test('Lawinen in der Übersicht: Stufe mit Farbe; ohne Angabe steht „–“; Erklärung, Gültigkeit und Quellen darunter; Tipp öffnet das Gebiet', async (p, st) => {
    await uebersicht(p); const f = await felder(p); assert.equal(f.hintertux, 'Lawinen 3'); assert.equal(f.laax, 'Lawinen 4'); for (const id of ['kitzsteinhorn', 'lech', 'garmisch', 'feldberg']) assert.equal(f[id], 'Lawinen –', id);
    const farbe = (id) => p.$eval('.rang [data-id=' + id + '] .rang-law b', (e) => getComputedStyle(e).backgroundColor); assert.equal(await farbe('hintertux'), 'rgb(255, 153, 0)'); assert.equal(await farbe('laax'), 'rgb(255, 0, 0)'); assert.doesNotMatch(await farbe('lech'), /rgb\(204, 255, 102\)/);
    assert.match(await vor(p, 'hintertux'), /Tal \d+ cm, Lawinengefahr jetzt 3, erheblich$/); assert.match(await vor(p, 'lech'), /Lawinengefahr: keine Angabe$/);
    assert.match(await p.textContent('#law-hinweis'), /abseits der Pisten.*nicht für den gewählten Zeitraum.*gilt bis heute \d\d:\d\d, abgerufen \d\d:\d\d.*1 gering, 2 mäßig, 3 erheblich, 4 groß, 5 sehr groß.*nicht, dass keine Gefahr besteht.*Ersetzt nicht.*Land Tirol.*Salzburg.*SLF.*CC BY 4\.0/); assert.match(await p.textContent('#law-aus'), /zum Teil nicht erreichbar/); assert.equal(st.lawAbrufe, 1); await p.tap('.rang [data-id=hintertux]'); assert.match(await p.textContent('#lawinen'), /^3Erheblich/); assert.equal(st.lawAbrufe, 1);
  });
  await test('Lawinen in der Übersicht: höherer Nachbar steht getrennt, unbekannter als +, beides auch zum Vorlesen', async (p, st) => {
    await ueberall(p, st, 2, { 'AT-07-15': 3, 'AT-05-06': 3 }); await uebersicht(p); const f = await felder(p); assert.equal(await p.isVisible('#law-aus'), false); assert.equal(f.hintertux, 'Lawinen 2 nahe 3'); assert.equal(f.stanton, 'Lawinen 2+');
    assert.match(await vor(p, 'hintertux'), /Lawinengefahr jetzt 2, mäßig, nahebei 3, erheblich$/); assert.match(await vor(p, 'stanton'), /2, mäßig, daneben eine Region ohne bekannte Stufe$/); assert.match(await p.textContent('#satz'), /Lawinengefahr Kitzsteinhorn jetzt: Stufe 2 \(mäßig\), nahebei 3 \(erheblich\)\.$/);
  });
  await test('Lawinen in der Übersicht: Satz ab Stufe 3 mit „jetzt“, nie bei einem späteren Tag; Stufe 4 anderswo wird genannt', async (p, st) => {
    await ueberall(p, st, 3); await uebersicht(p); const satz = () => p.textContent('#satz'); assert.match(await satz(), /^Am meisten: ([^,]+),.* Lawinengefahr \1 jetzt: Stufe 3 \(erheblich\)(, daneben eine Region ohne bekannte Stufe)?\.$/);
    await p.locator('#tag button').nth(3).tap(); assert.match(await satz(), /^Donnerstag, .*am meisten /); assert.doesNotMatch(await satz(), /Lawinen/); await p.locator('#tag button').first().tap(); await p.tap('#tab-karte'); assert.doesNotMatch(await satz(), /Lawinen/);
  });
  await test('Lawinen in der Übersicht: Stufe 4 an einem anderen Ort steht im Satz, Stufe 2 nicht', async (p, st) => {
    await ueberall(p, st, 2, { 'CH-5124': 4 }); await uebersicht(p); const s = await p.textContent('#satz'); assert.match(s, /Lawinengefahr jetzt ab Stufe 4: [^.]*Laax[^.]*\.$/); assert.doesNotMatch(s, /Hintertux jetzt/);
  });
  await test('Lawinen in der Übersicht: abgelaufen verschwindet binnen einer Minute', async (p, st) => {
    for (const q of Object.values(st.law.quellen)) for (const x of q.berichte) x.bis = st.law.jetzt + 200e3; await uebersicht(p); await p.clock.runFor(270e3); assert.deepEqual(Object.values(await felder(p)).filter((x) => /\d/.test(x)), []);
  });
  await test('Lawinen in der Übersicht: Dienst von Anfang an weg wird gesagt, der Schnee bleibt', async (p, st) => {
    st.law = null; await fertig(p); await p.tap('#tab-liste'); await warte(p, () => !document.getElementById('law-aus').hidden); assert.match(await p.textContent('#law-aus'), /nicht erreichbar.*nicht, dass keine Gefahr besteht/); assert.deepEqual([...new Set(Object.values(await felder(p)))], ['Lawinen –']); assert.equal((await p.$$('.rang li')).length, 20);
  });
  await test('Lawinen in der Übersicht: eine Stunde nichts Neues, keine Stufe mehr', async (p, st) => {
    st.law = lange(); await uebersicht(p); st.law = null; await p.clock.runFor(3000e3); assert.equal((await felder(p)).hintertux, 'Lawinen 3'); await p.clock.runFor(700e3); assert.equal((await felder(p)).hintertux, 'Lawinen –'); assert.equal(await p.isVisible('#law-aus'), true);
  });
  for (const [b, gross] of [[320, ''], [320, '200%'], [402, '']]) await test('Lawinen in der Übersicht: Name bleibt lesbar, kein Überlauf, ' + b + ' px ' + gross, async (p, st) => {
    await ueberall(p, st, 2, { 'AT-07-15': 3 });
    await p.setViewportSize({ width: b, height: 700 }); if (gross) await p.addStyleTag({ content: 'html{font-size:' + gross + '!important}' }); await uebersicht(p);
    assert.deepEqual(await p.$$eval('.rang *, #law-hinweis *', (l) => l.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className)), []); const breit = await p.$$eval('.rang-name', (l) => Math.min(...l.map((e) => e.getBoundingClientRect().width))); assert.ok(breit >= 110, 'Name nur ' + breit + ' px breit');
  });
  const lawKarte = async (p) => { await fertig(p); await p.tap('[data-karte=lawinen]'); await warte(p, () => document.querySelector('.law-flaeche[data-law]') && document.querySelector('.marke-punkt[data-law]')); await p.clock.runFor(300); };
  await test('Lawinenkarte: Regionen und Marken in den amtlichen Farben, Schneefläche und Zeitraum weg, zurück ist alles wieder da', async (p, st) => {
    await ueberall(p, st, 2, { 'AT-07-15': 3, 'CH-5124': 4 }); await fertig(p); await flaeche(p); assert.equal(st.lawAbrufe, undefined); await lawKarte(p);
    const n = await p.$$eval('.law-flaeche', (l) => l.reduce((o, e) => { const s = e.getAttribute('data-law') || '-'; o[s] = (o[s] || 0) + 1; return o; }, {})); assert.equal(n[3], 1); assert.equal(n[4], 1); assert.ok(n[2] >= 5); assert.ok(n['-'] >= 100, 'ohne Angabe bleibt grau');
    assert.deepEqual(await p.$$eval('.law-flaeche', (l) => [...new Set(l.map((e) => (e.getAttribute('data-law') || '-') + getComputedStyle(e).fill))].sort()), ['-rgb(138, 148, 163)', '2rgb(255, 255, 0)', '3rgb(255, 153, 0)', '4rgb(255, 0, 0)']);
    assert.equal(await farbe(p, .2, .5), null, 'Schneefläche noch da'); for (const s of ['#art', '#tag', '#tage-zeile', '#legende']) assert.equal(await p.isVisible(s), false, s); assert.match(await p.textContent('#legende-law'), /1 gering.*2 mäßig.*3 erheblich.*4 groß.*5 sehr groß.*grau: keine Angabe/);
    assert.match(await p.textContent('#satz'), /^Lawinengefahr jetzt, abseits der Pisten \(gilt bis heute \d\d:\d\d, abgerufen \d\d:\d\d\)\. Höchste bekannte Stufe in deinen Gebieten: 4, groß \(Laax\)\. Für \d+ Gebiete keine Angabe\.$/); assert.doesNotMatch(await p.textContent('.leaflet-control-attribution'), /Fläche: DWD/, 'Stand der Schneefläche steht bei den Lawinen'); assert.match(await p.textContent('.leaflet-control-attribution'), /Lawinen: Land Tirol, Lawinenwarndienst Salzburg, SLF \(CC BY 4\.0\)/);
    const m = await p.$$eval('.marke', (l) => l.map((e) => [e.getAttribute('aria-label'), e.querySelector('.marke-punkt').firstChild.textContent])); assert.ok(m.some(([a, z]) => /Laax.*Lawinengefahr jetzt 4, groß/.test(a) && z === '4')); assert.ok(m.some(([a, z]) => /Feldberg.*keine Angabe/.test(a) && z === '–')); assert.equal(st.lawAbrufe, 1);
    await p.tap('[data-karte=schnee]'); await flaeche(p); assert.equal((await p.$$('.law-flaeche')).length, 0); for (const s of ['#art', '#tag', '#tage-zeile', '#legende']) assert.equal(await p.isVisible(s), true, s); assert.doesNotMatch(await p.textContent('#satz'), /Lawinen/); assert.doesNotMatch(await p.textContent('.leaflet-control-attribution'), /Lawinen/); assert.match(await p.textContent('.leaflet-control-attribution'), /Fläche: DWD, Stand/);
  });
  await test('Lawinenkarte: Tipp auf eine Region zeigt den Bericht, ohne Erlaubnis nur den Link', async (p, st) => {
    await ueberall(p, st, 2); await lawKarte(p); const tipp = async (id) => { await p.$eval('.law-flaeche[data-region="' + id + '"]', (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 420 }))); await p.clock.runFor(400); return p.textContent('.leaflet-popup-content'); };
    assert.match(await tipp('AT-07-15'), /^Tuxer Alpen West2Mäßig.*Gilt bis heute.*Ganzen Lawinenbericht öffnen$/); const v = await tipp('AT-08-01'); assert.doesNotMatch(v, /\dMäßig/); assert.match(v, /fehlt die Erlaubnis.*Vorarlberg$/);
  });
  await test('Lawinenkarte: Satz nennt die höhere Stufe im Umkreis; bei gleicher Stufe führt im Bündel das Gebiet mit höherem Umkreis', async (p, st) => {
    const [r, name] = await p.evaluate(() => { const eigen = new Set(GEBIETE_START.map((g) => (WARNREGIONEN[g.id] || [])[0])); for (const g of GEBIETE_START) for (const x of (WARNREGIONEN[g.id] || []).slice(1)) if (!eigen.has(x) && /^(AT-07|AT-05|CH-)/.test(x) && /^(AT-07|AT-05|CH-)/.test(WARNREGIONEN[g.id][0])) return [x, g.name]; });
    await ueberall(p, st, 2, { [r]: 4 }); await lawKarte(p); assert.match(await p.textContent('#satz'), /Höchste bekannte Stufe in deinen Gebieten: 2, mäßig \(.*\), im Umkreis bis 4, groß\. Für \d+ Gebiete keine Angabe\.$/);
    const m = await p.$$eval('.marke', (l) => l.map((e) => e.getAttribute('aria-label'))); assert.ok(m.some((a) => a.startsWith(name) && /nahebei 4, groß/.test(a)), name + ': ' + JSON.stringify(m));
  });
  await test('Lawinenkarte: Grenzen einmal nicht ladbar: der nächste Anlass lädt sie von selbst nach', async (p, st, c) => {
    await ueberall(p, st, 2); await c.route('**/warnflaechen.json', (r) => r.abort()); await fertig(p); await p.tap('[data-karte=lawinen]'); await warte(p, () => !document.getElementById('karte-hinweis').hidden); st.fehler.length = 0;
    await c.unroute('**/warnflaechen.json'); await p.tap('#tab-liste'); await p.tap('#tab-karte'); await warte(p, () => document.querySelector('.law-flaeche[data-law]')); assert.equal(await p.isVisible('#karte-hinweis'), false);
  });
  await test('Lawinenkarte: offenes Infofenster verliert die Stufe, sobald der Bericht abläuft', async (p, st) => {
    await ueberall(p, st, 3); for (const q of Object.values(st.law.quellen)) for (const x of q.berichte) x.bis = st.law.jetzt + 400e3; await lawKarte(p);
    await p.$eval('.law-flaeche[data-region="AT-07-15"]', (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 420 }))); await p.clock.runFor(400); assert.match(await p.textContent('.leaflet-popup-content'), /3Erheblich/);
    await p.clock.runFor(480e3); assert.equal((await p.$$('.law-flaeche[data-law]')).length, 0); const x = await p.textContent('.leaflet-popup-content'); assert.doesNotMatch(x, /Erheblich/); assert.match(x, /^Tuxer Alpen West.*nicht, dass keine Gefahr besteht/);
  });
  await test('Lawinenkarte: Läuft der Bericht im offenen Infofenster ab, sagt die Vorlesefunktion das genau einmal, und der Fokus bleibt im Fenster', async (p, st) => {
    await ueberall(p, st, 3); for (const q of Object.values(st.law.quellen)) for (const x of q.berichte) x.bis = st.law.jetzt + 400e3; await lawKarte(p); assert.equal(await p.getAttribute('#law-ansage', 'role'), 'status');
    await p.selectOption('#law-region', 'AT-07-15'); await p.focus('#law-wahl button'); await p.keyboard.press('Enter'); await p.clock.runFor(400); await p.focus('.leaflet-popup .law-link'); assert.equal(await p.textContent('#law-ansage'), '');
    await p.evaluate(() => { window.gesagt = []; new MutationObserver(() => gesagt.push(document.getElementById('law-ansage').textContent)).observe(document.getElementById('law-ansage'), { childList: true }); });
    await p.clock.runFor(480e3); assert.deepEqual(await p.evaluate(() => gesagt), ['Lawinenbericht Tuxer Alpen West: Die Stufe ist nicht mehr aktuell. Das heißt nicht, dass keine Gefahr besteht.']); assert.ok(await p.evaluate(() => !!document.activeElement.closest('.leaflet-popup')), 'Fokus verloren');
    await p.keyboard.press('Escape'); await p.clock.runFor(400); assert.equal((await p.$$('.leaflet-popup')).length, 0);
  });
  for (const min of [7, 9.5]) await test('Lawinen: Läuft der Bericht im offenen Gebiet ab, sagt die Vorlesefunktion es, nach ' + min + ' Minuten', async (p, st) => {
    for (const q of Object.values(st.law.quellen)) for (const x of q.berichte) x.bis = st.law.jetzt + min * 60e3; assert.match(await lawine(p, 'hintertux'), /^3Erheblich/); assert.equal(await p.textContent('#gebiet-ansage'), '');
    await p.clock.runFor(660e3); assert.match(await p.textContent('#gebiet-ansage'), /^Lawinenbericht .*Hintertux.*: Die Stufe ist nicht mehr aktuell\./); await p.tap('#blatt-gebiet [data-zu]'); await p.clock.runFor(400); await p.tap('[data-id=hintertux]'); await p.clock.runFor(400); assert.equal(await p.textContent('#gebiet-ansage'), '', 'beim neuen Öffnen leer');
  });
  for (const h of [700, 760, 874]) await test('Karte: Legende schneidet keine Namen an, Höhe ' + h, async (p) => {
    await fertig(p); for (const art of ['schnee', 'lawinen']) { await p.tap('[data-karte=' + art + ']'); await p.tap('#karte-alle'); await p.waitForTimeout(200);
      const u = await p.evaluate(() => { const o = [...document.querySelectorAll('.legende')].find((l) => l.offsetHeight).getBoundingClientRect().top; return [...document.querySelectorAll('.marke-name')].filter((n) => n.getBoundingClientRect().bottom > o).map((n) => n.textContent); }); assert.deepEqual(u, [], art); }
  }, { viewport: { width: 402, height: h } });
  await test('Lawinenkarte: Region ohne Tippen wählen, Bericht bekommt den Fokus, Escape führt zurück', async (p, st) => {
    await ueberall(p, st, 2, { 'AT-07-15': 3 }); await fertig(p); assert.equal(await p.isVisible('#law-wahl'), false, 'auf der Schneekarte'); await lawKarte(p);
    assert.ok(await p.$eval('#law-wahl', (e) => e.offsetWidth <= 1 && e.offsetHeight <= 1), 'stört ohne Fokus'); assert.equal((await p.$$('#law-region option')).length, (await p.$$('.law-flaeche')).length); assert.deepEqual(await p.$$eval('#law-region optgroup', (l) => l.map((o) => o.label)), ['Tirol', 'Salzburg', 'Vorarlberg', 'Schweiz', 'Bayern']);
    await p.focus('#law-region'); assert.ok(await p.$eval('#law-wahl', (e) => e.offsetHeight >= 44 && e.getBoundingClientRect().right <= innerWidth && [...e.querySelectorAll('select, button')].every((x) => x.offsetHeight >= 44)), 'mit Fokus sichtbar');
    await p.selectOption('#law-region', 'AT-07-15'); await p.focus('#law-wahl button'); await p.keyboard.press('Enter'); await p.clock.runFor(400);
    const f = await p.evaluate(() => { const e = document.activeElement; return [e.className.includes('law-popup'), e.getAttribute('role'), e.getAttribute('aria-label'), e.textContent, e.querySelector('.leaflet-popup-close-button').getAttribute('aria-label')]; }); assert.deepEqual(f.slice(0, 3), [true, 'dialog', 'Lawinenbericht Tuxer Alpen West']); assert.match(f[3], /^Tuxer Alpen West3Erheblich.*Gilt bis heute/); assert.equal(f[4], 'Schließen');
    await p.keyboard.press('Escape'); await p.clock.runFor(400); assert.equal((await p.$$('.leaflet-popup')).length, 0); assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Bericht zeigen');
    await p.tap('[data-karte=schnee]'); assert.equal(await p.isVisible('#law-wahl'), false);
  });
  for (const [b, h, gross] of [[568, 320, ''], [568, 320, '200%'], [320, 568, '200%'], [874, 402, '200%'], [402, 874, ''], [320, 568, '300%'], [375, 667, '300%'], [568, 320, '300%']]) await test('Lawinenkarte: Legende verdeckt „Alle zeigen“ nicht, ' + b + ' × ' + h + ' ' + gross, async (p, st) => {
    await ueberall(p, st, 2); await fertig(p); if (gross) await p.evaluate((g) => { document.documentElement.style.fontSize = g; }, gross); await p.$eval('[data-karte=lawinen]', (e) => e.click()); await warte(p, () => document.querySelector('.law-flaeche[data-law]')); await p.waitForTimeout(150);
    const m = await p.evaluate(() => { const l = document.getElementById('legende-law'), r = l.getBoundingClientRect(); return { luft: r.top - document.getElementById('karte-alle').getBoundingClientRect().bottom, quer: [...l.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1), text: l.innerText.replace(/\s+/g, ' ') }; });
    assert.ok(m.luft >= 0, 'Überdeckung ' + m.luft); assert.equal(m.quer, false, 'Text abgeschnitten'); assert.match(m.text, /1.*2.*3.*4.*5.*grau: keine Angabe/);
  }, { viewport: { width: b, height: h } });
  for (const [b, h, gross] of [[402, 874, '100%'], [402, 874, '200%'], [402, 874, '250%'], [402, 874, '300%'], [320, 568, '200%'], [320, 568, '300%'], [874, 402, '100%'], [568, 320, '200%'], [568, 320, '300%']]) await test('Karte bei großer Schrift: durch Schieben ganz erreichbar, Legende über der Leiste, ' + b + ' × ' + h + ' ' + gross, async (p, st) => {
    await ueberall(p, st, 2); await fertig(p); await p.evaluate((g) => { document.documentElement.style.fontSize = g; }, gross); await p.$eval('[data-karte=lawinen]', (e) => e.click()); await warte(p, () => document.querySelector('.law-flaeche[data-law]')); await p.waitForTimeout(150);
    const mass = () => p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { luft: r('.tabbar').top - r('#legende-law').bottom, rest: document.getElementById('inhalt').scrollHeight - document.getElementById('inhalt').clientHeight, oben: r('.karte-huelle').top, kopf: r('#kopf').bottom, hoch: r('.karte-huelle').height }; });
    if (gross === '100%') assert.equal((await mass()).rest, 0, 'in Normalgröße schiebt sich nichts');
    await p.mouse.move(60, (await mass()).kopf + 25); for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 300); await p.waitForTimeout(40); } const m = await mass(); assert.ok(m.luft >= 0, 'Legende ' + Math.round(-m.luft) + ' Punkte unter der Leiste'); assert.ok(m.hoch >= 200);
  }, { viewport: { width: b, height: h }, isMobile: false });
  for (const id of ['stubai', 'soelden']) await test('Lawinenkarte: Marke mit mehreren Gebieten zeigt das mit der höchsten Stufe, ' + id, async (p, st) => {
    const r = await p.evaluate((x) => WARNREGIONEN[x][0], id); await ueberall(p, st, 2, { [r]: 4 }); await lawKarte(p); const m = await p.$$eval('.marke', (l) => l.map((e) => [e.getAttribute('aria-label'), e.querySelector('.marke-punkt').firstChild.textContent])), name = await p.evaluate((x) => GEBIETE_START.find((g) => g.id === x).name, id);
    const k = m.find(([a]) => a.startsWith(name)); assert.equal(k?.[1][0], '4', JSON.stringify(m)); assert.match(k[0], /weitere/);
  });
  await test('Lawinenkarte: Grenzen kommen erst nach dem Zurückschalten an: Schneekarte bleibt frei', async (p, st, c) => {
    let los; const tor = new Promise((r) => { los = r; }), da = []; await c.route('**/warnflaechen.json', async (r) => { await tor; await r.continue(); da.push(1); }); await ueberall(p, st, 2); await fertig(p); await p.tap('[data-karte=lawinen]'); await p.tap('[data-karte=schnee]'); los(); for (let i = 0; i < 40 && !da.length; i++) await p.waitForTimeout(50); await p.waitForTimeout(400); assert.equal(da.length, 1); assert.equal((await p.$$('.law-flaeche')).length, 0);
  });
  await test('Lawinenkarte: Dienst weg: alles grau und gesagt; abgelaufen verliert die Farbe binnen einer Minute', async (p, st) => {
    const l = st.law; st.law = null; await fertig(p); await p.tap('[data-karte=lawinen]'); await warte(p, () => document.querySelector('.law-flaeche') && /nicht erreichbar/.test(document.getElementById('satz').textContent)); assert.match(await p.textContent('#satz'), /nicht, dass keine Gefahr besteht/); assert.equal((await p.$$('[data-law].law-flaeche, .marke-punkt[data-law]')).length, 0); await p.clock.runFor(61e3); assert.deepEqual(await p.$$eval('.marke', (l) => l.map((e) => e.getAttribute('aria-label')).filter((a) => !/Lawinengefahr: keine Angabe/.test(a))), []);
    st.law = l; await ueberall(p, st, 3); for (const q of Object.values(l.quellen)) for (const x of q.berichte) x.bis = l.jetzt + 400e3; await p.clock.runFor(61e3); await p.tap('[data-karte=schnee]'); await lawKarte(p); await p.clock.runFor(480e3); assert.equal((await p.$$('[data-law].law-flaeche, .marke-punkt[data-law]')).length, 0);
  });
  await test('Lawinenkarte: Grenzen nicht ladbar: Marken bleiben, Hinweis steht da; schnell hin und her bleibt beim letzten Tipp', async (p, st, c) => {
    await ueberall(p, st, 2); await c.route('**/warnflaechen.json', (r) => r.abort()); await fertig(p); await p.tap('[data-karte=lawinen]'); await warte(p, () => document.querySelector('.marke-punkt[data-law]') && !document.getElementById('karte-hinweis').hidden); assert.match(await p.textContent('#karte-hinweis'), /Regionen/); st.fehler.length = 0;
    await c.unroute('**/warnflaechen.json'); for (const x of ['schnee', 'lawinen', 'schnee']) await p.tap('[data-karte=' + x + ']'); await flaeche(p); await p.waitForTimeout(300); assert.equal((await p.$$('.law-flaeche')).length, 0); assert.equal(await p.isVisible('#karte-hinweis'), false);
  });
  for (const [b, gross] of [[320, ''], [320, '200%'], [402, ''], [402, '200%']]) await test('Auswahl oben und Karte: nichts überlappt oder ragt hinaus, ' + b + ' px ' + gross, async (p, st) => {
    await ueberall(p, st, 2); await p.setViewportSize({ width: b, height: 700 }); if (gross) await p.addStyleTag({ content: 'html{font-size:' + gross + '!important}' }); await fertig(p);
    const pruefe = (wo) => p.evaluate((wo) => { const aus = [], r = (e) => e.getBoundingClientRect(), da = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent); if (r(document.getElementById('kopf')).bottom > r(document.getElementById('steuer')).top + 1) aus.push('Kopf über Auswahl');
      for (const e of da('.steuer button, .karte-leiste button')) if (e.scrollWidth > e.clientWidth + 1 || r(e).height < 43.5) aus.push(wo + ' eng: ' + e.textContent); for (const e of da('.steuer *, .karte-leiste *, .legende:not([hidden]) *')) if (r(e).right > innerWidth + 1 || r(e).left < -1) aus.push(wo + ' draußen: ' + (e.id || e.textContent));
      const k = da('.steuer button, .karte-leiste button'); k.forEach((x, i) => k.slice(i + 1).forEach((y) => { const a = r(x), c = r(y); if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) aus.push(wo + ' überlappt: ' + x.textContent + '/' + y.textContent); })); return aus; }, wo);
    assert.deepEqual(await pruefe('Schnee'), []); await p.$eval('[data-karte=lawinen]', (e) => e.click()); await p.clock.runFor(300); await p.waitForTimeout(150); assert.deepEqual(await pruefe('Lawinen'), []); await warte(p, () => document.querySelector('.law-flaeche[data-region="AT-07-15"]')); await p.$eval('.law-flaeche[data-region="AT-07-15"]', (e) => { const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); }); await p.clock.runFor(600); const [f, kr, kn] = await p.evaluate(() => ['.leaflet-popup-content-wrapper', '#karte', '.leaflet-popup-close-button'].map((s) => document.querySelector(s).getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, b: r.width, h: r.height }))); assert.ok(f.l >= kr.l - 1 && f.r <= kr.r + 1, 'Infofenster ragt hinaus: ' + f.l + '–' + f.r + ' in ' + kr.l + '–' + kr.r); assert.ok(kn.b >= 44 && kn.h >= 44, 'Schließen zu klein: ' + kn.b); await p.$eval('.leaflet-popup-close-button', (e) => e.click()); const [l, q] = await p.evaluate(() => ['#legende-law', '.leaflet-control-attribution'].map((s) => document.querySelector(s).getBoundingClientRect()).map((r) => ({ o: r.top, u: r.bottom }))); assert.ok(l.u <= q.o + 1, 'Quellen verdecken die Legende: ' + l.u + ' > ' + q.o);
  });
  await test('Lawinen: Schweiz mit Link auf slf.ch', async (p) => { assert.match(await lawine(p, 'laax'), /^4Großfür die ganze Region/); assert.equal(await p.getAttribute('#lawinen .law-text a', 'href'), 'https://www.slf.ch'); });
  for (const [id, was, muster] of [['kitzsteinhorn', 'Quelle hängt seit Stunden', /^Die Stufe ist gerade nicht erreichbar\. Das heißt nicht/], ['garmisch', 'Bayern', /^Die Stufe zeigen wir hier nicht.*Lawinenwarndienst Bayern$/], ['lech', 'Vorarlberg', /Vorarlberg$/], ['feldberg', 'ohne Bericht', /kennen wir keinen amtlichen Lawinenbericht\. Das heißt nicht/]])
    await test('Lawinen: ' + was + ' zeigt keine Stufe', async (p) => { assert.match(await lawine(p, id), muster); assert.equal(await p.$$eval('#lawinen [data-law]', (x) => x.length), 0); });
  await test('Lawinen: Dienst weg, keine Stufe, Rest bleibt', async (p, st) => { st.law = null; assert.match(await lawine(p, 'hintertux'), /nicht erreichbar/); assert.equal(await p.$$eval('.tg details', (d) => d.length), 14); });
  for (const [b, gross] of [[320, ''], [320, '200%'], [402, '']]) await test('Lawinen: kein Überlauf im Gebiet, ' + b + ' px ' + gross, async (p, st) => {
    st.law.quellen.tirol.berichte[0].regionen.pop(); st.law.quellen.tirol.berichte.push({ ...st.law.quellen.tirol.berichte[0], regionen: ['AT-07-15'], stufen: [{ s: 4, ab: 2400, unter: null, zeit: '' }, { s: 2, ab: null, unter: 2400, zeit: '' }] });   // höhere Nachbarregion: längster Text
    await p.setViewportSize({ width: b, height: 700 }); if (gross) await p.addStyleTag({ content: 'html{font-size:' + gross + '!important}' }); assert.match(await lawine(p, 'hintertux'), /^3Erheblich.*Im Umkreis höher: Tuxer Alpen West4Groß/);
    assert.deepEqual(await p.$$eval('.law, .law *', (l) => l.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className)), []); assert.ok((await p.locator('.law-link').boundingBox()).height >= 44);
  });
  const messung = async (p, id) => { await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=' + id + ']'); await warte(p, () => !/geladen/.test(document.getElementById('liegt').textContent)); return p.textContent('#liegt'); };
  await test('Schnee liegt: Station, Höhe, Entfernung, Uhrzeit; bleibt beim Neuzeichnen', async (p) => {
    const t = await messung(p, 'lech'); assert.match(t, /^143 cmTeststation, 2\.205 m, 8 km entferntGemessen heute \d\d:\d\d · Land Tirol$/);
    await p.clock.runFor(601e3); assert.equal(await p.textContent('#liegt'), t);
  });
  await test('Schnee liegt: fremder Text bleibt Text, Station im Gebiet', async (p) => { assert.match(await messung(p, 'titlis'), /<b>Lange-Stationsbezeichnung<\/b> am Gletscher, 2\.205 m, im Gebiet/); });
  await test('Schnee liegt: Tageswert nennt den Tag statt einer Uhrzeit', async (p) => { assert.match(await messung(p, 'feldberg'), /Gemessen \w\w\.? \d\d\.\d\d\. früh · Deutscher Wetterdienst/); });
  await test('Schnee liegt: veraltet oder ohne Station sagt es das', async (p) => {
    assert.match(await messung(p, 'laax'), /^Keine aktuelle Messstation/); await p.tap('#blatt-gebiet [data-zu]'); await warte(p, () => document.getElementById('blatt-gebiet').hidden); await p.tap('[data-id=warth]'); assert.match(await p.textContent('#liegt'), /^Keine aktuelle Messstation/);
  });
  for (const [was, antwort] of [['fehlt', { status: 404, body: '' }], ['kaputt', { body: '{"gebiete":' }], ['einen Tag alt', { body: STATIONEN.replace(/"stand":\d+/, '"stand":' + (JETZT - 90000)) }]]) await test('Schnee liegt: Messdatei ' + was + ', der Rest bleibt', async (p, st, c) => {
    await c.route('**/karten/stationen.json', (r) => r.fulfill(antwort)); assert.match(await messung(p, 'lech'), /nicht erreichbar/); assert.equal(await p.$$eval('.tg details', (d) => d.length), 14);
  });
  await test('Zurück-Geste schließt das Gebiet, zwei schnelle Tipps auf Fertig verlassen die App nicht', async (p) => {
    await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=laax]'); await p.goBack(); await warte(p, () => document.getElementById('blatt-gebiet').hidden);
    await p.tap('#knopf-suche'); await p.fill('#suche', 'laax'); await p.tap('#suche-liste [data-id=laax]');
    await p.evaluate(() => { const k = document.querySelector('#blatt-gebiet [data-zu]'); k.click(); k.click(); });
    await warte(p, () => document.getElementById('blatt-gebiet').hidden); assert.equal(await p.isVisible('#blatt-suche'), true); assert.equal(p.url(), U);
  });
  await test('Suche: aufnehmen lädt nur das neue Gebiet; Doppeltipp auf den Stern ändert nichts', async (p, st) => {
    await fertig(p); await p.tap('#knopf-suche'); await p.fill('#suche', 'obertauern'); const s = p.locator('.such-stern').first();
    await s.tap(); await s.tap(); assert.equal(await s.getAttribute('aria-pressed'), 'false'); assert.equal(await p.evaluate(() => JSON.parse(localStorage['powder-gebiete']).length), 20);
    await p.waitForTimeout(300); const vor = st.abrufe.length; await s.tap(); await p.waitForTimeout(500);
    for (const u of st.abrufe.slice(vor)) assert.equal(u.searchParams.get('latitude').split(',').length, 1);
    await p.tap('#blatt-suche [data-zu]'); await p.tap('#tab-liste'); await warte(p, () => document.querySelectorAll('.rang li').length === 21);
    await warte(p, () => !document.querySelector('#rang').textContent.includes('Noch keine Werte'));
  });
  await test('Umlaute und mehrere Wörter in der Suche', async (p) => {
    await p.tap('#knopf-suche'); for (const q of ['soelden', 'Sölden', 'solden', 'schweiz titlis']) { await p.fill('#suche', q); assert.match(await p.textContent('.such-name'), /Sölden|Titlis/, q); }
    await p.fill('#suche', 'xyzxyz'); assert.equal(await p.textContent('#suche-meldung'), 'Kein Skigebiet gefunden.');
  });
  await test('Entfernen im Gebiet und Startgebiete wieder aufnehmen', async (p) => {
    await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=laax]'); await p.tap('#gebiet-merken'); assert.match(await p.textContent('#gebiet-meldung'), /entfernt/);
    await p.tap('#blatt-gebiet [data-zu]'); await warte(p, () => document.querySelectorAll('.rang li').length === 19);
    await p.tap('#tab-mehr'); await p.tap('#mehr-start'); assert.match(await p.textContent('#mehr-meldung'), /1 Gebiete/); await p.tap('#tab-liste'); assert.equal(await p.$$eval('.rang li', (l) => l.length), 20);
  });
  await test('Ohne Netz: letzte Werte bleiben, Hinweis steht da', async (p, st) => {
    await fertig(p); st.netz = 'aus'; await p.clock.runFor(3700e3); await warte(p, () => /nicht aktuell/.test(document.getElementById('stand').textContent)); assert.ok((await p.$$('.marke-punkt')).length > 5);
    await p.reload(); await warte(p, () => /nicht aktuell/.test(document.getElementById('stand').textContent)); assert.ok((await p.$$('.marke-punkt')).length > 5);
  });
  await test('Erster Start gesperrt (429): klare Meldung statt leerer Seite', async (p, st) => {
    await p.evaluate(() => localStorage.clear()); st.netz = '429'; await p.reload(); await warte(p, () => /keine weiteren Abrufe/.test(document.getElementById('satz').textContent)); assert.equal(await p.textContent('#stand'), 'Keine Werte');
  });
  const pause = async (p, min) => { await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => window.__weg, configurable: true }); window.__weg = true; document.dispatchEvent(new Event('visibilitychange')); }); await p.clock.setFixedTime(F.jetzt + min * 60e3 + 5000); await p.evaluate(() => { window.__weg = false; document.dispatchEvent(new Event('visibilitychange')); }); };
  await test('Pause über 5 Minuten: Karte, Auswahl bleibt; über 3 Stunden: alles auf Anfang', async (p) => {
    await fertig(p); await p.tap('[data-art=gefallen]'); await p.tap('#tab-liste'); await p.tap('[data-id=laax]'); await pause(p, 6);
    await warte(p, () => document.getElementById('blatt-gebiet').hidden && document.body.dataset.reiter === 'karte'); assert.match(await p.textContent('#tage-text'), /^Letzte/);
    await pause(p, 200); assert.match(await p.textContent('#tage-text'), /^Nächste 3/);
  });
  await test('Lawinenkarte an, 3 Stunden weg: zurück auf Schnee und alle Gebiete im Bild', async (p, st) => {
    await ueberall(p, st, 2); await lawKarte(p); await pause(p, 200); await flaeche(p); assert.equal(await p.isVisible('#legende'), true);
    const [alle, drin] = await p.$$eval('.marke-punkt', (m) => { const k = document.getElementById('karte').getBoundingClientRect(); return [m.length, m.filter((x) => { const r = x.getBoundingClientRect(); return r.left >= k.left && r.right <= k.right && r.top >= k.top && r.bottom <= k.bottom; }).length]; }); assert.ok(alle >= 5 && alle === drin, drin + ' von ' + alle + ' Marken im Bild');
  });
  for (const [name, k, v] of [['Gebiete', 'powder-gebiete', '["constructor","__proto__","laax"]'], ['Werte', 'powder-werte-1', '{"laax":null,"soelden":5,"titlis":{"stand":1e12}}']]) await test('Kaputter Speicher (' + name + ') legt die App nicht lahm', async (p) => {
    await p.evaluate(([x, y]) => localStorage.setItem(x, y), [k, v]); await p.reload(); await fertig(p); assert.ok((await p.$$('.marke-punkt')).length >= 1);
  });
  await test('Marke öffnet sich mit der Eingabetaste', async (p) => {
    await fertig(p); await p.locator('.marke:not(:has(.marke-mehr))').first().focus(); await p.keyboard.press('Enter'); assert.equal(await p.isVisible('#blatt-gebiet'), true);
  });
  await test('Neu geladen mit zwei offenen Blättern: danach schließt das erste Fertig', async (p) => {
    await fertig(p); await p.tap('#knopf-suche'); await p.tap('#suche-liste [data-id=laax]'); await p.reload(); await fertig(p);
    await p.goBack(); await p.tap('#knopf-suche'); await p.tap('#blatt-suche [data-zu]'); await warte(p, () => document.getElementById('blatt-suche').hidden && !document.getElementById('inhalt').inert);
  });
  await test('Balken: kräftig sind nur Tage, die überwiegend im Zeitraum liegen', async (p) => {
    await fertig(p); await p.tap('#tab-liste'); await p.tap('[data-id=kitzsteinhorn]');   // 28.12. früh, 3 Tage: 31.12. zählt nur bis zum Morgen
    const x = await p.$$eval('.balken-gross .an', (a) => a.map((y) => Math.floor(parseFloat(y.getAttribute('d').slice(1)) / 10) - 14)); assert.ok(x.length > 0 && x.every((n) => n >= 0 && n <= 2), 'kräftig: ' + x);
  });
  await test('Alles zurücksetzen lässt die Gebiete stehen', async (p) => {
    await fertig(p); await p.fill('#tage', '9'); await p.tap('#tab-mehr'); await p.tap('#mehr-zurueck'); await p.tap('#tab-karte'); assert.equal(await p.textContent('#tage-text'), 'Nächste 3 Tage'); assert.equal(await p.evaluate(() => (JSON.parse(localStorage['powder-gebiete'] || 'null') || { length: 20 }).length), 20);
  });
  for (const [b2, h] of [[320, 568], [402, 874], [820, 1180], [874, 402]]) for (const gross of [false, true]) {
    await test(`Kein Überlauf ${b2} × ${h}${gross ? ', große Schrift' : ''}`, async (p) => {
      if (gross) await p.addStyleTag({ content: 'html{font-size:130%}' }); await fertig(p);
      const breit = () => p.evaluate(() => { const v = innerWidth, aus = []; document.querySelectorAll('body *').forEach((e) => { if (e.closest('#karte, svg, .nur-sr') || !e.getClientRects().length) return; const r = e.getBoundingClientRect(); if (r.right > v + 1 || r.left < -1) aus.push(e.className + ' ' + Math.round(r.right)); }); return aus.slice(0, 4); });
      const teil = () => p.evaluate(() => [...document.querySelectorAll('.tg summary > span, .g-drei div, .steuer-art button, .legende span, .tg-teile > div, .legende')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 2).map((e) => e.textContent).slice(0, 4));
      assert.deepEqual(await breit(), []); assert.deepEqual(await teil(), []); const k = await p.locator('#karte').boundingBox(); assert.ok(k.height >= 150, 'Karte nur ' + k.height);
      await p.evaluate(() => { document.querySelector('#tab-liste').click(); }); assert.deepEqual(await breit(), []);
      await p.evaluate(() => { document.querySelector('[data-id=kitzsteinhorn]').click(); document.querySelector('.tg details').open = true; }); assert.deepEqual(await breit(), []); assert.deepEqual(await teil(), []);
    }, { viewport: { width: b2, height: h } });
  }
  await test('Home-Bildschirm-App: tiefere Kopfzeile verdeckt nichts', async (p) => {
    await fertig(p); await p.addStyleTag({ content: ':root{--oben-frei:30px}' });   // Playwright kennt display-mode: standalone nicht
    const unten = (s) => p.evaluate((x) => document.querySelector(x).getBoundingClientRect().bottom, s), oben = (s) => p.evaluate((x) => document.querySelector(x).getBoundingClientRect().top, s);
    assert.ok(await oben('.steuer') >= await unten('.kopf'), 'Kopfzeile verdeckt die Zeitraum-Wahl'); assert.ok(await unten('#karte') <= await oben('.tabbar'), 'Karte ragt unter die Tab-Leiste');
    await p.tap('#tab-mehr'); assert.ok(await oben('#reiter-mehr .gruppe-titel') >= await unten('.kopf'));
  });
  // Nachgestelltes Handy mit Mitteilungen: Erlaubnis, Anmeldung und rote Zahl; der Dienst antwortet aus dem Test
  const HANDY = (erlaubnis) => `(() => { const l = localStorage, sub = { endpoint: 'https://web.push.apple.com/x', toJSON: () => ({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { l.removeItem('t-sub'); return true; } };
    const reg = { pushManager: { getSubscription: async () => l.getItem('t-sub') ? sub : null, subscribe: async () => { l.setItem('t-sub', '1'); return sub; } } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, ready: Promise.resolve(reg), addEventListener() { } } }); window.PushManager = function () { };
    window.Notification = { get permission() { return l.getItem('t-erl') || 'default'; }, requestPermission: async () => { l.setItem('t-erl', '${erlaubnis}'); return '${erlaubnis}'; } };
    window.ZAHL = []; navigator.setAppBadge = async (n) => { ZAHL.push(n); }; navigator.clearAppBadge = async () => { ZAHL.push(0); }; })()`;
  const dienst = async (c) => { const d = { rufe: [], aus: false, wahl404: 0 }; await c.route((u) => u.hostname === 'powder-mitteilungen.stephanhandel.workers.dev', (r) => { const q = r.request(), pf = new URL(q.url()).pathname.replace('/api/', ''), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h }); d.rufe.push([q.method() + ' ' + pf, q.postDataJSON()]); if (d.aus) return r.abort(); if (pf === 'wahl' && d.wahl404-- > 0) return r.fulfill({ status: 404, headers: h, json: {} });
    return r.fulfill({ headers: h, json: pf.endsWith('schluessel') ? { publicKey: 'BAAA' } : { ok: true } }); }); d.wahlen = () => d.rufe.filter((x) => x[0] === 'POST wahl').map((x) => x[1]); return d; };
  const mehr = async (p) => { await p.tap('#tab-mehr'); await warte(p, () => document.getElementById('meldung').dataset.zustand !== 'laedt'); };
  await test('Mitteilungen: Dienst erst unter „Mehr“ gefragt; einschalten, Menge und Uhrzeit ändern, Gebiet ändern, ausschalten', async (p, st, c) => {
    const d = await dienst(c); await fertig(p); assert.equal(d.rufe.length, 0); await mehr(p); assert.equal(await p.isVisible('#m-schwelle'), false); await p.tap('#m-an'); await warte(p, () => /18 Uhr, wenn mindestens 20 cm/.test(document.getElementById('m-meldung').textContent));
    let w = d.wahlen(); assert.equal(w.length, 1); assert.match(w[0].geraet, /^[a-f0-9]{32}$/); assert.equal(w[0].wahl.schwelle, 20); assert.equal(w[0].wahl.uhr, '18:00'); assert.equal(w[0].wahl.gebiete.length, 20);
    await p.selectOption('#m-schwelle', '30'); await p.selectOption('#m-uhr', '07:00'); await warte(p, () => document.getElementById('m-meldung').textContent === 'Gespeichert.'); await p.tap('#mehr-suche'); await p.fill('#suche', 'feldberg'); await p.tap('[data-stern]'); 
    for (let i = 0; i < 40 && d.wahlen().length < 4; i++) await p.waitForTimeout(50); w = d.wahlen().at(-1).wahl; assert.equal(w.schwelle, 30); assert.equal(w.uhr, '07:00'); assert.notEqual(w.gebiete.length, 20);
    await p.reload(); await p.clock.runFor(1200); await fertig(p); await warte(p, () => ZAHL.includes(0)); await mehr(p); assert.equal(await p.inputValue('#m-schwelle'), '30'); assert.equal(await p.inputValue('#m-uhr'), '07:00');
    await p.tap('#m-probe'); await warte(p, () => /^Gesendet/.test(document.getElementById('m-meldung').textContent)); for (const s of ['#m-schwelle', '#m-uhr', '#m-probe', '#m-aus']) assert.ok((await p.locator(s).boundingBox()).height >= 44, s);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.tap('#m-aus'); await warte(p, () => document.getElementById('m-an').offsetParent); assert.ok(d.rufe.some((x) => x[0] === 'DELETE mitteilungen/abo')); assert.equal(await p.isVisible('#m-schwelle'), false);
  }, {}, HANDY('granted'));
  await test('Mitteilungen: Dienst weg oder Gerät dort vergessen: ehrliche Meldung, Nachholen beim nächsten Öffnen', async (p, st, c) => {
    const d = await dienst(c); await fertig(p); await mehr(p); await p.tap('#m-an'); await warte(p, () => /^Eingeschaltet/.test(document.getElementById('m-meldung').textContent));
    d.aus = true; await p.selectOption('#m-schwelle', '50'); await warte(p, () => /noch nicht beim Dienst/.test(document.getElementById('m-meldung').textContent)); d.aus = false; d.wahl404 = 1; const n = d.wahlen().length;
    await p.reload(); await p.clock.runFor(1200); await fertig(p); for (let i = 0; i < 60 && d.wahlen().length < n + 2; i++) await p.waitForTimeout(50); assert.equal(d.wahlen().at(-1).wahl.schwelle, 50); assert.equal(d.wahlen().length, n + 2); assert.ok(d.rufe.filter((x) => x[0] === 'POST mitteilungen/abo').length >= 2);
  }, {}, HANDY('granted'));
  await test('Mitteilungen: gesperrt zeigt den Weg in die Einstellungen; im Safari-Tab der Hinweis zum Home-Bildschirm', async (p, st, c) => {
    const d = await dienst(c); await fertig(p); await mehr(p); await p.tap('#m-an'); await warte(p, () => /gesperrt/.test(document.getElementById('m-hinweis').textContent)); assert.equal(await p.isVisible('#m-an'), false); assert.equal(d.wahlen().length, 0);
    const c2 = await b.newContext({ viewport: { width: 402, height: 874 }, serviceWorkers: 'block' }); await dienst(c2); const q = await c2.newPage(); await q.route((u) => u.hostname !== 'localhost' && !u.hostname.endsWith('workers.dev'), (r) => r.abort()); await q.addInitScript('delete window.PushManager; delete window.Notification'); await q.goto(U); await q.click('#tab-mehr'); await q.waitForFunction(() => /Home-Bildschirm/.test(document.getElementById('m-hinweis').textContent), null, { timeout: 8000 }); assert.equal(await q.isVisible('#m-an'), false); await c2.close();
  }, {}, HANDY('denied'));
  // Selbst aktualisieren: alte Fassung 900 eingerichtet, dann liegt eine neue auf dem Server
  const eingerichtet = async (p) => { await fertig(p); await warte(p, () => navigator.serviceWorker.controller); await warte(p, async () => (await navigator.serviceWorker.getRegistration()).active.state === 'activated'); };
  const build = (p) => p.evaluate(() => PW_VERSION.build), istBuild = (p, n) => warte(p, (x) => window.PW_VERSION && PW_VERSION.build === x, n);
  const uebernommen = (p, n) => warte(p, async (x) => (await caches.keys()).filter((k) => /^powder-\d/.test(k)).join() === 'powder-' + x, n);
  const wegSein = async (p, ms) => { await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await p.clock.fastForward(ms); await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); };
  // Steuert der Service Worker die Seite, fängt Playwright fremde Anfragen nicht mehr ab: hier antwortet die Seite selbst, nichts geht ins echte Netz
  const zaehler = `sessionStorage.setItem('t-starts', +(sessionStorage.getItem('t-starts') || 0) + 1);
    (() => { const F = ${JSON.stringify({ berg: F.berg, tal: F.tal })}, L = ${JSON.stringify(LAWINEN())}, echt = window.fetch.bind(window), j = (x) => Promise.resolve(new Response(JSON.stringify(x), { status: 200 }));
    window.fetch = (a, o) => { const u = new URL(a.url || a, location.href); if (u.origin === location.origin) return echt(a, o); if (u.pathname === '/api/lawinen') return j(L); if (u.hostname !== 'api.open-meteo.com') return Promise.reject(new TypeError('kein Netz im Test'));
      const n = u.searchParams.get('latitude').split(',').length, q = u.searchParams.has('daily') ? F.berg : F.tal; return j(n === 1 ? q[4] : Array.from({ length: n }, (_, i) => q[i % 20])); }; })()`, starts = (p) => p.evaluate(() => +sessionStorage.getItem('t-starts'));
  const SW = { serviceWorkers: 'allow' };
  await Promise.all(laufend); fassung = 900;
  await test('Aktualisieren: erster Besuch lädt nicht neu; neue Fassung kommt beim nächsten Öffnen von selbst, genau einmal', async (p) => {
    await eingerichtet(p); await p.waitForTimeout(600); assert.equal(await starts(p), 1); fassung = 901; await p.reload(); await istBuild(p, 901); await fertig(p); await p.waitForTimeout(800); assert.equal(await starts(p), 3);
    fassung = 902; await p.reload(); await uebernommen(p, 902); await p.waitForTimeout(800); assert.equal(await starts(p), 4, 'zweites Neuladen innerhalb von 10 Minuten');
  }, SW, zaehler, true);
  await Promise.all(laufend); fassung = 900;
  await test('Aktualisieren: wer gerade liest, wird nicht gestört; nach über 5 Minuten Pause neue Fassung, Auswahl bleibt', async (p) => {
    await eingerichtet(p); await p.$eval('#tage', (e) => { e.value = 5; e.dispatchEvent(new Event('input')); }); await p.tap('#tab-liste'); await p.tap('[data-id=hintertux]'); fassung = 901; await wegSein(p, 60e3); await uebernommen(p, 901); await p.waitForTimeout(500);
    assert.equal(await build(p), 900); assert.ok(await p.isVisible('#blatt-gebiet')); await wegSein(p, 60e3); await p.waitForTimeout(300); assert.equal(await build(p), 900);
    await wegSein(p, 360e3); await istBuild(p, 901); await fertig(p); assert.equal(await p.textContent('#tage-text'), 'Nächste 5 Tage'); assert.equal(await p.isVisible('#blatt-gebiet'), false); assert.equal(await starts(p), 2);
  }, SW, zaehler, true);
  await Promise.all(laufend); fassung = 900;
  await test('Aktualisieren: aus dem Hintergrund geholt, neue Fassung erst danach da: lädt sofort; nach 3 Stunden Auswahl auf Anfang', async (p) => {
    await eingerichtet(p); await p.$eval('#tage', (e) => { e.value = 5; e.dispatchEvent(new Event('input')); }); await p.tap('#tab-liste'); fassung = 901; await wegSein(p, 4 * 3600e3); await istBuild(p, 901); await warte(p, () => document.getElementById('tage-text').textContent === 'Nächste 3 Tage');
  }, SW, zaehler, true);
  const holeNeue = (p) => p.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update().catch(() => { }); });
  for (const [was, tu] of [['nach einem Tipp', (p) => p.tap('#tab-liste')], ['nach einem Klick ohne Berührung (Vorlesefunktion)', (p) => p.$eval('#tab-liste', (e) => e.click())], ['länger als 20 Sekunden offen', (p) => p.clock.fastForward(30e3)]]) {
    await Promise.all(laufend); fassung = 900;
    await test('Aktualisieren: ' + was + ' kein Neuladen', async (p) => { await eingerichtet(p); await tu(p); fassung = 901; await holeNeue(p); await uebernommen(p, 901); await p.waitForTimeout(500); assert.equal(await starts(p), 1); assert.equal(await build(p), 900); }, SW, zaehler, true);
  }
  await Promise.all(laufend); fassung = 900;
  await test('Aktualisieren: ohne Merkzettel (sessionStorage gesperrt) lieber nicht neu laden', async (p) => { await eingerichtet(p); fassung = 901; await holeNeue(p); await uebernommen(p, 901); await p.waitForTimeout(500); assert.equal(await starts(p), 1); },
    SW, zaehler + "; (() => { const f = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'powder-neu-geladen') throw new Error('gesperrt'); return f.call(this, k, v); }; })()", true);
  await Promise.all(laufend); fassung = 900;
  await test('Aktualisieren: Server liefert alte und neue Dateien gemischt: alte Fassung bleibt ganz, später kommt die neue ganz', async (p) => {
    await eingerichtet(p); fassung = 901; versionAlt = 900; await holeNeue(p); await p.waitForTimeout(1200); assert.deepEqual(await p.evaluate(async () => (await caches.keys()).filter((k) => /^powder-\d/.test(k))), ['powder-900']); assert.equal(await starts(p), 1);
    versionAlt = 0; await holeNeue(p); await istBuild(p, 901);
  }, SW, zaehler, true);
  await Promise.all(laufend); fassung = versionAlt = 0;
  await test('Service Worker: App startet ohne Netz und lässt fremde Speicher in Ruhe', async (p, st, c) => {
    await p.evaluate(async () => { await caches.open('wetterlage-8'); await caches.open('powder-alt'); await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
    await warte(p, () => navigator.serviceWorker.controller); await p.reload(); await fertig(p); await flaeche(p); await warte(p, async () => (await (await caches.open('powder-karten')).keys()).length === 2);
    await warte(p, async () => !(await caches.has('powder-alt'))); assert.equal(await p.evaluate(() => caches.has('wetterlage-8')), true);
    await new Promise((r) => { srv.close(r); srv.closeAllConnections(); }); await p.reload(); assert.equal(await p.textContent('h1'), 'Powder'); await flaeche(p); await new Promise((r) => srv.listen(PORT, r));
  }, { serviceWorkers: 'allow' }, null, true);
  await Promise.all(laufend);
  await b.close(); srv.close(); console.log(`${gut} bestanden, ${schlecht} fehlgeschlagen`); process.exit(schlecht ? 1 : 0);
})();
