// Papierkorb (papierkorb.json): gelöschte Kapitel und Elemente mit allem, was zum Zurückholen nötig ist.
// Ein Eintrag bleibt liegen, bis er zurückgeholt oder endgültig gelöscht wird.
import { t, locale } from './i18n.js';
import { state, emit, uid, saveMeta, saveComments, saveGlossary, flushAll, chapter, entity, countWords, mdToPlainParas, deleteChapter, deleteEntity } from './store.js';
import { h, icon, toast, toastUndo, openModal, dialog, confirmBox, typeName } from './ui.js';

let api = {};
export function setTrashApi(a) { api = a; }

const clone = (v) => JSON.parse(JSON.stringify(v));
const LISTS = { chapter: ['markers', 'comments', 'events', 'threads', 'before'], entity: ['markers', 'manualLinks', 'rejected', 'chapters', 'relations', 'events', 'figures', 'rules', 'threads', 'glossary', 'comments', 'origins'] };
export function normalizeTrash(raw) {
  const items = (raw && Array.isArray(raw.items) ? raw.items : []).filter(x => x && x.id && (x.kind === 'chapter' ? Array.isArray(x.chapters) && x.chapters.length : x.kind === 'entity' && x.entity));
  for (const x of items) { for (const k of LISTS[x.kind]) x[k] = x[k] || []; if (x.kind === 'chapter') x.texts = x.texts || {}; }
  return items;
}
const countText = () => state.trash.length ? String(state.trash.length) : '';
function saveTrash() { for (const n of document.querySelectorAll('.trashbtn .n')) n.textContent = countText(); return window.api.saveTrash({ version: 1, items: state.trash }); }

// Eintrag, in dem ein gelöschtes Kapitel (auch ein Abschnitt) bzw. Element liegt
const binOfChapter = (id) => state.trash.find(x => x.kind === 'chapter' && x.chapters.some(c => c.id === id));
const binOfEntity = (id) => state.trash.find(x => x.kind === 'entity' && x.entity.id === id);
const anyChapter = (id) => { const b = binOfChapter(id); return chapter(id) || (b && b.chapters.find(c => c.id === id)); };

// ---------- Hineinlegen ----------
export function trashChapter(id) {
  const p = state.project, arc = p.arc || {};
  const list = p.chapters.filter(c => c.id === id || c.parent === id), ids = list.map(c => c.id), has = (x) => ids.includes(x);
  if (!list.length) return null;
  const at = p.chapters.indexOf(list[0]);
  const x = {
    id: uid('t'), kind: 'chapter', title: list[0].title || '', deleted: new Date().toISOString(),
    prevId: at > 0 ? p.chapters[at - 1].id : null, chapters: clone(list), texts: Object.fromEntries(ids.map(i => [i, state.texts[i] || ''])),
    markers: clone(p.markers.filter(m => has(m.chapterId))),
    comments: state.comments.filter(c => has(c.chapterId)).map(c => ({ id: c.id, chapterId: c.chapterId, paraIndex: c.paraIndex ?? null })),
    events: ((p.cast || {}).events || []).filter(e => has(e.chapterId)).map(e => ({ id: e.id, chapterId: e.chapterId })),
    threads: (arc.threads || []).flatMap(th => ['from', 'to'].filter(k => th[k] && has(th[k].chapterId)).map(k => ({ id: th.id, side: k, value: clone(th[k]) }))),
    before: (arc.rules || []).filter(r => has(r.before)).map(r => ({ id: r.id, chapterId: r.before }))
  };
  state.trash.unshift(x);
  saveTrash(); // zuerst in den Papierkorb schreiben, erst danach die Textdateien entfernen
  deleteChapter(id);
  flushAll();
  return x;
}

