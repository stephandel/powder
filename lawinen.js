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
    aus.offen = []; aus.leer = []; aus.hoeher = [];   // Nachbarn im Umkreis: Stufe nicht zeigbar oder unbekannt | gerade ohne gültigen Bericht | irgendwo höher als hier
    regionen.slice(1).forEach(function (r) {
      var n = land(r).quelle ? von(r) : null; if (!n || !lesbar(n)) { if (aus.offen.indexOf(land(r)) < 0) aus.offen.push(land(r)); return; }
      if (!n.length) aus.leer.push(r); else if (hoeher(alle(n), alle(b))) aus.hoeher.push({ region: r, land: land(r), stufe: hoechste(n), stufen: sortiert(n) });
    });
    aus.hoeher.sort(function (x, y) { return y.stufe - x.stufe; }); aus.stufen = sortiert(b);
    aus.probleme = b.reduce(function (a, x) { return a.concat(x.probleme); }, []).filter(function (p, i, a) { return eigen(PROBLEM, p) && a.indexOf(p) === i; });
    aus.am = daten.quellen[l.quelle].am; aus.bis = Math.min.apply(null, b.map(function (x) { return x.bis; })); return mit('stufe');
  }
  function alle(l) { return l.reduce(function (a, b) { return a.concat(b.stufen); }, []); }
  function sortiert(l) {   // ohne Doppelte, früh vor spät, oben vor unten
    var da = {}; function rang(s) { return ['', 'frueh', 'spaet'].indexOf(s.zeit) * 1e5 - (s.ab === 'wald' ? 1800 : s.ab || 0); }
    return alle(l).filter(function (s) { var k = JSON.stringify(s); return !da[k] && (da[k] = 1); }).sort(function (x, y) { return rang(x) - rang(y) || y.s - x.s; });
  }
  // Gilt in n zu irgendeiner Tageszeit auf irgendeiner Höhe eine höhere Stufe als dort in b? Die Waldgrenze steht ohne Meter im Bericht: 1.500 bis 2.200 m durchprobieren
  function hoeher(n, b) {
    function stufe(l, h, z, wald) { return l.reduce(function (m, s) { var ab = s.ab === 'wald' ? wald : s.ab || 0, unter = s.unter === 'wald' ? wald : s.unter || 1e5; return (!s.zeit || s.zeit === z) && h >= ab && h < unter ? Math.max(m, s.s) : m; }, 0); }
    return [1500, 1800, 2200].some(function (wald) { return ['frueh', 'spaet'].some(function (z) { for (var h = 0; h <= 5000; h += 50) if (stufe(n, h, z, wald) > stufe(b, h, z, wald)) return true; return false; }); });
  }
  // Für die Übersicht: stufe = höchste am Ort (alle Höhen und Tageszeiten), nah = höhere im Umkreis; der Nachbar ersetzt die eigene nie.
  // plus = für einen Nachbarn kennen wir keine; 0 = keine Angabe
  function kurzfassung(a) {
    if (a.art !== 'stufe') return { art: a.art, stufe: 0, nah: 0, plus: false };
    var s = Math.max.apply(null, a.stufen.map(function (x) { return x.s; })), n = a.hoeher.length ? a.hoeher[0].stufe : 0;
    return { art: a.art, stufe: s, nah: n > s ? n : 0, plus: !!(a.offen.length || a.leer.length), bis: a.bis, am: a.am };
  }
  function meter(v, wo) { return v === 'wald' ? wo + ' der Waldgrenze' : wo + ' ' + PW.zahl(v) + ' m'; }
  function hoehe(s) { return s.ab && s.unter ? meter(s.ab, 'über') + ', ' + meter(s.unter, 'unter') : s.ab ? meter(s.ab, 'über') : s.unter ? meter(s.unter, 'unter') : 'für die ganze Region'; }
  function link(url, text) { return '<a class="law-link" target="_blank" rel="noopener noreferrer" href="' + PW.esc(url) + '">' + PW.esc(text) + '</a>'; }
  var NICHT = { laedt: 'Wird geladen …', fehlt: 'Die Stufe ist gerade nicht erreichbar.', kein: 'Für diese Region gibt es gerade keinen gültigen Bericht.', unklar: 'Die Stufe ist hier nicht eindeutig lesbar.' };
  function name(r) { return w.WARNREGION_NAMEN[r] || r; }
  function band(l) { return '<ul class="law-band">' + l.map(function (s) { return '<li><b data-law="' + s.s + '">' + s.s + '</b><span><strong>' + WORT[s.s] + '</strong><small>' + PW.esc([hoehe(s), TAGESZEIT[s.zeit]].filter(Boolean).join(', ')) + '</small></span></li>'; }).join('') + '</ul>'; }
  function html(a, ms) {
    if (a.art === 'ohne') return '<p class="law-text">Für dieses Gebiet kennen wir keinen amtlichen Lawinenbericht. Das heißt nicht, dass keine Gefahr besteht.</p>';
    if (a.art === 'link') return '<p class="law-text">Die Stufe zeigen wir hier nicht, uns fehlt die Erlaubnis. Sie steht im amtlichen Bericht.</p>' + link(a.land.url(a.region), 'Bericht öffnen: ' + a.land.name);
    if (a.art !== 'stufe') return '<p class="law-text">' + NICHT[a.art] + (a.art === 'laedt' ? '' : ' Das heißt nicht, dass keine Gefahr besteht.') + '</p>' + link(a.land.url(a.region), 'Bericht öffnen: ' + a.land.name);
    var sek = a.bis / 1000, heute = PW.datum(sek) === PW.datum(ms / 1000), h = a.hoeher[0];
    return band(a.stufen) +
      '<p class="law-text">' + (a.probleme.length ? '<strong>' + (a.probleme.length > 1 ? 'Probleme' : 'Problem') + ':</strong> ' + a.probleme.map(function (p) { return PROBLEM[p]; }).join(', ') + '<br>' : '') +
      'Gilt bis ' + (heute ? 'heute' : PW.wtag(sek)) + ' ' + PW.uhr(sek) + ' · ' + PW.esc(name(a.region)) + ' · ' + (a.land.seite ? '<a href="' + a.land.seite + '" target="_blank" rel="noopener noreferrer">' + a.land.name + '</a>' : PW.esc(a.land.name)) + ', abgerufen ' + PW.uhr(a.am / 1000) + '</p>' +
      (h ? '<h4 class="law-umkreis">Im Umkreis höher: ' + PW.esc(name(h.region)) + '</h4>' + band(h.stufen) + (a.hoeher.length > 1 ? '<p class="law-text">Auch höher: ' + PW.esc(a.hoeher.slice(1).map(function (x) { return name(x.region); }).join(', ')) + '</p>' : '') : '') +
      (a.leer.length ? '<p class="law-text law-nachbar">Im Umkreis ohne Stufe: ' + PW.esc(a.leer.map(name).join(', ')) + '. Dort gibt es gerade keinen gültigen Bericht.</p>' : '') +
      a.offen.map(function (l) { return '<p class="law-text law-nachbar">Grenzt an eine Region mit eigenem Bericht: <a href="' + PW.esc(l.url('')) + '" target="_blank" rel="noopener noreferrer">' + PW.esc(l.name) + '</a>. Dort kann eine höhere Stufe gelten.</p>'; }).join('') + link(a.land.url(a.region), 'Ganzen Lawinenbericht öffnen');
  }

  var daten = null, geholt = 0, versucht = 0, versatz = 0, laeuft = false, spaetestens = 0;   // spaetestens: höchste bisher gesehene Uhrzeit; liegt jetzt davor, wurde die Uhr zurückgestellt
  function jetzt() { return Date.now() + versatz; }
  function laden(fertig) {
    var her = Date.now() - versucht; if (laeuft || her >= 0 && her < (daten && !daten.fehlt ? NEU : 60e3)) return; laeuft = true; versucht = Date.now();
    var ab = new AbortController(), uhr = setTimeout(function () { ab.abort(); }, 15000);
    fetch(DIENST, { signal: ab.signal, cache: 'no-store', referrerPolicy: 'no-referrer' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { if (!j || !j.quellen || !(j.jetzt > 0)) throw 0; daten = j; geholt = spaetestens = Date.now(); versatz = j.jetzt - geholt; })
      .catch(function () { if (!daten) daten = { fehlt: true }; }).then(function () { clearTimeout(uhr); laeuft = false; fertig(); });
  }
  function frische() {
    var n = Date.now(), frisch; spaetestens = Math.max(spaetestens, n); frisch = daten === null || (n >= spaetestens - 1000 && n - geholt < HALTBAR) ? daten : {}; return frisch;
  }
  function gueltig(bis, am) { var s = bis / 1000; return 'gilt bis ' + (PW.datum(s) === PW.datum(jetzt() / 1000) ? 'heute' : PW.wtag(s)) + ' ' + PW.uhr(s) + ', abgerufen ' + PW.uhr(am / 1000); }
  function kurz(id) { try { return kurzfassung(auswahl(w.WARNREGIONEN[id], frische(), jetzt())); } catch (e) { return kurzfassung({ art: 'unklar' }); } }
  function region(r) {   // eine Warnregion auf der Karte: { stufe, html }; stufe 0 = keine Angabe
    try { var a = auswahl([r], frische(), jetzt()); return { stufe: kurzfassung(a).stufe, html: html(a, jetzt()) }; } catch (e) { return { stufe: 0, html: '<p class="law-text">' + NICHT.unklar + ' Bitte im amtlichen Bericht nachsehen.</p>' }; }
  }
  function zeigen(id) {
    try { return html(auswahl(w.WARNREGIONEN[id], frische(), jetzt()), jetzt()); } catch (e) { return '<p class="law-text">' + NICHT.unklar + ' Bitte im amtlichen Bericht nachsehen.</p>' + link('https://www.avalanches.org/', 'Zu den Lawinenwarndiensten'); }
  }
  // Vorlesefunktion: Ändert sich die Stufe in einem offenen Fenster, sagt sie es. Beim ersten Laden nicht, das liest sie ohnehin.
  function ansagen(el, wo, alt, neu) {
    if (alt === neu || !(alt || el.textContent)) return;
    el.textContent = 'Lawinenbericht ' + wo + ': ' + (neu ? 'Stufe jetzt ' + neu + ', ' + WORT[neu].toLowerCase() + '.' : 'Die Stufe ist nicht mehr aktuell. Das heißt nicht, dass keine Gefahr besteht.');
  }
  w.Lawinen = { ansagen: ansagen, laden: laden, zeigen: zeigen, auswahl: auswahl, html: html, region: region, kurz: kurz, kurzfassung: kurzfassung, gueltig: gueltig, wort: function (s) { return WORT[s].toLowerCase(); } };
})(typeof window !== 'undefined' ? window : globalThis);
