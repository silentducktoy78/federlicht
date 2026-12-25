// Konzeptionsbereich: Story Arc, Zeitleiste, Bibel, Karten (Kartenmodul) und freie Boards –
// mit Leiste links und Detailbereich rechts
import { trashButton } from './trash.js';
import { t } from './i18n.js';
import { state, emit, saveMeta, saveMaps, chapter, entity, entitiesOf, chapterNumber, chapterLabel, newChapter, newEntity, moveChapterTo, normalizeChrono, uid, safeName, passagesFor, usedInChapters, entityMatches, allTags, hasTag } from './store.js';
import { tagFilterBar, passesTags, tagLine } from './tags.js';
import { $, h, icon, showCtx, prompt, confirmBox, toast, pickEntity, typeName } from './ui.js';
import { coverUrl, fileUrl, invalidateSources, openLightbox } from './sources.js';
import { CanvasView } from './canvas.js';
import { routeFiles, fileDrop } from './dnd.js';
import { entityView } from './popup.js';
import { openGeo, closeGeo } from './web/geo-host.js';
import { drawArc, arcModeSeg, arcEscape, arcHighlight, setArcApi, arcProblems } from './arc.js';
import { eventStrip, castBoard, syncRelEdges, applyRelEdges, renderFigure, figureLegend, relOfEdge, isRelEdge, relationDetail, editRelation, deleteRelation, castData, figureItemOf } from './figures.js';

let api = {};
export function setBoardApi(a) {
  api = a;
  setArcApi({ openChapter: (id) => { closeBoard(); api.openChapter(id); }, openEntity: (id) => openDetail(id) });
}
// cur.kind: 'arc' (Story Arc) | 'story' (Board, Modus Orte) | 'figures' (Board, Modus Figuren) | 'timeline' | 'bible' | 'atlas' | 'map' (freies Board, cur.id)
let cv = null, cur = { kind: 'arc' }, highlightId = null, detailId = null, detailRel = null, geoMounted = false, bibleQ = '';
const bibleTags = new Set(), trayTags = new Set();
const relEdges = [];
export function boardOpen() { return !$('#board').classList.contains('hidden'); }
const isCanvasKind = () => cur.kind === 'story' || cur.kind === 'map' || cur.kind === 'figures';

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
  const lanes = locs.map((l, i) => ({ id: l ? l.id : 'none', y: i * LANEH, h: LANEH, label: l ? l.name : t('unassigned'), color: l ? l.color : null, onClick: () => l && openDetail(l.id), onCtx: (e) => l && laneMenu(e, l) }));
  const columnsL = cols.map((c, i) => { const n = chapterNumber(c.id) || '–'; return { x: i * COLW, w: COLW, title: c.title, label: mode() === 'chrono' ? `${c.chronoLabel || '#' + c.chrono} · ${n}` : `${n}${c.chronoLabel ? ' · ' + c.chronoLabel : ''}` }; });
  const locked = new Set(storyDoc().locked || []); for (const i of items) if (locked.has(i.id)) i.locked = true;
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
    onclick: (ev) => { ev.stopPropagation(); openDetail(e.id); } }, initials(e.name));
}
function renderCard(it, el) {
  if (it.type === 'figure') { renderFigure(it, el, { highlight: highlightId }); return; }
  if (it.type === 'chapter') {
    const c = chapter(it.ref); if (!c) { el.append(h('div', { class: 'muted small' }, '?')); return; }
    const loc = entity(c.locationId); el.style.setProperty('--c', loc ? loc.color : 'var(--muted)');
    if (c.id === state.currentId) el.classList.add('cur');
    const cover = h('img', { class: 'cover hidden' }); coverUrl(c).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); } });
    const who = h('div', { class: 'who' });
    for (const id of c.present) { const e = entity(id); if (e) who.append(token(e, { chapterId: c.id, key: 'present' })); }
    for (const id of c.appearing) { const e = entity(id); if (e) who.append(token(e, { ring: true, chapterId: c.id, key: 'appearing' })); }
    const open = c.todos.filter(x => !x.done).length;
    el.append(...[cover, h('div', { class: 't' }, `${chapterNumber(c.id) ? chapterNumber(c.id) + ' ' : ''}${c.title || ''}`),
      c.summary ? h('div', { class: 's' }, c.summary) : null, open ? h('div', { class: 's' }, `☐ ${open}`) : null, who.childNodes.length ? who : null].filter(Boolean));
  } else if (it.type === 'marker') {
    const e = entity(it.entityId); if (!e) return; el.style.setProperty('--c', e.color);
    el.append(h('span', { class: 'tok', style: { background: e.color, width: '16px', height: '16px', fontSize: '9px' } }, initials(e.name)), h('span', { class: 'mn' }, e.name));
  } else if (it.type === 'entity') {
    const e = entity(it.ref);
    if (!e) { el.append(h('div', { class: 'muted small' }, it.label || '?')); return; }
    el.style.setProperty('--c', e.color);
    const cover = h('img', { class: 'cover hidden' }); coverUrl(e).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); } });
    el.append(...[cover, h('div', { class: 'et' }, t(e.type === 'location' ? 'place' : e.type)), h('div', { class: 't' }, e.name), e.description ? h('div', { class: 's' }, e.description) : null, tagLine(e, 3)].filter(Boolean));
  } else if (it.type === 'image') {
    const img = h('img', { draggable: 'false' }); el.append(img);
    const name = (it.file || '').split('/').pop();
    fileUrl({ rel: it.file, name, mtime: 0 }).then(u => img.src = u).catch(() => el.append(h('div', { class: 'muted small' }, name)));
  }
}

