/* pruefbuild.js – bricht das Veröffentlichen ab, wenn sich eine Datei der App geändert hat, die Build-Nummer aber nicht:
   Dann behielten alle Geräte die alte Fassung. Aufruf: node tools/pruefbuild.js <Ordner> <Adresse der laufenden App> */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const build = (sw) => +(/const BUILD = (\d+);/.exec(sw) || [])[1], huelle = (sw) => [...(/const HUELLE = \[([^\]]+)\]/.exec(sw) || ['', ''])[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
async function holen(url) { const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'powder-karten' } }); if (r.status === 404) return null; if (!r.ok) throw new Error('Antwort ' + r.status); return Buffer.from(await r.arrayBuffer()); }
// → Text des Fehlers oder '' (in Ordnung). Ist die laufende App nicht lesbar, wird nicht geprüft: das darf die Karten nicht aufhalten
async function pruefen(ordner, adresse, hol = holen) {
  const datei = (d) => fs.readFileSync(path.join(ordner, d)), sw = datei('sw.js').toString(), neu = build(sw), liste = huelle(sw), v = +(/build: (\d+)/.exec(datei('version.js')) || [])[1];
  if (!neu || !liste.length) return 'Build-Nummer oder Dateiliste in sw.js nicht gefunden'; if (v !== neu) return 'sw.js hat Build ' + neu + ', version.js ' + v;
  const frisch = '?t=' + Date.now(); let alt, anders;
  try {
    const b = await hol(adresse + 'sw.js' + frisch); if (!b) return ''; alt = build(b.toString()); if (!alt) throw new Error('sw.js online ohne Build-Nummer'); if (alt < neu) return ''; if (alt > neu) return 'Online ist schon Build ' + alt + ', hier Build ' + neu;
    anders = (await Promise.all([...new Set(['sw.js', ...liste.map((d) => d === './' ? 'index.html' : d)])].map(async (d) => { const x = await hol(adresse + d + frisch); return x && x.equals(datei(d)) ? '' : d; }))).filter(Boolean);
  } catch (e) { console.log('::warning::Build-Nummer nicht geprüft: ' + e.message); return ''; }
  return anders.length ? 'Geändert, aber noch Build ' + neu + ': ' + anders.join(', ') + '. Erst „node tools/bauen.js“ ausführen' : '';
}
module.exports = { pruefen };
if (require.main === module) pruefen(process.argv[2], process.argv[3]).then((f) => { if (f) { console.log('::error::' + f); process.exit(1); } console.log('Build-Nummer in Ordnung'); });
