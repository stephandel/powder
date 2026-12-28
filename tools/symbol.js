// Zeichnet das App-Symbol (Berg mit Neuschnee) in den nötigen Größen: node tools/symbol.js
const path = require('node:path');
const { webkit } = require('playwright');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%"><defs><linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#052350"/><stop offset="1" stop-color="#1B64BE"/></linearGradient></defs>
<rect width="512" height="512" fill="url(#h)"/><path d="M60 410 226 160 300 270 338 218 452 410Z" fill="#6AABF1"/><path d="M226 160 300 270 338 218 372 275 338 262 306 306 262 268 228 312 196 262 150 274Z" fill="#fff"/>
<g stroke="#fff" stroke-width="13" stroke-linecap="round"><path d="M372 84v84M335.6 105l72.8 42M335.6 147l72.8-42"/></g></svg>`;
(async () => {
  const b = await webkit.launch();
  for (const [name, g] of [['app-symbol-512.png', 512], ['apple-touch-icon.png', 180]]) {
    const p = await b.newPage({ viewport: { width: g, height: g }, deviceScaleFactor: 1 });
    await p.setContent('<style>body{margin:0}svg{display:block}</style>' + SVG);
    await p.screenshot({ path: path.join(__dirname, '..', name) });
  }
  await b.close();
})();
