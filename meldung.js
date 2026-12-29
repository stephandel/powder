/* meldung.js – „Mitteilung bei Neuschnee“ unter „Mehr“: ein- und ausschalten, Menge und Uhrzeit wählen, Auswahl beim Dienst (server/worker.js) speichern.
   Der Dienst wird erst gefragt, wenn jemand „Mehr“ öffnet oder Mitteilungen an hat; sonst erfährt er nichts von diesem Gerät. */
import * as mt from './mitteilungen.js';

const DIENST = 'https://powder-mitteilungen.stephanhandel.workers.dev/api/', $ = (id) => document.getElementById(id), PW = window.PW;
const SCHWELLEN = [5, 10, 15, 20, 30, 40, 50], UHREN = Array.from({ length: 16 }, (_, i) => String(i + 6).padStart(2, '0') + ':00');   // gleich in server/regeln.mjs
const merk = PW.merk('meldung') || {}, wahl = { schwelle: SCHWELLEN.includes(merk.schwelle) ? merk.schwelle : 20, uhr: UHREN.includes(merk.uhr) ? merk.uhr : '18:00' };
let server = null, gestartet = false, stand = 'aus';

$('m-schwelle').innerHTML = SCHWELLEN.map((s) => `<option value="${s}">${s} cm in 24 Stunden</option>`).join(''); $('m-schwelle').value = wahl.schwelle;
$('m-uhr').innerHTML = UHREN.map((u) => `<option value="${u}">${+u.slice(0, 2)} Uhr</option>`).join(''); $('m-uhr').value = wahl.uhr;

// Zufällige Kennung dieses Geräts, entsteht erst beim Einschalten
function geraet() { let g = PW.merk('geraet'); if (!/^[a-f0-9]{32}$/.test(g || '')) { g = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join(''); PW.merk('geraet', g); } return g; }
function sagen(t) { $('m-meldung').textContent = t; }

// Auswahl an den Dienst schicken, nacheinander; immer der neueste Stand, Gleiches nicht zweimal
let kette = Promise.resolve();
function speichern(immer) { return (kette = kette.catch(() => { }).then(() => senden(immer))); }
async function senden(immer, zweiter) {
  const text = JSON.stringify({ geraet: geraet(), wahl: { ...wahl, gebiete: window.Powder.gebiete() } }); if (!immer && PW.merk('meldung-stand') === text) return;
  PW.merk('meldung-stand', null);
  const r = await fetch(DIENST + 'wahl', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: text });
  if (r.status === 404 && !zweiter) { PW.merk('mitteilungen-abo', null); if (await mt.erneuern(geraet())) return senden(true, true); }   // Dienst kennt das Gerät nicht mehr: neu anmelden
  if (!r.ok) throw new Error('Dienst ' + r.status);
  PW.merk('meldung-stand', text);
}
function geaendert(text) {
  PW.merk('meldung', wahl); if (stand !== 'an') return;
  speichern().then(() => { if (text) sagen(text); }, () => sagen('Die Änderung ist noch nicht beim Dienst angekommen. Powder versucht es beim nächsten Öffnen noch einmal.'));
}

const HINWEIS = {
  'nicht-installiert': 'Auf dem iPhone geht das nur in der App vom Home-Bildschirm: in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“, und Powder dort öffnen.',
  'nicht-unterstuetzt': 'Dieses Gerät kann keine Mitteilungen von Web-Apps anzeigen.',
  blockiert: 'Mitteilungen sind für Powder gesperrt. Auf dem iPhone: Einstellungen, Mitteilungen, Powder, „Mitteilungen erlauben“.',
};
function zeichnen() {
  const an = stand === 'an', text = server !== 'ja' && !an ? 'Der Mitteilungs-Dienst ist gerade nicht erreichbar.' : HINWEIS[stand] || '';
  $('meldung').dataset.zustand = stand; $('m-hinweis').textContent = text; $('m-hinweis').hidden = !text;
  $('m-an').hidden = stand !== 'aus' || server !== 'ja'; document.querySelectorAll('#meldung .m-an').forEach((e) => { e.hidden = !an; });
}
let laeuft = null;
function pruefen() {
  return laeuft || (laeuft = (async () => {
    if (server !== 'ja') server = await (gestartet ? mt.serverBereit() : (gestartet = true, mt.einrichten({ api: DIENST + 'mitteilungen', sw: 'sw.js', merkSchluessel: 'powder-mitteilungen-abo', zahl: () => 0, beiZiel: () => { } })));   // zahl 0: die rote Zahl geht beim Öffnen weg
    stand = await mt.zustand(); zeichnen();
    if (stand === 'an') { const neu = await mt.erneuern(geraet()); await speichern(neu).catch(() => { }); }
  })().finally(() => { laeuft = null; }));
}

function knopf(id, tun) { $(id).addEventListener('click', () => { const k = $(id); if (k.disabled) return; k.disabled = true; sagen(''); tun().catch((e) => sagen(e.message || 'Das hat nicht geklappt.')).finally(() => { k.disabled = false; }); }); }
knopf('m-an', async () => {
  stand = await mt.einschalten(geraet()); zeichnen(); if (stand !== 'an') return;   // fragt als Erstes die Erlaubnis ab: Apple verlangt das direkt im Tipp
  try { await speichern(true); sagen(`Eingeschaltet. Powder meldet sich um ${+wahl.uhr.slice(0, 2)} Uhr, wenn mindestens ${wahl.schwelle} cm kommen.`); }
  catch { await mt.ausschalten().catch(() => { }); stand = 'aus'; zeichnen(); throw new Error('Der Dienst hat nicht geantwortet, Mitteilungen sind noch aus. Bitte gleich noch einmal versuchen.'); }
});
knopf('m-aus', async () => { stand = await mt.ausschalten(); PW.merk('meldung-stand', null); zeichnen(); sagen('Mitteilungen sind aus.'); });
knopf('m-probe', async () => { await mt.probe(); sagen('Gesendet. Die Mitteilung sollte gleich erscheinen.'); });
$('m-schwelle').addEventListener('change', (e) => { wahl.schwelle = +e.target.value; geaendert('Gespeichert.'); });
$('m-uhr').addEventListener('change', (e) => { wahl.uhr = e.target.value; geaendert('Gespeichert.'); });
document.addEventListener('powder-gebiete', () => geaendert(''));
document.addEventListener('powder-mehr', () => { sagen(''); pruefen(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && gestartet) pruefen(); });
if (PW.merk('mitteilungen-abo') || document.body.dataset.reiter === 'mehr') pruefen();
