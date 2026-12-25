// Kleine UI-Bausteine: Icons, Elemente, Dialoge, Kontextmenü, Auswahlliste
import { t } from './i18n.js';
import { state, entitiesOf, newEntity } from './store.js';

const ICONS = {
  full: '<path d="M14 4h6v6"/><path d="M20 4l-6 6"/><path d="M10 20H4v-6"/><path d="M4 20l6-6"/>',
  unfull: '<path d="M20 10h-6V4"/><path d="M14 10l6-6"/><path d="M4 14h6v6"/><path d="M10 14l-6 6"/>',
  coffee: '<path d="M5 10h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8.5 7c-1-1.2 1-1.8 0-3"/><path d="M12.5 7c-1-1.2 1-1.8 0-3"/>',
  focus: '<circle cx="12" cy="12" r="3"/><path d="M4 8V5a1 1 0 0 1 1-1h3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M8 20H5a1 1 0 0 1-1-1v-3"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  import: '<path d="M12 4v10"/><path d="M8 10l4 4 4-4"/><path d="M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
  pinboard: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h4v4H7z"/><path d="M14 9h3"/><path d="M14 13h3"/><path d="M7 16h10"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/>',
  arc: '<line x1="3" y1="18" x2="21" y2="18"/><rect x="4" y="5" width="5" height="4" rx="1"/><rect x="11" y="9" width="5" height="4" rx="1"/><rect x="16" y="4" width="5" height="4" rx="1"/>',
  options: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.2" fill="var(--bg)"/><circle cx="15" cy="17" r="2.2" fill="var(--bg)"/>',
  export: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0"/><line x1="12" y1="17" x2="12" y2="21"/>',
  toc: '<line x1="5" y1="7" x2="19" y2="7"/><line x1="5" y1="12" x2="19" y2="12"/><line x1="9" y1="17" x2="19" y2="17"/>',
  close: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
  back: '<path d="M14 6l-6 6 6 6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  up: '<path d="M7 14l5-5 5 5"/>', down: '<path d="M7 10l5 5 5-5"/>',
  trash: '<path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 13h8l1-13"/>',
  lock: '<rect x="6" y="11" width="12" height="9" rx="1.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  unlock: '<rect x="6" y="11" width="12" height="9" rx="1.5"/><path d="M8.5 11V7a3.5 3.5 0 0 1 6.8-1.2"/>',
  edit: '<path d="M5 19h4L19 9l-4-4L5 15z"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>', next: '<path d="M9 6l6 6-6 6"/>',
  jump: '<path d="M7 17L17 7"/><path d="M9 7h8v8"/>',
  speaker: '<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4"/><path d="M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4"/><path d="M8 20h8"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.5-1.5L8 14"/>',
  note: '<path d="M5 4h14v10l-6 6H5z"/><path d="M13 20v-6h6"/>',
  text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  frame: '<rect x="3" y="5" width="18" height="14" rx="1" stroke-dasharray="3 2"/>',
  link: '<path d="M5 19L19 5"/><path d="M13 5h6v6"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  fit: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14"/><path d="M15 6v14"/>',
  timeline: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/><circle cx="8" cy="6" r="1.8" fill="currentColor"/><circle cx="15" cy="12" r="1.8" fill="currentColor"/><circle cx="11" cy="18" r="1.8" fill="currentColor"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.3"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="6" y="7" width="5" height="4" rx=".5"/><rect x="13" y="12" width="5" height="4" rx=".5"/><path d="M11 9l2 4"/>'
};
export function icon(n) { return `<svg class="i" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`; }

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

// ---------- Toast ----------
let toastTimer;
export function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden'); el.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { const el = $('#toast'); clearTimeout(toastTimer); el.style.opacity = 0; toastTimer = setTimeout(() => el.classList.add('hidden'), 300); }
// Der Knopf gilt nur für die letzte Löschung: sobald danach etwas anderes geschieht, verschwindet er
export function hideUndo() { if ($('#toast .undo')) hideToast(); }
// Hinweis mit „Rückgängig“: für kleine Löschungen, die keine Rückfrage brauchen
export function toastUndo(msg, undo, ms = 8000) {
  toast(msg, ms);
  $('#toast').append(h('button', { class: 'plain undo', onclick: () => { hideToast(); undo(); } }, t('undo')));
}

