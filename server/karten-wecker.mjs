// karten-wecker.mjs – stößt bei GitHub das Rechnen der Schneekarten an, wenn die veröffentlichten älter als gut zwei Stunden sind.
// Anlass: GitHub lässt geplante Starts aus (01.01.2027: 3 statt 12). Der Zeitplan dort bleibt als Rückfall; war er pünktlich, tut der Wecker nichts.
// Ohne Schlüssel (GITHUB_KARTEN) ist er aus. Der Schlüssel geht nur an GitHub und steht in keiner Meldung.
const MIN = 60e3, ABLAUF = '/repos/stephandel/powder/actions/workflows/karten.yml/dispatches';
export const ALT = 130 * MIN, PAUSE = 120 * MIN, NOCHMAL = 15 * MIN, SPERRE = 60 * MIN;   // ALT: 10 Minuten Vorsprung für GitHubs eigenen Zeitplan
// Brachte der letzte Anstoß keine neuen Karten, hilft Drängeln nicht, und GitHub kann zu jedem gescheiterten Lauf eine E-Mail schicken: erst 6 Stunden warten, dann je 24
const VERGEBLICH = [360 * MIN, 1440 * MIN];

// Wann wurden die Karten zuletzt gerechnet? „lauf“ ist die genaue Zeit, „stand“ nur die volle Stunde davor. Wirft, wenn das nicht sicher lesbar ist:
// Ist die Seite weg, bräche der Lauf ohnehin ab.
async function letzterLauf(seite, ms, holen) {
  const r = await holen(seite + 'karten/index.json?t=' + ms, { signal: AbortSignal.timeout(20e3), headers: { 'user-agent': 'powder-karten' } });
  if (!r.ok) { await r.body?.cancel(); throw new Error('Antwort ' + r.status); }
  const j = await r.json(), t = typeof j?.lauf === 'string' ? parseInt(j.lauf, 36) * 1000 : NaN; if (!(t > 1.7e12 && t <= ms + 10 * MIN)) throw new Error('Zeit des letzten Laufs unklar'); return t;
}
// zustand → neuer Zustand { naechst, ergebnis, am, angestossen?, leer? }; leer = so viele Anstöße vor dem letzten brachten nichts; merken(z) sichert ihn vor dem Anstoß, damit ein Absturz nicht doppelt anstößt
export async function wecken(zustand, ms, { schluessel, seite, github = 'https://api.github.com', holen = fetch, merken }) {
  schluessel = (schluessel || '').trim(); if (!schluessel) return zustand;
  if (zustand && ms < zustand.naechst && zustand.naechst - ms <= ALT) return zustand;   // weiter weg kann nur eine verstellte Uhr sein
  const neu = (naechst, ergebnis, mehr) => ({ ...(zustand?.angestossen ? { angestossen: zustand.angestossen, leer: zustand.leer } : {}), naechst, ergebnis, am: ms, ...mehr });
  let lauf; try { lauf = await letzterLauf(seite, ms, holen); } catch (e) { console.error('Kartenwecker: Karten nicht lesbar:', e.message); return neu(ms + NOCHMAL, 'Karten nicht lesbar: ' + e.message); }
  if (ms - lauf < ALT) return neu(Math.min(lauf, ms) + ALT, 'Karten frisch');
  const umsonst = zustand?.angestossen > lauf && zustand.angestossen <= ms, leer = umsonst ? (zustand.leer || 0) + 1 : 0;
  if (umsonst) { const ab = zustand.angestossen + VERGEBLICH[Math.min(leer, VERGEBLICH.length) - 1]; if (ms < ab) return neu(Math.min(ab, ms + SPERRE), 'letzter Anstoß brachte keine neuen Karten'); }   // stündlich nachsehen, ob wieder welche da sind
  await merken(neu(ms + PAUSE, 'wird angestoßen', { angestossen: ms, leer }));
  let r; try {
    r = await holen(github + ABLAUF, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20e3), body: JSON.stringify({ ref: 'main' }),
      headers: { Authorization: 'Bearer ' + schluessel, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2026-03-10', 'User-Agent': 'powder-karten' } });
    await r.body?.cancel();
  } catch (e) { console.error('Kartenwecker: GitHub nicht erreichbar'); return neu(ms + NOCHMAL, 'GitHub nicht erreichbar'); }
  if (r.ok) return neu(ms + PAUSE, 'angestoßen', { angestossen: ms, leer });
  console.error('Kartenwecker: GitHub antwortet ' + r.status);
  return r.status >= 500 || r.status === 429 ? neu(ms + NOCHMAL, 'GitHub gestört: ' + r.status) : neu(ms + SPERRE, 'abgelehnt: ' + r.status);   // 401, 403, 404: Schlüssel abgelaufen oder falsch; 422: Ablauf abgeschaltet
}
