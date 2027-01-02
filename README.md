# Powder – Neuschnee im Überblick

Web-App fürs Snowboarden: Wo ist in den letzten 1 bis 14 Tagen wie viel Neuschnee gefallen, was fällt heute, was kommt? Für viele Skigebiete in Österreich, der Schweiz und Deutschland auf einen Blick, als Karte und als Rangliste.

## Aufbau
- `schnee.js` rechnet (Summen, Zeitfenster, Schneedichte, Rangliste), ohne Bildschirm und mit Node prüfbar.
- `app.js` holt die Werte, zeichnet Karte, Übersicht, Gebiet und Suche.
- `gebiete.js`: 20 Startgebiete und ein Katalog aller benannten Gebiete mit Liften.
- `flaeche.js` färbt die Schneefläche der Karte. Die Bilder dazu rechnet `tools/karten.js` aus Modelldaten des DWD (`tools/grib.js` entpackt sie).
- `sw.js` hält die App offline bereit. Vor jeder Veröffentlichung `node tools/bauen.js` ausführen (erhöht die Build-Nummer).
- Neue Fassungen lädt die App selbst (`app.js`, „Selbst aktualisieren“, ab Build 11): kurz nach dem Öffnen oder nach über 5 Minuten Pause, nie nach einem Tipp und höchstens einmal in 10 Minuten.
- Gestaltung (`base.css`, `tokens.css`, `app.css`, `symbole.js`, `ikonen.js`) stammt aus der App Wetterlage.

## Schneemengen
Alle Werte kommen aus Wettermodellen, auch „Gefallen“. Open-Meteo rechnet fest 0,7 cm Schnee je Liter Wasser. Kalter Schnee liegt lockerer, darum rechnet Powder mit der Schneedichte nach Hedstrom und Pomeroy (1998). Vergleich am 28.12.2026 mit 44 Schweizer SLF-Stationen über 7 Tage: Summe 104 % der Stationswerte (feste 0,7: 60 %), mittlere Abweichung je Station 9,3 cm (vorher 13,8 cm). Das Zeitfenster der SLF-Tageswerte ist nicht dokumentiert; die Zahlen gelten für „8 Uhr bis 8 Uhr“, mit „0 bis 24 Uhr“ sind es 91 % (feste 0,7: 53 %). An Tagen mit 10 cm und mehr ist die mittlere Abweichung mit 9,9 cm genauso groß wie vorher. Das ist eine einzige Woche und nur die Schweiz; einzelne Tage können deutlich danebenliegen.

Zweiter Vergleich am 31.12.2026, breiter und mit echten Handmessungen (`python3 tools/eichung-winter.py`): 42 Schweizer Messorte ab 1200 m, Winter 2024/25 und 2025/26 (Dezember bis März) und Dezember 2026, 11.138 Tage, jeweils 7 bis 7 Uhr.
| Lage | Summe gegen Messung | feste 0,7 |
|---|---|---|
| alle | 76 % | 47 % |
| 1200 bis 1500 m | 69 % | 45 % |
| 1500 bis 1800 m | 73 % | 46 % |
| 1800 bis 2200 m | 84 % | 49 % |
| über 2200 m (nur 531 Tage) | 113 % | 59 % |
| ab 2000 m (5 Orte, 1324 Tage) | 102 % | 57 % |

Die 104 % oben stammen von automatischen Stationen, deren Neuschnee das SLF selbst rechnet (SNOWPACK), nicht misst. In tieferen Lagen zeigt Powder also zu wenig, besonders nahe 0 °C. Ein Zuschlag je nach Temperatur (einmaliger Versuch, nicht im Skript), an einem Winter angepasst und am anderen geprüft, senkte den mittleren Fehler je Tag nur von 1,27 auf 1,26 cm und von 1,19 auf 1,17 cm und hob die Summe über 2000 m auf bis zu 113 %. Darum bleibt die Formel.

## Farbige Karte und Veröffentlichung
`.github/workflows/karten.yml` läuft alle zwei Stunden (bis 31.12.2026 viermal am Tag; GitHub ließ dabei etwa jeden vierten Start aus und kam 1,5 bis 5,5 Stunden zu spät) und bei jedem Push auf `main`: App zusammenstellen, Karten rechnen, beides auf GitHub Pages veröffentlichen. Die Karten liegen nur in der veröffentlichten App unter `karten/`, nicht im Git.
- Modelle: ICON-D2 (2 km) für Gefallenes und die ersten 48 Stunden, dann ICON-EU (7 km) bis 5 Tage, dann ICON (13 km). Schneedichte wie bei den Zahlen.
- Umrechnung auf die echte Geländehöhe (`tools/hoehe.gz`, rund 1 km): Temperatur um 0,65 °C je 100 m verschoben, daraus Schneeanteil und Dichte neu. Vergleich mit 60 SLF-Stationen, 22. bis 28.12.2026, ICON-EU: Summe 104 % statt 92 % der Messwerte; Stationen unter 2000 m Korrelation 0,72 statt 0,38; Stationen über 300 m höher als das Modell 84 % statt 61 %. Der mittlere Fehler je Tag blieb fast gleich (2,4 cm). Eine Woche, nur Schweiz.
- Der DWD hält nur etwa einen Tag vor. „Gefallen“ wird darum seit dem 28.12.2026 in 3-Stunden-Stücken gesammelt; jeder Lauf übernimmt sie aus der laufenden App. Ist sie nicht erreichbar, bricht der Lauf ab, statt das Gesammelte zu verlieren.
- Fällt der DWD aus, bleiben die alten Karten; neu Gesammeltes wird trotzdem gesichert. Nach 14 Stunden zeigt die App sie nicht mehr an und sagt das.
- `tools/pruefbuild.js` bricht den Lauf ab, wenn sich eine Datei der App geändert hat, die Build-Nummer aber nicht: sonst behielten alle Geräte die alte Fassung. Bis `node tools/bauen.js` nachgeholt ist, stehen auch die Karten still, nach etwa einem Tag fehlen Stücke für „Gefallen“; also nach jedem Push den Lauf ansehen.
- GitHub schaltet Zeitpläne nach 60 Tagen ohne Änderung im Projekt ab; dann unter „Actions“ wieder einschalten.

