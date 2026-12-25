// Seitenleiste
import { t, quoted } from './i18n.js';
import { state, emit, saveMeta, saveComments, chapter, entity, entitiesOf, entitiesInChapter, passagesFor, setPassageStatus, newEntity, chapterNumber, chapterLabel, chapterWords, newChapter, moveChapter, commentTags, addComment, uid, entityMatches } from './store.js';
import { tagFilterBar, passesTags, tagLine } from './tags.js';
import { $, h, icon, entityChip, pickEntity, confirmBox, prompt, toast, toastUndo, openModal, closeModal, dialog } from './ui.js';
import { sourcesPanel, chapterLinksList } from './sources.js';
import { fileDrop, noFileDrop } from './dnd.js';
import { askDeleteChapter, trashButton } from './trash.js';
import { renderGlossary, selectGlossary } from './glossary.js';

let tab = 'scene';
let bibleType = 'character';
let bibleSel = null;    // ausgewählte Figur in der Bibel-Übersicht
let bibleQuery = '';
const bibleTags = new Set();
const cf = { scope: 'chapter', status: 'open', tags: new Set(), author: 'all', cursor: -1 };
let api = {};
export function setSidebarApi(a) { api = a; }

const TABS = [['scene', 'scene'], ['bible', 'entities'], ['glossary', 'glossary'], ['comments', 'comments'], ['toc', 'chapters']];

export function showTab(name) { tab = name; renderSidebar(); }
export function currentTab() { return tab; }
export function showGlossaryEntry(id) { tab = 'glossary'; selectGlossary(id); renderSidebar(); }
export function showBibleEntity(id) { const e = entity(id); if (!e) return; tab = 'bible'; bibleType = e.type; bibleSel = id; renderSidebar(); }

export function renderSidebar() {
  const tabs = $('#tabs'); tabs.innerHTML = '';
  for (const [k, label] of TABS) tabs.append(h('button', { 'data-tab': k, class: tab === k ? 'on' : '', onclick: () => { tab = k; renderSidebar(); } }, t(label)));
  const b = $('#sbody');
  const st = b.scrollTop;
  const active = document.activeElement && b.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  const caret = active && document.activeElement.selectionStart != null ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  b.innerHTML = ''; noFileDrop(b); // jede Ansicht setzt ihr eigenes Ablageziel
  if (!state.project) return;
  if (tab === 'scene') renderScene(b);
  if (tab === 'bible') renderBible(b);
  if (tab === 'glossary') renderGlossary(b, renderSidebar);
  if (tab === 'comments') renderComments(b);
  if (tab === 'toc') renderToc(b);
  b.scrollTop = st;
  if (active) { const el = b.querySelector(`[data-k="${active}"]`); if (el) { el.focus(); if (caret && el.setSelectionRange) el.setSelectionRange(...caret); } }
}

