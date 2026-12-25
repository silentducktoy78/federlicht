# Federlicht

Ablenkungsarme Schreib-App für Romanprojekte, als Browser-App. Version 2.0 (Browser), hervorgegangen aus der Windows-Version 1.2.

*English:* Federlicht is a low-distraction writing app for novels that runs in your browser. It is available in English, German, Spanish, Italian and French.
Start here: https://federlicht.eu/en/ · [demo with guided tour](https://federlicht.eu/app.html?demo&lang=en) · [connecting OneDrive](https://federlicht.eu/en/guide.html) · [technical setup](SETUP.md)

**Startseite:** https://federlicht.eu/  
**App:** https://federlicht.eu/app.html  
**Demo mit Rundgang:** https://federlicht.eu/app.html?demo

- Projekte liegen als normale Dateien (Markdown und JSON) in einem Ordner, entweder **auf dem Rechner** (Edge/Chrome)
  oder direkt **im OneDrive / SharePoint** über die Microsoft-Anmeldung (private Konten, Microsoft 365 Family, Firmen- und Schulkonten).
- OneDrive verbinden: [Anleitung in drei Schritten](https://federlicht.eu/anleitung.html). Selbst hosten oder eigene App-Registrierung: [EINRICHTUNG.md](EINRICHTUNG.md).
- **Konzeption (F3):** ein gemeinsamer Bereich mit Leiste links – Story Arc, Zeitleiste (Kapitel × Figuren), Bibel, Karten und freie Boards; Details erscheinen rechts neben der Fläche. Verbindungen auf Boards mit dem Werkzeug „Verbinden“ (V) oder über die Punkte am Kartenrand, Beschriftung aus Vorlagen.
- **Karten:** eigenes Kartenmodul (in der Konzeption, auch über den Knopf mit dem Kartensymbol) für echte Karten (OpenStreetMap, OpenTopoMap) und eigene Fantasy-Karten,
  mit Orten, Verknüpfungen, Wegen, Messwerkzeug und Reisezeit-Schätzung nach Fortbewegungsmittel und Gelände. Gespeichert in `geokarten.json`.
- Diktat über die Spracherkennung des Browsers (Edge/Chrome), Rechtschreibvorschläge mit Umschalt+Rechtsklick.

## Aufbau

Reines HTML/JavaScript ohne Build-Schritt. `index.html` ist die Startseite, `app.html` lädt `web/api.js` (Speicher, Anmeldung, Dateien) und `app.js` (die App).

| Pfad | Inhalt |
|---|---|
| `web/backend-local.js` | Ordner auf dem Rechner (File System Access API) |
| `web/backend-onedrive.js` | OneDrive/SharePoint über Microsoft Graph und MSAL |
| `web/backend-demo.js` | Demo-Projekt aus `demo/`, Änderungen nur im Browser (localStorage) |
| `lang/` | Oberflächentexte, je Sprache eine Datei (Deutsch ist die Vorlage); `i18n.js` lädt nur die gewählte |
| `anleitung.html` | Anleitung „Federlicht mit OneDrive verbinden“ |
| `en/`, `es/`, `it/`, `fr/` | Startseite, Datenschutz und Anleitung übersetzt; bei Änderungen an `index.html`, `datenschutz.html` und `anleitung.html` mitziehen |
| `tour.js` | Geführter Rundgang |
| `splash.js` | Startbild mit Schriftzug beim Aufruf mit geöffnetem Projekt |
| `pause.js` | Pausenscreen: Feder mit Nullen und Wasserwellen (WebGL), hält die Schreibsitzung an |
| `robots.txt`, `sitemap.xml` | Für Suchmaschinen; neue Seiten in `sitemap.xml` eintragen. App, Anmeldung und Karte tragen `noindex`, gefunden werden soll die Startseite |
| `app.webmanifest` | Macht Federlicht als App installierbar (Startbildschirm, ohne Adressleiste); Symbole `img/app-*.png` |
| `demo/80-tage/` | Demo-Projekt „Reise um die Erde in 80 Tagen“ (gemeinfrei, Kap. 1–3 im Volltext) |
| `demo/80-days/`, `80-dias/`, `80-giorni/`, `80-jours/` | Dasselbe Demo-Projekt auf Englisch, Spanisch, Italienisch, Französisch; die Bilder kommen aus `80-tage/` (`shared` im Manifest) |
| `img/` | Kohlezeichnung für die Startseite, Vorschaubild |
| `web/drafts.js` | Sicherheitsnetz: noch nicht gespeicherte Texte im Browser (IndexedDB), Nachtragen beim nächsten Öffnen |
| `web/thumbs.js` | Vorschaubilder der Konzeptart (OneDrive-Vorschau oder lokal verkleinert, IndexedDB) |
| `web/api.js` | Browser-Ersatz für die frühere Electron-Brücke |
| `geokarte/` | Kartenmodul (Leaflet); Übersetzungen in `geokarte/lang/`, Schlüssel ist der deutsche Text |
| `vendor/` | MSAL (MIT), docx (MIT), pdf.js (Apache-2.0), mammoth (BSD-2) |

Lokal testen: `python -m http.server` im Ordner starten und `http://localhost:8000` öffnen.

Demo pflegen: `demo/80-tage/manifest.json` listet alle Dateien des Demo-Projekts. Bei neuen Inhalten dort `version` erhöhen, dann bietet die App den neuen Stand auch denen an, die die Demo schon geändert haben. Jede Sprache hat ihr eigenes Manifest; die `id`s sind in allen Sprachen gleich, weil der Rundgang sie nutzt. Zitate in Notizen, Quellen und Fäden müssen wörtlich im Kapiteltext stehen. Die Bilder des Rundgangs liegen als `img/rundgang-*.webp`.

Sprache: `?lang=en` (de, en, es, it, fr) in der Adresse, sonst die gespeicherte Wahl, sonst die Browsersprache, sonst Englisch.
