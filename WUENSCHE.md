# Funktionswünsche für Federlicht

Gesammelte Wünsche, die umgesetzt werden, wenn Zeit (und Claude-Kontingent) übrig ist und keine akuten Projekte anstehen.

## Offen

### Dankeschön-Kaffee im Pausenscreen (gewünscht 16.12.2026)

Kaffeetasse, Pausenscreen und Pausenzeit sind umgesetzt (siehe „Erledigt“), PayPal steht seit 22.12.2026 mit QR-Code und Knopf im Pausenscreen (freier Betrag), dazu „Wero folgt bald“ und je ein kleines Fenster „Gebühren“ (Sätze und Stand-Datum in `i18n.js`). Offen sind die drei Stufen und Wero.

- **Dankeschön-Kaffee:** Im Pausenfenster drei Trinkgeld-Stufen, jede mit kleinem Strich-Piktogramm, wahlweise über PayPal oder Wero:
  1. **Straßenkaffee wie in Äthiopien** – **1,00 €**
  2. **Deutscher Filterkaffee** – **2,90 €**
  3. **Großer Karamell-Macchiato mit Pistazie on top** – **8,99 €** (bewusst ohne Markennamen)
- **Wording:** „Trinkgeld“ bzw. „Kaffee ausgeben“, nicht „Spende“.
- **Wartet auf:** Links für die drei Stufen und einen Wero-QR-Code.

