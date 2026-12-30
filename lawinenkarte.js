/* lawinenkarte.js – färbt auf der Karte die amtlichen Warnregionen. Grenzen: warnflaechen.json (tools/warnregionen.js, EAWS, CC0), erst beim Umschalten geladen.
   Es gilt dieselbe Auswahl wie im Gebiet (lawinen.js): ohne gültige, frische und erlaubte Stufe bleibt die Region grau. */
(function (w) {
  'use strict';
  var karte = null, gruppe = null, fenster = null, holt = null, an = false, QUELLE = 'Lawinen: Land Tirol, Lawinenwarndienst Salzburg, <a href="https://www.slf.ch" target="_blank" rel="noopener noreferrer">SLF</a> (CC BY 4.0) · Grenzen: EAWS';
  function punkte(r) { var aus = [], b = 0, l = 0; for (var i = 0; i < r.length; i += 2) { b += r[i]; l += r[i + 1]; aus.push([b / 1000, l / 1000]); } return aus; }
  function inhalt(id) { return '<h3>' + PW.esc(w.WARNREGION_NAMEN[id] || id) + '</h3>' + Lawinen.region(id).html; }
  function holen() {
    if (!holt) holt = fetch('warnflaechen.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      var g = L.layerGroup(); Object.keys(j.regionen).forEach(function (id) {
        var x = j.regionen[id]; if (!w.WARNREGION_NAMEN[id]) w.WARNREGION_NAMEN[id] = x.n;
        var f = L.polygon(x.p.map(function (p) { return p.map(punkte); }), { pane: 'lawinen', className: 'law-flaeche', weight: 1, color: '#28323F', opacity: .55, fillOpacity: .62, smoothFactor: .5 }); f.region = id;
        f.on('click', function (e) { L.DomEvent.stopPropagation(e); fenster = L.popup({ maxWidth: 270, maxHeight: Math.max(120, karte.getSize().y - 170), autoPanPaddingTopLeft: [8, 62], autoPanPaddingBottomRight: [8, 8], className: 'law-popup' }).setLatLng(e.latlng).setContent(inhalt(id)); fenster.region = id; fenster.stand = inhalt(id); fenster.openOn(karte); });
        g.addLayer(f);
      }); return g;
    }).catch(function (e) { holt = null; throw e; });
    return holt;
  }
  function malen() {   // nur ändern, was sich ändert
    if (!an || !gruppe) return;
    if (fenster && karte.hasLayer(fenster)) { var neu = inhalt(fenster.region); if (neu !== fenster.stand) { fenster.stand = neu; fenster.setContent(neu); } }   // auch ein offenes Fenster zeigt nie eine abgelaufene Stufe
    gruppe.eachLayer(function (f) { var el = f.getElement(); if (!el) return; var s = Lawinen.region(f.region).stufe; el.setAttribute('data-region', f.region); if (s) { if (el.getAttribute('data-law') !== String(s)) el.setAttribute('data-law', s); } else el.removeAttribute('data-law'); });
  }
  function zeigen(k, ja, hinweis) {
    if (!karte) { karte = k; k.createPane('lawinen').style.zIndex = 300; }
    if (ja === an) { malen(); return; } an = ja; karte.closePopup(); karte.attributionControl[ja ? 'addAttribution' : 'removeAttribution'](QUELLE); hinweis('');
    if (!ja) { if (gruppe) karte.removeLayer(gruppe); return; }
    holen().then(function (g) { gruppe = g; if (an) { karte.addLayer(g); malen(); } }, function () { if (an) hinweis('Die Regionen konnten nicht geladen werden.'); });
  }
  w.LawinenKarte = { zeigen: zeigen, malen: malen, punkte: punkte };
})(typeof window !== 'undefined' ? window : globalThis);
