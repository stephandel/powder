# Wunschliste

1. **Schneehöhe („Liegt“)**: keine flächige Quelle taugt. Geprüft am 27.12.2026 an 118 österreichischen Stationen, mittlerer Fehler über 1500 m: GeoSphere SNOWGRID 52 cm, DWD ICON-D2 47 cm, bei gemessenen 69 cm. Stattdessen steht im Gebiet die gemessene Höhe der nächsten Station (gebaut 29.12.2026). Offen: Kitzsteinhorn, Schmitten, Warth, Montafon und Walmendingerhorn haben keine passende Station; Lawinenwarndienste Salzburg und Vorarlberg prüfen.
2. **Gemessene Werte**: SLF (Schweiz) liefert Neuschnee je Station offen, aber nicht direkt an Browser (keine CORS-Freigabe), also über denselben Dienst wie 1. GeoSphere (Österreich) und Nutzungsbedingungen noch prüfen.
3. Mitteilung bei viel Neuschnee: erledigt am 29.12.2026 (Menge und Uhrzeit einstellbar).
4. Weitere Prüfwochen für die Schneedichte (`python3 tools/eichung.py`).
5. Geöffnete Lifte, Webcams, Lawinenlage: nur mit geklärten Rechten.
6. Lawinenkarte, aus der Fable-Prüfung vom 30.12.2026 (klein, nicht behoben): Regionen sind nur per Tipp erreichbar, nicht per Tastatur oder VoiceOver (eigene Gebiete tragen die Stufe an der Marke). Bei sehr wenig Kartenhöhe (Querformat, 150–200 % Schrift) verdeckt die Legende „Alle zeigen“. Ein Schritt, der das Hochladen abbricht, wenn `sw.js` geändert ist, die Build-Nummer aber nicht.