## Kartenwecker (gebaut 02.01.2027, noch aus)
GitHub hält den Zwei-Stunden-Takt nicht ein: am 01.01.2027 kamen 3 statt 12 Läufe, mit Lücken bis 10 Stunden. `server/karten-wecker.mjs` im Mitteilungs-Dienst stößt den Ablauf darum selbst an, sobald die veröffentlichten Karten 130 Minuten alt sind. Der Zeitplan bei GitHub bleibt als Rückfall; ist er bis auf 10 Minuten pünktlich, tut der Wecker nichts.
- Aus, solange der Schlüssel fehlt. Einschalten: bei GitHub einen „Fine-grained token“ nur für das Projekt `powder` anlegen, einziges Recht „Actions: Read and write“, Laufzeit selbst wählen (voreingestellt sind nur 30 Tage, danach steht der Wecker still und GitHub rechnet wieder nur nach seinem Zeitplan), in `_privat/github-karten.txt` ablegen und den Dienst veröffentlichen. Ablaufdatum als Erinnerung eintragen: Ein abgelaufener Schlüssel fällt sonst nicht auf. Ausschalten: den Schlüssel bei GitHub löschen; der Dienst fragt dann noch stündlich vergeblich an, bis er ohne Schlüssel läuft.
- Nach jedem Anstoß zwei Stunden Pause. Brachte er keine neuen Karten, folgt der nächste erst nach 6 Stunden, danach nur noch alle 24, denn GitHub kann zu jedem gescheiterten Lauf eine E-Mail schicken. Sind wieder Karten da, merkt er das binnen einer Stunde. Ist GitHub gestört oder die Seite nicht lesbar: neuer Versuch nach 15 Minuten. Lehnt GitHub ab (Schlüssel abgelaufen, Ablauf abgeschaltet): stündlich.
- Nachsehen ohne etwas auszulösen: `/api/verwaltung/karten` (mit Verwaltungsschlüssel) nennt letzten Anstoß und Ergebnis.
- Tests: `node --test tests/wecker.test.mjs` gegen ein nachgestelltes GitHub, dazu `tests/dienst.test.mjs`. Gegen das echte GitHub noch nicht erprobt.

## Gemessene Schneehöhe („Schnee liegt“)
`tools/stationen.js` läuft im selben Ablauf nach den Karten und schreibt `karten/stationen.json`. Quellen (alle CC BY 4.0): Land Tirol, Land Salzburg (seit 31.12.2026, nur Stationen mit Betreiber „LWD Salzburg“, die anderen sind laut Impressum nicht frei; Umlaute in den Namen setzt eine Wortliste ein), SLF, GeoSphere Austria, DWD.
- Je Gebiet gilt die nächste Station: höchstens 12 km entfernt, mindestens mittlere Höhe des Gebiets minus 50 m, höchstens 200 m über dem Berg. Nichts wird umgerechnet. Am 29.12.2026 traf das für 15 der 20 Startgebiete zu, für 389 von 871 insgesamt.
- Abgeblasene oder defekte Stationen fallen weg: weniger als ein Viertel oder mehr als das Dreifache des mittleren Werts von mindestens vier Nachbarn (25 km, 350 m Höhe), wenn dort 30 cm oder mehr liegen. Am 29.12.2026 lagen 7 von 355 vergleichbaren Stationen unter einem Viertel (dabei genügten drei Nachbarn).
- Stehen zwei Stationen am selben Ort (1 km, 100 m Höhe) und meldet eine mehr als doppelt so viel wie die andere, gilt keine. Am 31.12.2026 traf das 2 von 6 solchen Paaren.
- Werte gelten 24 Stunden, DWD-Tageswerte 84 Stunden (sie erscheinen erst zwei Tage später). Fällt eine Quelle aus, gelten ihre letzten Werte so lange weiter; die Karten hängen nicht davon ab.

