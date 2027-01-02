/* app.js – Powder: Zustand, Abruf, Karte, Übersicht, Gebiet, Suche. Gerechnet wird in schnee.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); }, esc = PW.esc, cm = Schnee.cmText;
  var FRISCH = 3600, MAX_GEBIETE = 60;   // Werte gelten 1 Stunde; Obergrenze schont das Abruf-Limit von Open-Meteo
  var STERN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1L3.2 9.6l6.1-.8z"/></svg>';
  var ANFANG = { art: 'kommt', tage: 3, tag: 0 };
  var KATALOG = Object.create(null); GEBIETE_KATALOG.forEach(function (g) { KATALOG[g.id] = g; });

  // Kaltstart: Auswahl immer auf Anfang; nur Gebiete und letzte Werte bleiben
  var wahl = { art: ANFANG.art, tage: ANFANG.tage, tag: 0 }, reiter = 'karte', kartenArt = 'schnee', offenesGebiet = null, lawGesagt = 0;   // lawGesagt: Stufe, die im offenen Gebiet zuletzt stand
  var ids = PW.merk('gebiete'); if (!Array.isArray(ids)) ids = GEBIETE_START.map(function (g) { return g.id; });
  ids = ids.filter(function (id) { return KATALOG[id]; });
  var daten = Object.create(null), alt = PW.merk('werte-1') || {};   // je Gebiet { stand, t0, berg[], tal[], … }; Kaputtes aus dem Speicher fällt weg
  Object.keys(alt).forEach(function (id) { var d = alt[id]; if (KATALOG[id] && d && d.stand <= Date.now() / 1000 && d.t0 && d.tag0 && ['berg', 'tal', 'temp', 'nullgrad', 'code', 'max', 'min', 'boe', 'sonne'].every(function (k) { return Array.isArray(d[k]); })) daten[id] = d; });
  var laedt = false, nochmal = false, fehler = '';

  function jetzt() { return Math.floor(Date.now() / 1000); }
  function meine() { return ids.map(function (id) { return KATALOG[id]; }); }
  // Was zu alt ist, um den gewählten Zeitraum noch zu decken, gilt als fehlend
  function gueltig() { var n = jetzt(), aus = {}; Object.keys(daten).forEach(function (id) { if (n - daten[id].stand < 86400) aus[id] = daten[id]; }); return aus; }

  // ---------- Abruf ----------
  function holen(liste, hoehe, extra) {
    var p = 'latitude=' + liste.map(function (g) { return g.lat; }).join(',') + '&longitude=' + liste.map(function (g) { return g.lon; }).join(',') + '&elevation=' + liste.map(function (g) { return g[hoehe]; }).join(',') +
      '&past_days=14&forecast_days=16&timezone=Europe%2FBerlin&timeformat=unixtime&' + extra;
    var ab = new AbortController(), uhr = setTimeout(function () { ab.abort(); }, 25000);
    return fetch('https://api.open-meteo.com/v1/forecast?' + p, { signal: ab.signal, referrerPolicy: 'no-referrer' }).then(function (r) {
      if (r.status === 429) throw new Error('Der Wetterdienst nimmt gerade keine weiteren Abrufe an. Bitte in einer Stunde noch einmal.');
      if (!r.ok) throw new Error('Der Wetterdienst antwortet nicht richtig (' + r.status + ').');
      return r.json();
    }).then(function (j) { return Array.isArray(j) ? j : [j]; }).finally(function () { clearTimeout(uhr); });
  }
  function laden(alles) {
    if (laedt) { nochmal = true; return; }
    var n = jetzt(), liste = meine().filter(function (g) { return alles || !daten[g.id] || n - daten[g.id].stand >= FRISCH; });
    if (!liste.length) { standZeigen(); return; }
    laedt = true; standZeigen();
    Promise.all([
      holen(liste, 'berg', 'hourly=snowfall,temperature_2m,freezing_level_height&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max,sunshine_duration'),
      holen(liste, 'tal', 'hourly=snowfall,temperature_2m')
    ]).then(function (a) {
      if (a[0].length !== liste.length || a[1].length !== liste.length) throw new Error('Der Wetterdienst hat unvollständig geantwortet.');
      liste.forEach(function (g, i) { var d = Schnee.umformen(a[0][i], a[1][i]); d.stand = n; daten[g.id] = d; });
      Object.keys(daten).forEach(function (id) { if (ids.indexOf(id) < 0) delete daten[id]; });
      PW.merk('werte-1', daten); fehler = '';
    }).catch(function (e) {
      fehler = navigator.onLine === false || e.name === 'TypeError' || e.name === 'AbortError' ? 'Keine Verbindung zum Wetterdienst.' : e.message;
    }).then(function () { laedt = false; alles = false; zeigen(); if (nochmal) { nochmal = false; laden(); } });
  }
  function standZeigen() {
    var alt = null; ids.forEach(function (id) { var d = daten[id]; if (d && (alt === null || d.stand < alt)) alt = d.stand; });
    var s = alt === null ? '' : 'Stand ' + (jetzt() - alt > 43200 ? PW.datum(alt) + ' ' : '') + PW.uhr(alt);
    $('stand').textContent = laedt ? 'Lädt …' : fehler ? (s ? s + ' · nicht aktuell' : 'Keine Werte') : s;
  }

  // ---------- Zeitraum ----------
  function tageWort(n) { return n === 1 ? '24 Stunden' : n + ' Tage'; }
  function einzeltag() { return wahl.art === 'kommt' && wahl.tag && Schnee.zeitraum(wahl, jetzt()).von === wahl.tag ? wahl.tag : 0; }
  function rangJetzt(d) { return Schnee.rangliste(meine(), d, Schnee.zeitraum(wahl, jetzt())); }
  function zeitraumText() { return einzeltag() ? PW.wtagLang(wahl.tag + 43200) : wahl.art === 'heute' ? 'heute' : (wahl.art === 'gefallen' ? 'letzte ' : 'nächste ') + tageWort(wahl.tage); }
  var tagStand = '';
  function steuerZeigen() {
    $('art').querySelectorAll('button').forEach(function (b) { var an = b.dataset.art === wahl.art; b.setAttribute('aria-checked', an); b.tabIndex = an ? 0 : -1; });
    var tag = einzeltag(), n = jetzt(), h = '<button type="button" role="radio" data-tag="0" aria-checked="' + !tag + '"' + (tag ? ' tabindex="-1"' : '') + '>Summe</button>';
    for (var k = 1; k <= Schnee.EINZELTAGE; k++) { var v = Schnee.mitternacht(n, k); h += '<button type="button" role="radio" data-tag="' + v + '" aria-checked="' + (v === tag) + '"' + (v === tag ? '' : ' tabindex="-1"') + ' aria-label="' + PW.wtagLang(v + 43200) + '">' + PW.wtag(v + 43200) + '</button>'; }
    $('tag').hidden = wahl.art !== 'kommt'; if (tagStand !== h) { $('tag').innerHTML = h; tagStand = h; }
    $('tage-zeile').hidden = wahl.art === 'heute' || !!tag;
    $('tage').value = wahl.tage; $('tage').setAttribute('aria-valuetext', zeitraumText());
    $('tage-text').textContent = wahl.art === 'gefallen' ? 'Letzte ' + tageWort(wahl.tage) : 'Nächste ' + tageWort(wahl.tage);
  }
  function satz(rang, d) {
    if (!ids.length) return 'Noch keine Gebiete. Tippe oben rechts auf die Lupe.';
    if (!rang.length || rang[0].berg == null) return fehler || (laedt ? 'Werte werden geladen …' : 'Keine Werte vorhanden.');
    var top = rang[0], n = jetzt(), tag = einzeltag();
    if (tag) return PW.wtagLang(tag + 43200) + ', ' + PW.datum(tag + 43200) + ': ' + (top.berg < 0.5 ? 'kaum Neuschnee in deinen Gebieten.' : 'am meisten ' + top.g.kurz + ', ' + cm(top.berg) + ' cm.');
    if (top.berg < 0.5) return wahl.art === 'gefallen' ? 'In deinen Gebieten ist kaum Schnee gefallen.' : wahl.art === 'heute' ? 'Heute fällt in deinen Gebieten kaum Schnee.' : 'In deinen Gebieten ist kaum Neuschnee in Sicht.';
    var s = 'Am meisten: ' + top.g.kurz + ', ' + cm(top.berg) + ' cm';
    if (wahl.art === 'heute') {
      var f = Schnee.fenster('heute', 1, n), rest = Schnee.summe(d[top.g.id].t0, d[top.g.id].berg, Schnee.volleStunde(n), f.bis);
      return s + ', davon ' + cm(rest) + ' cm noch bis Mitternacht.';
    }
    if (wahl.art === 'gefallen') return s + '.';
    var trend = wahl.tage > 7 ? ' Ab Tag 8 nur grober Trend.' : '';
    var t = Schnee.staerksterTag(meine(), d, wahl.tage, n); if (!t || t.cm < 3) return s + '.' + trend;
    s += '. Stärkster Tag: ' + (t.n === 0 ? 'heute' : t.n === 1 ? 'morgen' : PW.wtagLang(t.von + 43200) + (t.n > 6 ? ', ' + PW.datum(t.von + 43200) : '')) + ', ' + (t.g.id === top.g.id ? '' : t.g.kurz + ', ') + cm(t.cm) + ' cm';
    var danach = Schnee.tageswerte(d[t.g.id], Schnee.mitternacht(n, t.n + 1));
    if (danach && danach.sonne >= 4) s += ', tags darauf ' + Math.round(danach.sonne) + ' Std. Sonne';
    return s + '.' + trend;
  }

  // ---------- Übersicht ----------
  // Balken −14 … +14 Tage; max = gemeinsamer Maßstab in cm; gewählter Zeitraum kräftig
  function balken(tage, fen, max, h, gross) {
    var B = 290, sp = B / 29, unten = gross ? 18 : 1, oben = gross ? 14 : 1, hoch = h - unten - oben, s = '';
    tage.forEach(function (t, i) {
      var an = Math.min(t.bis, fen.bis) - Math.max(t.von, fen.von) >= (t.bis - t.von) / 2 || (t.n === 0 && fen.bis > t.von && fen.von < t.bis),   // überwiegend im Zeitraum; heute immer
        y = t.cm ? Math.max(1.5, Math.min(1, t.cm / max) * hoch) : 0;
      if (gross) s += '<rect class="spalte" data-i="' + i + '" x="' + i * sp + '" y="0" width="' + sp + '" height="' + (h - unten) + '" fill="transparent"/>';
      if (y) { var x = i * sp + 1, b = sp - 2, r = Math.min(2, y); s += '<path pointer-events="none" class="' + (an ? 'an' : 'aus') + '" d="M' + x + ' ' + (h - unten) + 'v' + -(y - r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (b - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (y - r) + 'z"/>'; }
    });
    s += '<line class="grund" x1="0" x2="' + B + '" y1="' + (h - unten) + '" y2="' + (h - unten) + '"/>';
    var teil = (jetzt() - tage[14].von) / (tage[14].bis - tage[14].von), jx = (14 + teil) * sp;
    s += '<line class="jetzt" x1="' + jx + '" x2="' + jx + '" y1="' + (gross ? 12 : 0) + '" y2="' + (h - unten) + '"/>';
    if (gross) {
      s += '<text x="' + jx + '" y="9" text-anchor="middle">jetzt</text>';
      [0, 7, 21, 28].forEach(function (i) { s += '<text x="' + (i + .5) * sp + '" y="' + (h - 4) + '" text-anchor="' + (i === 0 ? 'start' : i === 28 ? 'end' : 'middle') + '">' + PW.datum(tage[i].von + 43200) + '</text>'; });
      s += '<text x="0" y="9">' + PW.zahl(max) + ' cm</text>';
    }
    return '<svg class="balken' + (gross ? ' balken-gross' : '') + '" viewBox="0 0 ' + B + ' ' + h + '"' + (gross ? '' : ' height="' + h + '" preserveAspectRatio="none"') + ' aria-hidden="true">' + s + '</svg>';
  }
  function listeZeigen(rang, d) {
    var n = jetzt(), f = Schnee.zeitraum(wahl, n), max = 10, reihen = {};
    rang.forEach(function (r) { if (d[r.g.id]) { reihen[r.g.id] = Schnee.tage(d[r.g.id], n); reihen[r.g.id].forEach(function (t) { if (t.cm > max) max = t.cm; }); } });
    $('rang').innerHTML = rang.map(function (r) {
      return '<li><button type="button" data-id="' + r.g.id + '" data-text="' + esc(r.g.name + ', ' + zeitraumText() + ': Berg ' + (r.berg == null ? 'keine Werte' : cm(r.berg) + ' cm, Tal ' + cm(r.tal) + ' cm')) + '">' +
        '<span class="rang-cm" data-stufe="' + Schnee.stufe(r.berg) + '">' + cm(r.berg) + '<small>cm</small></span>' +
        '<span class="rang-kopf"><span class="rang-name">' + esc(r.g.name) + '</span><span class="rang-law"></span><span class="rang-tal">Tal ' + cm(r.tal) + '</span></span>' +
        (reihen[r.g.id] ? balken(reihen[r.g.id], f, max, 28) : '<span class="rang-tal">Noch keine Werte</span>') + '</button></li>';
    }).join('');
  }

  // ---------- Karte ----------
  var karte = null, schicht = null, eingepasst = false;
  function karteBauen() {
    if (karte || !window.L) return;
    karte = L.map('karte', { zoomControl: false, minZoom: 5, maxZoom: 13, zoomSnap: 0.25, attributionControl: true, maxBounds: [[42, 0], [58, 23]] });
    karte.attributionControl.setPrefix(false);
    var kacheln = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 13, referrerPolicy: 'origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Open-Meteo' });
    kacheln.on('tileerror', function () { $('karte-offline').hidden = navigator.onLine !== false; });
    kacheln.on('tileload', function () { $('karte-offline').hidden = true; });
    Flaeche.bauen(karte, kacheln); schicht = L.layerGroup().addTo(karte);
    karte.on('zoomend', markenZeigen);
    karte.on('popupopen', function (e) { var x = e.popup.getElement().querySelector('.leaflet-popup-close-button'); if (x) x.setAttribute('aria-label', 'Schließen'); });
    karte.on('click', function (e) { Flaeche.tipp(e.latlng); });
    if (window.ResizeObserver) { var qu = karte.attributionControl.getContainer(); new ResizeObserver(function () { if (qu.offsetHeight) $('karte').parentNode.style.setProperty('--quellen', qu.offsetHeight + 'px'); }).observe(qu); }   // die Legende steht immer über den Quellenangaben
    if (window.ResizeObserver) new ResizeObserver(function () { if (reiter === 'karte') karte.invalidateSize({ pan: false }); }).observe($('karte'));
  }
  function kartenArtZeigen() {
    var law = lawAn(), vorher = document.body.dataset.kartenart; document.body.dataset.kartenart = kartenArt; $('legende').hidden = law; $('legende-law').hidden = !law;
    $('karten-art').querySelectorAll('button').forEach(function (b) { var an = b.dataset.karte === kartenArt; b.setAttribute('aria-checked', an); b.tabIndex = an ? 0 : -1; });
    $('karte').setAttribute('aria-label', law ? 'Karte der Skigebiete mit amtlicher Lawinenstufe' : 'Karte der Skigebiete mit Neuschnee in Zentimetern');
    if (vorher !== kartenArt) { if (law) Flaeche.aus(); karte.invalidateSize({ pan: false }); }
    LawinenKarte.zeigen(karte, law, function (t) { $('karte-hinweis').textContent = t; $('karte-hinweis').hidden = !t; });
  }
  function einpassen(liste) {   // unten auch Platz für die Namen unter den Marken, außer die Karte ist dafür zu niedrig
    if (!karte || !liste.length) return;
    karte.fitBounds(L.latLngBounds(liste.map(function (g) { return [g.lat, g.lon]; })), { paddingTopLeft: [30, 40], paddingBottomRight: [30, $('karte').clientHeight - $(lawAn() ? 'legende-law' : 'legende').offsetTop + ($('karte').clientHeight > 300 ? 42 : 26)], maxZoom: 11, animate: false });
  }
  function lawAn() { return kartenArt === 'lawinen'; }
  function lawRang(k) { return k.stufe + (k.nah || 0) / 10 + (k.plus ? .01 : 0); }   // bei gleicher Stufe führt, wer im Umkreis mehr hat
  var markenStand = '';
  function lawStand() { return ids.map(function (id) { var k = Lawinen.kurz(id); return id + k.art + k.stufe + k.nah + k.plus; }).join(); }
  function markenZeigen() {
    if (!karte || reiter !== 'karte') return; markenStand = lawAn() ? lawStand() : '';
    var rang = rangJetzt(gueltig()), law = lawAn();   // auf der Lawinenkarte steht vorn, wo die Stufe am höchsten ist
    var punkte = rang.map(function (r) { var p = karte.latLngToLayerPoint([r.g.lat, r.g.lon]); return { x: p.x, y: p.y, cm: law ? lawRang(Lawinen.kurz(r.g.id)) : r.berg == null ? -1 : r.berg, r: r }; });
    var b = Schnee.buendeln(punkte, 36), belegt = b.map(function (m) { return [m.x - 20, m.y - 20, m.x + 20, m.y + 20]; });
    schicht.clearLayers();
    b.forEach(function (m, i) {
      var r = m.punkte[0].r, mehr = m.punkte.length - 1, breit = r.g.kurz.length * 6.6 + 8, frei = '';
      [['unten', 20], ['oben', -46]].some(function (l) {   // Name unter oder über der Marke, nur wo Platz ist
        var box = [m.x - breit / 2, m.y + l[1], m.x + breit / 2, m.y + l[1] + 15];
        if (!belegt.every(function (o, j) { return j === i || o[2] < box[0] || o[0] > box[2] || o[3] < box[1] || o[1] > box[3]; })) return false;
        belegt.push(box); frei = l[0]; return true;
      });
      var k = law ? Lawinen.kurz(r.g.id) : null, zahl = law ? (k.stufe ? k.stufe + (k.plus ? '+' : '') : '–') : cm(r.berg);
      var text = law ? r.g.name + lawText(k) + (mehr ? ', und ' + mehr + ' weitere mit gleicher, niedrigerer oder ohne Stufe' : '') : (r.berg == null ? r.g.name + ', keine Werte' : r.g.name + ', ' + cm(r.berg) + ' cm') + (mehr ? ', und ' + mehr + ' weitere mit weniger' : '');
      var marke = L.marker([r.g.lat, r.g.lon], { zIndexOffset: 1000 - i * 10, keyboard: true, icon: L.divIcon({ className: 'marke', iconSize: [44, 44], html: '<span class="marke-punkt"' + (k && k.stufe ? ' data-law="' + k.stufe + '"' : '') + '>' + zahl + (mehr ? '<span class="marke-mehr">+' + mehr + '</span>' : '') + '</span>' + (frei ? '<span class="marke-name ' + frei + '">' + esc(r.g.kurz) + '</span>' : '') }) });
      function auf() { if (mehr && karte.getZoom() < 11) einpassen(m.punkte.map(function (p) { return p.r.g; })); else gebietOeffnen(r.g.id); }
      marke.on('click', auf); marke.on('keypress', function (e) { if (e.originalEvent.key === 'Enter') auf(); });
      schicht.addLayer(marke); var el = marke.getElement(); if (el) { el.setAttribute('aria-label', text); el.setAttribute('role', 'button'); }
    });
  }

  // ---------- Gemessene Schneehöhe (tools/stationen.js, mehrmals am Tag) ----------
  var messung = null, messZeit = 0, MESSNETZ = { tirol: 'Land Tirol', salzburg: 'Land Salzburg, Lawinenwarndienst Salzburg', slf: 'SLF', geosphere: 'GeoSphere Austria', dwd: 'Deutscher Wetterdienst' };
  function messungHolen() {   // erst wenn ein Gebiet offen ist, höchstens alle 10 Minuten
    if (Date.now() - messZeit < 600e3) return; messZeit = Date.now();
    fetch('karten/stationen.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { if (!j || !j.gebiete || typeof j.gebiete !== 'object') throw 0; messung = j; })
      .catch(function () { messZeit = Date.now() - 540e3; if (!messung) messung = { fehlt: true }; }).then(function () { if (offenesGebiet) liegtZeigen(); });
  }
  function liegt(id) {
    if (!messung) return '<p class="liegt-ort">Wird geladen …</p>';
    if (messung.fehlt || jetzt() - messung.stand > 86400) return '<p class="liegt-ort">Messwerte sind gerade nicht erreichbar.</p>';
    var s = messung.gebiete[id], n = jetzt(); if (!s || typeof s.cm !== 'number' || !(n < s.bis)) return '<p class="liegt-ort">Keine aktuelle Messstation in der Nähe auf passender Höhe.</p>';
    var heute = PW.datum(s.zeit) === PW.datum(n), wann = s.tag ? PW.wtag(s.zeit) + ' ' + PW.datum(s.zeit) + ' früh' : (heute ? 'heute' : PW.wtag(s.zeit) + ' ' + PW.datum(s.zeit)) + ' ' + PW.uhr(s.zeit);
    return '<p class="liegt-cm">' + PW.zahl(s.cm) + '<small> cm</small></p><p class="liegt-ort"><b>' + esc(s.name) + '</b>, ' + PW.zahl(s.hoehe) + ' m, ' + (s.km < 1 ? 'im Gebiet' : s.km + ' km entfernt') + '<br>Gemessen ' + wann + ' · ' + esc(MESSNETZ[s.quelle] || '') + '</p>';
  }
  function lawinenZeigen() {   // Kasten im Gebiet und Felder in der Übersicht; nur anfassen, was sich ändert
    var el = $('lawinen'); if (el && offenesGebiet) { var h = Lawinen.zeigen(offenesGebiet); if (el.dataset.stand !== h) { el.innerHTML = h; el.dataset.stand = h; } lawAnsagen(); }
    if (reiter === 'liste') { lawinenFelder(); satzZeigen(); }
    if (reiter === 'karte' && lawAn()) { LawinenKarte.malen(); satzZeigen(); if (markenStand !== lawStand()) markenZeigen(); }
  }
  function lawAnsagen() { var s = Lawinen.kurz(offenesGebiet).stufe; Lawinen.ansagen($('gebiet-ansage'), KATALOG[offenesGebiet].name, lawGesagt, s); lawGesagt = s; }
  function lawText(k) {   // zum Vorlesen, in Übersicht und Karte gleich
    var w = Lawinen.wort; return k.art === 'laedt' ? '' : !k.stufe ? ', Lawinengefahr: keine Angabe' : ', Lawinengefahr jetzt ' + k.stufe + ', ' + w(k.stufe) + (k.nah ? ', nahebei ' + k.nah + ', ' + w(k.nah) : '') + (k.plus ? ', daneben eine Region ohne bekannte Stufe' : '');
  }
  function lawKarteSatz() {
    var alle = meine().map(function (g) { return { g: g, k: Lawinen.kurz(g.id) }; }), da = alle.filter(function (x) { return x.k.stufe; }), nicht = ' Das heißt nicht, dass keine Gefahr besteht.';
    if (alle.some(function (x) { return x.k.art === 'laedt'; })) return 'Lawinenstufen werden geladen …';
    if (!da.length) return (alle.some(function (x) { return x.k.art === 'fehlt'; }) ? 'Lawinenstufen sind gerade nicht erreichbar.' : 'Für deine Gebiete gibt es gerade keine Lawinenstufe.') + nicht;
    var s = Math.max.apply(null, da.map(function (x) { return x.k.stufe; })), min = function (f) { return Math.min.apply(null, da.map(function (x) { return x.k[f]; })); }, hoch = da.filter(function (x) { return x.k.stufe === s; }).map(function (x) { return x.g.kurz; });
    var nah = Math.max.apply(null, da.map(function (x) { return x.k.nah || 0; })), ohne = alle.length - da.length;   // nie so tun, als wäre das Höchste bekannt, wenn Gebiete fehlen
    return 'Lawinengefahr jetzt, abseits der Pisten (' + Lawinen.gueltig(min('bis'), min('am')) + '). Höchste ' + (ohne ? 'bekannte ' : '') + 'Stufe in deinen Gebieten: ' + s + ', ' + Lawinen.wort(s) + ' (' + hoch.slice(0, 3).join(', ') + (hoch.length > 3 ? ' und ' + (hoch.length - 3) + ' weitere' : '') + ')' + (nah > s ? ', im Umkreis bis ' + nah + ', ' + Lawinen.wort(nah) : '') + '.' + (ohne ? ' Für ' + (ohne === 1 ? '1 Gebiet' : ohne + ' Gebiete') + ' keine Angabe.' : '');
  }
  function lawinenFelder() {
    var alle = [].map.call($('rang').querySelectorAll('button'), function (b) {
      var k = Lawinen.kurz(b.dataset.id), el = b.querySelector('.rang-law');
      var h = k.art === 'laedt' ? '' : 'Lawinen ' + (k.stufe ? '<b data-law="' + k.stufe + '">' + k.stufe + (k.plus ? '+' : '') + '</b>' + (k.nah ? ' nahe <b data-law="' + k.nah + '">' + k.nah + '</b>' : '') : '<b>–</b>');
      if (el.dataset.stand !== h) { el.innerHTML = h; el.dataset.stand = h; }
      b.setAttribute('aria-label', b.dataset.text + lawText(k));
      return k;
    });
    var da = alle.filter(function (k) { return k.stufe; }), weg = alle.some(function (k) { return k.art === 'fehlt'; }), min = function (x) { return Math.min.apply(null, da.map(function (k) { return k[x]; })); };
    $('law-gilt').textContent = da.length ? ' (' + Lawinen.gueltig(min('bis'), min('am')) + ')' : ''; $('law-aus').hidden = !weg;
    if (weg) $('law-aus').textContent = 'Lawinenstufen sind gerade ' + (da.length ? 'zum Teil ' : '') + 'nicht erreichbar. Das heißt nicht, dass keine Gefahr besteht.';
  }
  function lawinenSatz(rang) {   // gilt jetzt, darum nie neben einem einzelnen späteren Tag
    if (reiter !== 'liste' || einzeltag()) return ''; var s = '', w = Lawinen.wort, k = rang.length && rang[0].berg >= 0.5 ? Lawinen.kurz(rang[0].g.id) : null;
    if (k && Math.max(k.stufe, k.nah) >= 3) s = ' Lawinengefahr ' + rang[0].g.kurz + ' jetzt: Stufe ' + k.stufe + ' (' + w(k.stufe) + ')' + (k.nah ? ', nahebei ' + k.nah + ' (' + w(k.nah) + ')' : '') + (k.plus ? ', daneben eine Region ohne bekannte Stufe' : '') + '.';
    var hoch = rang.filter(function (r, i) { return !(i === 0 && s) && Lawinen.kurz(r.g.id).stufe >= 4; }).map(function (r) { return r.g.kurz; });
    return s + (hoch.length ? ' Lawinengefahr jetzt ab Stufe 4: ' + hoch.slice(0, 3).join(', ') + (hoch.length > 3 ? ' und ' + (hoch.length - 3) + ' weitere' : '') + '.' : '');
  }
  function satzZeigen(rang, d) { d = d || gueltig(); rang = rang || rangJetzt(d); var s = reiter === 'karte' && lawAn() && ids.length ? lawKarteSatz() : satz(rang, d) + lawinenSatz(rang); if ($('satz').textContent !== s) $('satz').textContent = s; }
  function liegtZeigen() { var el = $('liegt'); if (el) el.innerHTML = liegt(offenesGebiet); }

  // ---------- Gebiet ----------
  var TEILE = [['nachts', 0, 6], ['vormittags', 6, 12], ['nachmittags', 12, 18], ['abends', 18, 24]];
  function gebietZeigen() {
    var g = KATALOG[offenesGebiet], d = gueltig()[offenesGebiet], n = jetzt(), drin = ids.indexOf(g.id) >= 0;
    $('gebiet-titel').textContent = g.name;
    var h = '<p class="g-ort">' + esc([g.region, { AT: 'Österreich', CH: 'Schweiz', DE: 'Deutschland' }[g.land]].filter(Boolean).join(', ')) + ' · Tal ' + PW.zahl(g.tal) + ' m · Berg ' + PW.zahl(g.berg) + ' m</p>';
    var lawKasten = '<div class="kasten law"><h3>Lawinengefahr abseits der Pisten</h3><div id="lawinen">' + Lawinen.zeigen(g.id) + '</div></div>';
    var liegtKasten = lawKasten + '<div class="kasten liegt"><h3>Schnee liegt</h3><div id="liegt">' + liegt(g.id) + '</div></div>';
    if (d) {
      var nT = wahl.art === 'heute' ? ANFANG.tage : wahl.tage;
      h += '<div class="g-drei">' + [['gefallen', 'letzte ' + tageWort(nT)], ['heute', 'heute'], ['kommt', 'nächste ' + tageWort(nT)]].map(function (a) {
        var f = Schnee.fenster(a[0], nT, n), b = Schnee.summe(d.t0, d.berg, f.von, f.bis);
        return '<div data-stufe="' + Schnee.stufe(b) + '"><b>' + cm(b) + '<small> cm</small></b><span>' + a[1] + '</span><span>Tal ' + cm(Schnee.summe(d.t0, d.tal, f.von, f.bis)) + ' cm</span></div>';
      }).join('') + '</div>' + liegtKasten;
      var berg = Schnee.tage(d, n), tal = Schnee.tage(d, n, 'tal'), max = Math.max(10, Math.ceil(Math.max.apply(null, berg.map(function (t) { return t.cm || 0; })) / 10) * 10);
      h += '<div class="kasten"><h3>Neuschnee am Berg je Tag</h3><p class="kasten-wert" id="balken-wert">Tippe auf einen Tag.</p>' + balken(berg, Schnee.fenster(wahl.art, wahl.tage, n), max, 130, true) + '</div>';
      h += '<div class="kasten tg"><h3>Vorhersage am Berg</h3><div class="tg-kopf"><span>Tag</span><span></span><span>max/min</span><span>Böen</span><span class="sonne">Sonne</span><span>Berg cm</span><span>Tal cm</span></div>';
      for (var i = 0; i <= 13; i++) {
        var t = berg[14 + i], w = Schnee.tageswerte(d, t.von); if (!w || t.cm == null) continue;
        h += '<details><summary><span>' + (i === 0 ? 'Heute' : PW.wtag(t.von + 43200)) + '<small>' + PW.datum(t.von + 43200) + '</small></span><span role="img" aria-label="' + PW.wetterText(w.code) + '">' + WetterSymbol(PW.symbolName(w.code)) + '</span><span>' + grad(w.max) + '/' + grad(w.min) + '</span><span>' + (w.boe == null ? '–' : Math.round(w.boe)) + '<small>km/h</small></span><span class="sonne">' + (w.sonne == null ? '–' : Math.round(w.sonne) + ' h') + '</span><span class="tg-cm" data-stufe="' + Schnee.stufe(t.cm) + '">' + cm(t.cm) + '</span><span>' + cm(tal[14 + i].cm) + '</span></summary><div class="tg-teile">' +
          TEILE.map(function (x) { var a = t.von + x[1] * 3600, e = x[2] === 24 ? t.bis : t.von + x[2] * 3600, ng = Schnee.mittel(d.t0, d.nullgrad, a, e); return '<div>' + x[0] + '<b>' + cm(Schnee.summe(d.t0, d.berg, a, e)) + ' cm</b>' + grad(Schnee.mittel(d.t0, d.temp, a, e)) + (ng == null ? '' : '<small>0° auf<br>' + PW.zahl(Math.round(ng / 100) * 100) + ' m</small>') + '</div>'; }).join('') + '</div></details>';
      }
      h += '</div><details class="kasten zurueck"><summary>Letzte 14 Tage als Liste</summary><table><thead><tr><th>Tag</th><th>Berg</th><th>Tal</th></tr></thead><tbody>';
      for (i = 13; i >= 0; i--) h += '<tr><td>' + PW.wtag(berg[i].von + 43200) + ' ' + PW.datum(berg[i].von + 43200) + '</td><td>' + cm(berg[i].cm) + ' cm</td><td>' + cm(tal[i].cm) + ' cm</td></tr>';
      h += '</tbody></table></details>';
    } else h += liegtKasten + '<p class="hinweis">' + esc(drin ? fehler || 'Werte werden geladen …' : 'Nimm das Gebiet auf, dann erscheinen hier die Schneewerte.') + '</p>';
    h += '<div class="g-knoepfe"><button type="button" class="knopf-leise" id="gebiet-merken">' + (drin ? 'Aus meinen Gebieten entfernen' : 'Zu meinen Gebieten') + '</button><a class="knopf-leise" target="_blank" rel="noopener noreferrer" href="https://www.google.com/search?q=' + encodeURIComponent('bergfex Schneebericht ' + g.name.replace(/ \/ /g, ' ')) + '">Schneebericht suchen</a></div>' +
      '<p class="hinweis-zeile" id="gebiet-meldung" role="status"></p><p class="quellen">Neuschnee und Wetter aus Wettermodellen, nicht gemessen. „Schnee liegt“ ist ein ungeprüfter Messwert der genannten Station, auf der Piste kann es anders sein. Ab dem achten Tag nur grober Trend. Wetterdaten: Open-Meteo.com (CC BY 4.0)</p>';
    var offen = [].map.call($('gebiet-inhalt').querySelectorAll('details'), function (x) { return x.open; });
    $('gebiet-inhalt').innerHTML = h;
    [].forEach.call($('gebiet-inhalt').querySelectorAll('details'), function (x, k) { if (offen[k]) x.open = true; });
  }
  function grad(v) { return v == null ? '–' : String(Math.round(v) || 0).replace('-', '−') + '°'; }
  function balkenTipp(e) {
    var s = e.target.closest && e.target.closest('.spalte'); if (!s) return;
    var d = gueltig()[offenesGebiet], n = jetzt(); if (!d) return;
    var t = Schnee.tage(d, n)[+s.dataset.i], tal = Schnee.tage(d, n, 'tal')[+s.dataset.i];
    [].forEach.call(s.parentNode.querySelectorAll('.gewaehlt'), function (x) { x.classList.remove('gewaehlt'); }); s.classList.add('gewaehlt');
    $('balken-wert').textContent = (t.n === 0 ? 'Heute' : PW.wtag(t.von + 43200)) + ' ' + PW.datum(t.von + 43200) + ': Berg ' + cm(t.cm) + ' cm, Tal ' + cm(tal.cm) + ' cm';
  }

  // ---------- Meine Gebiete und Suche ----------
  function gebieteMerken() { PW.merk('gebiete', ids); document.dispatchEvent(new Event('powder-gebiete')); }   // meldung.js gibt sie an den Mitteilungs-Dienst weiter
  window.Powder = { gebiete: function () { return ids.slice(); } };
  function umschalten(id) {
    var i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1);
    else if (ids.length >= MAX_GEBIETE) return 'Mehr als ' + MAX_GEBIETE + ' Gebiete gehen nicht. Entferne zuerst eines.';
    else ids.push(id);
    gebieteMerken(); zeigen(); laden();
    return KATALOG[id].name + (i >= 0 ? ' ist entfernt.' : ' ist aufgenommen.');
  }
  function glatt(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/([aou])e/g, '$1').replace(/[^a-z0-9]+/g, ' ').trim(); }
  var SUCHTEXT = GEBIETE_KATALOG.map(function (g) { return glatt([g.name, g.ort, g.region, { AT: 'Österreich', CH: 'Schweiz', DE: 'Deutschland' }[g.land]].join(' ')); });
  function sucheZeigen() {
    var q = glatt($('suche').value), w = q.split(' ').filter(Boolean), treffer, mehr = 0;
    if (!w.length) treffer = meine();
    else {
      treffer = GEBIETE_KATALOG.filter(function (g, i) { return w.every(function (x) { return (' ' + SUCHTEXT[i]).indexOf(' ' + x) >= 0; }); });
      treffer.sort(function (a, b) { return (glatt(b.name).indexOf(q) === 0) - (glatt(a.name).indexOf(q) === 0); });
      mehr = Math.max(0, treffer.length - 40); treffer = treffer.slice(0, 40);
    }
    $('suche-meldung').textContent = !w.length ? 'Deine ' + ids.length + ' Gebiete. Tippe einen Namen ein, um unter ' + GEBIETE_KATALOG.length + ' zu suchen.' : !treffer.length ? 'Kein Skigebiet gefunden.' : mehr ? 'Die ersten 40 Treffer, ' + mehr + ' weitere. Tippe mehr Buchstaben.' : '';
    $('suche-liste').innerHTML = treffer.map(function (g) {
      var an = ids.indexOf(g.id) >= 0;
      return '<div><button type="button" class="such-name" data-id="' + g.id + '">' + esc(g.name) + '<small>' + esc([g.ort, g.region].filter(Boolean).join(', ')) + ' · ' + PW.zahl(g.tal) + '–' + PW.zahl(g.berg) + ' m</small></button><button type="button" class="such-stern" data-stern="' + g.id + '" aria-pressed="' + an + '" aria-label="' + esc(g.name) + ' in meinen Gebieten">' + STERN + '</button></div>';
    }).join('');
  }

  // ---------- Blätter (schließen auch mit Zurück-Geste und Esc) ----------
  var stapel = [], lauf = String(Date.now());   // lauf: Verlaufseinträge aus der Zeit vor einem Neuladen zählen nicht
  function blattAuf(id) {
    if (stapel.some(function (b) { return b.id === id; })) return;
    stapel.push({ id: id, vorher: document.activeElement }); $(id).style.zIndex = 100 + stapel.length; $(id).hidden = false; $(id).inert = false;
    history.pushState({ blatt: stapel.length, lauf: lauf }, ''); ruhe(); $(id).querySelector('.blatt-titel').focus({ preventScroll: true }); $(id).querySelector('.blatt-inhalt').scrollTop = 0;
  }
  function blattWeg() {
    var b = stapel.pop(); if (!b) return; $(b.id).hidden = true; if (b.id === 'blatt-gebiet') offenesGebiet = null; ruhe();
    if (b.vorher && b.vorher.isConnected) b.vorher.focus({ preventScroll: true });
  }
  function ruhe() {
    var auf = stapel.length > 0; document.body.classList.toggle('blatt-offen', auf);
    ['kopf', 'inhalt'].forEach(function (x) { $(x).inert = auf; }); document.querySelector('.tabbar-huelle').inert = auf;
    stapel.forEach(function (b, i) { $(b.id).inert = i < stapel.length - 1; });
  }
  var zuLaeuft = false;
  function zurueck(n) { if (stapel.length && !zuLaeuft) { zuLaeuft = true; history.go(-(n || 1)); } }
  window.addEventListener('popstate', function (e) { zuLaeuft = false; var soll = e.state && e.state.lauf === lauf ? e.state.blatt : 0; while (stapel.length > soll) blattWeg(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') zurueck(); });
  function gebietOeffnen(id) { offenesGebiet = id; lawGesagt = Lawinen.kurz(id).stufe; $('gebiet-ansage').textContent = ''; $('gebiet-inhalt').innerHTML = ''; gebietZeigen(); blattAuf('blatt-gebiet'); messungHolen(); Lawinen.laden(lawinenZeigen); }

  // ---------- Anzeige ----------
  function zeigen() {
    var d = gueltig(), rang = rangJetzt(d);
    standZeigen(); steuerZeigen(); satzZeigen(rang, d);
    if (reiter === 'liste') { listeZeigen(rang, d); lawinenFelder(); Lawinen.laden(lawinenZeigen); }
    if (reiter === 'karte') { karteBauen(); if (karte) { kartenArtZeigen(); if (!eingepasst && ids.length) { karte.invalidateSize({ pan: false }); einpassen(meine()); eingepasst = true; } markenZeigen(); if (lawAn()) Lawinen.laden(lawinenZeigen); else Flaeche.zeigen(wahl, jetzt()); } }
    if (offenesGebiet) { gebietZeigen(); messungHolen(); Lawinen.laden(lawinenZeigen); }
  }
  function reiterZeigen(r) {
    reiter = r; document.body.dataset.reiter = r;
    ['karte', 'liste', 'mehr'].forEach(function (x) { $('reiter-' + x).hidden = x !== r; var t = $('tab-' + x); t.setAttribute('aria-selected', x === r); t.tabIndex = x === r ? 0 : -1; });
    if (r === 'mehr') document.dispatchEvent(new Event('powder-mehr'));
    $('mehr-meldung').textContent = ''; window.scrollTo(0, 0); if (r === 'karte' && karte) karte.invalidateSize({ pan: false }); zeigen();
  }
  function aufAnfang() { wahl.art = ANFANG.art; wahl.tage = ANFANG.tage; wahl.tag = 0; kartenArt = 'schnee'; eingepasst = false; }

  // ---------- Bedienung ----------
  document.querySelectorAll('[data-ikon]').forEach(function (el) { el.insertAdjacentHTML('afterbegin', Ikon(el.dataset.ikon)); });
  function skala(name, werte, art) { return '<div role="img" aria-label="' + name + ' ab ' + werte.join(', ') + '"><b aria-hidden="true">' + name + '</b>' + werte.map(function (v, i) { return '<span aria-hidden="true" data-' + art + '="' + (i + 1) + '">' + v + '</span>'; }).join('') + '</div>'; }
  $('legende').innerHTML = skala('cm', Schnee.STUFEN, 'stufe') + skala('Regen (l)', Flaeche.REGEN, 'regen');
  $('version').textContent = 'Powder ' + PW_VERSION.app + ' (Build ' + PW_VERSION.build + ')';
  $('art').addEventListener('click', function (e) { var b = e.target.closest('[data-art]'); if (b) { wahl.art = b.dataset.art; zeigen(); } });
  function pfeile(leiste, wahlFn) {
    leiste.addEventListener('keydown', function (e) {
      var r = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!r) return; var k = [].slice.call(leiste.querySelectorAll('button')), i = k.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault(); var z = k[(i + r + k.length) % k.length]; wahlFn(z); z.focus();
    });
  }
  function tagWaehlen(b) { wahl.tag = +b.dataset.tag; zeigen(); }
  $('tag').addEventListener('click', function (e) { var b = e.target.closest('[data-tag]'); if (b) { var t = b.dataset.tag, f = document.activeElement === b; tagWaehlen(b); if (f) $('tag').querySelector('[data-tag="' + t + '"]').focus(); } });
  $('tag').addEventListener('keydown', function (e) {
    var r = { ArrowRight: 1, ArrowLeft: -1 }[e.key], b = e.target.closest('[data-tag]'); if (!r || !b) return; e.preventDefault();
    var k = [].slice.call(this.children), t = k[(k.indexOf(b) + r + k.length) % k.length].dataset.tag; wahl.tag = +t; zeigen(); this.querySelector('[data-tag="' + t + '"]').focus();
  });
  $('karten-art').addEventListener('click', function (e) { var b = e.target.closest('[data-karte]'); if (b) { kartenArt = b.dataset.karte; zeigen(); } });
  pfeile($('karten-art'), function (b) { kartenArt = b.dataset.karte; zeigen(); });
  pfeile($('art'), function (b) { wahl.art = b.dataset.art; zeigen(); });
  pfeile($('tabbar'), function (b) { reiterZeigen(b.dataset.reiter); });
  $('tage').addEventListener('input', function () { wahl.tage = +this.value; zeigen(); });
  $('tabbar').addEventListener('click', function (e) { var b = e.target.closest('[data-reiter]'); if (b) reiterZeigen(b.dataset.reiter); });
  $('rang').addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) gebietOeffnen(b.dataset.id); });
  $('knopf-neu').addEventListener('click', function () { var n = jetzt(), alt = ids.some(function (id) { return !daten[id] || n - daten[id].stand > 300; }); if (alt) laden(true); else standZeigen(); });
  $('karte-alle').addEventListener('click', function () { einpassen(meine()); markenZeigen(); });
  function sucheOeffnen() { $('suche').value = ''; sucheZeigen(); blattAuf('blatt-suche'); }
  $('knopf-suche').addEventListener('click', sucheOeffnen); $('mehr-suche').addEventListener('click', sucheOeffnen);
  $('suche').addEventListener('input', sucheZeigen);
  $('suche').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
  $('suche-liste').addEventListener('click', function (e) {
    var s = e.target.closest('[data-stern]'), b = e.target.closest('[data-id]');
    if (s) { $('suche-meldung').textContent = umschalten(s.dataset.stern); s.setAttribute('aria-pressed', ids.indexOf(s.dataset.stern) >= 0); }   // Zeile bleibt stehen: ein zweiter Tipp nimmt nur den ersten zurück
    else if (b) gebietOeffnen(b.dataset.id);
  });
  $('gebiet-inhalt').addEventListener('click', function (e) {
    if (e.target.closest('#gebiet-merken')) { var id = offenesGebiet, m = umschalten(id); $('gebiet-meldung').textContent = m; $('gebiet-merken').focus({ preventScroll: true }); if (!$('blatt-suche').hidden) sucheSterne(); }
    else balkenTipp(e);
  });
  function sucheSterne() { [].forEach.call(document.querySelectorAll('[data-stern]'), function (s) { s.setAttribute('aria-pressed', ids.indexOf(s.dataset.stern) >= 0); }); }
  $('gebiet-inhalt').addEventListener('pointermove', balkenTipp);
  document.querySelectorAll('[data-zu]').forEach(function (b) { b.addEventListener('click', function () { zurueck(); }); });
  $('mehr-start').addEventListener('click', function () {
    var neu = GEBIETE_START.filter(function (g) { return ids.indexOf(g.id) < 0; }).slice(0, MAX_GEBIETE - ids.length);
    neu.forEach(function (g) { ids.push(g.id); }); gebieteMerken(); eingepasst = false; zeigen(); laden();
    $('mehr-meldung').textContent = neu.length ? neu.length + ' Gebiete wieder aufgenommen.' : 'Alle 20 Startgebiete sind schon dabei.';
  });
  $('mehr-zurueck').addEventListener('click', function () { aufAnfang(); zeigen(); $('mehr-meldung').textContent = 'Zeitraum und Karte stehen wieder auf Anfang.'; });

  // ---------- Selbst aktualisieren ----------
  // Eine neue Fassung liegt nach dem Öffnen bereit, die Seite selbst ist dann noch die alte. Neu geladen wird nur kurz nach dem
  // Öffnen (oder nach über 5 Minuten Pause) und nur, solange niemand etwas angetippt hat; höchstens einmal in 10 Minuten.
  var sw = navigator.serviceWorker, hatteFassung = !!(sw && sw.controller), neueFassung = false, beruehrt = false, offenSeit = Date.now(), MERK = 'powder-neu-geladen';
  function gemerkt() { try { return JSON.parse(sessionStorage.getItem(MERK)) || {}; } catch (e) { return {}; } }
  function neuLaden() {
    var her = Date.now() - gemerkt().zeit; if (her >= 0 && her < 600e3) return false;
    try { sessionStorage.setItem(MERK, JSON.stringify({ zeit: Date.now(), wahl: wahl })); } catch (e) { return false; }   // ohne Merkzettel keine Bremse, also lieber nicht
    location.reload(); return true;
  }
  function wahlHolen() {   // Zeitraum und Karte über das Neuladen retten, genau einmal
    var m = gemerkt(), w = m.wahl; if (!w) return;
    try { sessionStorage.setItem(MERK, JSON.stringify({ zeit: m.zeit })); } catch (e) { }
    if (Date.now() - m.zeit < 60e3) { wahl.art = w.art; wahl.tage = w.tage; wahl.tag = w.tag; }
  }
  ['pointerdown', 'touchstart', 'click', 'keydown', 'wheel'].forEach(function (x) { window.addEventListener(x, function () { beruehrt = true; }, { capture: true, passive: true }); });
  if (sw) sw.addEventListener('controllerchange', function () {
    if (!hatteFassung) { hatteFassung = true; return; }   // allererster Besuch: nichts Altes da
    neueFassung = true;
    if (!document.hidden && !beruehrt && !stapel.length && Date.now() - offenSeit < 20e3) neuLaden();
  });
  function nachFassungSehen() { if (sw) sw.register('sw.js', { updateViaCache: 'none' }).then(function (reg) { if (reg && reg.update) return reg.update(); }).catch(function () { }); }

  // Nach über 5 Minuten Pause zur Karte zurück, nach über 3 Stunden auch die Auswahl auf Anfang
  var wegSeit = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { wegSeit = Date.now(); return; }
    var weg = wegSeit ? Date.now() - wegSeit : 0; wegSeit = 0;
    if (weg > 3 * 3600e3) aufAnfang();
    if (weg > 300e3) { beruehrt = false; offenSeit = Date.now(); if (neueFassung && neuLaden()) return; }
    if (weg > 300e3) { if (stapel.length) zurueck(stapel.length); reiterZeigen('karte'); } else zeigen();
    laden(); nachFassungSehen();
  });
  window.addEventListener('online', function () { laden(); });
  setInterval(function () { if (!document.hidden) { zeigen(); laden(); } }, 600e3);
  setInterval(function () { if (!document.hidden) lawinenZeigen(); }, 60e3);   // abgelaufene Stufen verschwinden gleich, nicht erst nach 10 Minuten

  if (history.state && history.state.blatt) history.replaceState(null, '');
  wahlHolen(); reiterZeigen('karte'); laden(); nachFassungSehen();
})();
