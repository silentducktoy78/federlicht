# Federlicht mit OneDrive verbinden

Federlicht läuft im Browser unter **https://silentducktoy78.github.io/federlicht/app.html** (Startseite: https://silentducktoy78.github.io/federlicht/).
Projekte können in einem Ordner auf dem Rechner liegen oder direkt im OneDrive.
Für OneDrive braucht Federlicht einmalig eine kostenlose App-Registrierung bei Microsoft.
Das dauert etwa zehn Minuten und muss nur einmal gemacht werden, für alle Personen, die Federlicht nutzen.

## 1. App registrieren

1. Öffne <https://entra.microsoft.com> und melde dich mit deinem Microsoft-Konto an.
   - Mit einem privaten Konto (z. B. Microsoft 365 Family) verlangt Microsoft dafür ein eigenes, kostenloses Verzeichnis.
     Erscheint ein Hinweis, dass kein Verzeichnis vorhanden ist, lege über <https://azure.microsoft.com/free> ein kostenloses Azure-Konto an.
     Dabei wird eventuell eine Kreditkarte zur Identitätsprüfung abgefragt; die App-Registrierung selbst kostet nichts.
2. Links: **Anwendungen → App-Registrierungen → Neue Registrierung**.
3. Ausfüllen:
   - **Name:** `Federlicht`
   - **Unterstützte Kontotypen:** *Konten in einem beliebigen Organisationsverzeichnis und persönliche Microsoft-Konten*
     (so können sich private Konten **und** Firmen- oder Schulkonten anmelden).
   - **Umleitungs-URI:** Plattform **Single-Page-Webanwendung (SPA)**, Adresse
     `https://silentducktoy78.github.io/federlicht/auth-redirect.html`
4. **Registrieren** klicken.
5. Auf der Übersichtsseite die **Anwendungs-ID (Client-ID)** kopieren.

Berechtigungen musst du nicht extra eintragen. Beim ersten Anmelden fragt Microsoft, ob Federlicht auf deine Dateien zugreifen darf
(„Dateien lesen und schreiben, auf die du Zugriff hast“, damit auch geteilte Ordner funktionieren).

## 2. Client-ID eintragen

Entweder **für alle**: in der Datei `config.js` im Repository bei `msClientId` eintragen und speichern.
Oder **nur für dich**: in Federlicht auf *Projekt öffnen → OneDrive* gehen und die ID dort einfügen
(später änderbar unter *Optionen → Microsoft-Konto*).

## 3. Projekt öffnen

*Projekt öffnen → OneDrive / Microsoft 365 → Bei Microsoft anmelden*, dann den Projektordner wählen,
z. B. `Projekte/Franco`. Unter *Mit mir geteilt* findest du Ordner, die andere mit dir geteilt haben.

## Hinweise

- Beim ersten Anmelden zeigt Microsoft „nicht verifizierter Herausgeber“. Für den eigenen Gebrauch ist das unkritisch.
- Bei manchen Firmenkonten muss die IT der App einmal zustimmen.
- Federlicht prüft im OneDrive alle 15 Sekunden auf Änderungen von außen (z. B. von Claude oder einem anderen Rechner) und lädt sie nach.
  Im lokalen Ordner passiert das alle 3 Sekunden.
- Der lokale Ordner funktioniert nur in Edge und Chrome. Liegt er im synchronisierten OneDrive-Ordner, landet alles automatisch in der Cloud.
- Die Microsoft-Anmeldung öffnet ein kleines Fenster. Wenn der Browser Pop-ups blockiert, bitte für diese Seite erlauben.