// ---------- Aufbau ----------
export function openBoard({ highlight = null, map = null, kind = null } = {}) {
  const wasOpen = boardOpen();
  highlightId = highlight;
  if (map) cur = { kind: 'map', id: map };
  else if (kind) cur = { kind };
  // „Im Story Arc zeigen“: auf einem offenen freien Board dort ablegen, sonst in den Story Arc
  if (highlight && !(wasOpen && cur.kind === 'map')) { cur = { kind: 'arc' }; if (entity(highlight) && entity(highlight).type === 'character') arcHighlight(highlight); }
  $('#board').classList.remove('hidden');
  build();
  if (highlight) {
    const e = entity(highlight);
    if (cur.kind === 'map' && e) {
      const m = curMap();
      const have = m.items.find(i => i.type === 'entity' && i.ref === e.id);
      if (!have) {
        const r = cv.host.getBoundingClientRect(); const p = cv.toWorld(r.left + r.width / 2, r.top + r.height / 2);
        let x = p.x - 90, y = p.y - 60;
        const hits = () => cv.all().some(o => o.type !== 'frame' && x < o.x + o.w + 20 && x + 180 + 20 > o.x && y < o.y + o.h + 20 && y + 120 + 20 > o.y);
        for (let k = 0; k < 40 && hits(); k++) { x += 40; y += (k % 2 ? 30 : -10); }
        cv.addItem({ type: 'entity', ref: e.id, label: e.name, x, y, w: 180, h: 120 });
        toast(t('placedOnBoard').replace('{n}', e.name));
      } else { cv.sel = new Set([have.id]); cv.render(); }
    } else if (cur.kind === 'story' && e) {
      const inArc = state.project.chapters.some(c => c.present.includes(e.id) || c.appearing.includes(e.id) || c.locationId === e.id) || state.project.markers.some(m => m.entityId === e.id);
      if (!inArc) toast(t('notInArc').replace('{n}', e.name));
    }
    setTimeout(() => { highlightId = null; if (cv) cv.render(); drawTray(); }, 3500);
  }
}
export function closeBoard() {
  if (cv) { cv.destroy(); cv = null; }
  if (geoMounted) { closeGeo(); geoMounted = false; }
  if (detailId) closeDetail();
  $('#board').classList.add('hidden');
}
export function renderBoard() {
  if (!boardOpen()) return;
  drawSide();
  if (isCanvasKind() && cv) { if (cur.kind === 'figures') { cv.noteExternal(); syncRelEdges(relEdges); drawLegend(); } drawTray(); cv.render(); cv.remember(); if (detailRel) drawDetail(); }
  else if (cur.kind === 'timeline') drawTimeline();
  else if (cur.kind === 'bible') drawBible();
  else if (cur.kind === 'arc') drawArc($('#board .bpage.arc'));
}
// Projektdaten wurden von außen ersetzt (z. B. von Claude): neu aufbauen, sonst schreibt die offene Zeichenfläche in die alten Daten
export function reloadBoard() { if (boardOpen()) { if (detailId && !entity(detailId)) detailId = null; detailRel = null; build(); } }
// Esc: zuerst den Detailbereich schließen; true = erledigt
export function boardEscape() { if (detailId || detailRel) { closeDetail(); return true; } if (cur.kind === 'arc' && arcEscape()) return true; return false; }
export function boardShowEntity(id) { openDetail(id); }
// Rundgang: eine Ansicht zeigen, wahlweise mit geöffnetem Steckbrief (entity) oder ausgewählter Box (select)
export function showView({ kind = null, map = null, entity: id = null, select = null }) {
  if ((detailId || detailRel) && detailId !== id) closeDetail();
  const same = boardOpen() && (map ? cur.kind === 'map' && cur.id === map : cur.kind === kind);
  if (!same) openBoard(map ? { map } : { kind });
  if (id) openDetail(id);
  if (cv && select && cv.byId(select)) { cv.sel = new Set([select]); cv.render(); cv.fit(); }
}

