// Story Arc: Spannungskurve (Szenen als ziehbare Punkte, Handlungsstränge, Fäden von der Vorbereitung
// zur Einlösung) und Begegnungen (Figurenlinien mit Voraussetzungen). Waagerecht steht immer die Erzählfolge.
import { t, quoted } from './i18n.js';
import { state, emit, saveMeta, chapter, entity, entitiesOf, chapterNumber, chapterLabel, moveChapterTo, uid, PALETTE } from './store.js';
import { h, icon, showCtx, prompt, confirmBox, toast, openModal, closeModal, dialog } from './ui.js';
import { sceneFields, voicesCard } from './figures.js';

export const THREAD_KINDS = [
  { id: 'hint', color: '#8fa9dc' },
  { id: 'prop', color: '#d6b46a' },
  { id: 'secret', color: '#b79bdc' },
  { id: 'promise', color: '#6fb8ad' }
];
const BAD = '#e08a7a';
const kindOf = (id) => THREAD_KINDS.find(k => k.id === id) || THREAD_KINDS[0];

// ---------- Daten ----------
export function arcData() {
  const p = state.project;
  p.arc = p.arc || {};
  p.arc.strands = p.arc.strands || []; p.arc.threads = p.arc.threads || []; p.arc.rules = p.arc.rules || [];
  return p.arc;
}
const strandOf = (id) => arcData().strands.find(s => s.id === id);
const order = () => state.project.chapters;
const idxOf = (id) => order().findIndex(c => c.id === id);
const changed = (kind = 'konzept') => { saveMeta(null, kind); emit('meta'); };
// Faden in falscher Reihenfolge? Offen = kein Ziel
export function threadState(th) {
  const a = idxOf(th.from && th.from.chapterId), b = th.to ? idxOf(th.to.chapterId) : -1;
  if (a < 0) return 'orphan';
  if (!th.to || b < 0) return 'open';
  return b >= a ? 'ok' : 'bad'; // Vorbereitung und Einlösung dürfen in derselben Szene liegen
}
// Voraussetzung: Figuren a und b müssen sich in einer Szene vor „before“ begegnet sein
export function ruleState(r) {
  const bi = idxOf(r.before); if (bi < 0 || !r.a || !r.b) return { ok: false, hit: null, target: null };
  const ch = order(); const has = (c, id) => c.present.includes(id) || c.appearing.includes(id);
  for (let i = 0; i < bi; i++) if (has(ch[i], r.a) && has(ch[i], r.b)) return { ok: true, hit: ch[i], target: ch[bi] };
  return { ok: false, hit: null, target: ch[bi] };
}

// Was nicht aufgeht: Fäden in falscher Reihenfolge oder ohne Anfang, verletzte Voraussetzungen (offene Fäden zählen nicht)
export function arcProblems() {
  const a = arcData();
  return a.threads.filter(th => ['bad', 'orphan'].includes(threadState(th))).length + a.rules.filter(r => !ruleState(r).ok).length;
}

