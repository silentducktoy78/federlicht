// Federlicht – Einstellungen für diese Installation.
// msClientId: „Anwendungs-ID (Client-ID)“ aus der App-Registrierung im Azure-Portal (siehe EINRICHTUNG.md).
// Kein Geheimnis: der Browser schickt sie bei jeder Anmeldung an Microsoft. Bleibt sie leer, fragt Federlicht beim Öffnen eines OneDrive-Ordners danach.
window.FEDERLICHT_CONFIG = {
  msClientId: 'f82f9bcd-2e75-4b34-835d-d11ff8ca1f4c',
  // Kontakt und Impressum (contact.js)
  contactMail: 'info@boraber-sail.org',
  imprintUrl: 'https://boraber-sail.org/impressum/',
  // „Kaffee ausgeben“ im Pausenscreen: der QR-Code (img/paypal-qr.png) führt zum selben Link; ändert sich einer, beide tauschen.
  coffeeUrl: 'https://www.paypal.com/qrcodes/managed/013a8a12-7df8-4a3e-a25a-f4bde3481c61?utm_source=payandgetpaid'
};
