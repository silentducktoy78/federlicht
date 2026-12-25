// Geführter Rundgang durch Federlicht (vor allem für das Demo-Projekt)
import { h } from './ui.js';
import { t } from './i18n.js';

let api = {};
export function setTourApi(a) { api = a; }

const $ = (s) => document.querySelector(s);
const visible = (el) => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
const phone = () => innerWidth <= 700;

// Eine Station: sec = Abschnitt, sel = Ziel (oder mehrere, das erste sichtbare zählt), tab = Reiter der Seitenleiste,
// center = Ziel in die Mitte rollen, view = Ansicht der Konzeption (siehe showView in board.js), img = Bild über dem Text
// k = Texte in lang/*.js: tourSteps[k] = [Überschrift, Text]
const STEPS = [
  { img: 'img/rundgang-start.webp', k: 'start' },

  { sec: 0, sel: '#editorWrap', k: 'write' },
  { sec: 0, sel: ['#sidebar'], tab: 'scene', k: 'chapter' },
  { sec: 0, sel: ['#sidebar .artrow', '#sidebar'], center: true, tab: 'scene', k: 'paste' },
  { sec: 0, sel: ['#sidebar'], tab: 'comments', k: 'notes' },
  { sec: 0, sel: ['#sidebar'], tab: 'glossary', k: 'glossary' },
  { sec: 0, sel: ['#topbar .tb-write', '#bMore'], k: 'tools' },

  { sec: 0, sel: '#topbar .tb-rest', k: 'break' },

  { sec: 1, sel: '#board .bside', view: { kind: 'arc' }, k: 'plan' },
  { sec: 1, sel: '#board .arc-main', view: { kind: 'arc' }, k: 'arc' },
  { sec: 1, sel: '#board .bpage.timeline', view: { kind: 'timeline' }, k: 'timeline' },
  { sec: 1, sel: ['#board .bible .tagbar', '#board .bpage.bible'], view: { kind: 'bible' }, k: 'bible' },
  { sec: 1, sel: '#board .bdetail', view: { kind: 'bible', entity: 'c-fogg' }, k: 'figure' },
  { sec: 1, sel: '#board .bcanvas', view: { kind: 'figures' }, k: 'figures' },
  { sec: 1, sel: ['#board .cv-item[data-id="t-4"]', '#board .bcanvas'], view: { map: 'map-tag', select: 't-4' }, k: 'boards' },
  { sec: 1, sel: '#board .bpage.atlas', view: { kind: 'atlas' }, k: 'atlas' },

  { sec: 2, sel: ['#board .trashbtn', '#board .bhead'], view: { kind: 'bible' }, k: 'trash' },
  { sec: 2, sel: ['#bStats', '#bMore'], k: 'stats' },
  { sec: 2, sel: ['#topbar .tb-more', '#bMore'], k: 'export' },

  { img: 'img/rundgang-ziel.webp', k: 'end',
    final: true },
];

let i = 0, root = null, spot = null, card = null, timers = [];

export function startTour(at = 0) {
  endTour(true);
  i = at;
  root = h('div', { id: 'tour' });
  spot = h('div', { class: 'tour-spot' });
  card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite', 'aria-label': t('tour') });
  root.append(spot, card);
  document.body.append(root);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  show();
}
export function endTour(silent = false) {
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  timers.forEach(clearTimeout); timers = [];
  root?.remove(); root = spot = card = null;
  if (!silent) { try { localStorage.setItem('federlicht-tour-done', '1'); } catch {} }
}
export const tourDone = () => { try { return localStorage.getItem('federlicht-tour-done') === '1'; } catch { return false; } };

function onKey(e) {
  if (!root || e.altKey || e.ctrlKey || e.metaKey || !$('#modal').classList.contains('hidden')) return;
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); endTour(); return; }
  if (e.target.closest?.('[contenteditable=true],input,textarea,select')) return; // beim Ausprobieren normal tippen
  if (e.key === 'ArrowRight') { e.stopPropagation(); e.preventDefault(); go(i + 1); }
  else if (e.key === 'ArrowLeft') { e.stopPropagation(); e.preventDefault(); go(i - 1); }
}
function go(n) {
  if (n < 0) return;
  if (n >= STEPS.length) { endTour(); return; }
  i = n; show();
}

// Die passende Ansicht hinter der Karte öffnen
function prepare(s) {
  if (s.view) { api.showView(s.view); return; }
  api.closeBoard();
  if (s.final && !phone()) api.showTab('scene');
  if (s.tab) { api.ensureSidebar(); api.showTab(s.tab); }
  else if (phone()) api.closeSidebar(); // auf dem Handy verdeckt sie sonst den Text
}
const target = () => { const s = STEPS[i]; return [].concat(s.sel || []).map($).find(visible) || null; };

