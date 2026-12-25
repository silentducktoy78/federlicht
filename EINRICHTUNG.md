# Technische Einrichtung der Microsoft-Anmeldung

Nur nötig, wenn du Federlicht **selbst hostest** oder eine **eigene App-Registrierung** verwenden willst, etwa in einer Firma.
Wer einfach mit Federlicht schreiben möchte, braucht das nicht: [Federlicht mit OneDrive verbinden](https://silentducktoy78.github.io/federlicht/anleitung.html).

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
     `https://<deine-adresse>/auth-redirect.html`, also die Adresse deiner Fassung von Federlicht
     (für die gehostete Fassung `https://silentducktoy78.github.io/federlicht/auth-redirect.html`)
4. **Registrieren** klicken.
5. Auf der Übersichtsseite die **Anwendungs-ID (Client-ID)** kopieren.

Berechtigungen musst du nicht extra eintragen. Beim ersten Anmelden fragt Microsoft, ob Federlicht auf deine Dateien zugreifen darf
(„Dateien lesen und schreiben, auf die du Zugriff hast“, damit auch geteilte Ordner funktionieren).

## 2. Client-ID eintragen

- **Eigene Fassung, für alle:** in der Datei `config.js` bei `msClientId` eintragen. Bleibt der Wert leer, fragt Federlicht beim ersten Öffnen eines OneDrive-Ordners danach.
- **Gehostete Fassung, nur in diesem Browser:** in Federlicht unter *Optionen → Microsoft-Konto → Erweitert* eintragen. Ist das Feld leer, gilt die eingebaute.

Die Client-ID ist kein Geheimnis: Der Browser schickt sie bei jeder Anmeldung an Microsoft, und sie gibt niemandem Zugriff auf Dateien.
Ein *Client-Secret* braucht Federlicht nicht. Lege keines an und trage nie eines ins Repository ein.

## Gut zu wissen

- Ohne Herausgeberprüfung zeigt Microsoft bei der Zustimmung „nicht verifiziert“. Bei Firmen- und Schulkonten muss dann meist die IT zustimmen
  ([Herausgeberprüfung](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview)).
- Angefragt werden `User.Read` und `Files.ReadWrite.All` (delegiert). `Files.ReadWrite` würde für geteilte Ordner nicht reichen.
- Federlicht prüft im OneDrive alle 15 Sekunden auf Änderungen von außen und lädt sie nach, im lokalen Ordner alle 3 Sekunden.
