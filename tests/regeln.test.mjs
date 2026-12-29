// Regeln des Mitteilungs-Dienstes: node --test tests/regeln.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import Schnee from '../schnee.js'; import * as R from '../server/regeln.mjs';
const T0 = Date.UTC(2026, 11, 29) / 1000, SEK = Date.UTC(2026, 11, 29, 17, 5) / 1000, [A, B, C, D, E, F] = R.START;
const reihe = (cm, ab = 18, n = 24) => ({ t0: T0, berg: Array.from({ length: 72 }, (_, i) => i >= ab && i < ab + n ? cm / n : 0) });
const wahl = (schwelle, ...gebiete) => ({ schwelle, uhr: '18:00', gebiete });
test('Auswahl: Gültiges bleibt, Unbekanntes und Doppeltes fällt weg, Falsches wird abgelehnt', () => {
  assert.deepEqual(R.pruefeWahl({ schwelle: 20, uhr: '18:00', gebiete: [A, A, 'nix', 5, B], extra: 1 }), wahl(20, A, B));
  for (const w of [null, {}, wahl(21, A), { ...wahl(20), uhr: '22:00' }, { ...wahl(20), uhr: '18:30' }, { schwelle: 20, uhr: '18:00' }, wahl(20, ...Array(61).fill(A)), { ...wahl(20), schwelle: '20' }]) assert.equal(R.pruefeWahl(w), null);
});
test('Schwelle zählt die gerundete Zahl, die auch die App zeigt', () => {
  assert.equal(R.nachricht(wahl(20, A), new Map([[A, reihe(19.4)]]), SEK), null);
  assert.match(R.nachricht(wahl(20, A), new Map([[A, reihe(19.6)]]), SEK).titel, /^Neuschnee: .+ 20 cm$/);
});
test('Nur die nächsten 24 Stunden zählen', () => {
  assert.equal(R.nachricht(wahl(5, A), new Map([[A, reihe(40, 42, 12)]]), SEK), null); assert.equal(R.nachricht(wahl(5, A), new Map([[A, reihe(40, 0, 17)]]), SEK), null);
});
test('Meiste zuerst, höchstens vier Namen, Rest gezählt, fehlende Werte stören nicht', () => {
  const w = new Map([A, B, C, D, E].map((id, i) => [id, reihe(20 + i)])), m = R.nachricht(wahl(20, A, B, C, D, E, F), w, SEK);
  assert.match(m.titel, / 24 cm$/); assert.match(m.text, /24 cm, .* 23 cm, .* 22 cm, .* 21 cm und 1 weiteres\.$/); assert.ok(m.text.length <= 200);
});
test('Reihen rechnen wie die App; unvollständige Antwort bricht ab', () => {
  const h = { time: [T0, T0 + 3600], snowfall: [0.7, null], temperature_2m: [-10, -10] }; assert.deepEqual(R.reihen([A], { hourly: h }).get(A).berg, [Schnee.neuschnee(0.7, -10), null]); assert.throws(() => R.reihen([A, B], [{ hourly: h }]));
});
test('App und Dienst bieten dieselben Mengen und Uhrzeiten an', () => {
  const t = fs.readFileSync(new URL('../meldung.js', import.meta.url), 'utf8'); assert.deepEqual(JSON.parse(/SCHWELLEN = (\[[^\]]+\])/.exec(t)[1]), R.SCHWELLEN); assert.ok(t.includes("{ length: 16 }, (_, i) => String(i + 6)")); assert.equal(R.UHREN.at(-1), '21:00');
});