// ---------- Modal ----------
let modalStack = [];
export function openModal(dlg, { onClose } = {}) {
  hideCtx();
  const m = $('#modal');
  modalStack.push({ dlg, onClose });
  m.innerHTML = ''; m.append(dlg); m.classList.remove('hidden');
  m.onmousedown = (e) => { if (e.target === m) closeModal(); };
  setTimeout(() => { const f = dlg.querySelector('[autofocus]') || dlg.querySelector('input,textarea'); if (f) f.focus(); }, 20);
}
export function closeModal() {
  const top = modalStack.pop(); const m = $('#modal');
  if (top && top.onClose) top.onClose();
  if (modalStack.length) { m.innerHTML = ''; m.append(modalStack[modalStack.length - 1].dlg); }
  else { m.classList.add('hidden'); m.innerHTML = ''; }
}
export function modalOpen() { return modalStack.length > 0; }
export function dialog({ title, body, foot, cls = '' }) {
  return h('div', { class: 'dlg ' + cls },
    h('header', {}, typeof title === 'string' ? h('h2', {}, title) : title, h('button', { class: 'plain', html: icon('close'), onclick: closeModal })),
    h('div', { class: 'body' }, body), foot ? h('div', { class: 'foot' }, foot) : null);
}
export function confirmBox(text, okLabel = t('ok')) {
  return new Promise(res => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    openModal(dialog({ title: t('appName'), cls: 'small', body: h('p', { style: { lineHeight: 1.5 } }, text),
      foot: [h('button', { onclick: () => fin(false) }, t('cancel')), h('button', { class: 'danger', autofocus: true, onclick: () => fin(true) }, okLabel)] }),
      { onClose: () => { if (!done) { done = true; res(false); } } });
  });
}
// empty: true erlaubt das Leeren eines Felds (Ergebnis ''), sonst zählt leer wie Abbrechen (null)
export function prompt(title, value = '', ph = '', { empty = false } = {}) {
  return new Promise(res => {
    let done = false;
    const inp = h('input', { value, placeholder: ph, style: { width: '100%' }, autofocus: true });
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const take = () => fin(inp.value.trim() || (empty ? '' : null));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') take(); });
    openModal(dialog({ title, cls: 'small', body: inp, foot: [h('button', { onclick: () => fin(null) }, t('cancel')), h('button', { onclick: take }, t('ok'))] }),
      { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

export const typeName = (ty) => t(ty === 'location' ? 'place' : ty);

// ---------- Auswahlliste für Figuren/Orte/Gegenstände ----------
// types: ['character'] usw. Erlaubt neues Anlegen durch Tippen.
export function pickEntity({ title, types = ['character'], allowNew = true, exclude = [] }) {
  return new Promise(res => {
    let done = false, sel = 0, items = [];
    const inp = h('input', { placeholder: types.length === 1 && types[0] !== 'character' ? t('pickPh') : t('speakerPh'), style: { width: '100%' }, autofocus: true });
    const list = h('div', { class: 'opts' });
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const render = () => {
      const q = inp.value.trim().toLowerCase();
      items = types.flatMap(ty => entitiesOf(ty)).filter(e => !exclude.includes(e.id) && (!q || e.name.toLowerCase().includes(q) || e.aliases.some(a => a.toLowerCase().includes(q))));
      const opts = items.map(e => ({ e }));
      if (allowNew && q && !items.some(e => e.name.toLowerCase() === q)) for (const ty of types) opts.push({ create: inp.value.trim(), type: ty });
      sel = Math.min(sel, Math.max(0, opts.length - 1));
      list.innerHTML = '';
      opts.forEach((o, i) => list.append(h('div', { class: i === sel ? 'sel' : '', onmousedown: (ev) => { ev.preventDefault(); choose(o); } },
        o.e ? [h('span', { class: 'dot', style: { width: '8px', height: '8px', borderRadius: '50%', background: o.e.color, display: 'inline-block' } }), o.e.name, types.length > 1 ? h('span', { class: 'muted small' }, ' · ' + typeName(o.e.type)) : null]
          : [h('span', { class: 'muted' }, t('newAs').replace('{t}', typeName(o.type))), o.create])));
      list._opts = opts;
      const on = list.querySelector('.sel'); if (on) on.scrollIntoView({ block: 'nearest' });
    };
    const choose = (o) => { if (!o) return fin(null); if (o.e) return fin(o.e); fin(newEntity(o.type, o.create)); };
    inp.addEventListener('input', () => { sel = 0; render(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel++; render(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
      if (e.key === 'Enter') { e.preventDefault(); choose(list._opts[sel]); }
    });
    render();
    openModal(dialog({ title: title || t('speaker'), cls: 'small picker', body: [inp, list] }), { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

// ---------- Kontextmenü ----------
let ctxItems = [];
export function showCtx(x, y, items) {
  ctxItems = items;
  const el = $('#ctx'); el.innerHTML = '';
  for (const it of items) {
    if (it === '-') { el.append(h('div', { class: 'sep' })); continue; }
    if (it.header) { el.append(h('div', { class: 'hd' }, it.header)); continue; }
    el.append(h('div', { class: 'mi ' + (it.cls || ''), // stopPropagation: sonst schließt der Klick ein Untermenü, das run() gerade erst öffnet
      onmousedown: (e) => { e.preventDefault(); e.stopPropagation(); if (e.button !== 0) return; hideCtx(); it.run(); } },
      it.icon ? h('span', { html: icon(it.icon) }) : null,
      it.color ? h('span', { class: 'dot', style: { background: it.color } }) : null, it.label, it.key ? h('span', { class: 'key' }, it.key) : null));
  }
  el.classList.remove('hidden'); el.scrollTop = 0;
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  el.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
export function ctxShown() { return !$('#ctx').classList.contains('hidden'); }
export function prependCtx(items) { if (!ctxShown()) return; const r = $('#ctx').getBoundingClientRect(); showCtx(r.left, r.top, [...items, '-', ...ctxItems]); }
export function hideCtx() { $('#ctx').classList.add('hidden'); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctx')) hideCtx(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ctxShown()) { hideCtx(); e.preventDefault(); e.stopImmediatePropagation(); } }, true); // Esc schließt erst nur das Menü, nicht gleich das Board

export function entityChip(e, { onClick, onRemove, cls = '' } = {}) {
  return h('span', { class: 'chip ' + cls, title: e.description || '', onclick: (ev) => { if (!ev.target.classList.contains('x')) onClick && onClick(e); } },
    h('span', { class: 'dot', style: { background: e.color } }), e.name,
    onRemove ? h('span', { class: 'x', onclick: () => onRemove(e) }, '×') : null);
}
