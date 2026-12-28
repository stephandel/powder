# Powder – Neuschnee im Überblick

Web-App fürs Snowboarden: Wo ist in den letzten 1 bis 14 Tagen wie viel Neuschnee gefallen, was fällt heute, was kommt? Für viele Skigebiete in Österreich, der Schweiz und Deutschland auf einen Blick, als Karte und als Rangliste.

## Aufbau
- `schnee.js` rechnet (Summen, Zeitfenster, Schneedichte, Rangliste), ohne Bildschirm und mit Node prüfbar.
- `app.js` holt die Werte, zeichnet Karte, Übersicht, Gebiet und Suche.
- `gebiete.js`: 20 Startgebiete und ein Katalog aller benannten Gebiete mit Liften.
- `sw.js` hält die App offline bereit. Vor jeder Veröffentlichung `node tools/bauen.js` ausführen (erhöht die Build-Nummer).
- Gestaltung (`base.css`, `tokens.css`, `app.css`, `symbole.js`, `ikonen.js`) stammt aus der App Wetterlage.

## Schneemengen
Alle Werte kommen aus Wettermodellen, auch „Gefallen“. Open-Meteo rechnet fest 0,7 cm Schnee je Liter Wasser. Kalter Schnee liegt lockerer, darum rechnet Powder mit der Schneedichte nach Hedstrom und Pomeroy (1998). Vergleich am 28.12.2026 mit 44 Schweizer SLF-Stationen über 7 Tage: Summe 104 % der Stationswerte (feste 0,7: 60 %), mittlere Abweichung je Station 9,3 cm (vorher 13,8 cm). Das Zeitfenster der SLF-Tageswerte ist nicht dokumentiert; die Zahlen gelten für „8 Uhr bis 8 Uhr“, mit „0 bis 24 Uhr“ sind es 91 % (feste 0,7: 53 %). An Tagen mit 10 cm und mehr ist die mittlere Abweichung mit 9,9 cm genauso groß wie vorher. Das ist eine einzige Woche und nur die Schweiz; einzelne Tage können deutlich danebenliegen.

## Testen
`npm test` (Rechentests und Abläufe in WebKit mit aufgezeichneten Werten, ohne Netz).

## Quellen
- Wetterdaten: Open-Meteo.com (CC BY 4.0)
- Karte und Skigebiete: © OpenStreetMap-Mitwirkende (ODbL), Gebiete über OpenSkiMap.org, Stand 28.12.2026
- Kartentechnik: Leaflet (BSD-2-Clause)
