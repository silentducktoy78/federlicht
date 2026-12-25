// Federlicht – Startbild: Schriftzug und Feder, wenn beim Aufruf gleich das letzte Projekt geöffnet wird.
// Läuft als normales Skript direkt am Anfang von <body>, damit es schon beim ersten Bild der Seite steht.
// Blendet aus, sobald die Schreibansicht bereit ist (frühestens HOLD nachdem das Bild ganz zu sehen ist); Klick oder Taste überspringt es.
(() => {
  const HOLD = 2000, RISE = 700, MAX = 10000, FADE = 900, FADE_FAST = 250;
  let s = {};
  try { s = JSON.parse(localStorage.getItem('federlicht-settings') || '{}') || {}; } catch { /* ohne Einstellungen kein Startbild */ }
  // Demo-Aufruf kommt von der Startseite, die dasselbe Bild zeigt; ohne Projekt folgt der Willkommensbildschirm
  if (!s.lastProject || new URLSearchParams(location.search).has('demo')) return;

  const el = document.createElement('div');
  el.id = 'splash'; el.setAttribute('aria-hidden', 'true');
  if (s.theme === 'light') el.className = 'light';
  el.innerHTML = '<div class="sp-in"><img src="img/feder-binaer.webp" width="1774" height="887" alt=""><div class="sp-name">Federlicht</div><div class="sp-tag"></div></div>';
  el.querySelector('.sp-tag').textContent = { en: 'A quiet place to write.', es: 'Un lugar tranquilo para escribir.', it: 'Un luogo tranquillo per scrivere.', fr: 'Un lieu calme pour écrire.' }[s.lang] || 'Ein ruhiger Ort zum Schreiben.';
  document.body.prepend(el);

  // Die Zeit zählt erst, wenn die Zeichnung geladen und eingeblendet ist (RISE = Dauer von sp-in in styles.css)
  let gone = false, timer = 0, watch = null, from = 0;
  const img = el.querySelector('img');
  const drawn = img.decode().catch(() => {}).then(() => { from = performance.now(); el.classList.add('on'); });
  function leave(ms) {
    if (gone) return;
    gone = true; clearTimeout(timer); clearTimeout(limit); if (watch) watch.disconnect();
    window.removeEventListener('keydown', skip, true); el.removeEventListener('pointerdown', skip);
    el.style.transitionDuration = ms + 'ms'; el.classList.add('out');
    setTimeout(() => el.remove(), ms + 50);
  }
  const skip = (e) => {
    if (e && e.type === 'keydown' && (e.repeat || e.ctrlKey || e.metaKey || /^(F\d+|Control|Meta|Shift|Alt)$/.test(e.key))) return; // Taste vom Neuladen, z. B. F5
    leave(FADE_FAST);
  };
  const limit = setTimeout(() => leave(FADE), MAX);   // Sicherheitsnetz, falls das Laden hängt
  window.addEventListener('keydown', skip, true); el.addEventListener('pointerdown', skip);

  document.addEventListener('DOMContentLoaded', () => {
    if (gone) return;
    const shown = (id) => { const x = document.getElementById(id); return !!x && !x.classList.contains('hidden'); };
    const check = () => {
      if (gone) return;
      if (shown('modal')) return skip();              // z. B. Anmeldung nötig: nicht verdecken
      if (!timer && from && (shown('app') || shown('welcome'))) timer = setTimeout(() => leave(FADE), Math.max(0, RISE + HOLD - (performance.now() - from)));
    };
    watch = new MutationObserver(check);
    for (const id of ['app', 'welcome', 'modal']) watch.observe(document.getElementById(id), { attributes: true, attributeFilter: ['class'] });
    check(); drawn.then(check);
  });
})();