## Lawinengefahr
Im Gebiet steht die amtliche Stufe, nichts davon ist gerechnet. Grundsatz: lieber keine Stufe als eine falsche oder alte.
- `server/lawinen.mjs`: Der Dienst holt die Berichte alle 30 Minuten (nach Fehler oder bis 3 Stunden nach Ablauf alle 5) und gibt sie unter `/api/lawinen` verkleinert weiter. Nur Tirol, Salzburg und Schweiz (alle CC BY 4.0). Bayern verlangt eine Einwilligung, für Vorarlberg war keine Lizenz zu finden: dort nur der Link.
- `lawinen.js`: Auswahl und Anzeige. Keine Stufe, wenn der Bericht abgelaufen ist, der Dienst die Quelle seit 3 Stunden nicht erreicht hat, die App seit 1 Stunde nichts Neues bekam oder etwas im Bericht unbekannt ist. Nichts wird im Gerät gespeichert.
- Übersicht: je Gebiet die höchste Stufe am Ort (`Lawinen.kurz`), eine höhere im Umkreis getrennt als „nahe“, „+“ bei einer Nachbarregion ohne bekannte Stufe, „–“ ohne Angabe. Der Satz oben nennt sie ab Stufe 3 mit „jetzt“, nie neben einem einzelnen späteren Tag; ab Stufe 4 auch für andere Orte. Abgelaufenes verschwindet binnen einer Minute.
- Karte: Umschalter „Schnee | Lawinen“ (`lawinenkarte.js`). Gefärbt sind die amtlichen Warnregionen mit ihrer höchsten Stufe über alle Höhen und Tageszeiten, grau heißt „keine Angabe“. Immer „jetzt“, bewusst kein „Morgen“: Um 17 Uhr wird der Bericht für morgen zum gültigen. Nach 3 Stunden Pause steht die Karte wieder auf Schnee. Die Grenzen (`warnflaechen.json`, 22 KB gepackt, auf gut 100 m vereinfacht) lädt sie erst beim Umschalten. Für Tastatur und Vorlesefunktion gibt es statt 229 einzelner Flächen eine Auswahlliste (`law-wahl`), sichtbar nur mit Fokus.
- `warnregionen.js` und `warnflaechen.json` erzeugt `node tools/warnregionen.js` aus den EAWS-Grenzen (CC0). Vor jedem Winter neu erzeugen, die Grenzen ändern sich. Oben steht immer der ganze Bericht der Region am Ort. Gilt im Umkreis von 3 km irgendwo eine höhere Stufe, steht sie mit Namen darunter; sie ersetzt die eigene nie, sonst ginge auf anderer Höhe oder zu anderer Tageszeit eine Stufe verloren. Nachbarn, deren Stufe fehlt oder nicht gezeigt werden darf, werden genannt.
- Die europäische Skala wird überarbeitet (geplant ab Winter 2027/28): dann Namen und Farben prüfen.

## Testen
`npm test` (Rechentests und Abläufe in WebKit mit aufgezeichneten Werten, ohne Netz). Schneller in Teilen nebeneinander: `TEIL=1/3 PORT=8901 node tests/app.test.js`, dazu 2/3 und 3/3 mit eigenem `PORT`.

## Quellen
- Wetterdaten: Open-Meteo.com (CC BY 4.0)
- Farbfläche: Deutscher Wetterdienst (CC BY 4.0), bearbeitet
- Gelände: Terrain Tiles von Mapzen, u. a. mit SRTM, EU-DEM (Copernicus), data.gv.at; Grenzen und Orte: Natural Earth
- Karte und Skigebiete: © OpenStreetMap-Mitwirkende (ODbL), Gebiete über OpenSkiMap.org, Stand 28.12.2026
- Kartentechnik: Leaflet (BSD-2-Clause)

## Mitteilung bei Neuschnee
- `server/` ist ein eigener kleiner Dienst bei Cloudflare (`powder-mitteilungen`), Baustein M217 der Bibliothek. Ein Wecker prüft alle 5 Minuten, wer dran ist: je Gerät einmal am Tag zur gewählten Uhrzeit (6 bis 21 Uhr), Menge 5 bis 50 cm, nächste 24 Stunden am Berg, gerechnet mit demselben `schnee.js` wie die App. Bei Ausfällen wird drei Stunden lang nachgeholt.
- In der App: `meldung.js` (Bedienung), `mitteilungen.js` und `sw-mitteilungen.js` (Kopien aus der Bibliothek). Der Dienst wird erst gefragt, wenn jemand „Mehr“, die Übersicht oder ein Gebiet öffnet (Lawinengefahr) oder Mitteilungen an hat.
- Gespeichert werden Mitteilungs-Adresse mit Schlüsseln, zufällige Gerätekennung, Gebiete, Menge und Uhrzeit. Höchstens 1000 Geräte, Bremse je Anschluss, Aufrufe nur von der Seite der App.
- Schlüssel nur in `_privat/` (nicht im Projekt). Veröffentlichen mit Okay: `FREIGABE=ja server/veroeffentlichen.sh`.
- Tests: `node --test tests/regeln.test.mjs`, `node tests/dienst.test.mjs` (startet den Dienst lokal).