// ---------- Kapitel / Szene ----------
function renderScene(b) {
  const c = chapter(state.currentId); if (!c) return;
  fileDrop(b, () => chapter(state.currentId));
  b.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
    h('div', { class: 'lbl' }, `${c.parent ? t('section') : t('chapter')} ${chapterNumber(c.id) || '–'} · ${chapterWords(c.id)} ${t('words')}`),
    h('label', { class: 'small muted', style: { display: 'flex', gap: '5px', alignItems: 'center' } }, h('input', { type: 'checkbox', checked: c.numbered !== false, onchange: (e) => { c.numbered = e.target.checked; saveMeta(); emit('struct'); } }), t('numbered'))));
  b.append(h('input', { 'data-k': 'title', value: c.title, style: { width: '100%', fontSize: '16px' }, oninput: (e) => { c.title = e.target.value; saveMeta('title:' + c.id, 'kapitel'); emit('title'); } }));
  b.append(h('div', { class: 'lbl' }, t('summary')));
  b.append(h('textarea', { 'data-k': 'summary', rows: 3, placeholder: t('summaryPh'), oninput: (e) => { c.summary = e.target.value; saveMeta('summary:' + c.id, 'kapitel'); } }, c.summary));

  b.append(h('div', { class: 'lbl' }, t('location')));
  const sel = h('select', { onchange: async (e) => {
    if (e.target.value === '__new') { const n = await prompt(t('place'), '', t('namePh')); if (n) { c.locationId = newEntity('location', n).id; } }
    else c.locationId = e.target.value || null;
    saveMeta(); emit('meta');
  } }, h('option', { value: '' }, t('noLocation')), ...entitiesOf('location').map(l => h('option', { value: l.id, selected: c.locationId === l.id }, l.name)), h('option', { value: '__new' }, '+ ' + t('place') + '…'));
  b.append(h('div', { class: 'row' }, sel));
  b.append(h('div', { class: 'lbl' }, t('chrono')));
  b.append(h('input', { 'data-k': 'chrono', value: c.chronoLabel || '', placeholder: t('chronoPh'), style: { width: '100%' }, oninput: (e) => { c.chronoLabel = e.target.value; saveMeta('chrono:' + c.id, 'kapitel'); } }));

  const people = (key, label) => {
    b.append(h('div', { class: 'lbl' }, label));
    const box = h('div');
    for (const id of c[key]) { const e = entity(id); if (e) box.append(fileDrop(entityChip(e, { onClick: () => api.openEntity(e.id), onRemove: () => { c[key] = c[key].filter(x => x !== id); saveMeta(); emit('meta'); } }), () => e)); }
    box.append(h('span', { class: 'chip dashed', onclick: async () => {
      const e = await pickEntity({ title: label, types: ['character', 'item'], exclude: c[key] });
      if (e) { c[key].push(e.id); const other = key === 'present' ? 'appearing' : 'present'; c[other] = c[other].filter(x => x !== e.id); saveMeta(); emit('meta'); }
    } }, t('addPerson')));
    b.append(box);
  };
  people('present', t('present'));
  people('appearing', t('appearing'));

  const detected = entitiesInChapter(c.id).filter(e => !c.present.includes(e.id) && !c.appearing.includes(e.id) && e.id !== c.locationId);
  if (detected.length) {
    b.append(h('div', { class: 'lbl' }, t('detected')));
    const box = h('div');
    for (const e of detected) box.append(fileDrop(entityChip(e, { cls: 'ghost', onClick: () => {
      if (e.type === 'location') { if (!c.locationId) c.locationId = e.id; else return api.openEntity(e.id); }
      else c.present.push(e.id);
      saveMeta(); emit('meta');
    } }), () => e));
    b.append(box, h('div', { class: 'small muted' }, t('detectedHint')));
  }

  b.append(h('div', { class: 'lbl' }, t('todos')));
  c.todos.forEach((td, i) => {
    const span = h('span', { contenteditable: 'true', onblur: (e) => { td.text = e.target.textContent.trim(); if (!td.text) c.todos.splice(i, 1); saveMeta(); renderSidebar(); }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } }, td.text);
    b.append(h('div', { class: 'todo' + (td.done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: td.done, onchange: (e) => { td.done = e.target.checked; saveMeta(); renderSidebar(); } }), span,
      h('span', { class: 'x', title: t('delete'), onclick: () => { c.todos.splice(i, 1); saveMeta(); renderSidebar(); toastUndo(t('todoRemoved'), () => { c.todos.splice(i, 0, td); saveMeta(); renderSidebar(); }); } }, '×')));
  });
  b.append(h('input', { 'data-k': 'todo', placeholder: t('addTodo'), style: { width: '100%', marginTop: '4px' }, onkeydown: (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) { c.todos.push({ text: e.target.value.trim(), done: false }); saveMeta(); renderSidebar(); }
  } }));
  b.append(h('div', { class: 'lbl' }, t('linkedPassages')), chapterLinksList(c.id));
  b.append(sourcesPanel(c));
}

