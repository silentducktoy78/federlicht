// Board: Story Arc (Erzählreihenfolge / Chronologie) und freie Karten – auf einer unendlichen Zeichenfläche
import { t } from './i18n.js';
import { state, emit, saveMeta, saveMaps, chapter, entity, entitiesOf, chapterNumber, chapterLabel, newChapter, newEntity, moveChapterTo, normalizeChrono, uid, safeName } from './store.js';
import { $, h, icon, showCtx, prompt, confirmBox, toast, pickEntity } from './ui.js';
import { coverUrl, fileUrl, invalidateSources, openLightbox } from './sources.js';
import { CanvasView } from './canvas.js';
import { routeFiles } from './dnd.js';

let api = {};
export function setBoardApi(a) { api = a; }
let cv = null, cur = { kind: 'story' }, highlightId = null;
export function boardOpen() { return !$('#board').classList.contains('hidden'); }

const COLW = 240, CARDW = 208, CARDH = 168, LANEH = 236, PAD = 16;
const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]).join('').toUpperCase();

function storyDoc() {
  const p = state.project;
  p.storyBoard = p.storyBoard || {};
  for (const m of ['narrative', 'chrono']) p.storyBoard[m] = p.storyBoard[m] || { items: [], edges: [], view: null };
  p.storyBoard.edges = p.storyBoard.edges || [];
  return p.storyBoard;
}
const mode = () => state.project.boardMode === 'chrono' ? 'chrono' : 'narrative';
function columns() { const chs = [...state.project.chapters]; if (mode() === 'chrono') chs.sort((a, b) => (a.chrono ?? 1e9) - (b.chrono ?? 1e9)); return chs; }
function lanesList() { return [...state.project.locationsOrder.map(id => entity(id)).filter(Boolean), null]; }
function curMap() { return cur.kind === 'map' ? state.maps.find(m => m.id === cur.id) : null; }

// ---------- Layout des Story Arc ----------
function storyLayout() {
  const p = state.project; const cols = columns(); const locs = lanesList();
  const laneIdx = (locId) => { const i = locs.findIndex(l => l && l.id === locId); return i >= 0 ? i : locs.length - 1; };
  const items = [];
  cols.forEach((c, i) => items.push({ id: 'ch:' + c.id, type: 'chapter', ref: c.id, x: i * COLW + PAD, y: laneIdx(c.locationId) * LANEH + PAD, w: CARDW, h: CARDH, draggable: true, connectable: true,
    flash: highlightId && (c.present.includes(highlightId) || c.appearing.includes(highlightId) || c.locationId === highlightId) }));
  const cellX = {};
  for (const m of p.markers) {
    const ci = cols.findIndex(c => c.id === m.chapterId); const e = entity(m.entityId); if (ci < 0 || !e) continue;
    const li = laneIdx(m.locationId || null); const key = ci + ':' + li;
    const hasCard = cols[ci].locationId === (m.locationId || null) || (!m.locationId && laneIdx(cols[ci].locationId) === li);
    const w = 34 + Math.min(e.name.length, 16) * 7;
    const off = cellX[key] || { x: 0, y: 0 };
    if (off.x + w > COLW - PAD * 2) { off.x = 0; off.y += 30; }
    items.push({ id: 'mk:' + m.id, type: 'marker', ref: m.id, entityId: e.id, x: ci * COLW + PAD + off.x, y: li * LANEH + PAD + (hasCard ? CARDH + 10 : 0) + off.y, w, h: 24, draggable: true, connectable: true, flash: highlightId === e.id });
    off.x += w + 6; cellX[key] = off;
  }
  const lanes = locs.map((l, i) => ({ id: l ? l.id : 'none', y: i * LANEH, h: LANEH, label: l ? l.name : t('unassigned'), color: l ? l.color : null, onClick: () => l && api.openEntity(l.id), onCtx: (e) => l && laneMenu(e, l) }));
  const columnsL = cols.map((c, i) => { const n = chapterNumber(c.id) || '–'; return { x: i * COLW, w: COLW, title: c.title, label: mode() === 'chrono' ? `${c.chronoLabel || '#' + c.chrono} · ${n}` : `${n}${c.chronoLabel ? ' · ' + c.chronoLabel : ''}` }; });
  return { items, lanes, columns: columnsL, colW: COLW };
}
function cellAt(p) {
  const cols = columns(), locs = lanesList();
  const ci = Math.max(0, Math.min(cols.length - 1, Math.floor(p.x / COLW)));
  const li = Math.max(0, Math.min(locs.length - 1, Math.floor(p.y / LANEH)));
  return { col: cols[ci], colIndex: ci, loc: locs[li], inside: p.x >= 0 && p.x < cols.length * COLW && p.y >= 0 && p.y < locs.length * LANEH };
}