function show() {
  const s = STEPS[i];
  prepare(s);
  const secs = s.sec == null ? null : h('div', { class: 'tour-secs' }, t('tourSections').map((name, k) => {
    const all = STEPS.filter(x => x.sec === k), at = STEPS.indexOf(all[0]);
    const done = k < s.sec ? 1 : k > s.sec ? 0 : (all.indexOf(s) + 1) / all.length;
    return h('button', { class: 'plain' + (k === s.sec ? ' on' : ''), 'aria-current': k === s.sec ? 'step' : null, onclick: () => go(at) },
      h('span', {}, name), h('i', {}, h('b', { style: { width: done * 100 + '%' } })));
  }));
  const next = (label, run) => h('button', { class: 'primary', onclick: run }, label);
  const foot = h('div', { class: 'tour-foot' }, s.final
    ? [h('button', { onclick: () => { endTour(); api.newProject && api.newProject(); } }, t('tourOwn')), h('span', { class: 'sp' }), next(t('tourBrowse'), () => endTour())]
    : i === 0
      ? [h('button', { class: 'plain', onclick: () => endTour() }, t('tourSkip')), h('span', { class: 'sp' }), next(t('tourStart'), () => go(1))]
      : [h('button', { class: 'plain', onclick: () => go(i - 1) }, t('synBack')), h('span', { class: 'sp' }), h('span', { class: 'tour-step' }, `${i} / ${STEPS.length - 2}`), next(t('tourNext'), () => go(i + 1))]);
  card.className = 'tour-card' + (s.img ? ' big' : '');
  card.replaceChildren(...[
    s.img ? h('img', { class: 'tour-img', src: s.img, alt: '', onload: place }) : null,
    h('button', { class: 'plain tour-x', title: t('tourEnd') + ' (Esc)', 'aria-label': t('tourEnd'), onclick: () => endTour() }, '×'),
    secs, h('h3', {}, t('tourSteps')[s.k][0]), h('p', {}, t('tourSteps')[s.k][1]), foot].filter(Boolean));
  timers.forEach(clearTimeout);
  const settle = () => { if (s.sec != null) target()?.scrollIntoView({ block: s.center ? 'center' : 'nearest' }); place(); };
  settle();
  timers = [60, 250, 700].map(ms => setTimeout(settle, ms)); // Ansichten bauen sich teils verzögert auf
  timers.push(setTimeout(() => card?.querySelector('button.primary')?.focus({ preventScroll: true }), 80));
}

function place() {
  if (!root) return;
  const el = target();
  const vw = innerWidth, vh = innerHeight, gap = 14;
  const cw = Math.min(STEPS[i].img ? 460 : 380, vw - 24);
  card.style.width = cw + 'px';
  const ch = card.offsetHeight;
  const put = (left, top) => Object.assign(card.style, { left: Math.max(12, Math.min(vw - cw - 12, left)) + 'px', top: Math.max(12, Math.min(vh - ch - 12, top)) + 'px' });
  if (!el) {
    Object.assign(spot.style, { left: vw / 2 + 'px', top: vh / 2 + 'px', width: '0px', height: '0px' });
    put((vw - cw) / 2, (vh - ch) / 2);
    return;
  }
  const r = el.getBoundingClientRect(), pad = 6;
  const l = Math.max(4, r.left - pad), top = Math.max(4, r.top - pad), rt = Math.min(vw - 4, r.right + pad), b = Math.min(vh - 4, r.bottom + pad);
  Object.assign(spot.style, { left: l + 'px', top: top + 'px', width: Math.max(0, rt - l) + 'px', height: Math.max(0, b - top) + 'px' });
  if (phone()) { put(12, (top + b) / 2 > vh * .55 && top > ch + 24 ? 12 : vh); return; }        // Karte unten, bei Zielen am unteren Rand oben
  if (rt - l > vw * .5 && b - top > vh * .4) put(rt - cw - 18, b - ch - 18);                  // große Fläche: Ecke unten rechts
  else if (b - top > vh * .4) put(l > vw / 2 ? l - cw - gap : rt + gap, Math.min(top + 40, vh)); // hohe Leiste: daneben
  else if (b + gap + ch < vh) put((l + rt) / 2 - cw / 2, b + gap);                          // darunter
  else if (top - gap - ch > 0) put((l + rt) / 2 - cw / 2, top - gap - ch);                      // darüber
  else put(l > vw / 2 ? l - cw - gap : rt + gap, (top + b) / 2 - ch / 2);                     // daneben
}
