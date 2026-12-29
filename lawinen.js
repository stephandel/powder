/* lawinen.js – zeigt die amtliche Lawinengefahr eines Gebiets. Die Berichte holt der Dienst (server/lawinen.mjs), hier wird nur ausgewählt.
   Grundsatz: lieber keine Stufe als eine falsche oder alte. Darum wird nichts gespeichert, und ohne frische Daten steht nur der Link da. */
(function (w) {
  'use strict';
  var DIENST = 'https://powder-mitteilungen.stephanhandel.workers.dev/api/lawinen', STUNDE = 3600e3, VERALTET = 3 * STUNDE, HALTBAR = STUNDE, NEU = 600e3;
  var WORT = { 1: 'Gering', 2: 'Mäßig', 3: 'Erheblich', 4: 'Groß', 5: 'Sehr groß' }, TAGESZEIT = { '': '', frueh: 'zunächst', spaet: 'im Tagesverlauf' };
  var PROBLEM = { new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee', wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', cornices: 'Wechten' };
  // Länder: mit „quelle“ dürfen wir die Stufe zeigen (CC BY 4.0), ohne nur auf den Bericht verweisen
  var LAND = [
    ['AT-07', { quelle: 'tirol', name: 'Land Tirol', url: function (r) { return 'https://lawinen.report/bulletin/latest' + (r ? '?region=' + r : ''); } }],
    ['AT-05', { quelle: 'salzburg', name: 'Lawinenwarndienst Salzburg', url: function () { return 'https://lawine.salzburg.at/'; } }],
    ['CH-', { quelle: 'slf', name: 'SLF', url: function () { return 'https://whiterisk.ch/de/conditions'; }, seite: 'https://www.slf.ch' }],
    ['AT-08', { name: 'Lawinenwarndienst Vorarlberg', url: function () { return 'https://warnung.vorarlberg.at/vtgdb/dist/index.html'; } }],
    ['DE-BY', { name: 'Lawinenwarndienst Bayern', url: function () { return 'https://lawinenwarndienst.bayern.de/'; } }],
    ['', { name: 'zuständiger Lawinenwarndienst', url: function () { return 'https://www.avalanches.org/'; } }]
  ];
  function eigen(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function land(r) { return LAND.filter(function (l) { return r.indexOf(l[0]) === 0; })[0][1]; }

  // → { art: 'ohne' | 'link' | 'laedt' | 'fehlt' | 'kein' | 'unklar' | 'stufe', … }; ms = Uhrzeit des Dienstes
  function auswahl(regionen, daten, ms) {
    if (!regionen || !regionen.length) return { art: 'ohne' };
    var r0 = regionen[0], l = land(r0), aus = { land: l, region: r0 };
    function mit(art) { aus.art = art; return aus; }
    if (!l.quelle) return mit('link'); if (daten === null) return mit('laedt');
    function von(r) {   // gültige Berichte einer Region; null = Quelle fehlt oder hängt
      var q = daten && daten.quellen && daten.quellen[land(r).quelle]; if (!q || !Array.isArray(q.berichte) || !(ms - q.am < VERALTET)) return null;
      return q.berichte.filter(function (b) { return b.regionen.indexOf(r) >= 0 && b.von <= ms && ms < b.bis; });
    }
    function hoechste(l) { return Math.max.apply(null, l.map(function (b) { return Math.max.apply(null, b.stufen.map(function (s) { return s.s; })); })); }
    function lesbar(l) { return l.every(function (b) { return b.stufen.length && b.stufen.every(function (s) { return eigen(WORT, s.s) && eigen(TAGESZEIT, s.zeit); }); }); }
    var b = von(r0); if (!b) return mit('fehlt'); if (!b.length) return mit('kein'); if (!lesbar(b)) return mit('unklar');
    aus.offen = [];   // Nachbarn, deren Stufe wir nicht zeigen dürfen oder nicht kennen: werden genannt
    regionen.slice(1).forEach(function (r) {   // Nachbarregion im Umkreis mit höherer Stufe geht vor
      var n = land(r).quelle ? von(r) : null; if (!n || !lesbar(n)) { if (aus.offen.indexOf(land(r)) < 0) aus.offen.push(land(r)); return; }
      if (n.length && hoechste(n) > hoechste(b)) { b = n; aus.region = r; aus.land = land(r); aus.umkreis = true; }
    });
    var da = {}, stufen = []; b.forEach(function (x) { x.stufen.forEach(function (s) { var k = JSON.stringify(s); if (!da[k]) { da[k] = 1; stufen.push(s); } }); });
    function rang(s) { return ['', 'frueh', 'spaet'].indexOf(s.zeit) * 1e5 - (s.ab === 'wald' ? 1800 : s.ab || 0); }
    aus.stufen = stufen.sort(function (x, y) { return rang(x) - rang(y) || y.s - x.s; });
    aus.probleme = b.reduce(function (a, x) { return a.concat(x.probleme); }, []).filter(function (p, i, a) { return eigen(PROBLEM, p) && a.indexOf(p) === i; });
    aus.bis = Math.min.apply(null, b.map(function (x) { return x.bis; })); return mit('stufe');
  }
  function meter(v, wo) { return v === 'wald' ? wo + ' der Waldgrenze' : wo + ' ' + PW.zahl(v) + ' m'; }
  function hoehe(s) { return s.ab && s.unter ? meter(s.ab, 'über') + ', ' + meter(s.unter, 'unter') : s.ab ? meter(s.ab, 'über') : s.unter ? meter(s.unter, 'unter') : 'für die ganze Region'; }
  function link(url, text) { return '<a class="law-link" target="_blank" rel="noopener noreferrer" href="' + PW.esc(url) + '">' + PW.esc(text) + '</a>'; }
  var NICHT = { laedt: 'Wird geladen …', fehlt: 'Die Stufe ist gerade nicht erreichbar.', kein: 'Für diese Region gibt es gerade keinen gültigen Bericht.', unklar: 'Die Stufe ist hier nicht eindeutig lesbar.' };
  function html(a, ms) {
    if (a.art === 'ohne') return '<p class="law-text">Für dieses Gebiet kennen wir keinen amtlichen Lawinenbericht. Das heißt nicht, dass keine Gefahr besteht.</p>';
    if (a.art === 'link') return '<p class="law-text">Die Stufe zeigen wir hier nicht, uns fehlt die Erlaubnis. Sie steht im amtlichen Bericht.</p>' + link(a.land.url(a.region), 'Bericht öffnen: ' + a.land.name);
    if (a.art !== 'stufe') return '<p class="law-text">' + NICHT[a.art] + (a.art === 'laedt' ? '' : ' Das heißt nicht, dass keine Gefahr besteht.') + '</p>' + link(a.land.url(a.region), 'Bericht öffnen: ' + a.land.name);
    var sek = a.bis / 1000, heute = PW.datum(sek) === PW.datum(ms / 1000), name = w.WARNREGION_NAMEN[a.region] || a.region;
    return '<ul class="law-band">' + a.stufen.map(function (s) { var t = TAGESZEIT[s.zeit]; return '<li><b data-law="' + s.s + '">' + s.s + '</b><span><strong>' + WORT[s.s] + '</strong><small>' + PW.esc([hoehe(s), t].filter(Boolean).join(', ')) + '</small></span></li>'; }).join('') + '</ul>' +
      '<p class="law-text">' + (a.probleme.length ? '<strong>' + (a.probleme.length > 1 ? 'Probleme' : 'Problem') + ':</strong> ' + a.probleme.map(function (p) { return PROBLEM[p]; }).join(', ') + '<br>' : '') +
      'Gilt bis ' + (heute ? 'heute' : PW.wtag(sek)) + ' ' + PW.uhr(sek) + ' · ' + PW.esc(name) + (a.umkreis ? ' (höchste Stufe im Umkreis)' : '') + ' · ' + (a.land.seite ? '<a href="' + a.land.seite + '" target="_blank" rel="noopener noreferrer">' + a.land.name + '</a>' : PW.esc(a.land.name)) + '</p>' +
      a.offen.map(function (l) { return '<p class="law-text law-nachbar">Grenzt an eine Region mit eigenem Bericht: <a href="' + PW.esc(l.url('')) + '" target="_blank" rel="noopener noreferrer">' + PW.esc(l.name) + '</a>. Dort kann eine höhere Stufe gelten.</p>'; }).join('') + link(a.land.url(a.region), 'Ganzen Lawinenbericht öffnen');
  }

  var daten = null, geholt = 0, versucht = 0, versatz = 0, laeuft = false;
  function jetzt() { return Date.now() + versatz; }
  function laden(fertig) {
    if (laeuft || Date.now() - versucht < (daten && !daten.fehlt ? NEU : 60e3)) return; laeuft = true; versucht = Date.now();
    var ab = new AbortController(), uhr = setTimeout(function () { ab.abort(); }, 15000);
    fetch(DIENST, { signal: ab.signal, cache: 'no-store', referrerPolicy: 'no-referrer' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { if (!j || !j.quellen || !(j.jetzt > 0)) throw 0; daten = j; geholt = Date.now(); versatz = j.jetzt - geholt; })
      .catch(function () { if (!daten) daten = { fehlt: true }; }).then(function () { clearTimeout(uhr); laeuft = false; fertig(); });
  }
  function zeigen(id) {
    var alter = Date.now() - geholt, frisch = daten === null || (alter >= 0 && alter < HALTBAR) ? daten : {};   // Alter unter 0: Uhr wurde verstellt
    try { return html(auswahl(w.WARNREGIONEN[id], frisch, jetzt()), jetzt()); } catch (e) { return '<p class="law-text">' + NICHT.unklar + ' Bitte im amtlichen Bericht nachsehen.</p>' + link('https://www.avalanches.org/', 'Zu den Lawinenwarndiensten'); }
  }
  w.Lawinen = { laden: laden, zeigen: zeigen, auswahl: auswahl, html: html };
})(typeof window !== 'undefined' ? window : globalThis);