// ---------- Karten-Darstellung ----------
function token(e, { ring = false, chapterId = null, key = null } = {}) {
  return h('span', { class: 'tok' + (ring ? ' ring' : '') + (highlightId === e.id ? ' flash' : ''), title: e.name + (ring ? ` (${t('appearing')})` : ''), draggable: 'true',
    style: { background: e.color, '--c': e.color },
    ondragstart: (ev) => { ev.stopPropagation(); ev.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'tok', entityId: e.id, chapterId, key })); },
    onclick: (ev) => { ev.stopPropagation(); api.openEntity(e.id); } }, initials(e.name));
}
function renderCard(it, el) {
  if (it.type === 'chapter') {
    const c = chapter(it.ref); if (!c) { el.append(h('div', { class: 'muted small' }, '?')); return; }
    const loc = entity(c.locationId); el.style.setProperty('--c', loc ? loc.color : 'var(--muted)');
    if (c.id === state.currentId) el.classList.add('cur');
    const cover = h('img', { class: 'cover hidden' }); coverUrl(c).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); } });
    const who = h('div', { class: 'who' });
    for (const id of c.present) { const e = entity(id); if (e) who.append(token(e, { chapterId: c.id, key: 'present' })); }
    for (const id of c.appearing) { const e = entity(id); if (e) who.append(token(e, { ring: true, chapterId: c.id, key: 'appearing' })); }
    const open = c.todos.filter(x => !x.done).length;
    el.append(cover, h('div', { class: 't' }, `${chapterNumber(c.id) ? chapterNumber(c.id) + ' ' : ''}${c.title || ''}`),
      c.summary ? h('div', { class: 's' }, c.summary) : null, open ? h('div', { class: 's' }, `☐ ${open}`) : null, who.childNodes.length ? who : null);
  } else if (it.type === 'marker') {
    const e = entity(it.entityId); if (!e) return; el.style.setProperty('--c', e.color);
    el.append(h('span', { class: 'tok', style: { background: e.color, width: '16px', height: '16px', fontSize: '9px' } }, initials(e.name)), h('span', { class: 'mn' }, e.name));
  } else if (it.type === 'entity') {
    const e = entity(it.ref);
    if (!e) { el.append(h('div', { class: 'muted small' }, it.label || '?')); return; }
    el.style.setProperty('--c', e.color);
    const cover = h('img', { class: 'cover hidden' }); coverUrl(e).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); } });
    el.append(cover, h('div', { class: 'et' }, t(e.type === 'location' ? 'place' : e.type)), h('div', { class: 't' }, e.name), e.description ? h('div', { class: 's' }, e.description) : null);
  } else if (it.type === 'image') {
    const img = h('img', { draggable: 'false' }); el.append(img);
    const name = (it.file || '').split('/').pop();
    fileUrl({ rel: it.file, name, mtime: 0 }).then(u => img.src = u).catch(() => el.append(h('div', { class: 'muted small' }, name)));
  }
}

// ---------- Aufbau ----------
export function openBoard({ highlight = null, map = null } = {}) {
  highlightId = highlight;
  if (map) cur = { kind: 'map', id: map };
  $('#board').classList.remove('hidden');
  build();
  if (highlight) setTimeout(() => { highlightId = null; if (cv) cv.render(); }, 3500);
}
export function closeBoard() { if (cv) { cv.destroy(); cv = null; } $('#board').classList.add('hidden'); }
export function renderBoard() { if (!boardOpen() || !cv) return; drawSide(); drawTray(); cv.render(); }

