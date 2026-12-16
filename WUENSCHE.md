# Funktionswünsche für Federlicht

Gesammelte Wünsche, die umgesetzt werden, wenn Zeit (und Claude-Kontingent) übrig ist und keine akuten Projekte anstehen.

## Offen

### Synonyme im Editor (gewünscht 16.12.2026)

- Alt+Klick auf ein Wort (und Eintrag im Rechtsklick-Menü) öffnet ein kleines Fenster mit Synonymen, nach Bedeutungen gruppiert.
- Umfangreich, auch seltene Wörter; Marken *gehoben* / *umgangssprachlich* aus OpenThesaurus (`level`), Filter danach.
- Klick ersetzt das Wort (Strg+Z rückgängig), Umschalt+Klick zeigt die Synonyme des Synonyms.
- Links unten: DWDS, Duden, Wiktionary, OpenThesaurus. Quellenhinweis „OpenThesaurus“ fest im Fenster (Nutzungsbedingung).
- Quelle: `https://www.openthesaurus.de/synonyme/search?q=…&format=application/json&baseform=true&supersynsets=true&subsynsets=true` – von GitHub Pages aus abrufbar (getestet 16.12.2026), höchstens 60 Abfragen/Minute, daher zwischenspeichern.
- Grenzen: Synonyme kommen in der Grundform (Endung anpassen); echte Häufigkeit („selten“) liefert OpenThesaurus nicht.

### Kaffeepause mit Dankeschön-Kaffee (gewünscht 16.12.2026)

- **Kaffeetasse:** kleine, stilisierte Tasse oben links in der oberen Leiste, passend zu den übrigen Strich-Icons.
- **Pause:** Ein Klick pausiert den Sitzungs-Timer (Schreibsitzungen in `sitzungen.json`). Die Pause zählt nicht als Schreibzeit und beendet die Sitzung nicht.
- **Pausen-Timer:** Während der Pause zeigt ein Timer, seit wann und wie lange die Pause schon läuft. Noch ein Klick (oder „Weiterschreiben“) beendet die Pause.
- **Dankeschön-Kaffee:** Im Pausenfenster stehen drei PayPal.me-Links als kleine Spende an den Entwickler:
  1. **Straßenkaffee wie in Äthiopien** – Ein Becher Straßenkaffee kostet in Addis Abeba etwa 25 Birr (Stand März 2025), bei 183 Birr pro Euro (16.12.2026) also rund 0,14 €. Vorschlag: auf **0,20 €** aufrunden, weil PayPal kleinere Beträge kaum sinnvoll verarbeitet.
  2. **Deutscher Filterkaffee** – **2,50 €**
  3. **Venti Fancy-Ass Latte** – **8,50 €**, benannt nach dem beliebtesten Starbucks-Getränk (Vorschlag: Venti Caramel Macchiato).
- Linkformat: `https://www.paypal.me/<NAME>/<BETRAG>EUR`.
- **Noch offen:** der PayPal.me-Name des Entwicklers.

Quellen: [Addis Fortune, 16.03.2025: Straßenkaffee 25 Birr](https://addisfortune.news/brews-feel-heat-of-spiraling-prices) · [Wechselkurs EUR/ETB](https://www.exchange-rates.org/converter/eur-etb)
