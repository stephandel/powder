# Plan: Lawinengefahr in Powder

Stand 30.12.2026: Schritte 1 bis 3 (Kasten im Gebiet) live seit 29.12. Korrektur nach der Fable-Prüfung = Build 12, live seit 30.12. Schritt 4 (Übersicht) gebaut auf Zweig `lawinen-uebersicht`, Funde der Opus-Prüfung vom 30.12. behoben, live als Build 13 seit 30.12. mit Stephans Ja. Schritt 5 (Karte) gebaut auf Zweig `karten-frist`, ohne „Heute | Morgen“ (Grund im README), nicht freigegeben, vor dem Hochladen `node tools/bauen.js`. Endgültige Regeln stehen im README.
Bilder: `entwuerfe/lawinen-2026-12-29/entwurf-lawinen.png` und `entwurf-lawinen-sonderfaelle.png` (nur auf diesem Mac, nicht im Git).

## Ziel
Beim Blick auf den Neuschnee sofort sehen, wie hoch die amtliche Lawinengefahr dort ist: viel Neuschnee und hohe Gefahr kommen oft zusammen.

## Nicht-Ziele
- Keine eigene Berechnung, keine Schätzung, kein „sicher“ oder „kann man fahren“. Nur die amtliche Stufe.
- Keine Vorhersage über den Bericht hinaus (er gilt heute, ab dem späten Nachmittag auch für morgen).
- Kein Ersatz für den ganzen Bericht: Der Link dorthin steht immer dabei.

## Wo in der App
1. **Gebiet (wichtigster Ort):** Kasten „Lawinengefahr abseits der Pisten“ direkt unter den drei Schneezahlen. Zwei Höhenbänder wie ein Berg (oben 3, unten 2), Lawinenproblem in Worten, Gültigkeit, Warnregion, Quelle, Link.
2. **Übersicht:** kleines Feld „Lawinen 3“ je Zeile. Es gilt immer für heute, auch wenn „Kommt“ gewählt ist; das steht unter der Liste. Ab Stufe 3 sagt es auch der Satz oben.
3. **Karte:** Umschalter „Schnee | Lawinen“. Getrennt, weil Gelb, Orange und Rot auf der Schneekarte Zentimeter bedeuten. Gefärbt sind die amtlichen Warnregionen. Fasst eine Marke mehrere Gebiete zusammen, zeigt sie die höchste Stufe (im Entwurf noch nicht so).
4. **Später:** Stufe in der Neuschnee-Mitteilung.

## Daten (geprüft am 29.12.2026)
| Gebiet | Startgebiete | Quelle | Rechte |
|---|---|---|---|
| Tirol | 5 | lawinen.report | CC BY 4.0 (data.gv.at) |
| Salzburg | 3 | Lawinenwarndienst Salzburg | CC BY 4.0, Namensnennung |
| Schweiz | 2 | SLF | CC BY 4.0, Link auf www.slf.ch |
| Vorarlberg | 4: Lech, Warth, Montafon, Walmendingerhorn | technisch vorhanden | keine Lizenz gefunden |
| Bayern | 2: Garmisch, Zugspitze | technisch vorhanden | laut Impressum nur mit Einwilligung |
| Schwarzwald, Beerfelden | 4 | kein amtlicher Bericht in den Daten | – |

Die Grenzen der Warnregionen (EAWS) sind frei (CC0). Über `static.avalanche.report/eaws_bulletins/<Tag>/` gibt es alle Länder in einem Format, auch direkt für Browser abrufbar. Ob die Lizenzen der Länder für diesen Sammelweg gelten, vor dem Bau klären; sonst je Land die eigene Quelle nehmen.
Vorarlberg und Bayern: bis zur Erlaubnis nur Hinweis und Link, keine Stufe. Anfrage-Entwürfe nur, wenn Stephan es sagt; senden tut er.

## Aktualität: der heikelste Punkt
- Berichte erscheinen am späten Nachmittag für den nächsten Tag, manche werden morgens erneuert (heute 8 Uhr: Tirol und Schweiz).
- Der GitHub-Zeitplan taugt dafür nicht: am 29.12. startete er um 14:41 statt 12:23 Uhr, der Termin um 6:23 Uhr fiel aus.
- Darum holt der vorhandene Cloudflare-Dienst `powder-mitteilungen` die Berichte alle 30 Minuten. Er hat schon einen Wecker und kostet nichts extra. Die App fragt nur ihn, die Warndienste werden nicht belastet.
- Jede Stufe trägt ihr Ende (`validTime.endTime`). Danach zeigt die App nichts Altes, sondern „Kein aktueller Bericht“ und den Link. Das gilt auch ohne Netz.

## Regeln gegen falsche Sicherheit
- Fehlt etwas, steht nie eine Zahl da und nie Grün. Ohne Bericht: „Das heißt nicht, dass keine Gefahr besteht.“
- Unterscheiden sich Vormittag und Nachmittag, stehen beide da; in Übersicht und Karte gilt die höhere.
- Zahl und Wort immer zusammen mit der Farbe. Stufennamen der europäischen Skala: gering, mäßig, erheblich, groß, sehr groß.
- Höhengrenze „Waldgrenze“ wird als Wort gezeigt, nicht in Meter umgerechnet.
- Große Gebiete reichen über mehrere Warnregionen (Arlberg). Der Ort in unserer Liste ist nur ein Punkt. Darum Zuordnung der Startgebiete von Hand prüfen, bei mehreren Regionen die Stufe am Ort zuerst, eine höhere im Umkreis getrennt daneben (geändert 30.12.: der Nachbar ersetzt die eigene nie).

## Schritte
1. Zuordnung Gebiet → Warnregion (`tools/warnregionen.js`), Startgebiete von Hand gegengelesen.
2. Dienst: holen, prüfen, verkleinern, ausliefern.
3. Kasten im Gebiet.
4. Übersicht und Satz.
5. Karte mit Umschalter „Heute | Morgen“.
Nach Schritt 3 ist es schon nützlich und kann allein live gehen.

Dateien: `server/`, `app.js`, neu `lawinen.js`, `powder.css`, `index.html`, `sw.js`, Tests.

## Prüfplan
Aufgezeichnete Berichte aller Länder; Tests für abgelaufen, fehlend, kaputt, unbekannte Stufe, Vormittag/Nachmittag, Waldgrenze, Tageswechsel, ohne Netz. Abgleich aller 10 freigegebenen Startgebiete mit den amtlichen Seiten am selben Tag. Fable prüft zum Widerlegen, Schwerpunkt: Kann irgendwo eine zu niedrige oder alte Stufe stehen?

## Risiken
Falsche Zuordnung oder veraltete Stufe wiegt hier schwerer als bei Schneezahlen. Die europäische Skala wird überarbeitet (geplant ab Winter 2027/28), dann Namen und Farben prüfen.