function build() {
  if (cv) { cv.destroy(); cv = null; }
  if (cur.kind === 'map' && !curMap()) cur = { kind: 'story' };
  const B = $('#board'); B.innerHTML = '';
  const side = h('aside', { class: 'bside' }); const head = h('div', { class: 'bhead' }); const tray = h('div', { class: 'tray' }); const host = h('div', { class: 'bcanvas' });
  B.append(h('div', { class: 'bwrap' }, side, h('div', { class: 'bmain' }, head, tray, host)));
  const isStory = cur.kind === 'story';
  const doc = isStory ? storyDoc()[mode()] : curMap();
  cv = new CanvasView(host, {
    doc,
    shared: isStory ? storyDoc().edges : null,
    layout: isStory ? storyLayout : null,
    renderCard,
    edgeTarget: (a, b) => (isStory && a.startsWith('ch:') && b.startsWith('ch:')) ? storyDoc().edges : doc.edges,
    onChange: () => { isStory ? saveMeta(null, 'board') : saveMaps(null); },
    onView: () => { isStory ? saveMeta(false) : saveMaps(false); },
    onTool: () => drawHead(),
    onOpen: (it) => {
      if (it.type === 'chapter') { closeBoard(); api.openChapter(it.ref); }
      else if (it.type === 'entity') api.openEntity(it.ref);
      else if (it.type === 'marker') api.openEntity(it.entityId);
      else if (it.type === 'image') openLightbox([{ rel: it.file, name: (it.file || '').split('/').pop(), mtime: 0 }], 0, it.file.replace(/\/[^/]+$/, ''));
    },
    onDropVirtual: (it, p, tgt) => isStory ? dropVirtual(it, p, tgt) : null,
    onDropData: (d, p, tgt) => dropData(d, p, tgt),
    onDropFiles: (paths, p, tgt, ev) => dropFiles(paths, p, tgt, ev),
    onCtxItem: (it, m) => itemMenu(it, m),
    onCtxEmpty: (p, m) => emptyMenu(p, m)
  });
  drawSide(); drawHead(); drawTray();
  if (!doc.view) setTimeout(() => cv && cv.fit(), 30);
}

