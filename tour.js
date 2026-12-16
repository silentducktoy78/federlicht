// Geführter Rundgang durch Federlicht (vor allem für das Demo-Projekt)
import { h } from './ui.js';

let api = {};
export function setTourApi(a) { api = a; }

const $ = (s) => document.querySelector(s);
const visible = (el) => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;

let suppress = false;
function closeViews() {
  suppress = true;
  const geo = $('#geo'); if (geo && !geo.classList.contains('hidden')) $('#geoClose')?.click();
  for (let i = 0; i < 3; i++) {
    const open = !$('#modal').classList.contains('hidden') || !$('#board').classList.contains('hidden');
    if (!open) break;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  suppress = false;
}

const STEPS = [
  { title: 'Willkommen bei Federlicht',
    text: 'Das hier ist ein fertig vorbereitetes Projekt: Jules Vernes „Reise um die Erde in 80 Tagen“ mit Kapiteln, Figuren, Orten, Kommentaren und einer Karte. Probier alles aus. Deine Änderungen bleiben nur in diesem Browser.' },
  { sel: '#editorWrap', title: 'Die Schreibfläche',
    text: 'Schlicht wie ein E-Book-Reader. Namen von Figuren, Orten und Gegenständen aus dem Projekt werden im Text dezent markiert, zum Beispiel „Passepartout“ oder „Reformclub“.' },
  { sel: '#sidebar', title: 'Die Seitenleiste',
    text: 'Hier siehst du, wer in der Szene vorkommt, die Steckbriefe aller Figuren und Orte, Kommentare und das Inhaltsverzeichnis. Mit F2 blendest du sie aus, wenn du nur schreiben willst.',
    before: () => api.ensureSidebar && api.ensureSidebar() },
  { sel: '#tabs button:nth-child(3)', title: 'Notizen: Kommentare und Aufgaben',
    text: 'Kommentare hängen an Textstellen. #tags werden erkannt, aus #todo wird eine Aufgabe. Auch Claude kann direkt ins Projekt kommentieren, ein paar Beispiele sind schon drin.',
    action: 'Kommentare zeigen', run: () => api.showTab && api.showTab('comments'), stay: true },
  { sel: '#bToc', title: 'Kapitel',
    text: 'Das Inhaltsverzeichnis mit allen 37 Kapiteln. Die ersten drei stehen im Volltext (in der Rechtschreibung von 1875), die übrigen als Inhaltsangabe. Dort kannst du einfach weiterschreiben.',
    action: 'Kapitel zeigen', run: () => $('#bToc').click(), stay: true },
  { sel: '#bArc', title: 'Story Arc',
    text: 'Die Spannungskurve der Geschichte: jedes Kapitel ein Punkt, den du ziehen kannst. Darunter die Fäden von der Vorbereitung zur Einlösung, etwa die Wette. Unter „Begegnungen“ siehst du, wer wann wem begegnet.',
    action: 'Board öffnen', run: () => $('#bArc').click() },
  { sel: '#bGeo', title: 'Kartenmodul',
    text: 'Die ganze Route auf einer echten Karte, Etappe für Etappe. Federlicht schätzt die Reisezeit nach Fortbewegungsmittel und Gelände: Dampfer, Eisenbahn, Elefant, Segelschlitten.',
    action: 'Karte öffnen', run: () => $('#bGeo').click() },
  { sel: '#bRead', title: 'Vorlesen und Diktat',
    text: 'Lass dir den Text vorlesen (F5), um holprige Sätze zu hören. Das Mikrofon daneben startet das Diktat über die Spracherkennung des Browsers.' },
  { sel: '#bStats', title: 'Ziele und Statistik',
    text: 'Tagesziel, Schreibsitzungen und Fortschritt. Oben in der Leiste siehst du, wie viele Wörter heute schon dazugekommen sind.' },
  { sel: '#bExport', title: 'Export',
    text: 'Das ganze Projekt oder ein Kapitel als Word-Datei oder Markdown, zum Weitergeben, Drucken oder Einreichen.' },
  { sel: '#bOptions', title: 'Optionen',
    text: 'Schrift, Größe, Zeilenabstand, hell oder dunkel, Fokus- und Schreibmaschinenmodus. Federlicht passt sich dir an.' },
  { title: 'Bereit für deine eigene Geschichte?',
    text: 'Ein neues Projekt kann in einem Ordner auf deinem Rechner liegen oder direkt in deinem OneDrive. Die Demo bleibt erhalten und lässt sich jederzeit zurücksetzen.',
    final: true },
];

let i = 0, root = null, spot = null, card = null, pill = null;

export function startTour(at = 0) {
  endTour(true);
  i = at;
  root = h('div', { id: 'tour' });
  spot = h('div', { class: 'tour-spot' });
  card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite' });
  root.append(spot, card);
  document.body.append(root);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  show();
}
export function endTour(silent = false) {
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  root?.remove(); pill?.remove(); root = spot = card = pill = null;
  if (!silent) { try { localStorage.setItem('federlicht-tour-done', '1'); } catch {} }
}
export const tourDone = () => { try { return localStorage.getItem('federlicht-tour-done') === '1'; } catch { return false; } };

function onKey(e) {
  if (!root || suppress) return;
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); endTour(); }
  else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !e.target.closest?.('[contenteditable=true],input,textarea'))) { e.stopPropagation(); e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft') { e.stopPropagation(); e.preventDefault(); go(-1); }
}
function go(d) {
  const n = i + d;
  if (n < 0) return;
  if (n >= STEPS.length) { endTour(); return; }
  i = n; show();
}

