/* lawinenkarte.js – färbt auf der Karte die amtlichen Warnregionen. Grenzen: warnflaechen.json (tools/warnregionen.js, EAWS, CC0), erst beim Umschalten geladen.
   Es gilt dieselbe Auswahl wie im Gebiet (lawinen.js): ohne gültige, frische und erlaubte Stufe bleibt die Region grau. */
(function (w) {
  'use strict';
  var karte = null, gruppe = null, fenster = null, melden = null, holt = null, an = false, QUELLE = 'Lawinen: Land Tirol, Lawinenwarndienst Salzburg, <a href="https://www.slf.ch" target="_blank" rel="noopener noreferrer">SLF</a> (CC BY 4.0) · Grenzen: EAWS';
  function punkte(r) { var aus = [], b = 0, l = 0; for (var i = 0; i < r.length; i += 2) { b += r[i]; l += r[i + 1]; aus.push([b / 1000, l / 1000]); } return aus; }
  function inhalt(id) { return '<h3>' + PW.esc(w.WARNREGION_NAMEN[id] || id) + '</h3>' + Lawinen.region(id).html; }
  function oeffnen(id, wo) {
    var oben = document.querySelector('.karte-leiste').offsetHeight + 16, gr = karte.getSize(); fenster = L.popup({ maxWidth: Math.min(270, gr.x - 52), maxHeight: Math.max(120, gr.y - oben - 110), autoPanPaddingTopLeft: [8, oben], autoPanPaddingBottomRight: [8, 8], className: 'law-popup' }).setLatLng(wo).setContent(inhalt(id)); fenster.region = id; fenster.stand = inhalt(id); fenster.stufe = Lawinen.region(id).stufe; document.getElementById('law-ansage').textContent = ''; fenster.openOn(karte);
  }
  // Auswahl für Tastatur und Vorlesefunktion: eine Liste statt 229 einzelner Flächen
  var LAENDER = [['AT-07', 'Tirol'], ['AT-05', 'Salzburg'], ['AT-08', 'Vorarlberg'], ['CH-', 'Schweiz'], ['DE-BY', 'Bayern'], ['', 'Weitere']];
  function wahlFuellen(g) {
    var form = document.getElementById('law-wahl'), feld = document.getElementById('law-region'), je = {};
    g.eachLayer(function (f) { var l = LAENDER.filter(function (x) { return f.region.indexOf(x[0]) === 0; })[0][1]; (je[l] = je[l] || []).push(f); });
    feld.innerHTML = LAENDER.map(function (x) { return !je[x[1]] ? '' : '<optgroup label="' + x[1] + '">' + je[x[1]].map(function (f) { return [w.WARNREGION_NAMEN[f.region] || f.region, f.region]; }).sort(function (a, b) { return a[0].localeCompare(b[0], 'de'); }).map(function (o) { return '<option value="' + PW.esc(o[1]) + '">' + PW.esc(o[0]) + '</option>'; }).join('') + '</optgroup>'; }).join('');
    form.onsubmit = function (e) {
      e.preventDefault(); if (!an) return; g.eachLayer(function (f) { if (f.region === feld.value) oeffnen(f.region, f.getCenter()); });
      var p = fenster, el = p.getElement(); el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Lawinenbericht ' + feld.selectedOptions[0].text); el.focus({ preventScroll: true });
      el.addEventListener('keydown', function (t) { if (t.key === 'Escape') karte.closePopup(p); });
      p.once('remove', function () { if (el.contains(document.activeElement) || document.activeElement === document.body) form.querySelector('button').focus({ preventScroll: true }); });   // zurück, wo man herkam
    };
  }
  function wahlZeigen() { document.getElementById('law-wahl').hidden = !(an && gruppe); }
  function holen() {
    if (!holt) holt = fetch('warnflaechen.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      var g = L.layerGroup(); Object.keys(j.regionen).forEach(function (id) {
        var x = j.regionen[id]; if (!w.WARNREGION_NAMEN[id]) w.WARNREGION_NAMEN[id] = x.n;
        var f = L.polygon(x.p.map(function (p) { return p.map(punkte); }), { pane: 'lawinen', className: 'law-flaeche', weight: 1, color: '#28323F', opacity: .55, fillOpacity: .62, smoothFactor: .5 }); f.region = id;
        f.on('click', function (e) { L.DomEvent.stopPropagation(e); oeffnen(id, e.latlng); });
        g.addLayer(f);
      }); wahlFuellen(g); return g;
    }).catch(function (e) { holt = null; throw e; });
    return holt;
  }
  function malen() {   // nur ändern, was sich ändert
    if (!an || !gruppe) return;
    if (fenster && karte.hasLayer(fenster)) { var neu = inhalt(fenster.region); if (neu !== fenster.stand) { var el = fenster.getElement(), drin = el.contains(document.activeElement), s = Lawinen.region(fenster.region).stufe; fenster.stand = neu; fenster.setContent(neu); if (drin && !el.contains(document.activeElement)) { el.tabIndex = -1; el.focus({ preventScroll: true }); } Lawinen.ansagen(document.getElementById('law-ansage'), w.WARNREGION_NAMEN[fenster.region] || fenster.region, fenster.stufe, s); fenster.stufe = s; } }   // auch ein offenes Fenster zeigt nie eine abgelaufene Stufe
    gruppe.eachLayer(function (f) { var el = f.getElement(); if (!el) return; var s = Lawinen.region(f.region).stufe; el.setAttribute('data-region', f.region); if (s) { if (el.getAttribute('data-law') !== String(s)) el.setAttribute('data-law', s); } else el.removeAttribute('data-law'); });
  }
  // nach einem Fehlschlag versucht es jeder Anlass neu (Reiterwechsel, Rückkehr, wieder Netz, alle 10 Minuten)
  function laden() { holen().then(function (g) { gruppe = g; if (an) { melden(''); karte.addLayer(g); malen(); wahlZeigen(); } }, function () { if (an) melden('Die Regionen konnten nicht geladen werden.'); }); }
  function zeigen(k, ja, hinweis) {
    if (!karte) { karte = k; k.createPane('lawinen').style.zIndex = 300; }
    melden = hinweis; if (ja === an) { if (an && !gruppe && !holt) laden(); malen(); return; } an = ja; wahlZeigen(); karte.closePopup(); karte.attributionControl[ja ? 'addAttribution' : 'removeAttribution'](QUELLE); hinweis('');
    if (!ja) { if (gruppe) karte.removeLayer(gruppe); return; }
    laden();
  }
  w.LawinenKarte = { zeigen: zeigen, malen: malen, punkte: punkte };
})(typeof window !== 'undefined' ? window : globalThis);
