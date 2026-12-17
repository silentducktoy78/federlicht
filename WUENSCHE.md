# Funktionswünsche für Federlicht

Gesammelte Wünsche, die umgesetzt werden, wenn Zeit (und Claude-Kontingent) übrig ist und keine akuten Projekte anstehen.

## Offen

### Figurenziele: offen und verdeckt (gewünscht 16.12.2026)

- Ziele und Motivationen einer Figur getrennt erfassen: **ausgesprochene** (was die Figur sagt bzw. andere wissen) und **verdeckte** (was sie wirklich antreibt, ggf. ihr selbst unbewusst).
- In der Figurenansicht beide Spalten nebeneinander, damit Widersprüche sichtbar werden.

### Kaffeepause mit Dankeschön-Kaffee (gewünscht 16.12.2026)

- **Kaffeetasse:** kleine, stilisierte Tasse oben links in der oberen Leiste, passend zu den übrigen Strich-Icons.
- **Pause:** Ein Klick pausiert den Sitzungs-Timer (Schreibsitzungen in `sitzungen.json`). Die Pause zählt nicht als Schreibzeit und beendet die Sitzung nicht.
- **Pausen-Timer:** Während der Pause zeigt ein Timer, seit wann und wie lange die Pause schon läuft. Noch ein Klick (oder „Weiterschreiben“) beendet die Pause.
- **Dankeschön-Kaffee:** Im Pausenfenster drei Trinkgeld-Stufen, jede mit kleinem Strich-Piktogramm, wahlweise über PayPal oder Wero:
  1. **Straßenkaffee wie in Äthiopien** – **1,00 €**
  2. **Deutscher Filterkaffee** – **2,90 €**
  3. **Großer Karamell-Macchiato mit Pistazie on top** – **8,99 €** (bewusst ohne Markennamen)
- **Wording:** „Trinkgeld“ bzw. „Kaffee ausgeben“, nicht „Spende“ (steuerlich keine Spende).
- **Pflichten vor dem Freischalten:** Link auf das SAIL-Impressum und eine kurze Datenschutzseite in Federlicht.
- **Wartet auf:** die beiden Aufgaben „PayPal einrichten“ und „Wero einrichten“ (unten).

### Aufgabe für Bo: PayPal einrichten (angelegt 16.12.2026)

- PayPal-**Geschäftskonto** (oder Privatkonto umstellen); PayPal.me-Link als **geschäftlich** anlegen, nicht „Freunde und Familie“.
- Gebühren prüfen: Standard 2,49 % + 0,35 € je Zahlung (vom 1-€-Kaffee kommen etwa 0,63 € an). Kleinbetragstarif 4,99 % + 0,09 € muss beantragt werden und gilt dann für **alle** geschäftlichen Zahlungen auf dem Konto – Wirkung auf SAIL-Rechnungen bedenken.
- Danach Claude den PayPal.me-Namen geben. Linkformat: `https://www.paypal.me/<NAME>/<BETRAG>EUR`.

### Aufgabe für Bo: Wero einrichten (angelegt 16.12.2026)

- Privates Wero ist nur für Zahlungen unter Privatleuten gedacht; für Trinkgeld **Wero-PRO** nutzen (je nach Bank etwa 0,55–0,77 % vom Umsatz).
- In der Banking-App prüfen, ob die eigene Bank Wero-PRO schon anbietet.
- Wero hat keinen festen Web-Link wie PayPal.me: den eigenen Wero-PRO-**QR-Code als Bild** exportieren und Claude geben; Federlicht zeigt ihn im Pausenfenster.

### Begleitend (Steuer, Arbeitgeber)

- Trinkgelder als Betriebseinnahmen verbuchen, getrennt von den SAIL-Fortbildungen (eigene Spalte „Federlicht“); mit Steuerberatung/Finanzamt klären, ob für Federlicht ein Gewerbe nötig ist.
- Nebentätigkeitsanzeige beim Arbeitgeber (§ 3 Abs. 3 TVöD) um „Software Federlicht, freiwillige Zahlungen“ ergänzen.

Quellen: [Addis Fortune, 16.03.2025: Straßenkaffee 25 Birr](https://addisfortune.news/brews-feel-heat-of-spiraling-prices) · [Wechselkurs EUR/ETB](https://www.exchange-rates.org/converter/eur-etb)

## Erledigt

### Sicherungen vor jeder Sitzung (gewünscht 17.12.2026, umgesetzt 17.12.2026)

- Beim Öffnen eines Projekts entsteht `Sicherungen/JJJJ-MM-TT_HHMM.json` mit allen Texten (Projekt-JSONs, Kapitel). Bilder und Quellen nicht.
- Keine neue Sicherung, wenn die letzte jünger als 30 Minuten ist (Neuladen).
- Aufbewahrung: alles aus 7 Tagen, mindestens die letzten 3.
- Optionen → Sicherungen: Liste, Herunterladen, Wiederherstellen (vorher automatische Sicherung des aktuellen Stands), „Jetzt sichern“.

### Synonyme im Editor (gewünscht 16.12.2026, umgesetzt 17.12.2026)

- Alt+Klick auf ein Wort (und Eintrag im Rechtsklick-Menü) öffnet ein kleines Fenster mit Synonymen, nach Bedeutungen gruppiert.
- Umfangreich, auch seltene Wörter; Marken *gehoben* / *umgangssprachlich* aus OpenThesaurus (`level`), Filter danach.
- Klick ersetzt das Wort (Strg+Z rückgängig), Umschalt+Klick zeigt die Synonyme des Synonyms.
- Links unten: DWDS, Duden, Wiktionary, OpenThesaurus. Quellenhinweis „OpenThesaurus“ fest im Fenster (Nutzungsbedingung).
- Quelle: `https://www.openthesaurus.de/synonyme/search?q=…&format=application/json&baseform=true&supersynsets=true&subsynsets=true` – von GitHub Pages aus abrufbar (getestet 16.12.2026), höchstens 60 Abfragen/Minute, daher zwischenspeichern.
- Grenzen: Synonyme kommen in der Grundform (Endung anpassen); echte Häufigkeit („selten“) liefert OpenThesaurus nicht.

### Story Arc als Spannungskurve (gewünscht 16.12.2026, umgesetzt 16.12.2026)

- Story Arc als **Linie/Graph**: waagerecht die Abfolge, senkrecht die **Spannung**.
- Szenen/Kapitel sind **Punkte auf der Kurve**, die sich verschieben lassen (zeitlich und in der Spannungshöhe); die Kurve ergibt sich aus den Punkten und zeigt den Spannungsbogen.
- **Zeitangaben nur noch auf der Zeitachse** anzeigen, nicht mehr zusätzlich an den einzelnen Elementen.

### Kartenkatalog mit Overlays (gewünscht 16.12.2026, umgesetzt 16.12.2026)

- **Katalog-Popup** im Kartenmodul mit einer großen Auswahl an Detailkarten und Overlays, zum Beispiel Gelände-Schummerung, Höhenlinien, Wander- und Radwege, Bahnstrecken, Satellitenbild und historische Karten (frei nutzbare Quellen).
- **Eigene Karten hinzufügen:** per Upload (Bilddatei, wird auf die Karte gelegt und ausgerichtet) oder per Link (Kachel-Adresse bzw. WMS-Dienst).
- **Nur Ausgewähltes im Menü:** Was im Katalog angehakt ist, erscheint im Kartenmenü als Ein/Aus-Schalter. Alles andere bleibt aus dem Weg.
- Die Auswahl wird pro Projekt in `geokarten.json` gespeichert.
