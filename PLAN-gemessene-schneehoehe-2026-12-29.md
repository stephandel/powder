# Plan: Gemessene Schneehöhe („Liegt“) aus Stationen

Stand 29.12.2026: Bau von Stephan freigegeben, auf Zweig `gemessene-schneehoehe` gebaut (Build 8). Offen: Fable-Prüfung ab 30.12., dann Stephans Ja zum Veröffentlichen. Endgültige Regeln und Zahlen stehen im README; die Zahlen unten sind die erste Schätzung.

## Ziel
Je Skigebiet zeigen, wie viel Schnee an der nächsten passenden Messstation liegt: „143 cm, Ulmerhütte, 2205 m, 06:20 Uhr“. Gemessen, nicht gerechnet.

## Nicht-Ziele
Keine Farbfläche (Punkte dazwischen zu schätzen war zu ungenau, siehe FEATURES.md 1). Keine Umrechnung auf andere Höhen. Kein Rang nach Schneehöhe.

## Quellen (gemessen am 29.12.2026)
| Quelle | Lizenz | Bemerkung |
|---|---|---|
| Land Tirol, `lawine.tirol.gv.at/data/produkte/ogd.geojson` | CC BY 4.0 (data.gv.at) | wichtigste Quelle, viele Stationen über 1500 m |
| SLF, `measurement-api.slf.ch` (`imis`, `study-plot`) | CC BY 4.0 | Link auf www.slf.ch Pflicht; nicht je Seitenaufruf abfragen |
| GeoSphere TAWES (`SCHNEE`) | CC BY 4.0 | meist Talstationen; höchstens 240 Abrufe je Stunde |
| DWD Tageswerte (`SHK_TAG`) | Bedingungen noch nachlesen | Feldberg und Beerfelden haben Werte, 2 Tage alt; Hornisgrinde und Zugspitze melden keine |

Abdeckung der 20 Startgebiete (Station höchstens 12 km entfernt, mindestens mittlere Höhe des Gebiets minus 200 m): nur SLF und GeoSphere 4, mit Tirol und DWD 14. Ohne passende Station: Seibelseckle, Unterstmatt, Kitzsteinhorn, Schmitten, Warth, Montafon.

## Schritte
1. `tools/stationen.js`: Quellen holen, prüfen (veraltet, negativ, Sprünge), je Gebiet zuordnen, `karten/stationen.json` schreiben. Fällt eine Quelle aus, laufen die Karten weiter.
2. In `karten.yml` einhängen (gleicher Zeitplan, 4× täglich).
3. Gebietsblatt: eine Zeile „Liegt“ mit Station, Höhe, Uhrzeit. Ohne passende Station: „Keine Messstation in der Nähe“. Werte älter als 24 Stunden (DWD: 3 Tage) nicht zeigen.
4. Quellenangaben unter „Mehr“.

## Prüfplan
Rechentests mit aufgezeichneten Daten (auch kaputte und fehlende), Ablauf-Tests in WebKit, Überlauf-Test, danach Fable zum Widerlegen.

## Risiken
Rohdaten ungeprüft, Wind verfälscht einzelne Stationen. Abstand 12 km ist eine Annahme und kann in ein anderes Tal führen (Walmendingerhorn → Warth, 6 cm; Zugspitze → Hohe Munde): Zuordnung der 20 Startgebiete von Hand gegenlesen.