function drawSide() {
  const side = $('#board .bside'); if (!side) return; side.innerHTML = '';
  side.append(h('div', { class: 'bs-item' + (cur.kind === 'story' ? ' on' : ''), onclick: () => { cur = { kind: 'story' }; build(); } }, h('span', { html: icon('arc') }), t('arc')));
  side.append(h('div', { class: 'lbl' }, t('maps')));
  for (const m of state.maps) side.append(h('div', { class: 'bs-item' + (cur.kind === 'map' && cur.id === m.id ? ' on' : ''), onclick: () => { cur = { kind: 'map', id: m.id }; build(); },
    oncontextmenu: (e) => { e.preventDefault(); mapMenu(e, m); } }, h('span', { html: icon('map') }), m.name));
  side.append(h('button', { class: 'plain', style: { marginTop: '4px' }, onclick: newMap }, '+ ' + t('newMap')),
    h('button', { class: 'plain', onclick: importMap }, t('importJson')));
}
function toolBtn(name, ic, title) { return h('button', { class: 'plain tool' + (cv && cv.tool === name ? ' on' : ''), title, html: icon(ic), onclick: () => { cv.setTool(cv.tool === name ? 'select' : name); } }); }
function drawHead() {
  const head = $('#board .bhead'); if (!head) return; head.innerHTML = '';
  const isStory = cur.kind === 'story'; const m = curMap();
  head.append(h('h2', {}, isStory ? t('arc') : m.name));
  if (isStory) head.append(h('div', { class: 'seg' },
    h('button', { class: mode() === 'narrative' ? 'on' : '', onclick: () => { state.project.boardMode = 'narrative'; saveMeta(false); build(); } }, t('narrative')),
    h('button', { class: mode() === 'chrono' ? 'on' : '', onclick: () => { state.project.boardMode = 'chrono'; saveMeta(false); build(); } }, t('chronological'))));
  head.append(h('div', { class: 'tools' },
    toolBtn('select', 'hand', t('toolSelect')), toolBtn('note', 'note', t('note') + ' (N)'), toolBtn('text', 'text', t('textItem') + ' (T)'), toolBtn('frame', 'frame', t('frame') + ' (R)'),
    h('button', { class: 'plain tool', title: t('addImage'), html: icon('image'), onclick: addImageDialog }),
    h('span', { class: 'sep' }),
    h('button', { class: 'plain tool', title: t('undo') + ' (Strg+Z)', html: icon('undo'), onclick: () => cv.undo() }),
    h('button', { class: 'plain tool', title: t('redo') + ' (Strg+Y)', html: icon('redo'), onclick: () => cv.redo() }),
    h('button', { class: 'plain tool', title: t('fitView') + ' (Strg+0)', html: icon('fit'), onclick: () => cv.fit() })));
  head.append(h('span', { style: { flex: 1 } }));
  if (isStory) head.append(h('button', { onclick: async () => { const n = await prompt(t('place'), '', t('namePh')); if (n) { newEntity('location', n); emit('meta'); } } }, t('addLocation')));
  head.append(h('button', { onclick: (e) => showCtx(e.clientX, e.clientY + 10, [{ label: t('exportJson'), run: () => exportJson() }, { label: t('exportCsv'), run: () => exportCsv() }]) }, t('exportT') + ' ▾'));
  head.append(h('button', { class: 'plain', html: icon('close'), title: t('close') + ' (Esc)', onclick: closeBoard }));
}
function drawTray() {
  const tray = $('#board .tray'); if (!tray) return; tray.innerHTML = '';
  const chip = (e, kind = 'ent') => h('span', { class: 'chip' + (highlightId === e.id ? ' flash' : ''), draggable: 'true',
    ondragstart: (ev) => ev.dataTransfer.setData('text/plain', JSON.stringify({ kind, entityId: e.id, chapterId: e.id })),
    onclick: () => kind === 'chap' ? (closeBoard(), api.openChapter(e.id)) : api.openEntity(e.id) }, h('span', { class: 'dot', style: { background: e.color || 'var(--muted)' } }), e.name || chapterLabel(e.id));
  const group = (label, list, kind) => { if (!list.length) return; tray.append(h('span', { class: 'legend' }, label + ':')); for (const e of list) tray.append(chip(e, kind)); };
  group(t('characters'), entitiesOf('character'));
  tray.append(h('span', { class: 'chip dashed', onclick: async () => { const n = await prompt(t('character'), '', t('namePh')); if (n) { newEntity('character', n); emit('meta'); } } }, t('addPerson')));
  group(t('items'), entitiesOf('item'));
  if (cur.kind === 'map') { group(t('locations'), entitiesOf('location')); group(t('chapters'), state.project.chapters, 'chap'); }
  tray.append(h('span', { class: 'legend', style: { marginLeft: 'auto' } }, cur.kind === 'story' ? t('boardHintStory') : t('boardHintMap')));
}

