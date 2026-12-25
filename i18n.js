// Oberflächentexte: je Sprache eine Datei in lang/, geladen wird nur die gewählte. lang/de.js ist die Vorlage;
// neue Texte in allen Dateien ergänzen. Fehlt einer, steht der Schlüssel in der Oberfläche.
export const LANGS = [['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'], ['it', 'Italiano'], ['fr', 'Français']];
const LOCALES = { de: 'de-DE', en: 'en-GB', es: 'es-ES', it: 'it-IT', fr: 'fr-FR' };
const known = (l) => LANGS.some(([k]) => k === l);
const texts = {};
let lang = 'de';

// Beim Start: ?lang=… (Links der Startseiten), sonst die gespeicherte Wahl, sonst die Browsersprache, sonst Englisch
function startLang() {
  const p = new URLSearchParams(location.search).get('lang'); if (known(p)) return p;
  try { const s = JSON.parse(localStorage.getItem('federlicht-settings') || '{}').lang; if (known(s)) return s; } catch { /* keine Einstellungen */ }
  return (navigator.languages || [navigator.language]).map(l => String(l).slice(0, 2).toLowerCase()).find(known) || 'en';
}
// Vor setLang() aufrufen, damit die Texte da sind
export async function loadLang(l) { if (known(l) && !texts[l]) texts[l] = (await import(`./lang/${l}.js`)).default; }
export function setLang(l) { if (texts[l]) lang = l; }
export function getLang() { return lang; }
export const locale = () => LOCALES[lang];                                          // für Datum, Uhrzeit und Zahlen
export const speechLocale = () => lang === 'en' ? 'en-US' : LOCALES[lang];           // für das Diktat
export function t(k) { return texts[lang]?.[k] ?? k; }
export function tf(k, vals) { return t(k).replace(/\{(\w+)\}/g, (m, x) => x in vals ? vals[x] : m); } // Platzhalter {n} füllen
export const quoted = (s) => t('q1') + s + t('q2');                                   // Anführungszeichen der Sprache

const first = startLang();
await loadLang(first); setLang(first);
