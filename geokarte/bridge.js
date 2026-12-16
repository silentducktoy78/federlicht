// Verbindung zum Federlicht-Hauptfenster (gleiche Herkunft, eingebettet als iframe)
try { if (window.parent && window.parent !== window && window.parent.federlichtKarteBridge) window.federlichtKarte = window.parent.federlichtKarteBridge; } catch (e) {}