// ---------- Zustand der Ansicht ----------
let mode = 'curve', selId = null, hidden = new Set(), povFilter = '', linking = null, flashEntity = null, host = null, drag = null;
let api = {};
export function setArcApi(a) { api = a; }
export function arcMode(m) { if (m) mode = m; return mode; }
export function arcHighlight(id) { flashEntity = id; mode = 'meet'; setTimeout(() => { flashEntity = null; redraw(); }, 3500); }
export function arcEscape() { if (linking) { linking = null; redraw(); return true; } if (selId) { selId = null; redraw(); return true; } return false; }

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
function smooth(pts) {
  if (!pts.length) return '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    // Steuerpunkte senkrecht begrenzen, damit die Kurve nicht über 0 bzw. 10 hinausschießt
    const cy = (v) => Math.max(TOP, Math.min(TOP + PLOT, v));
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${cy(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${cy(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
const TOP = 34, PLOT = 280, LEFT = 92, RIGHT = 40;

// ---------- Aufbau ----------
export function drawArc(el) {
  host = el || host; if (!host || !host.isConnected) return;
  const keep = host.querySelector('.arc-scroll'); const sx = keep ? keep.scrollLeft : 0;
  host.innerHTML = '';
  if (selId && !chapter(selId)) selId = null;
  const main = h('div', { class: 'arc-main' });
  const scroll = h('div', { class: 'arc-scroll' });
  main.append(toolbar(), scroll);
  host.append(h('div', { class: 'arc-wrap' }, main, h('aside', { class: 'arc-side' }, side())));
  const width = Math.max(320, scroll.clientWidth || host.clientWidth - 340);
  scroll.append(mode === 'curve' ? curve(width) : meet(width));
  scroll.scrollLeft = sx;
}
function redraw() { drawArc(); }
export function arcModeSeg(rebuild) {
  return h('div', { class: 'seg' },
    h('button', { class: mode === 'curve' ? 'on' : '', onclick: () => { mode = 'curve'; rebuild(); } }, t('arcCurve')),
    h('button', { class: mode === 'meet' ? 'on' : '', onclick: () => { mode = 'meet'; rebuild(); } }, t('arcMeet')));
}

function toolbar() {
  const bar = h('div', { class: 'arc-bar' });
  if (mode === 'curve') {
    bar.append(h('span', { class: 'legend' }, t('arcStrands') + ':'));
    for (const st of arcData().strands) {
      const on = !hidden.has(st.id);
      bar.append(h('button', { class: 'arc-chip' + (on ? ' on' : ''), style: { '--c': st.color }, title: t('arcStrandHint'),
        onclick: () => { on ? hidden.add(st.id) : hidden.delete(st.id); redraw(); },
        oncontextmenu: (e) => { e.preventDefault(); strandMenu(e, st); } }, h('span', { class: 'dot', style: { background: st.color } }), st.name));
    }
    bar.append(h('button', { class: 'plain', onclick: addStrand }, '+ ' + t('arcStrand')));
    bar.append(h('span', { style: { flex: 1 } }));
    const povs = [...new Set(order().map(c => c.pov).filter(id => entity(id)))];
    if (povFilter && !povs.includes(povFilter)) povFilter = '';
    if (povs.length) bar.append(h('label', { class: 'legend', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, t('fgPov') + ':',
      h('select', { onchange: (e) => { povFilter = e.target.value; redraw(); } }, h('option', { value: '' }, t('fgPovAll')),
        povs.map(id => h('option', { value: id, selected: id === povFilter ? true : null }, entity(id).name)))));
    bar.append(h('button', { onclick: () => editThread(null) }, '+ ' + t('arcThread')));
  } else {
    bar.append(h('span', { class: 'legend' }, t('arcMeetHint')));
    bar.append(h('span', { style: { flex: 1 } }));
    bar.append(h('button', { onclick: () => editRule(null) }, '+ ' + t('arcRule')));
  }
  if (linking) bar.append(h('span', { class: 'arc-linking' }, t('arcLinkPick'), h('button', { class: 'plain', onclick: () => { linking = null; redraw(); } }, t('cancel'))));
  return bar;
}

// ---------- Spannungskurve ----------
function curve(width) {
  const ch = order(), n = ch.length, arc = arcData();
  const step = Math.max(46, (width - LEFT - RIGHT) / Math.max(1, n - 1));
  const W = LEFT + RIGHT + step * Math.max(1, n - 1);
  const X = (i) => LEFT + i * step, Y = (v) => TOP + (10 - v) / 10 * PLOT;
  const tension = (c) => (drag && drag.id === c.id) ? drag.t : c.tension;
  const AX = TOP + PLOT;
  // Fäden: Ebenen verteilen, damit sich Bögen nicht überdecken
  const threads = arc.threads.filter(th => threadState(th) !== 'orphan').map(th => {
    const a = idxOf(th.from.chapterId), st = threadState(th), b = st === 'open' ? n - 0.4 : idxOf(th.to.chapterId);
    return { th, st, x1: X(Math.min(a, b)), x2: X(Math.max(a, b)), a, b };
  }).sort((p, q) => (p.x2 - p.x1) - (q.x2 - q.x1));
  const levels = [];
  for (const it of threads) { let lv = 0; while ((levels[lv] || []).some(o => it.x1 < o.x2 + 4 && it.x2 > o.x1 - 4)) lv++; (levels[lv] = levels[lv] || []).push(it); it.lv = lv; }
  const LBL = 100, THY = AX + LBL;
  const H = THY + 26 + levels.length * 26 + 20;
  const svg = s('svg', { class: 'arc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  // Raster
  for (const v of [0, 2.5, 5, 7.5, 10]) {
    svg.append(s('line', { class: 'arc-grid', x1: LEFT - 8, x2: W - RIGHT + 16, y1: Y(v), y2: Y(v) }));
    const lab = { 0: t('arcCalm'), 5: t('arcMid'), 10: t('arcHigh') }[v];
    if (lab) svg.append(s('text', { class: 'arc-axis', x: LEFT - 14, y: Y(v) + 4, 'text-anchor': 'end' }, lab));
  }
  // Stränge
  for (const st of arc.strands) {
    if (hidden.has(st.id)) continue;
    const pts = []; ch.forEach((c, i) => { const v = tension(c); if (c.strands && c.strands.includes(st.id) && v != null) pts.push([X(i), Y(v)]); });
    if (pts.length > 1) svg.append(s('path', { class: 'arc-strand', d: smooth(pts), style: { stroke: st.color } }));
  }
  // Hauptkurve: geschrieben durchgezogen, geplant gestrichelt
  const pts = []; ch.forEach((c, i) => { const v = tension(c); if (v != null) pts.push({ p: [X(i), Y(v)], planned: !!c.planned }); });
  const written = pts.filter(q => !q.planned).map(q => q.p);
  svg.append(s('path', { class: 'arc-main-line', d: smooth(written) }));
  const lastW = pts.map(q => q.planned).lastIndexOf(false);
  const plannedPts = pts.filter((q, i) => q.planned || i === lastW).map(q => q.p);
  if (plannedPts.length > 1 && pts.some(q => q.planned)) svg.append(s('path', { class: 'arc-main-line planned', d: smooth(plannedPts) }));
  // Szenen
  ch.forEach((c, i) => {
    const v = tension(c), x = (drag && drag.id === c.id && drag.x != null) ? drag.x : X(i), unset = v == null, y = unset ? Y(5) : Y(v);
    const col = (c.strands || []).filter(id => !hidden.has(id)).map(id => (strandOf(id) || {}).color).find(Boolean) || 'var(--muted)';
    const on = c.id === selId, linkSrc = linking && linking.from === c.id;
    const dim = povFilter && c.pov !== povFilter, pe = entity(c.pov);
    svg.append(s('line', { class: 'arc-stem', x1: X(i), x2: X(i), y1: y, y2: AX }));
    if (c.beat) svg.append(s('text', { class: 'arc-beat', x, y: y - 16, 'text-anchor': i === n - 1 && n > 1 ? 'end' : i === 0 ? 'start' : 'middle' }, c.beat));
    const dot = s('circle', { class: 'arc-pt' + (on ? ' on' : '') + (unset ? ' unset' : '') + (c.planned ? ' planned' : '') + (linkSrc ? ' src' : ''),
      cx: x, cy: y, r: on ? 10 : 8, style: Object.assign(unset ? {} : { fill: c.planned ? 'var(--bg)' : col, stroke: on ? 'var(--strong)' : col }, dim ? { opacity: 0.22 } : {}) },
      s('title', {}, chapterLabel(c.id) + (unset ? ' · ' + t('arcNoTension') : ' · ' + t('arcTension') + ' ' + v) + (pe ? ' · ' + t('fgPov') + ': ' + pe.name : '')));
    if (pe) svg.append(s('text', { class: 'arc-pov', x, y: y + 24, 'text-anchor': 'middle', style: { fill: pe.color, opacity: dim ? 0.3 : 1 } }, pe.name.split(/\s+/)[0]));
    dot.addEventListener('pointerdown', (e) => startDrag(e, c, i, X, step, svg));
    dot.addEventListener('click', () => { if (linking) finishLink(c.id); });
    dot.addEventListener('dblclick', () => api.openChapter && api.openChapter(c.id));
    svg.append(dot);
    const num = chapterNumber(c.id) || '·';
    svg.append(s('text', { class: 'arc-num' + (on ? ' on' : ''), x: X(i), y: AX + 18, 'text-anchor': 'middle', onclick: () => select(c.id) }, num));
    const ttl = (c.title || '').length > 17 ? c.title.slice(0, 16) + '…' : (c.title || '');
    svg.append(s('text', { class: 'arc-ttl', x: X(i) + 3, y: AX + 30, transform: `rotate(-38 ${X(i) + 3} ${AX + 30})`, 'text-anchor': 'end', onclick: () => select(c.id) }, ttl, s('title', {}, chapterLabel(c.id) + (c.chronoLabel ? ' · ' + c.chronoLabel : ''))));
  });
  // Fäden
  if (threads.length) svg.append(s('text', { class: 'arc-axis', x: LEFT - 14, y: THY + 4, 'text-anchor': 'end' }, t('arcThreads')));
  for (const it of threads) {
    const { th, st } = it, y0 = THY, depth = 18 + it.lv * 26;
    const col = st === 'bad' ? BAD : kindOf(th.kind).color;
    const same = it.a === it.b, xa = X(it.a) - (same ? 9 : 0), xb = st === 'open' ? W - RIGHT + 10 : X(it.b) + (same ? 9 : 0);
    const g = s('g', { class: 'arc-thread' + (st === 'open' ? ' open' : '') + (st === 'bad' ? ' bad' : ''), onclick: () => editThread(th) });
    const tip = [th.title || t('untitled'), t('arcKind_' + (th.kind || 'hint')), th.from.quote ? '▸ ' + quoted(th.from.quote) : '', th.to && th.to.quote ? '◂ ' + quoted(th.to.quote) : '',
      st === 'open' ? t('arcOpenHint') : st === 'bad' ? t('arcBadHint') : '', th.note || ''].filter(Boolean).join('\n');
    g.append(s('title', {}, tip));
    g.append(s('path', { d: `M${xa} ${y0} C${xa} ${y0 + depth} ${xb} ${y0 + depth} ${xb} ${y0}`, style: { stroke: col } }));
    g.append(s('circle', { cx: xa, cy: y0, r: 4, style: { fill: col } }));
    if (st === 'open') g.append(s('text', { class: 'arc-q', x: xb, y: y0 - 4, 'text-anchor': 'middle', style: { fill: col } }, '?'));
    else g.append(s('path', { d: `M${xb - 4} ${y0 + 6} L${xb} ${y0} L${xb + 4} ${y0 + 6}`, style: { stroke: col } }));
    const mid = (xa + xb) / 2;
    g.append(s('text', { class: 'arc-tl', x: mid, y: y0 + depth * 0.75 + 4, 'text-anchor': 'middle', style: { fill: col } }, (th.title || t('untitled')) + (st === 'bad' ? '  ⚠' : '')));
    svg.append(g);
  }
  return svg;
}
function startDrag(e, c, i, X, step, svg) {
  if (e.button !== 0 || linking) return; // beim Fadenspannen übernimmt der Klick
  e.preventDefault(); e.stopPropagation();
  const pt = (ev) => { const cur = host.querySelector('.arc-svg') || svg; const r = cur.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  const p0 = pt(e); let moved = false;
  drag = { id: c.id, t: c.tension, x: null };
  const el = e.target; el.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const p = pt(ev);
    if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) < 4) return;
    moved = true;
    drag.t = Math.max(0, Math.min(10, Math.round((10 - (p.y - TOP) / PLOT * 10) * 2) / 2));
    drag.x = Math.abs(p.x - X(i)) > step * 0.5 ? p.x : null;
    const scroll = host.querySelector('.arc-scroll'); const sx = scroll.scrollLeft;
    const fresh = curve(Math.max(320, scroll.clientWidth)); scroll.replaceChildren(fresh); scroll.scrollLeft = sx;
    const ndot = [...fresh.querySelectorAll('.arc-pt')][i];
    if (ndot) { ndot.setPointerCapture(ev.pointerId); ndot.addEventListener('pointermove', move); ndot.addEventListener('pointerup', up); ndot.addEventListener('pointercancel', up); }
  };
  const up = (ev) => {
    const d = drag; drag = null;
    if (!moved) { select(c.id); return; }
    const p = pt(ev); const target = Math.max(0, Math.min(order().length - 1, Math.round((p.x - X(0)) / step)));
    c.tension = d.t;
    if (target !== i) reorder(c, order()[target]);
    changed('board'); emit('struct'); select(c.id);
  };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
function reorder(c, target) {
  if (!target || target.id === c.id) return;
  const cols = order(); const ci = cols.indexOf(c), ti = cols.indexOf(target);
  if (ti > ci) { let k = ti + 1; while (k < cols.length && cols[k].parent === target.id) k++; moveChapterTo(c.id, cols[k] ? cols[k].id : null); }
  else moveChapterTo(c.id, target.id);
}
function select(id) { selId = id; redraw(); }

// ---------- Begegnungen ----------
function meet(width) {
  const ch = order(), n = ch.length, people = entitiesOf('character');
  const NAMEW = 170, ROW = 30, TOPM = 22;
  const step = Math.max(40, (width - NAMEW - 30) / Math.max(1, n - 1));
  const X = (i) => NAMEW + i * step, Yr = (r) => TOPM + r * ROW + ROW / 2;
  const W = NAMEW + 30 + step * Math.max(1, n - 1), AX = TOPM + people.length * ROW + 10, H = AX + 110;
  const svg = s('svg', { class: 'arc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  const broken = new Map(); // Kapitel → verletzte Voraussetzungen
  for (const r of arcData().rules) { const rs = ruleState(r); if (!rs.ok && rs.target) broken.set(rs.target.id, [...(broken.get(rs.target.id) || []), r]); }
  if (!people.length) { svg.append(s('text', { class: 'arc-axis', x: 20, y: 40 }, t('arcNoPeople'))); return svg; }
  people.forEach((p, r) => {
    const fl = flashEntity === p.id;
    svg.append(s('rect', { class: 'arc-row' + (fl ? ' flash' : ''), x: 0, y: TOPM + r * ROW, width: W, height: ROW }));
    svg.append(s('line', { class: 'arc-grid', x1: NAMEW - 10, x2: W - 20, y1: Yr(r), y2: Yr(r) }));
    svg.append(s('text', { class: 'arc-name', x: 10, y: Yr(r) + 4, style: { fill: p.color }, onclick: () => api.openEntity && api.openEntity(p.id) }, p.name.length > 20 ? p.name.slice(0, 19) + '…' : p.name));
  });
  ch.forEach((c, i) => {
    const on = c.id === selId, ys = [];
    people.forEach((p, r) => { if (c.present.includes(p.id) || c.appearing.includes(p.id)) ys.push(Yr(r)); });
    if (ys.length > 1) svg.append(s('line', { class: 'arc-meet' + (on ? ' on' : '') + (c.planned ? ' planned' : ''), x1: X(i), x2: X(i), y1: Math.min(...ys), y2: Math.max(...ys) }));
    people.forEach((p, r) => {
      const st = c.present.includes(p.id) ? 'present' : c.appearing.includes(p.id) ? 'appearing' : null;
      const cell = s('circle', { class: 'arc-cell' + (st ? ' ' + st : '') + (c.planned && st ? ' planned' : ''), cx: X(i), cy: Yr(r), r: st ? 7 : 4,
        style: st ? { fill: st === 'present' && !c.planned ? p.color : 'var(--bg)', stroke: p.color } : {} },
        s('title', {}, `${p.name} · ${chapterLabel(c.id)}${st ? ' · ' + t(st === 'present' ? 'tlPresent' : 'tlAppearing') : ''}`));
      cell.addEventListener('click', () => {
        c.present = c.present.filter(x => x !== p.id); c.appearing = c.appearing.filter(x => x !== p.id);
        if (!st) c.present.push(p.id); else if (st === 'present') c.appearing.push(p.id);
        selId = c.id; changed('kapitel'); redraw();
      });
      svg.append(cell);
    });
    const miss = broken.get(c.id);
    if (miss) {
      const tip = miss.map(r => `${(entity(r.a) || {}).name || '?'} & ${(entity(r.b) || {}).name || '?'}: ${t('arcRuleMissing')}`).join('\n');
      for (const id of new Set(miss.flatMap(r => [r.a, r.b]))) { const r = people.findIndex(p => p.id === id); if (r >= 0) svg.append(s('circle', { class: 'arc-miss', cx: X(i), cy: Yr(r), r: 11 })); }
      svg.append(s('g', { class: 'arc-missmark', onclick: () => editRule(miss[0]) }, s('title', {}, tip), s('circle', { cx: X(i), cy: 9, r: 8 }), s('text', { x: X(i), y: 13, 'text-anchor': 'middle' }, '!')));
    }
    svg.append(s('text', { class: 'arc-num' + (on ? ' on' : ''), x: X(i), y: AX + 14, 'text-anchor': 'middle', onclick: () => select(c.id) }, chapterNumber(c.id) || '·'));
    const sub = (entity(c.locationId) || {}).name || c.chronoLabel || '';
    if (sub) svg.append(s('text', { class: 'arc-ttl', x: X(i) + 3, y: AX + 28, transform: `rotate(-38 ${X(i) + 3} ${AX + 28})`, 'text-anchor': 'end' }, sub.length > 18 ? sub.slice(0, 17) + '…' : sub));
  });
  return svg;
}

// ---------- Seitenleiste ----------
function side() {
  const box = [];
  const c = selId && chapter(selId);
  if (c) box.push(sceneCard(c));
  if (mode === 'meet') box.push(rulesCard());
  else if (!c) box.push(overviewCard(), voicesCard());
  return box;
}
function field(label, ...kids) { return h('div', { class: 'arc-f' }, h('span', { class: 'arc-fl' }, label), h('span', {}, ...kids)); }
function sceneCard(c) {
  const arc = arcData();
  const people = [...c.present, ...c.appearing].map(id => entity(id)).filter(Boolean).map(e => e.name).join(', ');
  const range = h('input', { type: 'range', min: 0, max: 10, step: 0.5, value: c.tension ?? 5, style: { width: '100%' },
    oninput: (e) => { c.tension = parseFloat(e.target.value); val.textContent = c.tension + ' / 10'; },
    onchange: () => { changed('board'); redraw(); } });
  const val = h('strong', {}, c.tension == null ? t('arcNoTension') : c.tension + ' / 10');
  const strands = h('div', { class: 'arc-chips' }, arc.strands.map(st => {
    const on = (c.strands || []).includes(st.id);
    return h('button', { class: 'arc-chip' + (on ? ' on' : ''), style: { '--c': st.color }, onclick: () => {
      c.strands = c.strands || []; c.strands = on ? c.strands.filter(x => x !== st.id) : [...c.strands, st.id]; changed('board'); redraw(); } }, st.name);
  }), arc.strands.length ? null : h('span', { class: 'muted small' }, t('arcNoStrands')));
  const links = arc.threads.filter(th => (th.from && th.from.chapterId === c.id) || (th.to && th.to.chapterId === c.id)).map(th => {
    const st = threadState(th), isFrom = th.from.chapterId === c.id;
    const other = isFrom ? (th.to ? chapterNumber(th.to.chapterId) || chapterLabel(th.to.chapterId) : '?') : chapterNumber(th.from.chapterId) || chapterLabel(th.from.chapterId);
    return h('div', { class: 'arc-link' + (st === 'bad' ? ' bad' : ''), onclick: () => editThread(th) },
      h('span', { class: 'dot', style: { background: st === 'bad' ? BAD : kindOf(th.kind).color } }),
      (isFrom ? t('arcPrepares') : t('arcPaysOff')) + ' ' + (isFrom && !th.to ? t('arcOpen') : t('chapter') + ' ' + other) + ': ' + (th.title || t('untitled')));
  });
  return h('section', { class: 'arc-card' },
    h('div', { class: 'arc-head' }, h('span', { class: 'muted small' }, t('chapter') + ' ' + (chapterNumber(c.id) || '–')),
      h('button', { class: 'arc-badge' + (c.planned ? ' planned' : ''), title: t('arcToggleStatus'), onclick: () => { c.planned = !c.planned; changed('board'); redraw(); } }, c.planned ? t('arcPlanned') : t('arcWritten')),
      h('button', { class: 'plain', html: icon('close'), title: t('close'), onclick: () => { selId = null; redraw(); } })),
    h('h3', { class: 'arc-title', onclick: () => api.openChapter && api.openChapter(c.id), title: t('open') }, c.title || t('untitled')),
    field(t('tlTime'), h('span', { class: 'arc-edit', onclick: async () => { const v = await prompt(t('chrono'), c.chronoLabel || '', t('chronoPh'), { empty: true }); if (v !== null) { c.chronoLabel = v; changed('kapitel'); redraw(); } } }, c.chronoLabel || '—')),
    field(t('location'), (entity(c.locationId) || {}).name || '—'),
    field(t('characters'), people || '—'),
    h('label', { class: 'arc-f' }, h('span', { class: 'arc-fl' }, t('arcTension')), val), range,
    c.tension != null ? h('button', { class: 'plain small', onclick: () => { delete c.tension; changed('board'); redraw(); } }, t('arcClearTension')) : null,
    field(t('arcBeat'), h('span', { class: 'arc-edit', onclick: async () => { const v = await prompt(t('arcBeat'), c.beat || '', t('arcBeatPh'), { empty: true }); if (v !== null) { c.beat = v; changed('board'); redraw(); } } }, c.beat || '—')),
    ...sceneFields(c, redraw, field),
    h('div', { class: 'arc-fl' }, t('arcStrands')), strands,
    h('div', { class: 'arc-fl' }, t('arcThreads')), ...links,
    h('div', { class: 'arc-row-btns' },
      h('button', { onclick: () => { linking = { from: c.id }; mode = 'curve'; redraw(); } }, t('arcSpin')),
      h('button', { class: 'plain', onclick: () => api.openChapter && api.openChapter(c.id) }, t('open'))));
}
function overviewCard() {
  const arc = arcData();
  const issues = arc.threads.filter(th => threadState(th) !== 'ok');
  return h('section', { class: 'arc-card' },
    h('h3', { class: 'arc-title plain' }, t('arcOverview')),
    h('p', { class: 'muted small' }, t('arcOverviewHint')),
    h('div', { class: 'arc-fl' }, t('arcThreads') + ` (${arc.threads.length})`),
    arc.threads.length ? arc.threads.map(th => {
      const st = threadState(th);
      return h('div', { class: 'arc-link' + (st === 'bad' || st === 'orphan' ? ' bad' : ''), onclick: () => editThread(th) },
        h('span', { class: 'dot', style: { background: st === 'bad' || st === 'orphan' ? BAD : kindOf(th.kind).color } }),
        (th.title || t('untitled')) + ' · ' + (chapterNumber(th.from.chapterId) || '?') + ' → ' + (th.to ? chapterNumber(th.to.chapterId) || '?' : '?') + (st === 'open' ? ' · ' + t('arcOpen') : st === 'bad' ? ' · ⚠' : st === 'orphan' ? ' · ⚠ ' + t('arcNoSetup') : ''));
    }) : h('p', { class: 'muted small' }, t('arcNoThreads')),
    issues.length ? h('p', { class: 'small', style: { color: BAD } }, t('arcIssues').replace('{n}', issues.length)) : null);
}
function rulesCard() {
  const rules = arcData().rules;
  const nm = (id) => (entity(id) || {}).name || '?';
  return h('section', { class: 'arc-card' },
    h('h3', { class: 'arc-title plain' }, t('arcRules')),
    h('p', { class: 'muted small' }, t('arcRulesHint')),
    rules.length ? rules.map(r => {
      const rs = ruleState(r);
      return h('div', { class: 'arc-rule' + (rs.ok ? '' : ' bad'), onclick: () => editRule(r) },
        h('span', { class: 'arc-ico' }, rs.ok ? '✓' : '!'),
        h('span', {}, h('span', { class: 'arc-rt' }, `${nm(r.a)} & ${nm(r.b)} → ${t('chapter')} ${rs.target ? chapterNumber(rs.target.id) || '?' : '?'}`),
          h('span', { class: 'muted small' }, (rs.ok ? t('arcRuleOk').replace('{n}', chapterNumber(rs.hit.id) || '?') : rs.target ? t('arcRuleMissing') : t('arcRuleNoChapter')) + (r.why ? ' · ' + r.why : ''))));
    }) : h('p', { class: 'muted small' }, t('arcNoRules')));
}

// ---------- Stränge ----------
async function addStrand() {
  const name = await prompt(t('arcStrand'), '', t('arcStrandPh')); if (!name) return;
  const arc = arcData(); arc.strands.push({ id: uid('s'), name, color: PALETTE[arc.strands.length % PALETTE.length] });
  if (selId) { const c = chapter(selId); c.strands = [...(c.strands || []), arc.strands[arc.strands.length - 1].id]; }
  changed('board'); redraw();
}
function strandMenu(ev, st) {
  showCtx(ev.clientX, ev.clientY, [
    { label: t('rename'), run: async () => { const n = await prompt(t('rename'), st.name); if (n) { st.name = n; changed('board'); redraw(); } } },
    { header: t('color') }, ...PALETTE.map(c => ({ label: c === st.color ? '✓' : ' ', color: c, run: () => { st.color = c; changed('board'); redraw(); } })),
    '-',
    { label: t('delete'), cls: 'danger', run: async () => {
      if (!await confirmBox(t('arcDelStrandQ').replace('{n}', st.name), t('delete'))) return;
      const arc = arcData(); arc.strands = arc.strands.filter(x => x !== st);
      for (const c of order()) if (c.strands) c.strands = c.strands.filter(x => x !== st.id);
      changed('board'); redraw();
    } }]);
}

// ---------- Fäden ----------
function finishLink(toId) {
  const from = linking.from; linking = null;
  if (toId === from) { redraw(); return; }
  const [a, b] = idxOf(from) < idxOf(toId) ? [from, toId] : [toId, from];
  editThread(null, { from: { chapterId: a }, to: { chapterId: b } });
}
function chapterSelect(value, allowOpen, emptyLabel = '— ' + t('arcOpen') + ' —') {
  const sel = h('select', { style: { width: '100%' } });
  if (allowOpen) sel.append(h('option', { value: '' }, emptyLabel));
  for (const c of order()) sel.append(h('option', { value: c.id, selected: c.id === value ? true : null }, (c.parent ? '   ' : '') + chapterLabel(c.id)));
  if (!value && allowOpen) sel.value = '';
  return sel;
}
// Faden anlegen oder bearbeiten. preset: Felder für einen neuen Faden
export function editThread(th, preset = {}) {
  const arc = arcData(); const isNew = !th;
  const d = th ? JSON.parse(JSON.stringify(th)) : { id: uid('f'), title: '', kind: 'hint', from: { chapterId: selId || (order()[0] || {}).id }, to: null, entityId: null, note: '', ...preset };
  const title = h('input', { value: d.title, placeholder: t('arcThreadPh'), autofocus: true, style: { width: '100%' } });
  const kind = h('select', { style: { width: '100%' } }, THREAD_KINDS.map(k => h('option', { value: k.id, selected: k.id === d.kind ? true : null }, t('arcKind_' + k.id))));
  const noFrom = !(d.from && d.from.chapterId), from = chapterSelect(d.from && d.from.chapterId, noFrom, t('arcPickChapter'));
  const to = chapterSelect(d.to && d.to.chapterId, true);
  const ent = h('select', { style: { width: '100%' } }, h('option', { value: '' }, '—'),
    ...['character', 'item', 'location'].flatMap(ty => entitiesOf(ty)).map(e => h('option', { value: e.id, selected: e.id === d.entityId ? true : null }, e.name)));
  const note = h('textarea', { rows: 3, placeholder: t('arcNotePh') }, d.note || '');
  const quote = (q, clear) => q ? h('div', { class: 'arc-quote' }, quoted(q), h('button', { class: 'plain small', onclick: clear }, t('arcRemoveQuote'))) : h('div', { class: 'muted small' }, t('arcQuoteHint'));
  const qFrom = h('div', {}), qTo = h('div', {});
  const drawQ = () => { qFrom.replaceChildren(quote(d.from && d.from.quote, () => { delete d.from.quote; drawQ(); })); qTo.replaceChildren(quote(d.to && d.to.quote, () => { delete d.to.quote; drawQ(); })); };
  drawQ();
  const row = (label, ...kids) => h('label', { class: 'arc-dl' }, h('span', {}, label), ...kids);
  const save = () => {
    if (!from.value) { toast(t('arcPickChapter')); from.focus(); return; }
    d.title = title.value.trim() || t('untitled'); d.kind = kind.value; d.entityId = ent.value || null; d.note = note.value.trim();
    d.from = { ...(d.from || {}), chapterId: from.value }; if (d.from.chapterId !== (th && th.from.chapterId)) { if (th && th.from.quote && d.from.chapterId !== th.from.chapterId) delete d.from.quote; }
    d.to = to.value ? { ...(d.to || {}), chapterId: to.value } : null;
    if (d.to && th && th.to && d.to.chapterId !== th.to.chapterId) delete d.to.quote;
    if (isNew) arc.threads.push(d); else Object.assign(th, d);
    if (!d.from.quote) delete d.from.quote;
    closeModal(); changed('board'); redraw();
  };
  const foot = [
    !isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (await confirmBox(t('arcDelThreadQ'), t('delete'))) { arc.threads = arc.threads.filter(x => x !== th); closeModal(); changed('board'); redraw(); } } }, t('delete')) : null,
    h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))];
  openModal(dialog({ title: isNew ? t('arcNewThread') : t('arcThread'), cls: 'arc-dlg', body: [
    row(t('arcThreadTitle'), title), row(t('arcKind'), kind),
    row(t('arcSetup'), from, qFrom), row(t('arcPayoff'), to, qTo),
    row(t('arcCarrier'), ent), row(t('notes'), note)], foot }));
}
// Aus dem Editor: markierte Textstelle als Vorbereitung bzw. Einlösung eines Fadens
export function threadFromText(role, chapterId, quote) {
  const arc = arcData();
  const list = role === 'from' ? arc.threads : arc.threads.filter(th => idxOf(th.from.chapterId) <= idxOf(chapterId));
  const inp = h('input', { placeholder: t('arcThreadPh'), autofocus: true, style: { width: '100%' } });
  const make = () => {
    const title = inp.value.trim(); if (!title) return;
    const th = { id: uid('f'), title, kind: 'hint', from: role === 'from' ? { chapterId, quote } : { chapterId: (order()[0] || {}).id }, to: role === 'to' ? { chapterId, quote } : null, entityId: null, note: '' };
    arc.threads.push(th); closeModal(); changed('board'); toast('↝ ' + title);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') make(); });
  const pick = (th) => { if (role === 'from') th.from = { chapterId, quote }; else th.to = { chapterId, quote }; closeModal(); changed('board'); toast('↝ ' + th.title); };
  openModal(dialog({ title: role === 'from' ? t('arcAsSetup') : t('arcAsPayoff'), cls: 'small picker', body: [
    h('p', { class: 'muted small' }, quoted(quote.length > 80 ? quote.slice(0, 79) + '…' : quote)),
    h('div', { class: 'arc-fl' }, t('arcNewThread')), inp,
    list.length ? h('div', { class: 'arc-fl' }, t('arcExisting')) : null,
    h('div', { class: 'opts' }, list.map(th => h('button', { class: 'plain', onclick: () => pick(th) },
      h('span', { class: 'dot', style: { width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block', background: kindOf(th.kind).color } }), ' ', th.title,
      h('span', { class: 'muted small' }, ' · ' + (chapterNumber(th.from.chapterId) || '?') + ' → ' + (th.to ? chapterNumber(th.to.chapterId) || '?' : '?')))))],
    foot: [h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: make }, t('ok'))] }));
}

// ---------- Voraussetzungen (Begegnungen) ----------
function editRule(r) {
  const arc = arcData(); const isNew = !r;
  const d = r ? { ...r } : { id: uid('r'), a: null, b: null, before: selId || null, why: '' };
  const people = entitiesOf('character');
  const pSel = (v) => h('select', { style: { width: '100%' } }, h('option', { value: '' }, '—'), people.map(p => h('option', { value: p.id, selected: p.id === v ? true : null }, p.name)));
  const a = pSel(d.a), b = pSel(d.b), before = chapterSelect(d.before, !d.before, t('arcPickChapter'));
  const why = h('input', { value: d.why || '', placeholder: t('arcWhyPh'), style: { width: '100%' } });
  const row = (label, ...kids) => h('label', { class: 'arc-dl' }, h('span', {}, label), ...kids);
  const save = () => {
    if (!a.value || !b.value) { toast(t('arcRuleNeedPeople')); return; }
    if (a.value === b.value) { toast(t('fgRelNeedTwo')); return; }
    if (!before.value) { toast(t('arcPickChapter')); before.focus(); return; }
    Object.assign(d, { a: a.value, b: b.value, before: before.value, why: why.value.trim() });
    if (isNew) arc.rules.push(d); else Object.assign(r, d);
    closeModal(); changed('board'); redraw();
  };
  openModal(dialog({ title: isNew ? t('arcNewRule') : t('arcRule'), cls: 'arc-dlg', body: [
    h('p', { class: 'muted small' }, t('arcRuleExplain')),
    row(t('character') + ' A', a), row(t('character') + ' B', b), row(t('arcBefore'), before), row(t('arcWhy'), why)],
    foot: [!isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (!await confirmBox(t('arcDelRuleQ'), t('delete'))) return; arc.rules = arc.rules.filter(x => x !== r); closeModal(); changed('board'); redraw(); } }, t('delete')) : null,
      h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))] }));
}

let resizeTimer = null;
window.addEventListener('resize', () => { if (!host || !host.isConnected || drag) return; clearTimeout(resizeTimer); resizeTimer = setTimeout(redraw, 150); });