// ---------- Ablegen ----------
function removeTok(d) { const c = chapter(d.chapterId); if (c && d.key) c[d.key] = c[d.key].filter(x => x !== d.entityId); }
function dropVirtual(it, p, tgt) {
  const pr = state.project; const cell = cellAt(p);
  if (it.type === 'chapter') {
    const c = chapter(it.ref); if (!c) return;
    c.locationId = cell.loc ? cell.loc.id : null;
    const target = cell.col;
    if (target && target.id !== c.id) {
      if (mode() === 'chrono') { c.chrono = target.chrono + (target.chrono > c.chrono ? 0.5 : -0.5); normalizeChrono(); }
      else {
        const cols = columns(); const ci = cols.indexOf(c), ti = cols.indexOf(target);
        if (ti > ci) { let k = ti + 1; while (k < cols.length && cols[k].parent === target.id) k++; moveChapterTo(c.id, cols[k] ? cols[k].id : null); }
        else moveChapterTo(c.id, target.id);
      }
    }
    saveMeta(null, 'board'); cv.render(); emit('struct'); return;
  }
  if (it.type === 'marker') {
    const m = pr.markers.find(x => x.id === it.ref); if (!m) return;
    if (tgt && tgt.type === 'chapter') { const c = chapter(tgt.ref); pr.markers = pr.markers.filter(x => x !== m); if (!c.present.includes(m.entityId) && !c.appearing.includes(m.entityId)) c.present.push(m.entityId); }
    else if (cell.inside) { m.chapterId = cell.col.id; m.locationId = cell.loc ? cell.loc.id : null; }
    saveMeta(null, 'board'); cv.render(); emit('meta');
  }
}
function dropData(d, p, tgt) {
  const pr = state.project;
  if (cur.kind === 'story') {
    if (!['ent', 'tok'].includes(d.kind)) return;
    if (d.kind === 'tok') removeTok(d);
    if (tgt && tgt.type === 'chapter') { const c = chapter(tgt.ref); if (!c.present.includes(d.entityId) && !c.appearing.includes(d.entityId)) c.present.push(d.entityId); }
    else { const cell = cellAt(p); if (cell.inside || d.kind === 'ent') pr.markers.push({ id: uid('m'), entityId: d.entityId, chapterId: cell.col.id, locationId: cell.loc ? cell.loc.id : null }); }
    saveMeta(null, 'board'); cv.render(); emit('meta'); return;
  }
  // freie Karte
  if (d.kind === 'ent' || d.kind === 'tok') { const e = entity(d.entityId); if (e) cv.addItem({ type: 'entity', ref: e.id, label: e.name, x: p.x - 90, y: p.y - 50, w: 180, h: 120 }); }
  if (d.kind === 'chap') { const c = chapter(d.chapterId); if (c) cv.addItem({ type: 'chapter', ref: c.id, label: chapterLabel(c.id), x: p.x - 104, y: p.y - 84, w: CARDW, h: CARDH }); }
}
function boardFolder() { return cur.kind === 'story' ? 'quellen/Board' : 'quellen/Karten/' + safeName(curMap().name); }
async function addImages(names, folder, p) {
  let dx = 0;
  for (const n of names) {
    const rel = folder + '/' + n;
    const size = await new Promise(res => { fileUrl({ rel, name: n, mtime: 0 }).then(u => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([320, 240]); im.src = u; }); });
    const w = 320, hh = Math.round(320 * size[1] / Math.max(1, size[0]));
    cv.addItem({ type: 'image', file: rel, x: p.x + dx, y: p.y, w, h: hh }); dx += 340;
  }
}
async function dropFiles(paths, p, tgt, ev) {
  if (tgt && (tgt.type === 'chapter' || tgt.type === 'entity' || tgt.type === 'marker')) {
    const obj = tgt.type === 'chapter' ? chapter(tgt.ref) : entity(tgt.type === 'marker' ? tgt.entityId : tgt.ref);
    return routeFiles(obj, paths, { ask: ev.shiftKey, x: ev.clientX, y: ev.clientY });
  }
  const imgs = paths.filter(x => /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(x));
  if (!imgs.length) { toast(t('onlyImagesHere')); return; }
  const folder = boardFolder(); const names = await window.api.srcImportPaths(folder, imgs);
  invalidateSources(); await addImages(names, folder, p);
}
async function addImageDialog() {
  const folder = boardFolder(); const names = await window.api.srcImport(folder); if (!names.length) return;
  invalidateSources(); const r = cv.host.getBoundingClientRect(); await addImages(names.filter(n => /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(n)), folder, cv.toWorld(r.left + r.width / 2 - 160, r.top + r.height / 2 - 120));
}

