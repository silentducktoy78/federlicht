# Federlicht

Ablenkungsarme Schreib-App für Romanprojekte, als Browser-App. Version 2.0 (Browser), hervorgegangen aus der Windows-Version 1.2.

**Starten:** https://silentducktoy78.github.io/federlicht/

- Projekte liegen als normale Dateien (Markdown und JSON) in einem Ordner, entweder **auf dem Rechner** (Edge/Chrome)
  oder direkt **im OneDrive / SharePoint** über die Microsoft-Anmeldung (private Konten, Microsoft 365 Family, Firmen- und Schulkonten).
- Einrichtung der Microsoft-Anmeldung: siehe [ANLEITUNG.md](ANLEITUNG.md).
- **Konzeption (F3):** ein gemeinsamer Bereich mit Leiste links – Story Arc, Zeitleiste (Kapitel × Figuren), Bibel, Karten und freie Boards; Details erscheinen rechts neben der Fläche. Verbindungen auf Boards mit dem Werkzeug „Verbinden“ (V) oder über die Punkte am Kartenrand, Beschriftung aus Vorlagen.
- **Karten:** eigenes Kartenmodul (in der Konzeption, auch über den Knopf mit dem Kartensymbol) für echte Karten (OpenStreetMap, OpenTopoMap) und eigene Fantasy-Karten,
  mit Orten, Verknüpfungen, Wegen, Messwerkzeug und Reisezeit-Schätzung nach Fortbewegungsmittel und Gelände. Gespeichert in `geokarten.json`.
- Diktat über die Spracherkennung des Browsers (Edge/Chrome), Rechtschreibvorschläge mit Umschalt+Rechtsklick.

## Aufbau

Reines HTML/JavaScript ohne Build-Schritt. `index.html` lädt `web/api.js` (Speicher, Anmeldung, Dateien) und `app.js` (die App).

| Pfad | Inhalt |
|---|---|
| `web/backend-local.js` | Ordner auf dem Rechner (File System Access API) |
| `web/backend-onedrive.js` | OneDrive/SharePoint über Microsoft Graph und MSAL |
| `web/api.js` | Browser-Ersatz für die frühere Electron-Brücke |
| `geokarte/` | Kartenmodul (Leaflet) |
| `vendor/` | MSAL (MIT), docx (MIT), pdf.js (Apache-2.0), mammoth (BSD-2) |

Lokal testen: `python -m http.server` im Ordner starten und `http://localhost:8000` öffnen.
