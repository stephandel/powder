/* Liest GRIB2-Dateien des DWD (Gitter 101, Packung 5.42 = CCSDS 121). Ergebnis: Float32Array, NaN = kein Wert. */
'use strict';
function vz(b, o) { const v = b.readUInt16BE(o); return v & 0x8000 ? -(v & 0x7fff) : v; }
function aec(b, n, bits, block, rsi) {
  const aus = new Uint32Array(n), max = 2 ** bits - 1, med = 2 ** (bits - 1), idn = bits > 16 ? 5 : bits > 8 ? 4 : 3, roh = (1 << idn) - 1;
  let p = 0; const ende = b.length * 8;
  const bit = () => { if (p >= ende) throw new Error('Daten zu kurz'); const v = (b[p >> 3] >> (7 - (p & 7))) & 1; p++; return v; };
  const lies = k => { let v = 0; while (k > 0) { const f = 8 - (p & 7), t = Math.min(f, k); if (p >= ende) throw new Error('Daten zu kurz'); v = v * (1 << t) + ((b[p >> 3] >> (f - t)) & ((1 << t) - 1)); p += t; k -= t; } return v; };
  const fs = () => { let m = 0; while (!bit()) m++; return m; };
  const d = new Uint32Array(block);
  let i = 0;
  while (i < n) {
    let x = 0, bl = 0;
    const setze = (w, erst) => { if (i >= n) return; if (erst) x = w; else { const h = (w >>> 1) + (w & 1), m = x & med ? max : 0; if (h <= (m ^ x)) x += w & 1 ? -((w + 1) >>> 1) : w >>> 1; else x = m ^ w; } aus[i++] = x; };
    while (bl < rsi && i < n) {
      const id = lies(idn), ref = bl === 0 ? 1 : 0;
      if (id === roh) { for (let j = 0; j < block; j++) setze(lies(bits), ref && j === 0); bl++; continue; }
      if (id === 0) {
        const zweite = bit(); if (ref) setze(lies(bits), true);
        if (!zweite) { let z = fs() + 1; if (z === 5) z = Math.min(rsi - bl, 64 - bl % 64); else if (z > 5) z--; for (let j = ref; j < z * block; j++) setze(0); bl += z; }
        else { let j = ref; while (j < block) { const m = fs(); let be = 0; while ((be + 1) * (be + 2) / 2 <= m) be++; const zw = m - be * (be + 1) / 2; if (j % 2 === 0) { setze(be - zw); j++; } setze(zw); j++; } bl++; }
        continue;
      }
      if (ref) setze(lies(bits), true);
      const k = id - 1; for (let j = ref; j < block; j++) d[j] = fs();
      for (let j = ref; j < block; j++) setze(k ? d[j] * 2 ** k + lies(k) : d[j]);
      bl++;
    }
  }
  return { werte: aus, rest: ende - p };
}
function lesen(b) {
  const s = {}; let i = 16; while (b.toString('latin1', i, i + 4) !== '7777') { const l = b.readUInt32BE(i); s[b[i + 4]] = b.subarray(i, i + l); i += l; }
  const n = s[3].readUInt32BE(6), m = s[5].readUInt32BE(5), R = s[5].readFloatBE(11), E = 2 ** vz(s[5], 15), D = 10 ** vz(s[5], 17), bits = s[5][19];
  if (s[5].readUInt16BE(9) !== 42) throw new Error('andere Packung');
  // nur die beim DWD übliche Form: ohne Vorzeichen, höchstes Bit zuerst, mit Vorhersage, ohne Auffüllen
  if (bits > 24 || (s[5][21] & 0b111101) !== 0b001100 || (s[6][5] !== 0 && s[6][5] !== 255)) throw new Error('unbekannte Packungsart');
  const r = bits ? aec(s[7].subarray(5), m, bits, s[5][22], s[5].readUInt16BE(23)) : { werte: new Uint32Array(m), rest: 0 };
  const aus = new Float32Array(n).fill(NaN), maske = s[6][5] === 0 ? s[6].subarray(6) : null; let j = 0;
  for (let q = 0; q < n; q++) if (!maske || (maske[q >> 3] >> (7 - (q & 7))) & 1) aus[q] = (R + r.werte[j++] * E) / D;
  return { werte: aus, rest: r.rest, belegt: j, m };
}
module.exports = lesen;