export function trashEntity(id) {
  const e = entity(id); if (!e) return null;
  const p = state.project, cast = p.cast || {}, arc = p.arc || {};
  const inChapter = (c) => ({ id: c.id, present: c.present.indexOf(id), appearing: c.appearing.indexOf(id), location: c.locationId === id, pov: c.pov === id, goals: clone((c.goals || []).filter(g => g.entityId === id)) });
  const x = {
    id: uid('t'), kind: 'entity', type: e.type, title: e.name, deleted: new Date().toISOString(), entity: clone(e), order: p.locationsOrder.indexOf(id),
    markers: clone(p.markers.filter(m => m.entityId === id || m.locationId === id)),
    manualLinks: clone(p.manualLinks.filter(m => m.entityId === id)), rejected: p.rejected.filter(r => r.startsWith(id + '|')),
    chapters: p.chapters.map(inChapter).filter(used),
    relations: clone((cast.relations || []).filter(r => r.a === id || r.b === id)),
    events: (cast.events || []).filter(v => (v.people || []).includes(id) || v.locationId === id).map(v => ({ id: v.id, person: (v.people || []).includes(id), location: v.locationId === id })),
    layout: cast.layout && cast.layout[id] ? clone(cast.layout[id]) : null,
    figures: clone(((cast.board || {}).items || []).filter(i => i.type === 'figure' && i.ref === id)),
    rules: clone((arc.rules || []).filter(r => r.a === id || r.b === id)),
    threads: (arc.threads || []).filter(th => th.entityId === id).map(th => th.id),
    glossary: state.glossary.filter(g => (g.refs || []).includes(id)).map(g => g.id),
    comments: state.comments.filter(c => (c.entityIds || []).includes(id)).map(c => c.id),
    origins: p.entities.filter(o => o.profile && o.profile.origin === id).map(o => o.id)
  };
  state.trash.unshift(x);
  saveTrash();
  deleteEntity(id);
  flushAll();
  return x;
}
const used = (r) => r.present >= 0 || r.appearing >= 0 || r.location || r.pov || r.goals.length > 0;

// ---------- Zurückholen ----------
// Hängt etwas zusätzlich an einem anderen Eintrag im Papierkorb, wandert es dorthin und kommt mit ihm zurück
const add = (list, v) => { if (!list.some(o => o.id === v.id)) list.push(v); };
function placeMarker(m) {
  const bin = (!chapter(m.chapterId) && binOfChapter(m.chapterId)) || (!entity(m.entityId) && binOfEntity(m.entityId)) || (m.locationId && !entity(m.locationId) && binOfEntity(m.locationId));
  if (bin) add(bin.markers, m);
  else if (chapter(m.chapterId) && entity(m.entityId)) add(state.project.markers, m.locationId && !entity(m.locationId) ? { ...m, locationId: null } : m);
}
function placePair(kind, list, r) { // Beziehung oder Voraussetzung: braucht beide Figuren
  const missing = [r.a, r.b].find(i => !entity(i));
  if (!missing) add(list, r); else { const bin = binOfEntity(missing); if (bin) add(bin[kind], r); }
}
const insertAt = (list, v, i) => { if (!list.includes(v)) list.splice(Math.min(i, list.length), 0, v); };

function restoreChapter(x) {
  const p = state.project, arc = p.arc || {};
  // Gibt es ein Kapitel schon wieder (z. B. aus einer Sicherung), entsteht eine zweite Fassung statt etwas zu überschreiben
  const map = {}; for (const c of x.chapters) map[c.id] = chapter(c.id) ? uid('k') : c.id;
  const list = clone(x.chapters);
  for (const c of list) {
    const old = c.id; c.id = map[old]; if (map[old] !== old) delete c.folder;
    if (c.parent) c.parent = map[c.parent] || (chapter(c.parent) && !chapter(c.parent).parent ? c.parent : null);
    state.texts[c.id] = x.texts[old] || '';
    window.api.saveText(c.id, state.texts[c.id]);
    cleanChapter(c);
  }
  // an die alte Stelle: hinter den damaligen Vorgänger; ein ganzes Kapitel nie mitten in die Abschnitte eines anderen
  const chs = p.chapters, first = list[0];
  let i = x.prevId ? chs.findIndex(c => c.id === x.prevId) + 1 : 0;
  if (x.prevId && !i) i = chs.length;
  if (first.parent) {
    const from = chs.findIndex(c => c.id === first.parent) + 1; let to = from; while (to < chs.length && chs[to].parent === first.parent) to++;
    if (i < from || i > to) i = to;
  } else while (i < chs.length && chs[i].parent) i++;
  chs.splice(i, 0, ...list);
  for (const m of x.markers) placeMarker({ ...m, chapterId: map[m.chapterId] || m.chapterId });
  for (const r of x.comments) { const c = state.comments.find(o => o.id === r.id); if (c && !c.chapterId) { c.chapterId = map[r.chapterId]; c.paraIndex = r.paraIndex; } }
  for (const r of x.events) { const v = ((p.cast || {}).events || []).find(o => o.id === r.id); if (v && !v.chapterId) v.chapterId = map[r.chapterId]; }
  for (const r of x.threads) { const th = (arc.threads || []).find(o => o.id === r.id); if (th && !(th[r.side] && th[r.side].chapterId)) th[r.side] = { ...r.value, chapterId: map[r.value.chapterId] }; }
  const rules = [...(arc.rules || []), ...state.trash.flatMap(b => b.rules || [])];
  for (const r of x.before) for (const o of rules) if (o.id === r.id && !o.before) o.before = map[r.chapterId];
  return list[0].id;
}
// Verweise auf inzwischen gelöschte Elemente aus dem Kapitel nehmen; liegen sie im Papierkorb, dort vermerken
function cleanChapter(c) {
  const gone = new Set([...c.present, ...c.appearing, c.locationId, c.pov, ...(c.goals || []).map(g => g.entityId)].filter(i => i && !entity(i)));
  for (const id of gone) {
    const bin = binOfEntity(id), r = { id: c.id, present: c.present.indexOf(id), appearing: c.appearing.indexOf(id), location: c.locationId === id, pov: c.pov === id, goals: (c.goals || []).filter(g => g.entityId === id) };
    if (bin) { bin.chapters = bin.chapters.filter(o => o.id !== c.id); bin.chapters.push(r); }
    c.present = c.present.filter(i => i !== id); c.appearing = c.appearing.filter(i => i !== id);
    if (r.location) c.locationId = null; if (r.pov) delete c.pov; if (c.goals) c.goals = c.goals.filter(g => g.entityId !== id);
  }
}

