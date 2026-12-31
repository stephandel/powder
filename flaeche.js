/* flaeche.js – farbige Schneefläche der Karte. Die Bilder rechnet tools/karten.js bei GitHub mehrmals am Tag;
   Rot = Schnee, Grün = Regen, je Bildpunkt Wurzel × 12. Gefärbt wird hier, damit ein Tipp die Zentimeter zeigen kann. */
(function (w) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); }, REGEN = [1, 5, 15, 40], NAH = 9.5, FEIN = 2, ORDNER = 'karten/';
  var karte = null, kacheln, relief, linien, leinwand, farben, ix = null, ixZeit = 0, ixHolt = null, bilder = [], aktiv = null, soll = '', uhr = 0, gemalt = '';
  var my = function (a) { return Math.asinh(Math.tan(a * Math.PI / 180)); };

  function bauen(k, kach) {
    karte = k; kacheln = kach; var R = GRUND.grenzen, rahmen = L.latLngBounds([R.s, R.w], [R.n, R.e]);
    [['relief', 210], ['schnee', 300], ['linien', 350]].forEach(function (p) { k.createPane(p[0]).style.zIndex = p[1]; k.getPane(p[0]).style.pointerEvents = 'none'; });
    relief = L.imageOverlay('karte-grund.jpg', rahmen, { pane: 'relief', attribution: 'Gelände: Mapzen · Natural Earth' });
    linien = L.layerGroup(GRUND.linien.map(function (l) { return L.polyline(l, { pane: 'linien', color: '#28323F', weight: 1.2, opacity: .65, interactive: false }); })
      .concat(GRUND.orte.map(function (o) { return L.marker([o[1], o[2]], { pane: 'linien', interactive: false, keyboard: false, icon: L.divIcon({ className: 'ort', iconSize: null, html: o[0] }) }); })));
    var grund = function () {   // nah dran oder außerhalb des Geländebilds: Straßenkarte; sonst nur das ruhige Gelände
      var nah = k.getZoom() >= NAH, drin = rahmen.contains(k.getBounds());
      k.getPane('schnee').classList.toggle('nah', nah);
      [[relief, !nah], [linien, !nah], [kacheln, nah || !drin]].forEach(function (x) { if (x[1] && !k.hasLayer(x[0])) k.addLayer(x[0]); if (!x[1] && k.hasLayer(x[0])) k.removeLayer(x[0]); });
    };
    k.on('moveend zoomend', grund); k.whenReady(grund);
  }
  var quelle = '', zu = false;   // zu: Lawinenkarte an, dann steht der Stand der Schneefläche nicht bei den Quellen
  function quelleZeigen() { if (quelle) karte.attributionControl.removeAttribution(quelle); quelle = ''; if (zu || !ix || !ix.stand) return; quelle = 'Fläche: DWD, Stand ' + PW.uhr(ix.stand); karte.attributionControl.addAttribution(quelle); }
  function verzeichnis() {   // höchstens alle 10 Minuten nachsehen
    if (ixHolt && Date.now() - ixZeit < 600e3) return ixHolt; ixZeit = Date.now();
    return ixHolt = fetch(ORDNER + 'index.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { if (j && Array.isArray(j.karten) && j.grenzen) { ix = j; quelleZeigen(); } return ix; }).catch(function () { ixZeit = Date.now() - 540e3; return ix; });
  }
  function bild(datei) {
    var url = ORDNER + datei + '?s=' + (ix.lauf || ix.stand), da = bilder.filter(function (b) { return b.url === url; })[0]; if (da) return Promise.resolve(da);
    var g = ix.grenzen;
    return new Promise(function (ok, nein) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = nein; i.src = url; }).then(function (i) {
      if (i.naturalWidth !== g.b || i.naturalHeight !== g.h) throw 0;
      var c = document.createElement('canvas'); c.width = g.b; c.height = g.h; var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0);
      var p = x.getImageData(0, 0, g.b, g.h).data, b = { url: url, g: g, cm: new Float32Array(g.b * g.h), l: new Float32Array(g.b * g.h) };
      for (var j = 0; j < b.cm.length; j++) { var s = p[4 * j] / 12, r = p[4 * j + 1] / 12; b.cm[j] = s * s; b.l[j] = r * r; }
      bilder.unshift(b); bilder.length = Math.min(bilder.length, 4); return b;
    });
  }
  function bei(f, g, x, y) {
    x = Math.max(0, Math.min(g.b - 1.001, x)); y = Math.max(0, Math.min(g.h - 1.001, y)); var a = x | 0, b = y | 0, u = x - a, v = y - b, o = b * g.b + a;
    return (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[o + g.b] * (1 - u) + f[o + g.b + 1] * u) * v;
  }
  function malen(b) {
    if (gemalt === b.url) return; gemalt = b.url; var g = b.g;
    if (!leinwand) { leinwand = document.createElement('canvas'); leinwand.width = g.b * FEIN; leinwand.height = g.h * FEIN; L.svgOverlay(leinwand, [[g.s, g.w], [g.n, g.e]], { pane: 'schnee' }).addTo(karte); }
    if (!farben) { var lies = function (art, n) { var aus = []; for (var i = 1; i <= n; i++) { var e = document.createElement('i'); e.setAttribute('data-' + art, i); $('legende').appendChild(e); var h = parseInt(getComputedStyle(e).getPropertyValue('--f').trim().slice(1), 16); e.remove(); aus.push((255 << 24 | (h & 255) << 16 | (h >> 8 & 255) << 8 | h >> 16) >>> 0); } return aus; }; farben = { s: lies('stufe', Schnee.STUFEN.length), r: lies('regen', REGEN.length) }; }
    var x = leinwand.getContext('2d'), bi = x.createImageData(leinwand.width, leinwand.height), p = new Uint32Array(bi.data.buffer), S = Schnee.STUFEN;
    for (var zy = 0, o = 0; zy < leinwand.height; zy++) for (var zx = 0; zx < leinwand.width; zx++, o++) {
      var px = (zx + .5) / FEIN - .5, py = (zy + .5) / FEIN - .5, v = bei(b.cm, g, px, py), i = 0; while (i < S.length && v >= S[i]) i++;
      if (i) { p[o] = farben.s[i - 1]; continue; }
      v = bei(b.l, g, px, py); while (i < REGEN.length && v >= REGEN[i]) i++; if (i) p[o] = farben.r[i - 1];
    }
    x.putImageData(bi, 0, 0);
  }
  function hinweis(wahl, jetzt) {
    if (!ix) return 'Die Farbfläche ist gerade nicht erreichbar.';
    if (jetzt - ix.stand > 14 * 3600) return 'Die Farbfläche ist nicht aktuell und fehlt darum.';
    if (wahl.art === 'gefallen') { var n = ix.karten.filter(function (k) { return k.art === 'gefallen'; }).length; return n ? 'Farbfläche bisher nur für ' + (n === 1 ? 'die letzten 24 Stunden' : 'die letzten ' + n + ' Tage') + '.' : 'Farbfläche folgt, die Werte werden noch gesammelt.'; }
    if (wahl.art === 'kommt' && !wahl.tag) return 'Farbfläche nur für die nächsten ' + ix.karten.filter(function (k) { return k.art === 'kommt'; }).length + ' Tage.';
    return 'Für diesen Tag fehlt die Farbfläche noch.';
  }
  function weg(text) { aktiv = null; if (leinwand) leinwand.style.visibility = 'hidden'; $('karte-hinweis').textContent = text; $('karte-hinweis').hidden = !text; }
  // Zeigt die Fläche zur Auswahl. Der Schieberegler ändert schnell: erst nach kurzer Ruhe laden, und nur die letzte Wahl zählt
  function zeigen(wahl, jetzt) {
    if (!karte) return; if (zu) { zu = false; quelleZeigen(); } var w2 = { art: wahl.art, tage: wahl.tage, tag: wahl.tag }, was = JSON.stringify(w2); if (was !== soll) { karte.closePopup(); weg(''); } soll = was;
    clearTimeout(uhr); uhr = setTimeout(function () {
      verzeichnis().then(function () {
        if (soll !== was) return; var k = Schnee.flaecheFuer(ix, w2, jetzt); if (!k) { weg(hinweis(w2, jetzt)); return; }
        return bild(k.datei).then(function (b) { if (soll !== was) return; malen(b); aktiv = b; leinwand.style.visibility = ''; $('karte-hinweis').hidden = true; }, function () { if (soll === was) weg('Die Farbfläche konnte nicht geladen werden.'); });
      });
    }, 120);
  }
  function aus() { clearTimeout(uhr); soll = ''; if (karte) { karte.closePopup(); zu = true; quelleZeigen(); } weg(''); }   // Lawinenkarte an: Schneefläche weg, laufendes Laden zählt nicht mehr
  function tipp(o) {
    if (!aktiv) return; var g = aktiv.g; if (o.lat < g.s || o.lat > g.n || o.lng < g.w || o.lng > g.e) return;
    var x = (o.lng - g.w) / (g.e - g.w) * g.b - .5, y = (my(g.n) - my(o.lat)) / (my(g.n) - my(g.s)) * g.h - .5, l = bei(aktiv.l, g, x, y);
    L.popup({ maxWidth: 220 }).setLatLng(o).setContent('<b>' + Schnee.cmText(bei(aktiv.cm, g, x, y)) + ' cm</b> Neuschnee' + (l >= .5 ? '<br>' + Math.round(l) + ' l Regen' : '')).openOn(karte);
  }
  w.Flaeche = { REGEN: REGEN, bauen: bauen, zeigen: zeigen, aus: aus, tipp: tipp };
})(window);
