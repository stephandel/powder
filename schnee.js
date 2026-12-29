/* schnee.js – Rechenkern: Schneesummen, Zeitfenster, Farbstufen, Rangliste. Ohne Bildschirm, darum mit Node prüfbar.
   Zeiten sind Sekunden seit 1970 (UTC). Ein Stundenwert mit Zeit T ist der Schneefall der Stunde DAVOR (T − 1 h bis T), so liefert es Open-Meteo. */
(function (wurzel, bauen) {
  if (typeof module === 'object' && module.exports) module.exports = bauen(); else wurzel.Schnee = bauen();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STD = 3600, TAG = 86400, ZONE = 'Europe/Berlin';   // gilt für Österreich, Schweiz und Deutschland gleich
  var MAX_TAGE = 14, EINZELTAGE = 4;
  var STUFEN = [1, 5, 10, 15, 20, 30, 40, 50, 70, 90, 120];   // cm, ab denen die nächste Farbe gilt

  var form = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  function teile(sek) { var t = {}; form.formatToParts(new Date(sek * 1000)).forEach(function (p) { t[p.type] = +p.value; }); return t; }
  function versatz(sek) { var t = teile(sek); return Math.round(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) / 1000 - sek); }
  // Mitternacht (Ortszeit) des Tages, der n Tage nach dem Tag von sek liegt; richtig auch über die Zeitumstellung
  function mitternacht(sek, n) {
    var t = teile(sek), roh = Date.UTC(t.year, t.month - 1, t.day + (n || 0)) / 1000;
    var m = roh - versatz(roh); return roh - versatz(m);
  }
  function volleStunde(sek) { return Math.floor(sek / STD) * STD; }

  // Summe der Stunden mit von < T ≤ bis; null, wenn kein einziger Wert vorliegt
  function summe(t0, werte, von, bis) {
    if (!werte) return null;
    var s = 0, da = false, i = Math.max(0, Math.floor((von - t0) / STD) + 1), e = Math.min(werte.length - 1, Math.floor((bis - t0) / STD));
    for (; i <= e; i++) if (werte[i] != null) { s += werte[i]; da = true; }
    return da ? s : null;
  }
  function mittel(t0, werte, von, bis) {
    var s = 0, n = 0, i = Math.max(0, Math.floor((von - t0) / STD) + 1), e = Math.min((werte || []).length - 1, Math.floor((bis - t0) / STD));
    for (; i <= e; i++) if (werte[i] != null) { s += werte[i]; n++; }
    return n ? s / n : null;
  }
  // Zeitfenster zur Auswahl: art 'gefallen' | 'heute' | 'kommt', tage 1–14
  function fenster(art, tage, jetzt) {
    var h = volleStunde(jetzt);
    if (art === 'heute') return { von: mitternacht(jetzt, 0), bis: mitternacht(jetzt, 1) };
    return art === 'gefallen' ? { von: h - tage * TAG, bis: h } : { von: h, bis: h + tage * TAG };
  }
  function tagFenster(jetzt, n) { return { von: mitternacht(jetzt, n), bis: mitternacht(jetzt, n + 1) }; }
  // Tagessummen von −14 bis +14 (0 = heute)
  function tage(d, jetzt, hoehe) {
    var aus = [];
    for (var n = -MAX_TAGE; n <= MAX_TAGE; n++) { var f = tagFenster(jetzt, n); aus.push({ n: n, von: f.von, bis: f.bis, cm: summe(d.t0, d[hoehe || 'berg'], f.von, f.bis) }); }
    return aus;
  }
  // Zeitraum der Auswahl { art, tage, tag }: tag = Mitternacht eines einzelnen Tages unter „Kommt“, 0 = Summe
  function zeitraum(w, jetzt) {
    for (var k = 1; w.art === 'kommt' && w.tag && k <= EINZELTAGE; k++) if (mitternacht(jetzt, k) === w.tag) return tagFenster(jetzt, k);
    return fenster(w.art, w.tage, jetzt);
  }
  // Farbfläche zum Zeitraum aus dem Verzeichnis der Karten; ein Tag wird am Datum erkannt, damit er auch nach Mitternacht stimmt
  function flaecheFuer(ix, w, jetzt) {
    if (!ix || jetzt - ix.stand > 14 * STD) return null;
    var f = zeitraum(w, jetzt), tag = w.art === 'heute' || (w.art === 'kommt' && w.tag === f.von);
    return ix.karten.filter(function (k) { return tag ? k.art === 'tag' && k.von === f.von : k.art === w.art && k.n === w.tage; })[0] || null;
  }
  function stufe(cm) { if (cm == null) return -1; var r = Math.round(cm), s = 0; while (s < STUFEN.length && r >= STUFEN[s]) s++; return s; }
  function cmText(cm) { if (cm == null) return '–'; if (cm < 0.05) return '0'; return cm < 0.5 ? '<1' : String(Math.round(cm)); }

  // Rangliste: meiste cm am Berg zuerst, bei Gleichstand Tal, dann Name; Gebiete ohne Werte ans Ende
  function rangliste(gebiete, daten, f) {
    return gebiete.map(function (g) {
      var d = daten[g.id];
      return { g: g, berg: d ? summe(d.t0, d.berg, f.von, f.bis) : null, tal: d ? summe(d.t0, d.tal, f.von, f.bis) : null };
    }).sort(function (a, b) {
      return (b.berg == null ? -1 : b.berg) - (a.berg == null ? -1 : a.berg) || (b.tal || 0) - (a.tal || 0) || a.g.name.localeCompare(b.g.name, 'de');
    });
  }
  // Stärkster kommender Tag über alle Gebiete (Kalendertage im Fenster, angebrochene nur mit dem Rest)
  function staerksterTag(gebiete, daten, n, jetzt) {
    var f = fenster('kommt', n, jetzt), best = null;
    gebiete.forEach(function (g) {
      var d = daten[g.id]; if (!d) return;
      for (var i = 0; i <= n; i++) {
        var t = tagFenster(jetzt, i), cm = summe(d.t0, d.berg, Math.max(t.von, f.von), Math.min(t.bis, f.bis));
        if (cm != null && cm >= 1 && (!best || cm > best.cm)) best = { g: g, cm: cm, n: i, von: t.von };
      }
    });
    return best;
  }

  // Marken, die sich überdecken, zu Bündeln zusammenlegen. punkte = [{x, y, cm, …}], größter Wert zuerst
  function buendeln(punkte, abstand) {
    var aus = [];
    punkte.slice().sort(function (a, b) { return (b.cm || 0) - (a.cm || 0); }).forEach(function (p) {
      var ziel = null, nah = abstand;
      aus.forEach(function (b) { var e = Math.hypot(b.x - p.x, b.y - p.y); if (e < nah) { nah = e; ziel = b; } });
      if (ziel) ziel.punkte.push(p); else aus.push({ x: p.x, y: p.y, cm: p.cm, punkte: [p] });
    });
    return aus;
  }

  // Neuschneehöhe aus dem Schneewasser. Open-Meteo rechnet fest 0,7 cm je mm Wasser; kalter Schnee liegt aber viel lockerer.
  // Dichte nach Hedstrom & Pomeroy (1998): 67,92 + 51,25 · e^(T/2,59) kg/m³, z. B. −10 °C → 1,4 cm je mm, 0 °C → 0,8 cm je mm.
  // Geprüft am 28.12.2026 an 44 SLF-Stationen über 7 Tage: Summe 104 % der Stationswerte, mit festen 0,7 nur 60 % (tools/eichung.py).
  function neuschnee(cmFest, grad) {
    if (cmFest == null) return null; if (!cmFest) return 0;
    if (grad == null) return cmFest;
    return cmFest / 0.7 * 100 / (67.92 + 51.25 * Math.exp(Math.min(grad, 2) / 2.59));
  }
  function schneeReihe(h) { return h.snowfall.map(function (s, i) { return neuschnee(s, h.temperature_2m[i]); }); }

  // Antworten von Open-Meteo (Berg, Tal) → schlanker Datensatz
  function rund(a) { return (a || []).map(function (v) { return v == null ? null : Math.round(v * 1000) / 1000; }); }
  function umformen(berg, tal) {
    var h = berg.hourly, d = berg.daily;
    if (tal.hourly.time[0] !== h.time[0]) throw new Error('Berg und Tal beginnen zu verschiedenen Zeiten');
    return { t0: h.time[0], berg: rund(schneeReihe(h)), tal: rund(schneeReihe(tal.hourly)), temp: rund(h.temperature_2m), nullgrad: (h.freezing_level_height || []).map(function (v) { return v == null ? null : Math.round(v); }),
      tag0: d.time[0], code: d.weather_code, max: rund(d.temperature_2m_max), min: rund(d.temperature_2m_min), boe: rund(d.wind_gusts_10m_max), sonne: rund(d.sunshine_duration) };
  }
  // Tageswerte (Symbol, Temperatur, Böen, Sonne) zum Tag, der um „mitternachtSek“ beginnt
  function tageswerte(d, mitternachtSek) {
    var i = Math.round((mitternachtSek - d.tag0) / TAG);
    if (i < 0 || i >= d.code.length) return null;
    // Der Wettercode eines Tages ist sein schlechtester; ohne nennenswerten Schnee zählt darum die Sonne
    var std = d.sonne[i] == null ? null : d.sonne[i] / STD, code = d.code[i], s = summe(d.t0, d.berg, mitternachtSek, mitternachtSek + TAG);
    if (s != null && s < 0.5 && std != null && ((code >= 71 && code <= 77) || code === 85 || code === 86)) code = std >= 6 ? 0 : std >= 2 ? 2 : 3;
    return { code: code, max: d.max[i], min: d.min[i], boe: d.boe[i], sonne: std };
  }

  return { STUFEN: STUFEN, MAX_TAGE: MAX_TAGE, TAG: TAG, ZONE: ZONE, mitternacht: mitternacht, volleStunde: volleStunde, summe: summe, mittel: mittel, fenster: fenster, zeitraum: zeitraum, flaecheFuer: flaecheFuer, EINZELTAGE: EINZELTAGE, tagFenster: tagFenster, tage: tage, stufe: stufe, cmText: cmText, rangliste: rangliste, staerksterTag: staerksterTag, buendeln: buendeln, neuschnee: neuschnee, umformen: umformen, tageswerte: tageswerte };
});
