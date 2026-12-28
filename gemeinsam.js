/* gemeinsam.js – kleine Hilfen (Auszug aus Wetterlage): Speicher, Text, Datum, Wettersymbol. Alles unter window.PW. */
(function (w) {
  'use strict';
  var PW = {};
  PW.merk = function (k, v) {
    try {
      if (arguments.length < 2) { var t = localStorage.getItem('powder-' + k); return t === null ? null : JSON.parse(t); }
      if (v == null) localStorage.removeItem('powder-' + k); else localStorage.setItem('powder-' + k, JSON.stringify(v));
      return true;
    } catch (e) { return null; }
  };
  PW.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function f(o) { o.timeZone = 'Europe/Berlin'; var x = new Intl.DateTimeFormat('de-DE', o); return function (sek) { return x.format(new Date(sek * 1000)); }; }
  PW.uhr = f({ hour: '2-digit', minute: '2-digit' });
  PW.wtag = f({ weekday: 'short' });
  PW.wtagLang = f({ weekday: 'long' });
  PW.datum = f({ day: '2-digit', month: '2-digit' });
  PW.zahl = function (v) { return Math.round(v).toLocaleString('de-DE'); };
  PW.symbolName = function (c) {
    if (c === 0) return 'sonne';
    if (c === 1 || c === 2) return 'sonnewolke';
    if (c === 3) return 'bedeckt';
    if (c === 45 || c === 48) return 'nebel';
    if (c >= 51 && c <= 55) return 'niesel';
    if (c === 56 || c === 57 || c === 66 || c === 67) return 'schneeregen';
    if (c >= 61 && c <= 65) return 'regen';
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'schnee';
    if (c >= 80 && c <= 82) return 'schauer';
    if (c === 96 || c === 99) return 'hagel';
    if (c >= 95) return 'gewitter';
    return 'wolke';
  };
  var TEXT = { sonne: 'sonnig', sonnewolke: 'teils sonnig', bedeckt: 'bedeckt', nebel: 'Nebel', niesel: 'Niesel', schneeregen: 'gefrierender Regen', regen: 'Regen', schnee: 'Schneefall', schauer: 'Schauer', hagel: 'Hagel', gewitter: 'Gewitter', wolke: 'wolkig' };
  PW.wetterText = function (c) { return TEXT[PW.symbolName(c)]; };
  w.PW = PW;
})(window);
