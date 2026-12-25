Promise.resolve().then(function () { return msalRedirectBridge.broadcastResponseToMainFrame(); }).catch(function (e) { document.body.textContent = "Anmeldung fehlgeschlagen: " + e; });