// ---------- Bibel: Figuren / Orte / Gegenstände ----------
function renderBible(b) {
  if (bibleSel && entity(bibleSel)) return renderBibleEntity(b, entity(bibleSel));
  bibleSel = null;
  const seg = h('div', { class: 'seg' });
  for (const [k, l] of [['character', 'characters'], ['location', 'locations'], ['item', 'items']]) seg.append(h('button', { class: bibleType === k ? 'on' : '', onclick: () => { bibleType = k; bibleTags.clear(); renderSidebar(); } }, t(l)));
  b.append(seg);
  const exact = () => { const q = bibleQuery.trim().toLowerCase(); return entitiesOf(bibleType).find(e => e.name.toLowerCase() === q); };
  const create = () => { const ex = exact(); if (ex) { bibleQuery = ''; return showBibleEntity(ex.id); } const en = newEntity(bibleType, bibleQuery); bibleQuery = ''; emit('meta'); showBibleEntity(en.id); };
  const shown = entitiesOf(bibleType).filter(e => entityMatches(e, bibleQuery) && passesTags(e, bibleTags));
  const inp = h('input', { 'data-k': 'bq', placeholder: t('search') + ' / ' + t('namePh'), value: bibleQuery, oninput: (e) => { bibleQuery = e.target.value; renderSidebar(); }, onkeydown: (e) => {
    // Enter öffnet zuerst einen Treffer, damit niemand aus Versehen doppelt entsteht
    if (e.key === 'Enter' && bibleQuery.trim()) { const hit = exact() || shown[0]; if (hit) { bibleQuery = ''; showBibleEntity(hit.id); } else create(); }
  } });
  b.append(h('div', { class: 'row', style: { marginTop: '10px' } }, inp, h('button', { onclick: () => { if (!bibleQuery.trim()) return inp.focus(); create(); } }, t('newEntity'))));
  const bar = tagFilterBar(bibleType, bibleTags, () => renderSidebar());
  if (bar) { bar.style.marginTop = '8px'; b.append(bar); }
  const list = h('div', { class: 'list', style: { marginTop: '8px' } });
  for (const e of shown) {
    const ps = passagesFor(e.id); const open = ps.filter(p => p.status === 'open').length;
    list.append(fileDrop(h('div', { class: 'item', onclick: () => { bibleSel = e.id; renderSidebar(); } },
      h('span', { class: 'dot', style: { width: '9px', height: '9px', borderRadius: '50%', background: e.color } }),
      h('span', { class: 'n' }, e.name, tagLine(e, 3)), h('span', { class: 'c' }, `${ps.length}${open ? ` · ${open}?` : ''}`)), () => e));
  }
  b.append(list);
  b.append(h('div', { class: 'row', style: { marginTop: '10px', justifyContent: 'flex-end' } }, trashButton()));
}

function renderBibleEntity(b, e) {
  fileDrop(b, () => e);
  b.append(h('div', { class: 'row' },
    h('button', { class: 'plain', html: icon('back'), onclick: () => { bibleSel = null; renderSidebar(); } }),
    h('span', { class: 'dot', style: { width: '10px', height: '10px', borderRadius: '50%', background: e.color } }),
    h('span', { style: { fontSize: '17px', flex: 1, color: 'var(--strong)', fontFamily: 'var(--font)' } }, e.name),
    h('button', { onclick: () => api.openEntity(e.id) }, t('details'))));
  b.append(h('div', { class: 'lbl' }, e.type === 'character' ? t('nextSteps') : t('notes')));
  b.append(h('textarea', { 'data-k': 'notes', rows: 4, oninput: (ev) => { e.notes = ev.target.value; saveMeta('notes:' + e.id, 'bibel'); } }, e.notes || ''));
  b.append(sourcesPanel(e));
  entityNotes(b, e);
  const ps = passagesFor(e.id);
  b.append(h('div', { class: 'lbl' }, `${t('passages')} (${ps.length})`));
  let lastCh = null;
  for (const p of ps) {
    if (p.chapterId !== lastCh) { lastCh = p.chapterId; b.append(h('div', { class: 'small muted', style: { margin: '10px 0 4px' } }, chapterLabel(p.chapterId))); }
    const meta = h('div', { class: 'meta' },
      h('a', { onclick: () => api.gotoPara(p.chapterId, p.paraIndex) }, `¶ ${p.paraIndex + 1}`),
      p.speech ? h('span', {}, t('speaks')) : null, p.manual ? h('span', {}, t('manual')) : null,
      p.status === 'confirmed' && !p.speech && !p.manual ? h('span', {}, '✓') : null,
      h('span', { class: 'act' },
        p.status === 'open' ? h('button', { title: t('confirm'), onclick: () => { setPassageStatus(e.id, p.chapterId, p.key, 'confirmed'); renderSidebar(); } }, '✓') : null,
        h('button', { title: t('reject'), onclick: () => { setPassageStatus(e.id, p.chapterId, p.key, 'rejected'); emit('meta'); } }, '✕')));
    const txt = p.text.length > 320 ? p.text.slice(0, 320) + ' …' : p.text;
    b.append(h('div', { class: 'passage ' + (p.status === 'open' ? 'open' : '') }, meta, txt));
  }
}