Quellen: [Addis Fortune, 16.03.2025: Straßenkaffee 25 Birr](https://addisfortune.news/brews-feel-heat-of-spiraling-prices) · [Wechselkurs EUR/ETB](https://www.exchange-rates.org/converter/eur-etb)

## Erledigt

### Aufgeräumte Pausenseite (gewünscht 23.12.2026, umgesetzt 23.12.2026)

- Kaffee, PayPal, Wero, Gebühren, „Bugs melden“ und „Feature Request / Kontakt“ liegen hinter dem kleinen Knopf **„Kaffee & Kontakt“** unten rechts. Das Fenster öffnet sich bei der ersten Kaffeepause außerhalb der Demo einmal von selbst und hat ein X zum Schließen (24.12.2026). Impressum und Datenschutz bleiben klein unten links.

### Bugs melden, Kontakt und Impressum (gewünscht 22.12.2026, umgesetzt 22.12.2026)

- **„Bugs melden“** steht ganz oben in den Optionen und im Pausenscreen, dort auch **„Feature Request / Kontakt“**. Beide öffnen eine vorbereitete E-Mail an die Kontaktadresse aus `config.js`.
- Fußzeile im Pausenscreen: **Impressum**, Datenschutz, „Animation anhalten“.

### Als App auf dem Startbildschirm (gewünscht 22.12.2026, umgesetzt 22.12.2026)

- Chrome auf Android: Menü „⋮“ → „Zum Startbildschirm hinzufügen“ → „Installieren“. Federlicht öffnet dann ohne Adressleiste. Am Rechner geht es über das Installieren-Symbol in der Adressleiste (Chrome, Edge).
- Zum Öffnen des OneDrive braucht auch die App eine Internetverbindung.

### Vollbild-Knopf und Kaffeepause (gewünscht 16.12. und 22.12.2026, umgesetzt 22.12.2026)

- **Vollbild** oben links: blendet die Leisten des Browsers aus, auch in Chrome auf dem Android-Tablet; derselbe Knopf beendet es.
- **Kaffeetasse** daneben öffnet den **Pausenscreen**: Die Uhr der Schreibsitzung hält an, die Pause zählt nicht als Schreibzeit und beendet die Sitzung nicht. Angezeigt wird, seit wann und wie lange die Pause läuft.
- **Feder** mit langsam erscheinenden und verschwindenden Nullen; Maus oder Finger ziehen Wellen durch das Bild. „Animation anhalten“ wird gemerkt und ist vorausgewählt, wenn das Gerät weniger Bewegung wünscht.

### Boards: Größe an allen Ecken, Boxen sperren (gewünscht 21.12.2026, umgesetzt 22.12.2026)

- Ausgewählte Boxen haben an allen **vier Ecken** Griffe; die gegenüberliegende Ecke bleibt stehen.
- **Sperren** über das Schloss an der Box, Rechtsklick oder Taste L: gesperrte Boxen lassen sich nicht verschieben, in der Größe ändern oder löschen. Im Orte-Board gilt das auch für Kapitelkarten und Marker (deren Größe ergibt sich aus dem Raster).

### Papierkorb (gewünscht 21.12.2026, umgesetzt 21.12.2026)

- Gelöschte Kapitel (mit Abschnitten und Text), Figuren, Orte und Gegenstände liegen im **Papierkorb** (unter „Inhalt“ und in der Bibel), bis sie dort endgültig gelöscht werden. Direkt nach dem Löschen gibt es „Rückgängig“.
- Zurückholen stellt Text, Platz und Verknüpfungen wieder her (Szenen, Beziehungen, Story Arc, Glossar, Notizen). Gespeichert in `papierkorb.json`.

### Board: Elemente nach Typ anlegen, Typwechsel entfernen (gewünscht 20.12.2026, umgesetzt 21.12.2026)

- Rechtsklick auf allen Boards: **„+ Figur“**, **„+ Ort“**, **„+ Gegenstand“** als eigene Einträge (vorhandenes wählen oder neu anlegen).
- Der Typ eines Elements wird nur noch angezeigt und lässt sich nicht mehr umstellen.

### Bild aus der Zwischenablage als Konzeptart (gewünscht 21.12.2026, umgesetzt 21.12.2026)

- Strg+V in einem Feld von Figur, Ort, Gegenstand, Kapitel oder im Notizfenster legt das kopierte Bild im Ordner `Konzeptart` des Elements ab und zeigt es dort sofort an. Name: Element + Datum. Kopierter Text wird weiter als Text eingefügt.

### Konzept-Leiste, obere Leiste, Bug-Liste (gewünscht 21.12.2026, umgesetzt 21.12.2026)

- **Konzept-Leiste:** „Zurück zum Text“ mit aktuellem Kapitel, Warnzahl am Story Arc, Menü „⋯“ je eigenem Board (umbenennen, ordnen, löschen), einklappbar, Alt+1 bis Alt+5.
- **Obere Leiste:** gruppiert in Schreiben, Konzeption und Projekt; Ansichtsmenü, Kapitelwechsel über den Titel, Fokus-Knopf, Statistik über den Wortzähler; auf schmalen Fenstern Menü „⋯“.
- Offene Fehler aus dem Funktionscheck vom 20.12.2026 und neu gefundene behoben (Liste im Pull Request).

### Glossar (gewünscht 20.12.2026, umgesetzt 20.12.2026)

- Neuer Reiter **Glossar** in der Seitenleiste: Begriff, Varianten/Synonyme, Sachgebiet, Sprache/Herkunft, Epoche, Entsprechung (z. B. deutsch zu französisch), Kurzerklärung, ausführliche Erklärung, Quellen (Titel + Link), Verknüpfung mit Orten, Figuren, Gegenständen, Notiz.
- Vorkommen in den Kapiteln werden live gesucht und angezeigt (Sprung zur Stelle); Filter nach Sachgebiet, Sprache und Epoche.
- Im Editor gepunktet markiert (abschaltbar in den Optionen); Darüberfahren zeigt die Kurzerklärung, Strg+Klick öffnet den Eintrag; Rechtsklick auf markierten Text: „Ins Glossar aufnehmen“.
- Export als Markdown (für einen Anhang im Buch). Gespeichert in `glossar.json`, Format in der Projekt-CLAUDE.md.

### Figurenvorlage mit Verknüpfungen (gewünscht 16.12. und 20.12.2026, umgesetzt 20.12.2026)

- **Figurenkern** in der Figurenansicht: prägendes Ereignis, offener und verdeckter Wunsch (nebeneinander, damit Widersprüche sichtbar werden), Angst, blinder Fleck.
- **Stimmprofil:** typische Wörter, Satzlänge, was der Figur auffällt; dazu **Herkunft** (Ort aus Bibel und Kartenmodul).
- **Ereignisse** als Zeitachsen-Einträge, auch vor Storybeginn (Zeitleiste oben: „Ereignisse & Vorgeschichte“).
- **Beziehungen** zwischen Figuren mit Verweis auf ein gemeinsames Ereignis; auf dem Board im Modus „Figuren“ (Umschalter Orte | Figuren), farbig nach Beziehungsart und Zeitebene, mit Legende und Filter.
- **Story Arc:** je Szene Perspektivfigur und welche Ziele vorangetrieben, verraten oder durchkreuzt werden; Filter nach Perspektive und Übersicht „Stimmen“ (wer fehlt wie lange).
- **Kartenmodul:** Ort zeigt, welche Figuren von dort stammen und welche Ereignisse dort geschehen sind.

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