// ---------- Kontextmenüs ----------
function itemMenu(it, m) {
  if (it.type === 'chapter') {
    const c = chapter(it.ref); if (!c) return;
    m.unshift({ label: t('open'), run: () => { closeBoard(); api.openChapter(c.id); } });
    if (cur.kind === 'story') m.push({ label: t('insertAfter'), run: () => { const n = newChapter({ afterId: c.id, locationId: c.locationId }); if (mode() === 'chrono') { n.chrono = c.chrono + 0.5; normalizeChrono(); } cv.render(); emit('struct'); } },
      ...(!c.parent ? [{ label: t('addSection'), run: () => { newChapter({ parent: c.id, locationId: c.locationId }); cv.render(); emit('struct'); } }] : []),
      { label: t('rename'), run: async () => { const n = await prompt(t('rename'), c.title); if (n) { c.title = n; saveMeta(null, 'kapitel'); emit('title'); cv.render(); } } });
  }
  if (it.type === 'marker') m.push({ label: t('open'), run: () => api.openEntity(it.entityId) }, { label: t('removeMarker'), run: () => { state.project.markers = state.project.markers.filter(x => x.id !== it.ref); saveMeta(null, 'board'); cv.render(); } });
  if (it.type === 'entity') m.unshift({ label: t('open'), run: () => api.openEntity(it.ref) });
  if (it.type === 'image') m.unshift({ label: t('open'), run: () => window.api.srcOpenExternal(it.file) });
}
function emptyMenu(p, m) {
  if (cur.kind === 'story') {
    const cell = cellAt(p);
    if (cell.inside) m.unshift({ label: '+ ' + t('chapterHere'), run: async () => {
      const n = newChapter({ afterId: cell.col.id, locationId: cell.loc ? cell.loc.id : null });
      if (mode() === 'chrono') { n.chrono = cell.col.chrono + 0.5; normalizeChrono(); }
      const title = await prompt(t('chapter'), n.title); if (title) n.title = title; saveMeta(null, 'board'); cv.render(); emit('struct');
    } });
  } else {
    m.unshift({ label: '+ ' + t('addElement'), run: async () => { const e = await pickEntity({ title: t('addElement'), types: ['character', 'location', 'item'] }); if (e) { emit('meta'); cv.addItem({ type: 'entity', ref: e.id, label: e.name, x: p.x, y: p.y, w: 180, h: 120 }); } } },
      { label: '+ ' + t('addChapterCard'), run: () => { const r = cv.host.getBoundingClientRect(); showCtx(r.left + (p.x * cv.view.z + cv.view.x), r.top + (p.y * cv.view.z + cv.view.y), state.project.chapters.map(c => ({ label: chapterLabel(c.id), run: () => cv.addItem({ type: 'chapter', ref: c.id, label: chapterLabel(c.id), x: p.x, y: p.y, w: CARDW, h: CARDH }) }))); } });
  }
}
function laneMenu(ev, loc) {
  const p = state.project; const i = p.locationsOrder.indexOf(loc.id);
  const mv = (d) => { const j = i + d; if (j < 0 || j >= p.locationsOrder.length) return; [p.locationsOrder[i], p.locationsOrder[j]] = [p.locationsOrder[j], p.locationsOrder[i]]; saveMeta(null, 'board'); cv.render(); };
  showCtx(ev.clientX, ev.clientY, [{ label: t('open'), run: () => api.openEntity(loc.id) }, { label: t('moveUp'), run: () => mv(-1) }, { label: t('moveDown'), run: () => mv(1) }]);
}

// ---------- Karten verwalten ----------
async function newMap() {
  const name = await prompt(t('newMap'), '', t('mapNamePh')); if (!name) return;
  const m = { id: uid('map'), name, items: [], edges: [], view: null }; state.maps.push(m); saveMaps(null);
  cur = { kind: 'map', id: m.id }; build();
}
function mapMenu(ev, m) {
  showCtx(ev.clientX, ev.clientY, [
    { label: t('rename'), run: async () => { const n = await prompt(t('rename'), m.name); if (n) { m.name = n; saveMaps(null); build(); } } },
    { label: t('duplicate'), run: () => { const c = JSON.parse(JSON.stringify(m)); c.id = uid('map'); c.name += ' (2)'; state.maps.push(c); saveMaps(null); drawSide(); } },
    { label: t('delete'), run: async () => { if (await confirmBox(t('deleteMapQ').replace('{n}', m.name), t('delete'))) { state.maps = state.maps.filter(x => x !== m); saveMaps(null); if (cur.id === m.id) cur = { kind: 'story' }; build(); } } }]);
}