// ---------- Notizen (Kommentare) ----------
// Notiz: { id, chapterId|null, quote, paraIndex, text, tags, entityIds, author, done (= archiviert), doneAt, created }
const noteEntities = (c) => (c.entityIds || []).map(id => entity(id)).filter(Boolean);
export function focusComment(c) {
  tab = 'comments';
  if (c.chapterId !== state.currentId) cf.scope = 'project';
  if (c.done) cf.status = 'done';
  renderSidebar();
  setTimeout(() => { const el = $(`#sbody [data-cid="${c.id}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.style.outline = '1px solid var(--muted)'; setTimeout(() => el.style.outline = '', 1500); } }, 30);
}
function filteredComments() {
  return state.comments.filter(c =>
    (cf.scope === 'project' || c.chapterId === state.currentId) &&
    (cf.status === 'all' || (cf.status === 'open' ? !c.done : c.done)) &&
    (cf.author === 'all' || (c.author || 'ich') === cf.author) &&
    [...cf.tags].every(tg => commentTags(c).includes(tg))
  ).sort((a, b) => {
    const ia = state.project.chapters.findIndex(x => x.id === a.chapterId), ib = state.project.chapters.findIndex(x => x.id === b.chapterId);
    return ia - ib || (a.paraIndex ?? 0) - (b.paraIndex ?? 0) || (a.created || '').localeCompare(b.created || '');
  });
}
export function archiveComment(c, on = true) {
  c.done = on; if (on) c.doneAt = new Date().toISOString(); else delete c.doneAt;
  saveComments(); emit('comments');
  toast(on ? t('noteArchived') : t('noteRestored'));
}
export async function deleteComment(c) {
  const what = (c.text || '').length > 60 ? c.text.slice(0, 60) + '…' : (c.text || '');
  if (!await confirmBox(`${t('noteDeleteQ')} ${quoted(what)} – ${c.done ? t('noteDeleteFinal') : t('noteDeleteHint')}`, t('delete'))) return;
  state.comments = state.comments.filter(x => x.id !== c.id); saveComments(); emit('comments');
}
// Notiz anlegen oder bearbeiten: Text, Kapitel (oder keins), Figuren/Orte/Gegenstände
export function noteDialog(c = null, preset = {}) {
  return new Promise(res => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const ta = h('textarea', { rows: 5, style: { width: '100%' }, placeholder: t('commentPh'), autofocus: true }, c ? c.text : (preset.text || ''));
    const sel = h('select', { style: { width: '100%' } }, h('option', { value: '' }, t('noteNoChapter')),
      ...state.project.chapters.map(ch => h('option', { value: ch.id }, (ch.parent ? '   ' : '') + chapterLabel(ch.id))));
    sel.value = (c ? c.chapterId : (preset.chapterId !== undefined ? preset.chapterId : state.currentId)) || '';
    let ents = [...(c ? c.entityIds || [] : preset.entityIds || [])];
    const chips = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } });
    const groups = [['character', t('noteFigures')], ['location', t('noteLocations')], ['item', t('noteItems')]];
    const drawChips = () => {
      chips.innerHTML = '';
      for (const id of ents) { const e = entity(id); if (e) chips.append(entityChip(e, { onRemove: () => { ents = ents.filter(x => x !== id); drawChips(); } })); }
      const add = h('select', { style: { maxWidth: '100%' }, onchange: () => { if (add.value && !ents.includes(add.value)) ents.push(add.value); drawChips(); } },
        h('option', { value: '' }, '+ ' + t('noteAssignBtn')),
        ...groups.map(([ty, label]) => { const es = entitiesOf(ty).filter(e => !ents.includes(e.id)); return es.length ? h('optgroup', { label }, ...es.map(e => h('option', { value: e.id }, e.name))) : null; }).filter(Boolean));
      chips.append(add);
    };
    const save = () => {
      const text = ta.value.trim(); if (!text) { ta.focus(); return; }
      const chapterId = sel.value || null;
      if (c) {
        if (c.chapterId !== chapterId) { c.quote = ''; c.paraIndex = null; }
        c.text = text; c.chapterId = chapterId; c.entityIds = ents; saveComments(); emit('comments'); fin(c);
      } else fin(addComment({ chapterId, quote: preset.quote || '', paraIndex: preset.paraIndex ?? null, text, entityIds: ents }));
    };
    drawChips();
    // Eingefügte Bilder gehen zum zuerst zugeordneten Element, sonst zum Kapitel
    openModal(fileDrop(dialog({ title: c ? t('noteEdit') : t('noteNew'), cls: 'small', body: [
      ta,
      h('div', { class: 'lbl' }, t('noteChapter')), sel,
      h('div', { class: 'lbl' }, t('noteEntities')), chips],
      foot: [h('button', { onclick: () => fin(null) }, t('cancel')), h('button', { onclick: save }, t('ok'))] }), () => entity(ents[0]) || chapter(sel.value)),
      { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}
function renderComments(b) {
  const seg = (opts, key) => { const s = h('div', { class: 'seg' }); for (const [v, l] of opts) s.append(h('button', { class: cf[key] === v ? 'on' : '', onclick: () => { cf[key] = v; cf.cursor = -1; renderSidebar(); } }, l)); return s; };
  const archived = state.comments.filter(c => c.done && (cf.scope === 'project' || c.chapterId === state.currentId)).length;
  b.append(h('div', { class: 'row', style: { flexWrap: 'wrap' } },
    seg([['chapter', t('thisChapter')], ['project', t('wholeProject')]], 'scope'),
    seg([['open', t('open_')], ['done', t('noteArchive') + (archived ? ` (${archived})` : '')], ['all', t('allComments')]], 'status')));
  b.append(h('div', { class: 'row', style: { marginTop: '6px' } }, seg([['all', t('allComments')], ['ich', t('me')], ['claude', t('claude')]], 'author')));
  // Tag-Wolke
  const pool = state.comments.filter(c => cf.scope === 'project' || c.chapterId === state.currentId);
  const tags = [...new Set(pool.flatMap(commentTags))].sort();
  if (tags.length) {
    const box = h('div', { style: { marginTop: '8px' } });
    for (const tg of tags) box.append(h('span', { class: 'tag' + (cf.tags.has(tg) ? ' on' : ''), onclick: () => { cf.tags.has(tg) ? cf.tags.delete(tg) : cf.tags.add(tg); cf.cursor = -1; renderSidebar(); } }, '#' + tg));
    b.append(box);
  }
  b.append(h('div', { class: 'row', style: { marginTop: '10px', flexWrap: 'wrap' } },
    h('button', { onclick: async () => { const c = await noteDialog(null, { chapterId: cf.scope === 'project' ? null : state.currentId }); if (c) { emit('comments'); } } }, '+ ' + t('noteNew'))));
  if (cf.status === 'done') b.append(h('div', { class: 'small muted', style: { marginTop: '8px' } }, t('noteArchiveHint')));
  const list = filteredComments();
  // Durchgehen
  b.append(h('div', { class: 'row', style: { margin: '10px 0' } },
    h('button', { html: icon('prev'), title: t('notePrev'), onclick: () => step(-1) }),
    h('span', { class: 'muted small', style: { flex: 1, textAlign: 'center' } }, list.length ? (cf.cursor >= 0 ? `${cf.cursor + 1} / ${list.length}` : (list.length === 1 ? t('noteOne') : t('notesCount').replace('{n}', list.length))) : (cf.status === 'done' ? t('noteArchiveEmpty') : t('noComments'))),
    h('button', { html: icon('next'), title: t('noteNext'), onclick: () => step(1) })));
  function step(d) { if (!list.length) return; cf.cursor = (cf.cursor + d + list.length) % list.length; const c = list[cf.cursor]; api.gotoComment(c); renderSidebar(); }

  list.forEach((c, i) => {
    const body = h('div', { class: 'b' }, c.text);
    const ents = noteEntities(c);
    const where = c.chapterId && chapter(c.chapterId) ? (c.quote ? c.quote : t('chapterComment')) : t('noteFree');
    const el = h('div', { class: 'comment' + (c.done ? ' done' : '') + (c.author === 'claude' ? ' claude' : ''), 'data-cid': c.id, style: i === cf.cursor ? { outline: '1px solid var(--muted)' } : {}, onclick: (e) => { if (e.target.closest('button,.tag,.chip,[contenteditable=true]')) return; cf.cursor = i; api.gotoComment(c); } },
      cf.scope === 'project' && c.chapterId && chapter(c.chapterId) ? h('div', { class: 'small muted' }, chapterLabel(c.chapterId)) : null,
      h('div', { class: 'q' }, where),
      body,
      ents.length ? h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px', marginTop: '5px' } }, ...ents.map(e => entityChip(e, { onClick: () => showBibleEntity(e.id) }))) : null,
      h('div', { class: 'f' },
        h('span', {}, c.author === 'claude' ? 'Claude' : t('me')),
        ...(c.tags || []).map(tg => h('span', { class: 'tag' }, '#' + tg)),
        h('span', { class: 'sp' }),
        h('button', { class: 'plain', title: t('noteEdit'), html: icon('edit'), onclick: () => noteDialog(c) }),
        c.done
          ? h('button', { class: 'plain', title: t('noteRestore'), html: icon('undo'), onclick: () => archiveComment(c, false) })
          : h('button', { class: 'plain', title: t('noteDone'), html: icon('check'), onclick: () => archiveComment(c, true) }),
        h('button', { class: 'plain', title: t('delete'), html: icon('trash'), onclick: () => deleteComment(c) })));
    b.append(el);
  });
  const inScope = state.comments.filter(c => c.chapterId === state.currentId && (cf.status === 'all' || (cf.status === 'open' ? !c.done : c.done)));
  if (cf.scope === 'chapter' && inScope.length > 1) b.append(h('div', { class: 'row', style: { marginTop: '12px', flexWrap: 'wrap' } },
    h('button', { class: 'danger', onclick: async () => {
      if (await confirmBox(`${t('deleteAllQ')} (${inScope.length})`, t('delete'))) { const ids = new Set(inScope.map(c => c.id)); state.comments = state.comments.filter(c => !ids.has(c.id)); saveComments(); emit('comments'); }
    } }, t('deleteAllComments'))));
}
// Notizen, die einem Bibel-Eintrag zugeordnet sind
function entityNotes(b, e) {
  const ns = state.comments.filter(c => !c.done && (c.entityIds || []).includes(e.id));
  b.append(h('div', { class: 'lbl' }, `${t('comments')} (${ns.length})`));
  for (const c of ns) b.append(h('div', { class: 'comment', onclick: () => focusComment(c) }, h('div', { class: 'b' }, c.text)));
  b.append(h('button', { class: 'small', onclick: () => noteDialog(null, { chapterId: null, entityIds: [e.id] }) }, '+ ' + t('noteNew')));
}

// ---------- Inhaltsverzeichnis ----------
function renderToc(b) {
  b.append(h('div', { class: 'lbl' }, t('projectTitle')));
  b.append(h('input', { 'data-k': 'ptitle', value: state.project.title || '', style: { width: '100%' }, oninput: (e) => { state.project.title = e.target.value; saveMeta('ptitle'); } }));
  b.append(h('div', { class: 'lbl' }, t('chapters')));
  const list = h('div', { class: 'list toc' });
  for (const c of state.project.chapters) {
    const name = h('span', { class: 'n' }, `${chapterNumber(c.id) ? chapterNumber(c.id) + '  ' : ''}${c.title || t('untitled')}`);
    list.append(fileDrop(h('div', { class: 'item' + (c.parent ? ' sub' : '') + (c.id === state.currentId ? ' cur' : ''), onclick: (e) => { if (!e.target.closest('button')) api.openChapter(c.id); } },
      name, h('span', { class: 'c' }, chapterWords(c.id)),
      h('span', { class: 'tools' },
        h('button', { title: t('moveUp'), html: icon('up'), onclick: () => { moveChapter(c.id, -1); emit('struct'); } }),
        h('button', { title: t('moveDown'), html: icon('down'), onclick: () => { moveChapter(c.id, 1); emit('struct'); } }),
        !c.parent ? h('button', { title: t('addSection'), html: icon('plus'), onclick: () => { const n = newChapter({ parent: c.id }); emit('struct'); api.openChapter(n.id); } }) : null,
        h('button', { title: t('rename'), html: icon('edit'), onclick: async () => { const n = await prompt(t('rename'), c.title); if (n) { c.title = n; saveMeta(); emit('title'); } } }),
        h('button', { title: t('delete'), html: icon('trash'), onclick: () => askDeleteChapter(c) }))), () => c));
  }
  b.append(list);
  b.append(h('div', { class: 'row', style: { marginTop: '10px' } },
    h('button', { onclick: () => { const n = newChapter({}); emit('struct'); api.openChapter(n.id); } }, t('addChapter')), h('span', { style: { flex: 1 } }), trashButton()));
}
