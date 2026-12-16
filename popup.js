// Detailansicht für Figur / Ort / Gegenstand
import { t } from './i18n.js';
import { state, emit, saveMeta, entity, passagesFor, usedInChapters, chapterLabel, deleteEntity, PALETTE } from './store.js';
import { h, icon, openModal, closeModal, dialog, confirmBox } from './ui.js';
import { sourcesPanel, coverUrl } from './sources.js';
import { fileDrop } from './dnd.js';

let api = {};
export function setPopupApi(a) { api = a; }

// Baut die Detailansicht; ctx.close() schließt den Behälter (Fenster oder Detailbereich),
// ctx.board: true, wenn sie im Konzeptionsbereich steckt; ctx.showOnBoard(id) / ctx.boardLabel optional
export function entityView(id, ctx) {
  const e = entity(id); if (!e) return null;
  const closeModal = ctx.close;
  const changed = () => { saveMeta(null, 'bibel'); emit('meta'); };
  const nameIn = h('input', { class: 'h', value: e.name, oninput: (ev) => { e.name = ev.target.value; saveMeta('name:' + e.id, 'bibel'); }, onchange: changed });
  const typeSel = h('select', { onchange: (ev) => {
    e.type = ev.target.value;
    if (e.type === 'location' && !state.project.locationsOrder.includes(e.id)) state.project.locationsOrder.push(e.id);
    if (e.type !== 'location') state.project.locationsOrder = state.project.locationsOrder.filter(x => x !== e.id);
    changed();
  } }, ...[['character', 'character'], ['location', 'place'], ['item', 'item']].map(([v, l]) => h('option', { value: v, selected: e.type === v }, t(l))));

  const swatches = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '5px' } });
  const drawSw = () => { swatches.innerHTML = ''; for (const c of PALETTE) swatches.append(h('span', { style: { width: '20px', height: '20px', borderRadius: '50%', background: c, cursor: 'pointer', outline: e.color === c ? '2px solid var(--strong)' : 'none', outlineOffset: '2px' }, onclick: () => { e.color = c; drawSw(); changed(); } })); };
  drawSw();

  const used = usedInChapters(e.id);
  const ps = passagesFor(e.id);
  const usedBox = h('div');
  for (const c of used) {
    const cnt = ps.filter(p => p.chapterId === c.id).length;
    const roles = [];
    if (c.locationId === e.id) roles.push(t('location'));
    if (c.present.includes(e.id)) roles.push(t('present'));
    if (c.appearing.includes(e.id)) roles.push(t('appearing'));
    if (state.project.markers.some(m => m.entityId === e.id && m.chapterId === c.id)) roles.push('Board');
    usedBox.append(h('div', { class: 'item', style: { display: 'flex', gap: '8px', padding: '6px 2px', borderBottom: '1px solid var(--line)', cursor: 'pointer' }, onclick: () => { closeModal(); api.openChapter(c.id); } },
      h('span', { style: { flex: 1 } }, chapterLabel(c.id)),
      h('span', { class: 'muted small' }, [roles.join(', '), cnt ? `${cnt} ¶` : ''].filter(Boolean).join(' · '))));
  }
  if (!used.length) usedBox.append(h('div', { class: 'muted' }, '–'));

  const passBox = h('div', { style: { marginTop: '8px' } });
  for (const p of ps.slice(0, 40)) {
    passBox.append(h('div', { class: 'passage ' + (p.status === 'open' ? 'open' : '') },
      h('div', { class: 'meta' }, h('a', { onclick: () => { closeModal(); api.gotoPara(p.chapterId, p.paraIndex); } }, `${chapterLabel(p.chapterId)} · ¶ ${p.paraIndex + 1}`), p.speech ? t('speaks') : ''),
      p.text.length > 260 ? p.text.slice(0, 260) + ' …' : p.text));
  }

  const body = [
    h('div', { class: 'opt' },
      h('span', { class: 'muted' }, 'Typ'), typeSel,
      h('span', { class: 'muted' }, t('color')), swatches,
      h('span', { class: 'muted' }, t('aliases')), h('input', { value: e.aliases.join(', '), onchange: (ev) => { e.aliases = ev.target.value.split(',').map(s => s.trim()).filter(Boolean); changed(); } })),
    h('div', { class: 'lbl' }, t('description')),
    h('textarea', { rows: 4, oninput: (ev) => { e.description = ev.target.value; saveMeta('desc:' + e.id, 'bibel'); } }, e.description || ''),
    h('div', { class: 'lbl' }, e.type === 'character' ? t('nextSteps') : t('notes')),
    h('textarea', { rows: 3, oninput: (ev) => { e.notes = ev.target.value; saveMeta('notes:' + e.id, 'bibel'); } }, e.notes || ''),
    sourcesPanel(e),
    h('div', { class: 'lbl' }, t('usedIn')), usedBox,
    h('div', { class: 'lbl' }, `${t('passages')} (${ps.length})`), passBox
  ];
  const foot = [
    h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (await confirmBox(t('deleteEntityQ'), t('delete'))) { deleteEntity(e.id); closeModal(); emit('meta'); } } }, t('delete')),
    ctx.board ? null : h('button', { onclick: () => { closeModal(); api.showInBible(e.id); } }, t('passages')),
    h('button', { onclick: () => { if (ctx.showOnBoard) ctx.showOnBoard(e.id); else { closeModal(); api.openBoard({ highlight: e.id }); } } }, (ctx.boardLabel || t('showOnBoard')) + ' ↗')
  ];
  const cover = h('img', { class: 'hidden', style: { width: '44px', height: '44px', objectFit: 'cover', borderRadius: '50%', flex: 'none', border: '2px solid ' + e.color } });
  coverUrl(e).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); dot.classList.add('hidden'); } });
  const dot = h('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: e.color, flex: 'none' } });
  const title = h('div', { class: 'row', style: { flex: 1 } }, cover, dot, nameIn);
  return { e, title, body, foot };
}

export function openEntity(id) {
  const v = entityView(id, { close: closeModal }); if (!v) return;
  openModal(fileDrop(dialog({ title: v.title, body: v.body, foot: v.foot }), () => v.e), { onClose: () => { saveMeta(false); emit('meta'); } });
}