function build() {
  if (cv) { cv.destroy(); cv = null; }
  if (geoMounted && cur.kind !== 'atlas') { closeGeo(); geoMounted = false; }
  if (cur.kind === 'map' && !curMap()) cur = { kind: 'story' };
  const B = $('#board');
  if (cur.kind === 'atlas' && geoMounted && B.querySelector('.bwrap')) { drawSide(); drawHead(); return; }
  B.innerHTML = '';
  const side = h('aside', { class: 'bside' }); const head = h('div', { class: 'bhead' }); const tray = h('div', { class: 'tray' });
  const host = h('div', { class: isCanvasKind() ? 'bcanvas' : 'bpage ' + cur.kind });
  const detail = h('aside', { class: 'bdetail hidden' });
  const grip = trayGrip(tray);
  B.append(h('div', { class: 'bwrap' }, side, h('div', { class: 'bmain' }, head, tray, grip, host), detail));
  B.dataset.kind = cur.kind;
  if (detailId) drawDetail();
  if (!isCanvasKind()) {
    tray.classList.add('hidden'); grip.classList.add('hidden');
    drawSide(); drawHead();
    if (cur.kind === 'timeline') drawTimeline();
    else if (cur.kind === 'bible') drawBible();
    else if (cur.kind === 'arc') drawArc(host);
    else if (cur.kind === 'atlas') { openGeo(host); geoMounted = true; }
    return;
  }
  const isStory = cur.kind === 'story', isFig = cur.kind === 'figures';
  if (isStory || isFig) state.project.boardView = isFig ? 'figures' : 'places';
  const doc = isStory ? storyDoc()[mode()] : isFig ? castBoard() : curMap();
  if (isFig) syncRelEdges(relEdges);
  cv = new CanvasView(host, {
    doc, keepHistory: cur.kind === 'map',
    reserveBottom: isFig ? () => { const l = $('#board .fg-legend'); return l ? l.offsetHeight + 10 : 0; } : null,
    extra: isFig ? {
      get: () => castData().relations,
      set: (rels) => { castData().relations = rels.filter(r => entity(r.a) && entity(r.b)); const b = castBoard(); b.items = b.items.filter(i => i.type !== 'figure' || entity(i.ref)); }
    } : null,
    confirmRemove: isFig ? async (ids, edge) => { const r = edge && relOfEdge(edge); return !r || confirmBox(relQuestion(r), t('delete')); } : null,
    shared: isStory ? storyDoc().edges : isFig ? relEdges : null,
    layout: isStory ? storyLayout : null,
    lockVirtual: isStory ? (ids, on) => { const d = storyDoc(); d.locked = [...(d.locked || []).filter(i => !ids.includes(i)), ...(on ? ids : [])]; } : null,
    renderCard,
    edgeTarget: (a, b) => (isStory && a.startsWith('ch:') && b.startsWith('ch:')) ? storyDoc().edges : doc.edges,
    onChange: () => {
      if (isFig) { const n = applyRelEdges(relEdges); syncRelEdges(relEdges); if (n) emit('meta'); if (detailRel && !state.project.cast.relations.some(r => r.id === detailRel)) closeDetail(); drawLegend(); drawTray(); }
      (isStory || isFig) ? saveMeta(null, 'board') : saveMaps(null);
    },
    onView: () => { (isStory || isFig) ? saveMeta(false) : saveMaps(false); },
    onConnect: isFig ? (a, b) => figConnect(a, b) : null,
    onSelectEdge: isFig ? (id) => { const r = relOfEdge(id); if (r) openRelDetail(r.id); } : null,
    onOpenEdge: isFig ? (id) => { const r = relOfEdge(id); if (r) editRelation(r, {}, () => refreshFig()); return !!r; } : null,
    onCtxEdge: isFig ? (id, ev) => { const r = relOfEdge(id); if (!r) return false; showCtx(ev.clientX, ev.clientY, [{ label: t('fgEdit'), run: () => editRelation(r, {}, () => refreshFig()) }, { label: t('edgeStraight'), run: () => { delete r.bend; refreshFig(); } }, '-', { label: t('delete'), cls: 'danger', run: async () => { if (await confirmBox(relQuestion(r), t('delete'))) { deleteRelation(r); refreshFig(); } } }]); return true; } : null,
    onTool: () => drawHead(),
    onSelect: (it) => { if (isFig && it.type === 'figure') { openDetail(it.ref); return; } if (!detailId) return; const id = it.type === 'entity' ? it.ref : it.type === 'marker' ? it.entityId : null; if (id && id !== detailId) openDetail(id); },
    onOpen: (it) => {
      if (it.type === 'chapter') { closeBoard(); api.openChapter(it.ref); }
      else if (it.type === 'entity' || it.type === 'figure') openDetail(it.ref);
      else if (it.type === 'marker') openDetail(it.entityId);
      else if (it.type === 'image') openLightbox([{ rel: it.file, name: (it.file || '').split('/').pop(), mtime: 0 }], 0, it.file.replace(/\/[^/]+$/, ''));
    },
    onDropVirtual: (it, p, tgt) => isStory ? dropVirtual(it, p, tgt) : null,
    onDropData: (d, p, tgt) => dropData(d, p, tgt),
    onDropFiles: (paths, p, tgt, ev) => dropFiles(paths, p, tgt, ev),
    onCtxItem: (it, m) => itemMenu(it, m),
    onCtxEmpty: (p, m) => emptyMenu(p, m)
  });
  drawSide(); drawHead(); drawTray(); if (isFig) drawLegend();
  if (!doc.view) setTimeout(() => cv && cv.fit(isStory ? { min: 0.55 } : {}), 30); // lange Bücher: lesbar beim Anfang beginnen statt alles winzig
}
// ---------- Board, Modus Figuren ----------
const relQuestion = (r) => t('fgRelDelQ').replace('{a}', (entity(r.a) || {}).name || '?').replace('{b}', (entity(r.b) || {}).name || '?');
function refreshFig() { if (!cv || cur.kind !== 'figures') return; syncRelEdges(relEdges); cv.render(); drawLegend(); drawTray(); if (detailRel) drawDetail(); emit('meta'); }
function drawLegend() {
  const main = $('#board .bmain'); if (!main) return;
  main.querySelectorAll('.fg-legend').forEach(x => x.remove());
  if (cur.kind !== 'figures') return;
  main.append(figureLegend(() => { syncRelEdges(relEdges); cv.render(); drawLegend(); }));
}
function figConnect(fromId, toId) {
  const a = cv.byId(fromId), b = cv.byId(toId);
  if (!a || !b || a.type !== 'figure' || b.type !== 'figure') return false; // Notizen usw.: normale Pfeile
  editRelation(null, { a: a.ref, b: b.ref }, () => refreshFig());
  return true;
}
function openRelDetail(id) { detailRel = id; detailId = null; drawDetail(); }
function addFigure(e, p) {
  const have = figureItemOf(e.id);
  if (have) { cv.sel = new Set([have.id]); cv.render(); toast(t('fgAlreadyOnBoard').replace('{n}', e.name)); return; }
  cv.addItem({ type: 'figure', ref: e.id, x: Math.round(p.x - 86), y: Math.round(p.y - 39), w: 172, h: 78 }); refreshFig();
}