function restoreEntity(x) {
  const p = state.project, id = x.entity.id;
  if (entity(id)) { // gibt es schon wieder: als eigene Fassung daneben legen, ohne fremde Verknüpfungen
    const e = clone(x.entity); e.id = uid(e.type[0]); delete e.folder; p.entities.push(e); if (e.type === 'location') p.locationsOrder.push(e.id);
    return e.id;
  }
  const e = clone(x.entity);
  if (e.profile && e.profile.origin && !entity(e.profile.origin)) { const bin = binOfEntity(e.profile.origin); if (bin && !bin.origins.includes(id)) bin.origins.push(id); e.profile.origin = null; }
  p.entities.push(e);
  if (e.type === 'location') insertAt(p.locationsOrder, id, x.order < 0 ? p.locationsOrder.length : x.order);
  for (const m of x.markers) placeMarker(m);
  for (const m of x.manualLinks) if (!p.manualLinks.some(o => o.entityId === m.entityId && o.chapterId === m.chapterId && o.key === m.key)) p.manualLinks.push(m);
  for (const r of x.rejected) if (!p.rejected.includes(r)) p.rejected.push(r);
  for (const r of x.chapters) {
    const c = anyChapter(r.id); if (!c) continue;
    if (r.present >= 0) insertAt(c.present, id, r.present);
    if (r.appearing >= 0) insertAt(c.appearing, id, r.appearing);
    if (r.location && !c.locationId) c.locationId = id;
    if (r.pov && !c.pov) c.pov = id;
    if (r.goals.length) { c.goals = c.goals || []; for (const g of r.goals) if (!c.goals.some(o => JSON.stringify(o) === JSON.stringify(g))) c.goals.push(g); }
  }
  if (p.cast) {
    p.cast.relations = p.cast.relations || [];
    for (const r of x.relations) placePair('relations', p.cast.relations, r);
    for (const r of x.events) { const v = (p.cast.events || []).find(o => o.id === r.id); if (!v) continue; if (r.person) { v.people = v.people || []; if (!v.people.includes(id)) v.people.push(id); } if (r.location && !v.locationId) v.locationId = id; }
    if (x.layout) { p.cast.layout = p.cast.layout || {}; p.cast.layout[id] = x.layout; }
    if (x.figures.length && p.cast.board) { p.cast.board.items = p.cast.board.items || []; for (const f of x.figures) add(p.cast.board.items, f); }
  }
  if (p.arc) {
    p.arc.rules = p.arc.rules || [];
    for (const r of x.rules) {
      if (r.before && !chapter(r.before)) { const bin = binOfChapter(r.before); if (bin) add(bin.before, { id: r.id, chapterId: r.before }); r.before = null; }
      placePair('rules', p.arc.rules, r);
    }
    for (const th of p.arc.threads || []) if (x.threads.includes(th.id) && !th.entityId) th.entityId = id;
  }
  for (const g of state.glossary) if (x.glossary.includes(g.id)) { g.refs = g.refs || []; if (!g.refs.includes(id)) g.refs.push(id); }
  for (const c of state.comments) if (x.comments.includes(c.id)) { c.entityIds = c.entityIds || []; if (!c.entityIds.includes(id)) c.entityIds.push(id); }
  for (const i of x.origins) { const o = entity(i) || (binOfEntity(i) || {}).entity; if (o && o.profile && !o.profile.origin) o.profile.origin = id; }
  return id;
}