function show() {
  const s = STEPS[i];
  if (s.before) s.before();
  card.innerHTML = '';
  const dots = h('div', { class: 'tour-dots' });
  STEPS.forEach((_, k) => dots.append(h('span', { class: k === i ? 'on' : '' })));
  const foot = h('div', { class: 'tour-foot' });
  if (s.final) {
    foot.append(
      h('button', { onclick: () => { endTour(); api.newProject && api.newProject(); } }, 'Eigenes Projekt anlegen'),
      h('button', { class: 'primary', onclick: () => endTour() }, 'Weiter in der Demo stöbern'));
  } else {
    foot.append(...[
      i > 0 ? h('button', { onclick: () => go(-1) }, 'Zurück') : null,
      h('span', { style: { flex: 1 } }),
      s.action ? h('button', { onclick: () => tryIt(s) }, s.action) : null,
      h('button', { class: 'primary', autofocus: true, onclick: () => go(1) }, i === 0 ? 'Rundgang starten' : 'Weiter')].filter(Boolean));
  }
  card.append(h('button', { class: 'plain tour-x', title: 'Rundgang beenden (Esc)', 'aria-label': 'Rundgang beenden', onclick: () => endTour() }, '×'),
    h('div', { class: 'tour-step' }, `${i + 1} / ${STEPS.length}`), h('h3', {}, s.title), h('p', {}, s.text), foot, dots);
  requestAnimationFrame(place);
  setTimeout(() => card?.querySelector('button.primary')?.focus(), 50);
}

// Funktion ausprobieren: Rundgang pausiert, eine kleine Leiste holt ihn zurück
function tryIt(s) {
  s.run();
  if (s.stay) { setTimeout(place, 120); return; }
  root.classList.add('hidden');
  pill = h('div', { id: 'tour-pill' },
    h('span', {}, `Rundgang ${i + 1}/${STEPS.length} pausiert`),
    h('button', { class: 'primary', onclick: () => { closeViews(); pill?.remove(); pill = null; if (!root) return; root.classList.remove('hidden'); go(1); } }, 'Weiter im Rundgang'),
    h('button', { class: 'plain', onclick: () => endTour() }, '×'));
  document.body.append(pill);
}

function place() {
  if (!root || root.classList.contains('hidden')) return;
  const s = STEPS[i];
  const el = s.sel ? document.querySelector(s.sel) : null;
  const vw = innerWidth, vh = innerHeight;
  const cw = Math.min(380, vw - 24);
  card.style.width = cw + 'px';
  if (!visible(el)) {
    Object.assign(spot.style, { left: vw / 2 + 'px', top: vh / 2 + 'px', width: '0px', height: '0px' });
    const ch = card.offsetHeight;
    Object.assign(card.style, { left: (vw - cw) / 2 + 'px', top: Math.max(12, (vh - ch) / 2) + 'px' });
    return;
  }
  const r = el.getBoundingClientRect(); const pad = 6;
  const sr = { l: Math.max(4, r.left - pad), t: Math.max(4, r.top - pad), w: Math.min(vw - 8, r.width + pad * 2), h: Math.min(vh - 8, r.height + pad * 2) };
  Object.assign(spot.style, { left: sr.l + 'px', top: sr.t + 'px', width: sr.w + 'px', height: sr.h + 'px' });
  const ch = card.offsetHeight;
  let top, left;
  if (sr.t + sr.h + 12 + ch < vh) top = sr.t + sr.h + 12;          // darunter
  else if (sr.t - 12 - ch > 0) top = sr.t - 12 - ch;               // darüber
  else top = Math.max(12, (vh - ch) / 2);                           // daneben
  if (top === Math.max(12, (vh - ch) / 2) && sr.w > vw * 0.5) left = sr.l + sr.w - cw - 16;
  else left = sr.l + sr.w / 2 - cw / 2;
  if (sr.w < vw * 0.5 && top === Math.max(12, (vh - ch) / 2)) left = sr.l > vw / 2 ? sr.l - cw - 16 : sr.l + sr.w + 16;
  left = Math.max(12, Math.min(vw - cw - 12, left));
  Object.assign(card.style, { left: left + 'px', top: top + 'px' });
}