function go(kind, id) { cur = id ? { kind, id } : { kind }; build(); }
// ---------- Konzept-Leiste links ----------
// Alle Ansichten mit Kürzel (Alt+1 … Alt+5); wird auch vom Menü in der oberen Leiste der Schreibansicht benutzt
export function conceptViews() {
  const maps = state.maps || [];
  return [
    { kind: 'arc', icon: 'arc', label: t('arc'), hint: t('csArc'), warn: arcProblems() },
    { kind: 'timeline', icon: 'timeline', label: t('timeline'), hint: t('csTimeline') },
    { kind: 'bible', icon: 'people', label: t('bibleView'), hint: t('csBible'), count: state.project.entities.length },
    { kind: 'atlas', icon: 'map', label: t('atlas'), hint: t('csAtlas') },
    { kind: state.project.boardView === 'figures' ? 'figures' : 'story', icon: 'board', label: t('fgBoard'), hint: t('csBoard') },
    ...maps.map(m => ({ kind: 'map', id: m.id, icon: 'pinboard', label: m.name, map: m }))
  ].map((v, i) => ({ ...v, key: v.map ? '' : 'Alt+' + (i + 1) }));
}
const isOn = (v) => v.kind === 'map' ? cur.kind === 'map' && cur.id === v.id : v.kind === cur.kind || (v.icon === 'board' && (cur.kind === 'story' || cur.kind === 'figures'));
const SIDE_KEY = 'federlicht.boardSide';
let sideSlim = null;
function slim() { if (sideSlim === null) try { sideSlim = localStorage.getItem(SIDE_KEY) === 'slim'; } catch (_) { sideSlim = false; } return sideSlim; }
function toggleSlim() {
  sideSlim = !slim(); try { localStorage.setItem(SIDE_KEY, sideSlim ? 'slim' : 'full'); } catch (_) {}
  drawSide(); window.dispatchEvent(new Event('resize')); // Story Arc passt sich der neuen Breite an
}
function drawSide() {
  const side = $('#board .bside'); if (!side) return;
  const keep = side.scrollTop; side.innerHTML = ''; side.classList.toggle('slim', slim());
  const c = chapter(state.currentId);
  side.append(h('div', { class: 'bs-top' },
    h('button', { class: 'plain bs-back', title: t('csBackHint') + (c ? ': ' + chapterLabel(c.id) : '') + ' (F3)', onclick: closeBoard }, h('span', { html: icon('edit') }),
      h('span', { class: 'n' }, h('b', {}, t('csBack')), c ? h('span', { class: 'sub' }, chapterLabel(c.id)) : null)),
    h('button', { class: 'plain bs-slim', title: t(slim() ? 'csWide' : 'csSlim'), 'aria-label': t(slim() ? 'csWide' : 'csSlim'), html: icon(slim() ? 'next' : 'prev'), onclick: toggleSlim })));
  const item = (v) => h('div', { class: 'bs-row' + (isOn(v) ? ' on' : '') },
    h('button', { class: 'plain bs-item', 'aria-current': isOn(v) ? 'page' : null, title: [slim() || v.map ? v.label : '', v.warn ? t('csWarn').replace('{n}', v.warn) : v.hint, v.key].filter(Boolean).join(' · '),
      onclick: () => go(v.kind, v.id), oncontextmenu: v.map ? (e) => { e.preventDefault(); mapMenu(e.clientX, e.clientY, v.map); } : null, ondblclick: v.map ? () => renameMap(v.map) : null },
      h('span', { class: 'ic', html: icon(v.icon) }), h('span', { class: 'n' }, v.label),
      v.warn ? h('span', { class: 'bs-warn' }, v.warn) : v.count ? h('span', { class: 'bs-count' }, v.count) : null),
    v.map ? h('button', { class: 'plain bs-more', title: t('csBoardMenu'), 'aria-label': t('csBoardMenu') + ': ' + v.label, html: icon('more'), onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); mapMenu(r.left, r.bottom + 2, v.map); } }) : null);
  const views = conceptViews();
  side.append(h('div', { class: 'lbl' }, t('concept')), ...views.filter(v => !v.map).map(item));
  side.append(h('div', { class: 'lbl bs-head' }, h('span', { class: 'n' }, t('csOwnBoards')),
    h('button', { class: 'plain', title: t('newMap'), 'aria-label': t('newMap'), html: icon('plus'), onclick: newMap }),
    h('button', { class: 'plain bs-imp', title: t('importJson'), 'aria-label': t('importJson'), html: icon('import'), onclick: importMap })));
  const own = views.filter(v => v.map);
  if (own.length) side.append(...own.map(item));
  else side.append(h('button', { class: 'plain bs-empty', onclick: newMap }, '+ ' + t('newMap')));
  side.scrollTop = keep;
}
export function boardKey(e) {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !/^Digit[1-5]$/.test(e.code)) return false;
  const v = conceptViews()[+e.code.slice(5) - 1]; if (!v) return false;
  go(v.kind, v.id); return true;
}
function boardSeg() {
  return h('div', { class: 'seg' },
    h('button', { class: cur.kind === 'story' ? 'on' : '', onclick: () => cur.kind !== 'story' && go('story') }, t('fgModePlaces')),
    h('button', { class: cur.kind === 'figures' ? 'on' : '', onclick: () => cur.kind !== 'figures' && go('figures') }, t('fgModeFigures')));
}
function toolBtn(name, ic, title) { return h('button', { class: 'plain tool' + (cv && cv.tool === name ? ' on' : ''), title, html: icon(ic), onclick: () => { cv.setTool(cv.tool === name ? 'select' : name); } }); }
function orderSeg() {
  return h('div', { class: 'seg' },
    h('button', { class: mode() === 'narrative' ? 'on' : '', onclick: () => { state.project.boardMode = 'narrative'; saveMeta(false); build(); } }, t('narrative')),
    h('button', { class: mode() === 'chrono' ? 'on' : '', onclick: () => { state.project.boardMode = 'chrono'; saveMeta(false); build(); } }, t('chronological')));
}
function closeBtnOnly(head) { head.append(closeBtn()); }
const closeBtn = () => h('button', { class: 'plain', html: icon('close'), title: t('close') + ' (Esc)', onclick: closeBoard });
function drawHead() {
  const head = $('#board .bhead'); if (!head) return; head.innerHTML = '';
  if (cur.kind === 'timeline') {
    head.append(h('h2', {}, t('timeline')), orderSeg(), h('span', { class: 'legend' }, '● ' + t('tlPresent') + '   ○ ' + t('tlAppearing') + '   · ' + t('tlMention') + '   —   ' + t('tlClick')), h('span', { style: { flex: 1 } }), closeBtn());
    return;
  }
  if (cur.kind === 'bible') {
    const q = h('input', { class: 'bq', placeholder: t('bibleSearch'), value: bibleQ, oninput: (e) => { bibleQ = e.target.value; drawBible(); } });
    const add = (type, label) => h('button', { onclick: async () => { const n = await prompt(label, '', t('namePh')); if (n) { const e = newEntity(type, n); emit('meta'); openDetail(e.id); } } }, t('newOf').replace('{n}', label));
    head.append(h('h2', {}, t('bibleView')), q, add('character', t('character')), add('location', t('place')), add('item', t('item')), h('span', { style: { flex: 1 } }), trashButton(), closeBtn());
    return;
  }
  if (cur.kind === 'atlas') { head.append(h('h2', {}, t('atlas')), h('span', { style: { flex: 1 } }), closeBtn()); return; }
  if (cur.kind === 'arc') { head.append(h('h2', {}, t('arc')), arcModeSeg(() => { drawHead(); drawArc($('#board .bpage.arc')); }), h('span', { class: 'legend' }, t('arcHeadHint')), h('span', { style: { flex: 1 } }), closeBtn()); return; }
  const isStory = cur.kind === 'story', isFig = cur.kind === 'figures'; const m = curMap();
  head.append(h('h2', {}, isStory || isFig ? t('fgBoard') : m.name));
  if (isStory || isFig) head.append(boardSeg());
  if (isStory) head.append(h('div', { class: 'seg' },
    h('button', { class: mode() === 'narrative' ? 'on' : '', onclick: () => { state.project.boardMode = 'narrative'; saveMeta(false); build(); } }, t('narrative')),
    h('button', { class: mode() === 'chrono' ? 'on' : '', onclick: () => { state.project.boardMode = 'chrono'; saveMeta(false); build(); } }, t('chronological'))));
  head.append(h('div', { class: 'tools' },
    toolBtn('select', 'hand', t('toolSelect')), toolBtn('connect', 'link', t('toolConnect')), toolBtn('note', 'note', t('note') + ' (N)'), toolBtn('text', 'text', t('textItem') + ' (T)'), toolBtn('frame', 'frame', t('frame') + ' (R)'),
    h('button', { class: 'plain tool', title: t('addImage'), html: icon('image'), onclick: addImageDialog }),
    h('span', { class: 'sep' }),
    h('button', { class: 'plain tool', title: t('undo') + ' (Strg+Z)', html: icon('undo'), onclick: () => cv.undo() }),
    h('button', { class: 'plain tool', title: t('redo') + ' (Strg+Y)', html: icon('redo'), onclick: () => cv.redo() }),
    h('button', { class: 'plain tool', title: t('fitView') + ' (Strg+0)', html: icon('fit'), onclick: () => cv.fit() })));
  head.append(h('span', { style: { flex: 1 } }));
  if (isStory) head.append(h('button', { onclick: async () => { const n = await prompt(t('place'), '', t('namePh')); if (n) { newEntity('location', n); emit('meta'); } } }, t('addLocation')));
  if (isFig) { closeBtnOnly(head); return; }
  head.append(h('button', { onclick: (e) => showCtx(e.clientX, e.clientY + 10, [{ label: t('exportJson'), run: () => exportJson() }, { label: t('exportCsv'), run: () => exportCsv() }]) }, t('exportT') + ' ▾'));
  head.append(closeBtn());
}
// ---------- Leiste oben: Höhe per Ziehgriff ----------
const TRAY_KEY = 'federlicht.trayHeight', TRAY_MIN = 34, TRAY_DEF = 68;
function trayLimit(tray) { const main = tray.closest('.bmain'); return Math.max(TRAY_MIN, (main ? main.clientHeight : innerHeight) * 0.7); }
function setTrayH(tray, px, save = true) {
  const v = Math.round(Math.min(trayLimit(tray), Math.max(TRAY_MIN, px)));
  tray.style.maxHeight = v + 'px';
  if (save) try { localStorage.setItem(TRAY_KEY, String(v)); } catch (_) {}
}
function trayGrip(tray) {
  let saved = TRAY_DEF; try { saved = +localStorage.getItem(TRAY_KEY) || TRAY_DEF; } catch (_) {}
  requestAnimationFrame(() => setTrayH(tray, saved, false));
  const g = h('div', { class: 'tray-grip', title: t('trayGrip') });
  g.addEventListener('pointerdown', (e) => {
    e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('on');
    const y0 = e.clientY, h0 = tray.getBoundingClientRect().height;
    const move = (ev) => setTrayH(tray, h0 + ev.clientY - y0);
    const up = () => { g.classList.remove('on'); g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  });
  g.addEventListener('dblclick', () => {
    const now = tray.getBoundingClientRect().height, full = tray.scrollHeight + 2;
    setTrayH(tray, now >= Math.min(full, trayLimit(tray)) - 4 ? TRAY_DEF : full);
  });
  return g;
}
function drawTray() {
  const tray = $('#board .tray'); if (!tray) return; tray.innerHTML = '';
  const chip = (e, kind = 'ent') => h('span', { class: 'chip' + (highlightId === e.id ? ' flash' : ''), draggable: 'true',
    ondragstart: (ev) => ev.dataTransfer.setData('text/plain', JSON.stringify({ kind, entityId: e.id, chapterId: e.id })),
    onclick: () => kind === 'chap' ? (closeBoard(), api.openChapter(e.id)) : openDetail(e.id) }, h('span', { class: 'dot', style: { background: e.color || 'var(--muted)' } }), e.name || chapterLabel(e.id));
  const group = (label, list, kind) => { if (!list.length) return; tray.append(h('span', { class: 'legend' }, label + ':')); for (const e of list) tray.append(chip(e, kind)); };
  if (cur.kind === 'figures') {
    const free = entitiesOf('character').filter(e => !figureItemOf(e.id));
    tray.append(h('span', { class: 'legend' }, t('fgNotOnBoard') + ':'));
    for (const e of free) tray.append(chip(e));
    if (!free.length) tray.append(h('span', { class: 'legend' }, t('fgAllOnBoard')));
    tray.append(h('span', { class: 'chip dashed', onclick: async () => { const n = await prompt(t('character'), '', t('namePh')); if (n) { newEntity('character', n); emit('meta'); } } }, t('addPerson')));
    return;
  }
  // freies Board: nach Tag filtern und alle Treffer auf einmal ablegen
  const isMap = cur.kind === 'map';
  for (const k of [...trayTags]) if (!allTags().some(o => o.tag.toLowerCase() === k)) trayTags.delete(k);
  const tf = isMap && trayTags.size ? (e) => passesTags(e, trayTags) : () => true;
  if (isMap) {
    const bar = tagFilterBar(null, trayTags, () => drawTray());
    if (bar) {
      bar.classList.add('intray'); bar.title = t('tagFilterHint'); tray.append(bar);
      if (trayTags.size === 1) {
        const tg = allTags().find(o => trayTags.has(o.tag.toLowerCase())).tag;
        const hits = state.project.entities.filter(e => hasTag(e, tg));
        tray.append(h('span', { class: 'chip dashed', onclick: () => placeTagged(hits) }, t('tagToBoard').replace('{t}', tg).replace('{n}', hits.length)));
      }
    }
  }
  group(t('characters'), entitiesOf('character').filter(tf));
  if (!trayTags.size) tray.append(h('span', { class: 'chip dashed', onclick: async () => { const n = await prompt(t('character'), '', t('namePh')); if (n) { newEntity('character', n); emit('meta'); } } }, t('addPerson')));
  group(t('items'), entitiesOf('item').filter(tf));
  if (isMap) { group(t('locations'), entitiesOf('location').filter(tf)); if (!trayTags.size) group(t('chapters'), state.project.chapters, 'chap'); }
  tray.append(h('span', { class: 'legend', style: { marginLeft: 'auto' } }, cur.kind === 'story' ? t('boardHintStory') : t('boardHintMap')));
}

// Alle Elemente mit einem Tag im Raster ablegen (nur die, die noch nicht auf dem Board liegen)
function placeTagged(list) {
  const m = curMap(); if (!m || !cv) return;
  const todo = list.filter(e => !m.items.some(i => i.type === 'entity' && i.ref === e.id));
  if (!todo.length) { toast(t('tagPlaced').replace('{n}', 0)); return; }
  const r = cv.host.getBoundingClientRect(); const c = cv.toWorld(r.left + 40, r.top + 40);
  const all = cv.all(); const maxY = all.length ? Math.max(...all.map(o => o.y + o.h)) + 60 : c.y;
  const cols = Math.ceil(Math.sqrt(todo.length * 1.6));
  cv.snap();
  todo.forEach((e, i) => cv.doc.items.push({ id: uid('it'), type: 'entity', ref: e.id, label: e.name, x: Math.round(c.x + (i % cols) * 210), y: Math.round(maxY + Math.floor(i / cols) * 150), w: 180, h: 120 }));
  cv.changed(); toast(t('tagPlaced').replace('{n}', todo.length)); cv.fit();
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
  if (cur.kind === 'figures') { const e = entity(d.entityId); if (e && e.type === 'character' && ['ent', 'tok'].includes(d.kind)) addFigure(e, p); return; }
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
function boardFolder() { return cur.kind === 'story' || cur.kind === 'figures' ? 'quellen/Board' : 'quellen/Karten/' + safeName(curMap().name); }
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
  if (it.type === 'marker') m.push({ label: t('open'), run: () => openDetail(it.entityId) }, { label: t('removeMarker'), run: () => { state.project.markers = state.project.markers.filter(x => x.id !== it.ref); saveMeta(null, 'board'); cv.render(); } });
  if (it.type === 'entity') m.unshift({ label: t('open'), run: () => openDetail(it.ref) });
  if (it.type === 'image') m.unshift({ label: t('open'), run: () => window.api.srcOpenExternal(it.file) });
}
// „+ Figur“, „+ Ort“, „+ Gegenstand“: vorhandenes Element wählen oder neues dieses Typs anlegen und an die Stelle legen
async function addHere(type, p) {
  const cell = cur.kind === 'story' ? cellAt(p) : null;
  if (cell && type === 'location') { // im Orte-Board ist jeder Ort eine Zeile
    const n = await prompt(typeName(type), '', t('namePh')); if (n) { newEntity(type, n); emit('meta'); }
    return;
  }
  const e = await pickEntity({ title: '+ ' + typeName(type), types: [type] }); if (!e || !cv) return;
  if (cell) { state.project.markers.push({ id: uid('m'), entityId: e.id, chapterId: cell.col.id, locationId: cell.loc ? cell.loc.id : null }); saveMeta(null, 'board'); }
  else if (cur.kind === 'figures' && type === 'character') addFigure(e, p);
  else cv.addItem({ type: 'entity', ref: e.id, label: e.name, x: Math.round(p.x), y: Math.round(p.y), w: 180, h: 120 });
  emit('meta');
}
function emptyMenu(p, m) {
  const add = ['character', 'location', 'item'].map(ty => ({ label: '+ ' + typeName(ty), run: () => addHere(ty, p) }));
  if (cur.kind === 'story') {
    const cell = cellAt(p);
    if (cell.inside) add.unshift({ label: '+ ' + t('chapterHere'), run: async () => {
      const title = await prompt(t('chapterHere'), '', t('chapterTitlePh'), { empty: true }); if (title === null) return;
      const n = newChapter({ afterId: cell.col.id, locationId: cell.loc ? cell.loc.id : null, title });
      if (mode() === 'chrono') { n.chrono = cell.col.chrono + 0.5; normalizeChrono(); }
      saveMeta(null, 'board'); cv.render(); emit('struct');
    } });
  } else add.push({ label: '+ ' + t('addChapterCard'), run: () => {
    const r = cv.host.getBoundingClientRect();
    showCtx(r.left + (p.x * cv.view.z + cv.view.x), r.top + (p.y * cv.view.z + cv.view.y), state.project.chapters.map(c => ({ label: chapterLabel(c.id), run: () => cv.addItem({ type: 'chapter', ref: c.id, label: chapterLabel(c.id), x: p.x, y: p.y, w: CARDW, h: CARDH }) })));
  } });
  m.unshift(...add, '-');
}
function laneMenu(ev, loc) {
  const p = state.project; const i = p.locationsOrder.indexOf(loc.id);
  const mv = (d) => { const j = i + d; if (j < 0 || j >= p.locationsOrder.length) return; [p.locationsOrder[i], p.locationsOrder[j]] = [p.locationsOrder[j], p.locationsOrder[i]]; saveMeta(null, 'board'); cv.render(); };
  showCtx(ev.clientX, ev.clientY, [{ label: t('open'), run: () => openDetail(loc.id) }, { label: t('moveUp'), run: () => mv(-1) }, { label: t('moveDown'), run: () => mv(1) }]);
}

// ---------- Karten verwalten ----------
async function newMap() {
  const name = await prompt(t('newMap'), '', t('mapNamePh')); if (!name) return;
  const m = { id: uid('map'), name, items: [], edges: [], view: null }; state.maps.push(m); saveMaps(null);
  cur = { kind: 'map', id: m.id }; build();
}
async function renameMap(m) { const n = await prompt(t('rename'), m.name); if (n) { m.name = n; saveMaps(null); drawSide(); if (cur.id === m.id) drawHead(); } }
function mapMenu(x, y, m) {
  const i = state.maps.indexOf(m);
  const mv = (d) => { state.maps.splice(i, 1); state.maps.splice(i + d, 0, m); saveMaps(null); drawSide(); };
  showCtx(x, y, [
    { label: t('rename'), run: () => renameMap(m) },
    { label: t('duplicate'), run: () => { const c = JSON.parse(JSON.stringify(m)); c.id = uid('map'); c.name += ' (2)'; state.maps.splice(i + 1, 0, c); saveMaps(null); drawSide(); } },
    i > 0 ? { label: t('moveUp'), run: () => mv(-1) } : null,
    i < state.maps.length - 1 ? { label: t('moveDown'), run: () => mv(1) } : null,
    '-',
    { label: t('delete'), cls: 'danger', run: async () => {
      if (!await confirmBox(t('deleteMapQ').replace('{n}', m.name) + (m.items.length ? ' ' + t('deleteMapN').replace('{n}', m.items.length) : ''), t('delete'))) return;
      state.maps = state.maps.filter(x => x !== m); saveMaps(null);
      if (cur.id === m.id) { cur = { kind: 'story' }; build(); } else drawSide();
    } }].filter(Boolean));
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
  const items = cv.all().map(it => ({ id: it.id, type: it.type, x: Math.round(it.x), y: Math.round(it.y), w: it.w, h: it.h, text: it.text, color: it.color, fs: it.fs, file: it.file, locked: it.locked,
    ref: it.type === 'marker' ? it.entityId : it.ref, refType: it.type === 'chapter' ? 'chapter' : (it.type === 'entity' || it.type === 'marker') ? 'entity' : undefined, label: labelOf(it) }));
  return { format: 'federlicht-karte', version: 1, name: cur.kind === 'story' ? `${t('placeBoard')} (${mode() === 'chrono' ? t('chronological') : t('narrative')})` : curMap().name, exported: new Date().toISOString(), items, edges: cv.edges().map(e => ({ ...e })) };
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

// ---------- Detailbereich rechts ----------
function openDetail(id) { if (!entity(id)) return; detailId = id; detailRel = null; drawDetail(); }
function closeDetail() {
  detailId = null; detailRel = null; saveMeta(false);
  const d = $('#board .bdetail'); if (d) { d.classList.add('hidden'); d.innerHTML = ''; }
  emit('meta');
}
function drawDetail() {
  const d = $('#board .bdetail'); if (!d) return;
  if (detailRel) {
    const r = (state.project.cast && state.project.cast.relations || []).find(x => x.id === detailRel);
    if (!r) { closeDetail(); return; }
    const v = relationDetail(r, { onEdit: () => refreshFig(), onOpenEntity: (id) => openDetail(id) });
    d.innerHTML = '';
    d.append(h('header', {}, v.title, h('button', { class: 'plain', html: icon('close'), title: t('close') + ' (Esc)', onclick: closeDetail })), h('div', { class: 'body' }, v.body), h('div', { class: 'foot' }, v.foot));
    d.classList.remove('hidden'); return;
  }
  const v = entityView(detailId, {
    board: true, close: () => closeDetail(),
    boardLabel: cur.kind === 'map' ? t('putOnBoard') : t('showOnBoard'),
    showOnBoard: (id) => openBoard({ highlight: id })
  });
  if (!v) { closeDetail(); return; }
  d.innerHTML = '';
  d.append(h('header', {}, v.title, h('button', { class: 'plain', html: icon('close'), title: t('close') + ' (Esc)', onclick: closeDetail })),
    h('div', { class: 'body' }, v.body), h('div', { class: 'foot' }, v.foot));
  fileDrop(d, () => v.e);
  d.classList.remove('hidden');
}

// ---------- Zeitleiste: Kapitel als Spalten, eine Zeile je Figur / Gegenstand ----------
function drawTimeline() {
  const host = $('#board .bpage.timeline'); if (!host) return;
  const keep = host.firstElementChild ? [host.firstElementChild.scrollLeft, host.firstElementChild.scrollTop] : null;
  host.innerHTML = '';
  const cols = columns();
  if (!cols.length) { host.append(h('div', { class: 'muted', style: { padding: '30px' } }, t('tlEmpty'))); return; }
  const grid = h('div', { class: 'tl', style: { gridTemplateColumns: `190px repeat(${cols.length}, minmax(0, 1fr))`, minWidth: 190 + cols.length * 128 + 'px' } });
  const changed = () => { saveMeta(null, 'kapitel'); emit('meta'); };
  const rowHead = (label, opts = {}) => h('div', { class: 'tl-rh' + (opts.cls ? ' ' + opts.cls : ''), onclick: opts.onclick, title: opts.title || '' },
    opts.color ? h('span', { class: 'bar', style: { background: opts.color } }) : null, h('span', { class: 'n' }, label), opts.count != null ? h('span', { class: 'c' }, opts.count) : null);
  const cell = (c, kids, opts = {}) => h('div', { class: 'tl-c' + (c.id === state.currentId ? ' cur' : '') + (opts.cls ? ' ' + opts.cls : ''), title: opts.title || '', onclick: opts.onclick, style: opts.style }, kids);
  // Kopf: Kapitel
  grid.append(h('div', { class: 'tl-corner' }, t('chapter')));
  for (const c of cols) {
    const loc = entity(c.locationId);
    grid.append(h('div', { class: 'tl-ch' + (c.id === state.currentId ? ' cur' : '') + (c.parent ? ' sub' : ''), title: c.summary || c.title || '', style: { '--c': loc ? loc.color : 'var(--line)' },
      onclick: () => { closeBoard(); api.openChapter(c.id); } },
      h('div', { class: 'num' }, chapterNumber(c.id) || '–'), h('div', { class: 't' }, c.title || t('untitled'))));
  }
  // Ort
  grid.append(rowHead(t('location'), { cls: 'meta' }));
  for (const c of cols) {
    const loc = entity(c.locationId);
    grid.append(cell(c, loc ? h('span', { class: 'tl-loc', style: { '--c': loc.color } }, loc.name) : h('span', { class: 'faint' }, '—'), { cls: 'meta', onclick: (ev) => {
      const items = [{ label: t('noLocation'), run: () => { c.locationId = null; changed(); } }, ...entitiesOf('location').map(l => ({ label: l.name, color: l.color, run: () => { c.locationId = l.id; changed(); } })),
        '-', { label: '+ ' + t('place') + ' …', run: async () => { const n = await prompt(t('place'), '', t('namePh')); if (n) { c.locationId = newEntity('location', n).id; changed(); } } }];
      showCtx(ev.clientX, ev.clientY, items);
    } }));
  }
  // Zeitpunkt
  grid.append(rowHead(t('tlTime'), { cls: 'meta' }));
  for (const c of cols) grid.append(cell(c, c.chronoLabel ? h('span', {}, c.chronoLabel) : h('span', { class: 'faint' }, '—'), { cls: 'meta', onclick: async () => {
    const v = await prompt(t('chrono'), c.chronoLabel || '', t('chronoPh'), { empty: true }); if (v !== null) { c.chronoLabel = v; changed(); } } }));
  // Figuren und Gegenstände
  const mentions = {};
  for (const type of ['character', 'item']) {
    const list = entitiesOf(type); if (!list.length) continue;
    grid.append(h('div', { class: 'tl-sec', style: { gridColumn: `1 / span ${cols.length + 1}` } }, t(type === 'character' ? 'characters' : 'items')));
    for (const e of list) {
      const per = mentions[e.id] = {}; for (const p of passagesFor(e.id)) per[p.chapterId] = (per[p.chapterId] || 0) + 1;
      const n = cols.filter(c => c.present.includes(e.id) || c.appearing.includes(e.id)).length;
      grid.append(rowHead(e.name, { color: e.color, count: n || '', onclick: () => openDetail(e.id), title: e.description || '' }));
      for (const c of cols) {
        const st = c.present.includes(e.id) ? 'present' : c.appearing.includes(e.id) ? 'appearing' : null;
        const mc = per[c.id] || 0;
        const mark = st === 'present' ? h('span', { class: 'tl-dot', style: { background: e.color } }) : st === 'appearing' ? h('span', { class: 'tl-dot ring', style: { borderColor: e.color } }) : mc ? h('span', { class: 'tl-mention', style: { background: e.color } }) : null;
        grid.append(cell(c, [mark, mc ? h('span', { class: 'tl-n' }, mc) : null], {
          cls: 'ent' + (highlightId === e.id ? ' flash' : ''),
          title: `${e.name} · ${chapterLabel(c.id)}${st ? ' · ' + t(st === 'present' ? 'tlPresent' : 'tlAppearing') : ''}${mc ? ` · ${mc} ¶` : ''}`,
          onclick: () => {
            c.present = c.present.filter(x => x !== e.id); c.appearing = c.appearing.filter(x => x !== e.id);
            if (!st) c.present.push(e.id); else if (st === 'present') c.appearing.push(e.id);
            changed();
          }
        }));
      }
    }
  }
  // Offene Ziele
  grid.append(h('div', { class: 'tl-sec', style: { gridColumn: `1 / span ${cols.length + 1}` } }, t('todos')));
  grid.append(rowHead(t('tlGoals'), { cls: 'meta' }));
  for (const c of cols) {
    const open = c.todos.filter(x => !x.done);
    grid.append(cell(c, open.length ? h('span', {}, `☐ ${open.length}`) : (c.todos.length ? h('span', { class: 'faint' }, '✓') : h('span', { class: 'faint' }, '—')),
      { cls: 'meta', title: open.map(x => '☐ ' + x.text).join('\n'), onclick: () => { closeBoard(); api.openChapter(c.id); } }));
  }
  const wrap = h('div', { class: 'tl-scroll' }, eventStrip(() => drawTimeline()), grid);
  host.append(wrap);
  if (keep) { wrap.scrollLeft = keep[0]; wrap.scrollTop = keep[1]; }
}

// ---------- Bibel als ganze Ansicht ----------
function drawBible() {
  const host = $('#board .bpage.bible'); if (!host) return;
  host.innerHTML = '';
  const match = (e) => entityMatches(e, bibleQ) && passesTags(e, bibleTags);
  const bar = tagFilterBar(null, bibleTags, () => drawBible());
  if (bar) host.append(bar);
  for (const [type, label] of [['character', 'characters'], ['location', 'locations'], ['item', 'items']]) {
    const list = entitiesOf(type).filter(match); if (!list.length) continue;
    const grid = h('div', { class: 'bgrid' });
    for (const e of list) {
      const n = usedInChapters(e.id).length;
      const cover = h('img', { class: 'cover hidden' }); coverUrl(e).then(u => { if (u) { cover.src = u; cover.classList.remove('hidden'); } });
      grid.append(h('div', { class: 'bcard' + (detailId === e.id ? ' on' : ''), style: { '--c': e.color }, draggable: 'true',
        ondragstart: (ev) => ev.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'ent', entityId: e.id })),
        onclick: () => { openDetail(e.id); drawBible(); } },
        cover, h('div', { class: 't' }, e.name), e.description ? h('div', { class: 's' }, e.description) : h('div', { class: 's faint' }, '—'), tagLine(e),
        h('div', { class: 'c' }, n ? t('chCount').replace('{n}', n) : '')));
    }
    host.append(h('div', { class: 'lbl' }, `${t(label)} (${list.length})`), grid);
  }
  if (host.childNodes.length === (bar ? 1 : 0)) host.append(h('div', { class: 'muted', style: { padding: '30px' } }, '–'));
}