export function restoreItem(tid) {
  const x = state.trash.find(o => o.id === tid); if (!x) return null;
  state.trash = state.trash.filter(o => o !== x);
  const id = x.kind === 'chapter' ? restoreChapter(x) : restoreEntity(x);
  saveMeta(); saveComments(false); saveGlossary(false);
  flushAll();     // erst das Projekt schreiben …
  saveTrash();    // … dann den Eintrag aus dem Papierkorb nehmen
  emit(x.kind === 'chapter' ? 'struct' : 'meta');
  return id;
}

// ---------- Bedienung ----------
export async function askDeleteChapter(c) {
  const subs = state.project.chapters.filter(o => o.parent === c.id).length;
  if (!await confirmBox(t('deleteChapterQ').replace('{n}', c.title || t('untitled')) + (subs ? ' ' + t('deleteChapterSubs').replace('{n}', subs) : ''), t('delete'))) return;
  const wasOpen = state.currentId; const x = trashChapter(c.id); if (!x) return;
  if (!chapter(state.currentId)) api.openChapter(state.project.chapters[0].id); // auch wenn der offene Text ein Abschnitt davon war
  emit('struct');
  toastUndo(t('trashed').replace('{n}', x.title || t('untitled')), () => { if (!restoreItem(x.id)) return; if (x.chapters.some(o => o.id === wasOpen) && chapter(wasOpen)) api.openChapter(wasOpen); });
}
export async function askDeleteEntity(e, after = () => {}) {
  if (!await confirmBox(t('deleteEntityQ').replace('{n}', e.name), t('delete'))) return;
  const x = trashEntity(e.id); if (!x) return;
  after(); emit('meta');
  toastUndo(t('trashed').replace('{n}', x.title), () => restoreItem(x.id));
}

export function trashButton() {
  return h('button', { class: 'plain small trashbtn', title: t('trashHint'), onclick: openTrash }, h('span', { html: icon('trash') }), t('trash'), h('span', { class: 'n' }, countText()));
}
export function openTrash() {
  const box = h('div', { class: 'trashlist' }), foot = h('div', { class: 'row', style: { width: '100%' } });
  const when = (d) => new Date(d).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const draw = () => {
    box.innerHTML = ''; foot.innerHTML = '';
    if (!state.trash.length) box.append(h('p', { class: 'muted' }, t('trashEmpty')));
    for (const x of state.trash) {
      const ch = x.kind === 'chapter', text = ch ? x.chapters.map(c => mdToPlainParas(x.texts[c.id] || '').join('\n\n')).filter(s => s.trim()).join('\n\n') : [x.entity.description, x.entity.notes].filter(Boolean).join('\n\n');
      const info = [ch ? t(x.chapters[0].parent ? 'section' : 'chapter') : typeName(x.type), ch && x.chapters.length > 1 ? t('trashSubs').replace('{n}', x.chapters.length - 1) : '', ch ? `${countWords(text)} ${t('words')}` : '', when(x.deleted)].filter(Boolean).join(' · ');
      box.append(h('div', { class: 'trashitem' },
        h('div', { class: 'ti' }, h('b', {}, x.title || t('untitled')), h('div', { class: 'muted small' }, info),
          text.trim() ? h('details', {}, h('summary', { class: 'small' }, t('trashRead')), h('div', { class: 'tt' }, text)) : null),
        h('button', { class: 'small', onclick: () => { const id = restoreItem(x.id); draw(); toast(t('trashRestored').replace('{n}', x.title || t('untitled'))); if (id && ch && !chapter(state.currentId)) api.openChapter(id); } }, t('trashRestore')),
        h('button', { class: 'plain', title: t('trashPurge'), 'aria-label': t('trashPurge'), html: icon('close'), onclick: async () => { if (await confirmBox(t('trashPurgeQ').replace('{n}', x.title || t('untitled')), t('trashPurge'))) { state.trash = state.trash.filter(o => o !== x); saveTrash(); emit('meta'); draw(); } } })));
    }
    if (state.trash.length) foot.append(h('button', { class: 'danger', onclick: async () => { if (await confirmBox(t('trashClearQ').replace('{n}', state.trash.length), t('trashClear'))) { state.trash = []; saveTrash(); emit('meta'); draw(); } } }, t('trashClear')));
  };
  draw();
  openModal(dialog({ title: t('trash'), body: [h('p', { class: 'muted small', style: { marginTop: 0, lineHeight: 1.5 } }, t('trashInfo')), box], foot: [foot] }));
}
