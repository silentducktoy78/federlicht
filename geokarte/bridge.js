// Verbindung zum Federlicht-Hauptfenster (gleiche Herkunft, eingebettet als iframe)
try { if (window.parent && window.parent !== window && window.parent.federlichtKarteBridge) window.federlichtKarte = window.parent.federlichtKarteBridge; } catch (e) {}

// Sprache der App übernehmen, dann das Modul laden (async = false: der Reihe nach)
{
  let lang = 'de'; try { lang = window.federlichtKarte.lang(); } catch (e) {}
  document.documentElement.lang = lang;
  for (const src of [lang === 'de' ? '' : `lang/${lang}.js`, 'geokarte.js']) if (src) { const s = document.createElement('script'); s.src = src; s.async = false; document.body.append(s); }
}