// ---------- Export / Import ----------
function labelOf(it) {
  if (it.type === 'chapter') return chapterLabel(it.ref) || it.label || '';
  if (it.type === 'entity') { const e = entity(it.ref); return e ? e.name : it.label || ''; }
  if (it.type === 'marker') { const e = entity(it.entityId); return e ? e.name : ''; }
  if (it.type === 'image') return (it.file || '').split('/').pop();
  return it.text || '';
}
function snapshot() {
  const items = cv.all().map(it => ({ id: it.id, type: it.type, x: Math.round(it.x), y: Math.round(it.y), w: it.w, h: it.h, text: it.text, color: it.color, fs: it.fs, file: it.file,
    ref: it.type === 'marker' ? it.entityId : it.ref, refType: it.type === 'chapter' ? 'chapter' : (it.type === 'entity' || it.type === 'marker') ? 'entity' : undefined, label: labelOf(it) }));
  return { format: 'federlicht-karte', version: 1, name: cur.kind === 'story' ? `${t('arc')} (${mode() === 'chrono' ? t('chronological') : t('narrative')})` : curMap().name, exported: new Date().toISOString(), items, edges: cv.edges().map(e => ({ ...e })) };
}
async function exportJson() {
  const s = snapshot(); const p = await window.api.saveExport({ kind: 'json', name: safeName(s.name) + '.json', content: JSON.stringify(s, null, 2) });
  if (p) toast(t('exported') + p);
}
async function exportCsv() {
  const s = snapshot(); const q = (v) => '"' + String(v).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
  const rows = ['Text'];
  for (const it of s.items) { if (it.type === 'marker' || it.type === 'image') continue; const pre = it.type === 'frame' ? t('frame') + ': ' : ''; if (it.label) rows.push(q(pre + it.label)); }
  const lab = (id) => (s.items.find(i => i.id === id) || {}).label || '?';
  for (const e of s.edges) rows.push(q(`${lab(e.from)} → ${lab(e.to)}${e.label ? ' (' + e.label + ')' : ''}`));
  const p = await window.api.saveExport({ kind: 'csv', name: safeName(s.name) + '.csv', content: rows.join('\r\n') + '\r\n' });
  if (p) toast(t('exported') + p);
}
async function importMap() {
  const txt = await window.api.openTextFile({ title: t('importJson'), ext: 'json' }); if (!txt) return;
  let d; try { d = JSON.parse(txt); } catch { toast(t('importBad')); return; }
  if (!Array.isArray(d.items)) { toast(t('importBad')); return; }
  const idMap = {}; const items = [];
  for (const it of d.items) {
    const n = { ...it, id: uid('it') }; idMap[it.id] = n.id;
    if (n.type === 'marker') { n.type = 'entity'; n.w = 180; n.h = 120; }
    if (n.type === 'chapter' && !chapter(n.ref)) { n.type = 'note'; n.text = n.label || ''; n.color = '#9a9a92'; }
    if (n.type === 'entity' && !entity(n.ref)) { n.type = 'note'; n.text = n.label || ''; n.color = '#9a9a92'; }
    delete n.refType; items.push(n);
  }
  const edges = (d.edges || []).filter(e => idMap[e.from] && idMap[e.to]).map(e => ({ ...e, id: uid('e'), from: idMap[e.from], to: idMap[e.to] }));
  const m = { id: uid('map'), name: d.name || t('importedMap'), items, edges, view: null };
  state.maps.push(m); saveMaps(null); cur = { kind: 'map', id: m.id }; build(); toast(t('imported'));
}
