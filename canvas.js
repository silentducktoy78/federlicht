// Unendliche Zeichenfläche (Miro-ähnlich): Karten, Notizen, Text, Rahmen, Bilder, Pfeile
import { h, icon, showCtx, prompt, toast, toastUndo, hideUndo } from './ui.js';
import { t } from './i18n.js';

export const NOTE_COLORS = ['#c9bf8f', '#a9bfa2', '#a3b4c6', '#c2a3a3', '#b3a8c4', '#9fbfba', '#c4ad94', '#9a9a92'];
const uidc = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Rückgängig-Verlauf je Board, solange das Projekt offen ist (überlebt den Wechsel zu einer anderen Ansicht)
const history = new WeakMap();
const isTyping = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export class CanvasView {
  // opts: doc {items, edges, view}, shared (zusätzliche Kantenliste), layout(), renderCard(item, el), onChange(), onOpen(item),
  //       onDropVirtual(item, pt, target), onDropData(data, pt, target), onDropFiles(paths, pt, target, ev), onCtxItem(item, menu), onCtxEmpty(pt, menu), edgeTarget(a, b),
  //       keepHistory (Verlauf behalten), extra: { get(), set(json) } = weitere Daten, die zum Rückgängig-Schritt gehören (Beziehungen),
  //       confirmRemove(ids, edgeId) → Promise<boolean>, lockVirtual(ids, on) = Sperre für Karten aus layout() merken
  constructor(host, opts) {
    this.host = host; this.o = opts; this.doc = opts.doc;
    this.doc.items = this.doc.items || []; this.doc.edges = this.doc.edges || [];
    this.view = this.doc.view || { x: 200, y: 80, z: 1 };
    this.sel = new Set(); this.selEdge = null; this.tool = 'select';
    const old = opts.keepHistory && history.get(this.doc);
    this.undoStack = old ? old.undo : []; this.redoStack = old ? old.redo : [];
    if (opts.keepHistory) history.set(this.doc, { undo: this.undoStack, redo: this.redoStack });
    this.virtual = []; this.lanes = []; this.columns = [];
    host.classList.add('cv-host'); host.tabIndex = 0; host.innerHTML = '';
    this.world = h('div', { class: 'cv-world' });
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.svg.setAttribute('class', 'cv-edges');
    this.svg.innerHTML = '<defs><marker id="cvArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>';
    this.laneLabels = h('div', { class: 'cv-lanelabels' }); this.colLabels = h('div', { class: 'cv-collabels' });
    this.marquee = h('div', { class: 'cv-marquee hidden' }); this.zoomEl = h('div', { class: 'cv-zoom' });
    host.append(this.world, this.colLabels, this.laneLabels, this.marquee, this.zoomEl);
    this._bind(); this.render(); this.remember();
  }
  // ---------- Hilfen ----------
  all() { return [...this.virtual, ...this.doc.items]; }
  byId(id) { return this.all().find(i => i.id === id); }
  isFree(it) { return !!it && this.doc.items.includes(it); }
  canLock(it) { return !!it && (this.isFree(it) || (!!it.draggable && !!this.o.lockVirtual)); }
  edges() { return [...this.doc.edges, ...(this.o.shared || [])]; }
  toWorld(cx, cy) { const r = this.host.getBoundingClientRect(); return { x: (cx - r.left - this.view.x) / this.view.z, y: (cy - r.top - this.view.y) / this.view.z }; }
  mark() { return JSON.stringify({ d: { items: this.doc.items, edges: this.doc.edges }, s: this.o.shared || [], x: this.o.extra ? this.o.extra.get() : null }); }
  snap() { this._push(this.mark()); }
  _push(m) { this.undoStack.push(m); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack.length = 0; }
  restore(json) {
    const { d, s, x } = JSON.parse(json);
    this.doc.items = d.items; this.doc.edges = d.edges; if (this.o.shared) this.o.shared.splice(0, this.o.shared.length, ...s);
    if (this.o.extra && x) this.o.extra.set(x);
    this.sel.clear(); this.selEdge = null; this.changed();
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(this.mark()); this.restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(this.mark()); this.restore(this.redoStack.pop()); }
  changed(opts = {}) { hideUndo(); this.doc.view = this.view; this.render(); this._busy = true; try { if (!opts.silent && this.o.onChange) this.o.onChange(); } finally { this._busy = false; this.remember(); } }
  remember() { if (this.o.extra) { this._x = JSON.stringify(this.o.extra.get()); this._last = this.mark(); } }
  // Zusatzdaten wurden außerhalb der Zeichenfläche geändert (z. B. Beziehung im Dialog): als eigener Schritt merken
  noteExternal() { if (!this.o.extra || this._busy) return; if (JSON.stringify(this.o.extra.get()) !== this._x) this._push(this._last); }
  saveView() { this.doc.view = { ...this.view }; if (this.o.onView) this.o.onView(); }

  addItem(it) { this.snap(); const item = { id: uidc('it'), w: 180, h: 120, ...it }; this.doc.items.push(item); this.sel = new Set([item.id]); this.changed(); return item; }
  async removeSelection() {
    const free = [...this.sel].filter(id => this.isFree(this.byId(id))), ids = free.filter(id => !this.byId(id).locked), edge = this.selEdge;
    if (ids.length < free.length) toast(t('cvLockedHint'), 4000);
    if (!ids.length && !edge) return;
    if (this.o.confirmRemove && !await this.o.confirmRemove(ids, edge)) return;
    this.snap();
    if (edge) { this.doc.edges = this.doc.edges.filter(e => e.id !== edge); if (this.o.shared) { const i = this.o.shared.findIndex(e => e.id === edge); if (i >= 0) this.o.shared.splice(i, 1); } }
    this.doc.items = this.doc.items.filter(i => !ids.includes(i.id));
    this.doc.edges = this.doc.edges.filter(e => !ids.includes(e.from) && !ids.includes(e.to));
    this.sel.clear(); this.selEdge = null; this.changed();
    toastUndo(ids.length ? t('cvRemoved').replace('{n}', ids.length) : t('cvEdgeRemoved'), () => this.undo());
  }
  // Gesperrte Boxen lassen sich nicht verschieben, in der Größe ändern oder löschen; Text und Farbe bleiben änderbar
  toggleLock(ids = [...this.sel]) {
    const its = ids.map(id => this.byId(id)).filter(i => this.canLock(i)); if (!its.length) return;
    const on = its.some(i => !i.locked), free = its.filter(i => this.isFree(i)), virt = its.filter(i => !this.isFree(i));
    if (free.length) this.snap();
    for (const i of free) if (on) i.locked = true; else delete i.locked;
    if (virt.length) this.o.lockVirtual(virt.map(i => i.id), on);
    this.changed();
  }
  duplicate() {
    const its = [...this.sel].map(id => this.byId(id)).filter(i => this.isFree(i)); if (!its.length) return;
    this.snap(); const ns = new Set();
    for (const i of its) { const c = { ...JSON.parse(JSON.stringify(i)), id: uidc('it'), x: i.x + 30, y: i.y + 30 }; delete c.locked; this.doc.items.push(c); ns.add(c.id); }
    this.sel = ns; this.changed();
  }
  setTool(tl) { this.tool = tl; this.host.dataset.tool = tl; if (this.o.onTool) this.o.onTool(tl); }
  // min: kleinster Zoom (beim ersten Öffnen, damit die Karten lesbar bleiben; dann zählt die obere linke Ecke)
  fit({ min = 0.15 } = {}) {
    const its = this.all(); const r = this.host.getBoundingClientRect();
    if (!its.length && !this.lanes.length) { this.view = { x: r.width / 2, y: r.height / 2, z: 1 }; this.applyView(); return; }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const i of its) { x1 = Math.min(x1, i.x); y1 = Math.min(y1, i.y); x2 = Math.max(x2, i.x + i.w); y2 = Math.max(y2, i.y + i.h); }
    for (const l of this.lanes) { y1 = Math.min(y1, l.y); y2 = Math.max(y2, l.y + l.h); }
    const left = this.lanes.length ? 170 : 40, top = 40, bottom = 40 + (this.o.reserveBottom ? this.o.reserveBottom() : 0);
    const z = Math.max(min, Math.min(1.2, Math.min((r.width - left - 40) / (x2 - x1 + 1), (r.height - top - bottom) / (y2 - y1 + 1))));
    this.view = { x: left - x1 * z + 10, y: top - y1 * z + 10, z }; this.applyView(); this.saveView();
  }
  zoomAt(f, cx, cy) {
    const r = this.host.getBoundingClientRect(); const px = cx - r.left, py = cy - r.top;
    const z = Math.max(0.15, Math.min(2.5, this.view.z * f)); const k = z / this.view.z;
    this.view = { x: px - (px - this.view.x) * k, y: py - (py - this.view.y) * k, z }; this.applyView();
    clearTimeout(this._vt); this._vt = setTimeout(() => this.saveView(), 400);
  }

  // ---------- Darstellung ----------
  applyView() {
    const v = this.view;
    this.world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    this.world.style.setProperty('--iz', 1 / v.z); // Griffe und Schloss bleiben bei jedem Zoom gleich groß
    this.zoomEl.textContent = Math.round(v.z * 100) + ' %';
    this.laneLabels.innerHTML = ''; this.colLabels.innerHTML = '';
    for (const l of this.lanes) this.laneLabels.append(h('div', { class: 'cv-ll', style: { top: (l.y * v.z + v.y) + 'px', height: (l.h * v.z) + 'px' }, onclick: () => l.onClick && l.onClick(), oncontextmenu: (e) => { e.preventDefault(); l.onCtx && l.onCtx(e); } },
      h('span', { class: 'bar', style: { background: l.color || 'var(--faint)' } }), h('span', {}, l.label)));
    for (const c of this.columns) this.colLabels.append(h('div', { class: 'cv-cl', title: c.title || '', style: { left: (c.x * v.z + v.x) + 'px', width: (c.w * v.z) + 'px' } }, c.label));
    this.colLabels.classList.toggle('hidden', !this.columns.length); this.laneLabels.classList.toggle('hidden', !this.lanes.length);
  }
  render() {
    const L = this.o.layout ? this.o.layout() : null;
    this.virtual = L ? L.items : []; this.lanes = L ? L.lanes : []; this.columns = L ? L.columns : [];
    this.world.innerHTML = '';
    if (this.lanes.length) {
      const width = Math.max(...this.columns.map(c => c.x + c.w), 600) + 600;
      for (const l of this.lanes) this.world.append(h('div', { class: 'cv-lane', style: { top: l.y + 'px', height: l.h + 'px', width: width + 400 + 'px', left: '-400px', '--lc': l.color || 'transparent', '--colw': (L.colW || 230) + 'px' } }));
    }
    const its = this.all();
    const order = [...its.filter(i => i.type === 'frame'), ...its.filter(i => i.type !== 'frame')];
    this.els = new Map();
    for (const it of order) { const el = this.itemEl(it); this.els.set(it.id, el); this.world.append(el); }
    this.world.append(this.svg);
    this.drawEdges(); this.drawGrips();
    this.applyView();
  }
  itemEl(it) {
    const el = h('div', { class: `cv-item cv-${it.type}` + (this.sel.has(it.id) ? ' sel' : '') + (it.flash ? ' flash' : '') + (it.locked ? ' locked' : ''), 'data-id': it.id,
      style: { left: it.x + 'px', top: it.y + 'px', width: it.w + 'px', height: it.h + 'px' } });
    if (it.type === 'note') { el.style.setProperty('--nc', it.color || NOTE_COLORS[0]); el.append(h('div', { class: 'cv-text' }, it.text || '')); }
    else if (it.type === 'text') { el.style.fontSize = (it.fs || 22) + 'px'; el.append(h('div', { class: 'cv-text' }, it.text || '')); }
    else if (it.type === 'frame') { el.style.setProperty('--nc', it.color || '#8a877e'); el.append(h('div', { class: 'cv-ftitle' }, it.text || t('frame'))); }
    else if (this.o.renderCard) this.o.renderCard(it, el);
    if (this.isFree(it) || it.connectable) for (const side of ['r', 'l', 't', 'b']) el.append(h('div', { class: 'cv-conn ' + side, title: t('connectHint') }));
    return el;
  }
  // Eckgriffe der ausgewählten Box und Schlösser liegen über den Boxen, damit nichts sie abschneidet oder verdeckt
  drawGrips() {
    this.world.querySelectorAll('.cv-grip, .cv-lock').forEach(x => x.remove());
    const one = this.sel.size === 1 && this.byId([...this.sel][0]);
    const lock = (it) => h('button', { class: 'cv-lock' + (it.locked ? ' on' : ''), 'data-id': it.id, tabindex: '-1', title: t(it.locked ? 'cvUnlock' : 'cvLock') + ' (L)', html: icon(it.locked ? 'lock' : 'unlock'),
      style: { left: it.x + it.w + 'px', top: it.y + 'px' }, onclick: (e) => { e.stopPropagation(); this.toggleLock([it.id]); } });
    for (const it of this.all()) if (it.locked) this.world.append(lock(it));
    if (!one || one.locked) return;
    if (this.canLock(one)) this.world.append(lock(one));
    if (this.isFree(one)) for (const c of ['nw', 'ne', 'sw', 'se']) this.world.append(h('div', { class: 'cv-grip ' + c, 'data-id': one.id, 'data-corner': c, title: t('cvResize'),
      style: { left: one.x + (c[1] === 'e' ? one.w : 0) + 'px', top: one.y + (c[0] === 's' ? one.h : 0) + 'px' } }));
  }
  rectOf(id) { const it = this.byId(id); if (!it) return null; const el = this.els && this.els.get(id); return { x: it.x, y: it.y, w: el ? el.offsetWidth || it.w : it.w, h: el ? el.offsetHeight || it.h : it.h }; }
  // Bogen: bend = Abstand der Kurvenmitte von der geraden Verbindung (positiv = links in Pfeilrichtung)
  edgeGeom(a, b, bend) {
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    return { curved: Math.abs(bend) >= 1, mx, my, nx, ny, cx: mx + 2 * nx * bend, cy: my + 2 * ny * bend };
  }
  drawEdges(temp = null) {
    [...this.svg.querySelectorAll('g')].forEach(g => g.remove());
    this.world.querySelectorAll('.cv-elabel').forEach(x => x.remove());
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const clip = (r, tx, ty) => { const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = tx - cx, dy = ty - cy; if (!dx && !dy) return [cx, cy]; const s = Math.min(Math.abs((r.w / 2) / (dx || 1e-9)), Math.abs((r.h / 2) / (dy || 1e-9))); return [cx + dx * Math.min(s, 1), cy + dy * Math.min(s, 1)]; };
    // Mehrere Pfeile zwischen denselben Elementen fächern automatisch auf
    const groups = new Map();
    for (const e of this.edges()) { const k = [e.from, e.to].sort().join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
    const autoBend = (e) => {
      const grp = groups.get([e.from, e.to].sort().join('|')); const n = grp.length; if (n < 2) return 0;
      const o = (grp.indexOf(e) - (n - 1) / 2) * 46;
      return e.from <= e.to ? o : -o; // Normale dreht sich mit der Richtung -> Vorzeichen angleichen
    };
    for (const e of this.edges()) {
      const a = this.rectOf(e.from), b = this.rectOf(e.to); if (!a || !b) continue;
      const g0 = this.edgeGeom(a, b, e.bend ?? autoBend(e));
      let d, lx, ly;
      if (!g0.curved) {
        const [x1, y1] = clip(a, b.x + b.w / 2, b.y + b.h / 2), [x2, y2] = clip(b, a.x + a.w / 2, a.y + a.h / 2);
        d = `M${x1},${y1} L${x2},${y2}`; lx = (x1 + x2) / 2; ly = (y1 + y2) / 2;
      } else {
        const [x1, y1] = clip(a, g0.cx, g0.cy), [x2, y2] = clip(b, g0.cx, g0.cy);
        d = `M${x1},${y1} Q${g0.cx},${g0.cy} ${x2},${y2}`;
        lx = 0.25 * x1 + 0.5 * g0.cx + 0.25 * x2; ly = 0.25 * y1 + 0.5 * g0.cy + 0.25 * y2;
      }
      const vis = document.createElementNS('http://www.w3.org/2000/svg', 'path'); vis.setAttribute('d', d); vis.setAttribute('class', 'vis' + (this.selEdge === e.id ? ' sel' : '') + (e.dashed ? ' dashed' : '') + (e.cls ? ' ' + e.cls : ''));
      if (e.color) vis.style.stroke = e.color;
      if (e.arrow !== false) vis.setAttribute('marker-end', 'url(#cvArrow)');
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path'); hit.setAttribute('d', d); hit.setAttribute('class', 'hit'); hit.dataset.edge = e.id;
      g.append(vis, hit);
      if (e.label || e.sub) this.world.append(h('div', { class: 'cv-elabel' + (this.selEdge === e.id ? ' sel' : '') + (e.cls ? ' ' + e.cls : ''), 'data-edge': e.id, title: e.title || '', style: { left: lx + 'px', top: ly + 'px', '--ec': e.color || '' } }, e.label || '', e.sub ? h('span', { class: 'cv-esub', 'data-edge': e.id }, e.sub) : null));
      if (this.selEdge === e.id) {
        // Anfasser zum Biegen/Verschieben des Pfeils (sitzt neben einem Label, damit beides greifbar bleibt)
        const hy = e.label ? ly + 18 : ly;
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', lx); c.setAttribute('cy', hy); c.setAttribute('r', 7); c.setAttribute('class', 'cv-bend'); c.dataset.bend = e.id;
        const tt = document.createElementNS('http://www.w3.org/2000/svg', 'title'); tt.textContent = t('edgeBendHint'); c.append(tt);
        g.append(c);
      }
    }
    if (temp) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', `M${temp[0]},${temp[1]} L${temp[2]},${temp[3]}`); p.setAttribute('class', 'vis temp'); g.append(p); }
    this.svg.append(g);
  }

  // ---------- Bedienung ----------
  _bind() {
    const host = this.host;
    let drag = null;
    host.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.cv-lanelabels, .cv-collabels, .cv-zoom, .cv-lock') || isTyping(e.target)) return;
      if (e.target.closest('[draggable="true"]') && !e.target.closest('.cv-conn')) return; // HTML-Drag (Figuren-Token)
      host.focus({ preventScroll: true });
      const p = this.toWorld(e.clientX, e.clientY);
      if (e.button === 1 || (e.button === 0 && this.spaceDown)) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, v: { ...this.view } }; host.setPointerCapture(e.pointerId); return; }
      if (e.button !== 0) return;
      if (e.target.dataset && e.target.dataset.bend) { const ed = this.edges().find(x => x.id === e.target.dataset.bend); if (ed) { drag = { mode: 'bend', e: ed, moved: false }; host.setPointerCapture(e.pointerId); return; } }
      const itEl = e.target.closest('.cv-item, .cv-grip'); const it = itEl && this.byId(itEl.dataset.id);
      const edgeId = (e.target.dataset && e.target.dataset.edge) || (e.target.closest('.cv-elabel') && e.target.closest('.cv-elabel').dataset.edge);
      if (it && (e.target.closest('.cv-conn') || (this.tool === 'connect' && it.type !== 'frame'))) { drag = { mode: 'conn', from: it.id }; host.setPointerCapture(e.pointerId); return; }
      if (e.target.closest('.cv-grip') && it) { drag = { mode: 'resize', it, corner: e.target.closest('.cv-grip').dataset.corner, sx: p.x, sy: p.y, x: it.x, y: it.y, w: it.w, h: it.h, moved: false }; host.setPointerCapture(e.pointerId); return; }
      if (edgeId) {
        // Zeiger festhalten: render() ersetzt das angeklickte Element, ohne das käme nie ein Doppelklick an
        host.setPointerCapture(e.pointerId);
        if (this.selEdge !== edgeId) { this.selEdge = edgeId; this.sel.clear(); this.render(); }
        if (this.o.onSelectEdge) this.o.onSelectEdge(edgeId);
        return;
      }
      if (it) {
        const before = [...this.sel].join() + '|' + this.selEdge;
        if (e.shiftKey) { this.sel.has(it.id) ? this.sel.delete(it.id) : this.sel.add(it.id); }
        else if (!this.sel.has(it.id)) this.sel = new Set([it.id]);
        this.selEdge = null;
        if ([...this.sel].join() + '|' + this.selEdge !== before) { this.render(); if (this.o.onSelect && this.sel.size === 1) this.o.onSelect(it); }
        if (it.locked) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, v: { ...this.view } }; host.setPointerCapture(e.pointerId); return; } // an gesperrten Boxen zieht man die Fläche
        if (!this.isFree(it)) { if (it.draggable) { drag = { mode: 'vmove', it, sx: p.x, sy: p.y, el: this.els.get(it.id) }; host.setPointerCapture(e.pointerId); } return; }
        const moving = [...this.sel].map(id => this.byId(id)).filter(i => this.isFree(i) && !i.locked);
        for (const f of moving.filter(i => i.type === 'frame')) for (const o of this.doc.items) { if (o !== f && !o.locked && !moving.includes(o) && o.x >= f.x && o.y >= f.y && o.x + o.w <= f.x + f.w && o.y + o.h <= f.y + f.h) moving.push(o); }
        drag = { mode: 'move', sx: p.x, sy: p.y, items: moving.map(i => [i, i.x, i.y]), moved: false };
        host.setPointerCapture(e.pointerId); return;
      }
      // leere Fläche
      if (['note', 'text', 'frame'].includes(this.tool)) {
        const base = { note: { w: 180, h: 140, color: NOTE_COLORS[0], text: '' }, text: { w: 260, h: 60, text: t('textItem') }, frame: { w: 520, h: 360, text: t('frame') } }[this.tool];
        const n = this.addItem({ type: this.tool, x: p.x, y: p.y, ...base }); this.setTool('select');
        if (n.type !== 'frame') setTimeout(() => this.editText(n), 30);
        return;
      }
      this.selEdge = null;
      if (e.shiftKey) { drag = { mode: 'marquee', sx: e.clientX, sy: e.clientY, p0: p }; }
      else { if (this.sel.size) { this.sel.clear(); this.render(); } drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, v: { ...this.view } }; }
      host.setPointerCapture(e.pointerId);
    });
    host.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = this.toWorld(e.clientX, e.clientY);
      if (drag.mode === 'pan') { this.view = { ...drag.v, x: drag.v.x + e.clientX - drag.sx, y: drag.v.y + e.clientY - drag.sy }; this.applyView(); }
      else if (drag.mode === 'move') {
        const dx = p.x - drag.sx, dy = p.y - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) * this.view.z < 3) return;
        if (!drag.moved) { this.snap(); drag.moved = true; }
        for (const [i, x0, y0] of drag.items) { i.x = Math.round(x0 + dx); i.y = Math.round(y0 + dy); const el = this.els.get(i.id); if (el) { el.style.left = i.x + 'px'; el.style.top = i.y + 'px'; } }
        this.drawEdges(); this.drawGrips();
      } else if (drag.mode === 'vmove') {
        if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) * this.view.z < 4) return; // ein wackliger Klick verschiebt nichts
        drag.el.style.transform = `translate(${p.x - drag.sx}px, ${p.y - drag.sy}px)`; drag.el.classList.add('dragging'); drag.moved = true;
      } else if (drag.mode === 'resize') {
        const dx = p.x - drag.sx, dy = p.y - drag.sy, it = drag.it, west = drag.corner[1] === 'w', north = drag.corner[0] === 'n';
        if (!drag.moved && Math.hypot(dx, dy) * this.view.z < 3) return;
        if (!drag.moved) { this.snap(); drag.moved = true; }
        // die gegenüberliegende Ecke bleibt stehen
        it.w = Math.max(60, Math.round(drag.w + (west ? -dx : dx))); it.h = Math.max(30, Math.round(drag.h + (north ? -dy : dy)));
        if (west) it.x = drag.x + drag.w - it.w; if (north) it.y = drag.y + drag.h - it.h;
        const el = this.els.get(it.id); Object.assign(el.style, { left: it.x + 'px', top: it.y + 'px', width: it.w + 'px', height: it.h + 'px' }); this.drawEdges(); this.drawGrips();
      } else if (drag.mode === 'bend') {
        const a = this.rectOf(drag.e.from), b = this.rectOf(drag.e.to); if (!a || !b) return;
        if (!drag.moved) { this.snap(); drag.moved = true; }
        const g0 = this.edgeGeom(a, b, 0);
        let bend = Math.round((p.x - g0.mx) * g0.nx + (p.y - g0.my) * g0.ny);
        if (Math.abs(bend) < 8) bend = 0; // rastet als Gerade ein
        drag.e.bend = bend; this.drawEdges();
      } else if (drag.mode === 'conn') {
        const r = this.rectOf(drag.from); this.drawEdges([r.x + r.w / 2, r.y + r.h / 2, p.x, p.y]);
      } else if (drag.mode === 'marquee') {
        const x = Math.min(e.clientX, drag.sx), y = Math.min(e.clientY, drag.sy), r = this.host.getBoundingClientRect();
        Object.assign(this.marquee.style, { left: x - r.left + 'px', top: y - r.top + 'px', width: Math.abs(e.clientX - drag.sx) + 'px', height: Math.abs(e.clientY - drag.sy) + 'px' });
        this.marquee.classList.remove('hidden'); drag.p1 = p;
      }
    });
    const end = (e) => {
      if (!drag) return; const d = drag; drag = null;
      const p = this.toWorld(e.clientX, e.clientY);
      if (d.mode === 'pan') this.saveView();
      else if (d.mode === 'move') { if (d.moved) this.changed(); }
      else if (d.mode === 'resize') { if (d.moved) this.changed(); }
      else if (d.mode === 'bend') { if (d.moved) this.changed(); }
      else if (d.mode === 'vmove') {
        d.el.style.transform = ''; d.el.classList.remove('dragging');
        if (d.moved && this.o.onDropVirtual) { const tgt = this.targetAt(e.clientX, e.clientY, d.it.id); this.o.onDropVirtual(d.it, p, tgt); }
      } else if (d.mode === 'conn') {
        const tgt = this.targetAt(e.clientX, e.clientY, d.from);
        if (tgt && tgt.id !== d.from && this.o.onConnect && this.o.onConnect(d.from, tgt.id, e)) { this.setTool('select'); this.drawEdges(); }
        else if (tgt && tgt.id !== d.from) {
          this.snap();
          const edge = { id: uidc('e'), from: d.from, to: tgt.id, label: '', arrow: true };
          const store = this.o.edgeTarget ? this.o.edgeTarget(d.from, tgt.id) : this.doc.edges;
          store.push(edge); this.selEdge = edge.id; this.sel.clear(); this.setTool('select'); this.changed();
          this.labelMenu(edge, e.clientX, e.clientY, true);
        } else this.drawEdges();
      } else if (d.mode === 'marquee') {
        this.marquee.classList.add('hidden');
        if (d.p1) { const x1 = Math.min(d.p0.x, d.p1.x), x2 = Math.max(d.p0.x, d.p1.x), y1 = Math.min(d.p0.y, d.p1.y), y2 = Math.max(d.p0.y, d.p1.y);
          this.sel = new Set(this.doc.items.filter(i => i.x >= x1 && i.y >= y1 && i.x + i.w <= x2 && i.y + i.h <= y2).map(i => i.id)); this.render(); }
      }
    };
    host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
    host.addEventListener('wheel', (e) => {
      if (isTyping(e.target)) return;
      e.preventDefault();
      if (e.ctrlKey || !e.shiftKey && Math.abs(e.deltaY) >= Math.abs(e.deltaX) && !e.altKey) this.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
      else { this.view.x -= e.deltaX || e.deltaY; this.applyView(); }
    }, { passive: false });
    host.addEventListener('dblclick', (e) => {
      if (isTyping(e.target) || e.target.closest('.cv-lock')) return;
      const under = document.elementsFromPoint(e.clientX, e.clientY).filter(x => host.contains(x));
      const edgeEl = under.find(x => (x.dataset && x.dataset.edge));
      if (edgeEl) { if (!(this.o.onOpenEdge && this.o.onOpenEdge(edgeEl.dataset.edge))) this.editEdge(edgeEl.dataset.edge); return; }
      const it = this.targetAt(e.clientX, e.clientY);
      if (it) { if (['note', 'text'].includes(it.type)) this.editText(it); else if (it.type === 'frame') this.editFrame(it); else if (this.o.onOpen) this.o.onOpen(it); return; }
      const p = this.toWorld(e.clientX, e.clientY);
      const n = this.addItem({ type: 'note', x: p.x - 90, y: p.y - 70, w: 180, h: 140, color: NOTE_COLORS[0], text: '' }); setTimeout(() => this.editText(n), 30);
    });
    host.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = this.toWorld(e.clientX, e.clientY);
      const edgeId = (e.target.dataset && e.target.dataset.edge) || (e.target.closest('.cv-elabel') && e.target.closest('.cv-elabel').dataset.edge);
      if (edgeId) { if (this.o.onCtxEdge && this.o.onCtxEdge(edgeId, e)) return; return this.edgeMenu(edgeId, e); }
      const itEl = e.target.closest('.cv-item, .cv-grip, .cv-lock'); const it = itEl && this.byId(itEl.dataset.id);
      if (it) {
        if (!this.sel.has(it.id)) { this.sel = new Set([it.id]); this.render(); }
        const m = [];
        if (it.type === 'note' || it.type === 'text') m.push({ label: t('editText'), run: () => this.editText(it) });
        if (it.type === 'frame') m.push({ label: t('rename'), run: () => this.editFrame(it) });
        if (it.type === 'text') m.push({ label: t('bigger'), run: () => { this.snap(); it.fs = Math.min(72, (it.fs || 22) + 4); this.changed(); } }, { label: t('smaller'), run: () => { this.snap(); it.fs = Math.max(12, (it.fs || 22) - 4); this.changed(); } });
        if (it.type === 'note' || it.type === 'frame') { m.push({ header: t('color') }); for (const c of NOTE_COLORS) m.push({ label: '', color: c, cls: 'swatch', run: () => { this.snap(); for (const id of this.sel) { const x = this.byId(id); if (x && (x.type === 'note' || x.type === 'frame')) x.color = c; } this.changed(); } }); }
        if (this.o.onCtxItem) this.o.onCtxItem(it, m);
        if (this.canLock(it)) m.push('-', { label: t(it.locked ? 'cvUnlock' : 'cvLock') + '  (L)', run: () => this.toggleLock(this.sel.has(it.id) ? [...this.sel].filter(id => !!(this.byId(id) || {}).locked === !!it.locked) : [it.id]) });
        if (this.isFree(it)) {
          m.push({ label: t('duplicate') + '  (Strg+D)', run: () => this.duplicate() },
            { label: t('toFront'), run: () => { this.snap(); this.doc.items = [...this.doc.items.filter(x => x !== it), it]; this.changed(); } },
            { label: t('toBack'), run: () => { this.snap(); this.doc.items = [it, ...this.doc.items.filter(x => x !== it)]; this.changed(); } },
            ...(it.locked ? [] : [{ label: t('delete') + '  (Entf)', run: () => this.removeSelection() }]));
        }
        if (m.length) showCtx(e.clientX, e.clientY, m);
        return;
      }
      const m = [
        { label: '+ ' + t('note'), run: () => { const n = this.addItem({ type: 'note', x: p.x, y: p.y, w: 180, h: 140, color: NOTE_COLORS[0], text: '' }); setTimeout(() => this.editText(n), 30); } },
        { label: '+ ' + t('textItem'), run: () => { const n = this.addItem({ type: 'text', x: p.x, y: p.y, w: 260, h: 60, text: t('textItem') }); setTimeout(() => this.editText(n), 30); } },
        { label: '+ ' + t('frame'), run: () => this.addItem({ type: 'frame', x: p.x, y: p.y, w: 520, h: 360, text: t('frame') }) }];
      if (this.o.onCtxEmpty) this.o.onCtxEmpty(p, m);
      m.push('-', { label: t('fitView'), run: () => this.fit() });
      showCtx(e.clientX, e.clientY, m);
    });
    // Ablegen per HTML-Drag (Figuren aus der Ablage, Dateien aus dem Explorer)
    host.addEventListener('dragover', (e) => { e.preventDefault(); const it = this.targetAt(e.clientX, e.clientY); this.host.querySelectorAll('.cv-item.dropt').forEach(x => x.classList.remove('dropt')); if (it && this.els.get(it.id)) this.els.get(it.id).classList.add('dropt'); });
    host.addEventListener('dragleave', () => this.host.querySelectorAll('.cv-item.dropt').forEach(x => x.classList.remove('dropt')));
    host.addEventListener('drop', (e) => {
      e.preventDefault(); this.host.querySelectorAll('.cv-item.dropt').forEach(x => x.classList.remove('dropt'));
      const p = this.toWorld(e.clientX, e.clientY); const tgt = this.targetAt(e.clientX, e.clientY);
      if (e.dataTransfer.files && e.dataTransfer.files.length) { const paths = [...e.dataTransfer.files].map(f => window.api.pathForFile(f)).filter(Boolean); if (paths.length && this.o.onDropFiles) this.o.onDropFiles(paths, p, tgt, e); return; }
      let data = null; try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch {}
      if (data && this.o.onDropData) this.o.onDropData(data, p, tgt);
    });
    this._key = (e) => {
      if (!this.host.isConnected || this.host.offsetParent === null || isTyping(document.activeElement) || document.querySelector('#modal:not(.hidden)')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === ' ' && document.activeElement && document.activeElement.closest('button, a, [role=button]')) return; // Leertaste bedient dort den Knopf
      if (e.key === ' ') { this.spaceDown = e.type === 'keydown'; if (e.type === 'keydown') e.preventDefault(); return; }
      if (e.type !== 'keydown') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && (this.sel.size || this.selEdge)) { e.preventDefault(); this.removeSelection(); }
      else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicate(); }
      else if (mod && e.key === '0') { e.preventDefault(); this.fit(); }
      else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); const r = host.getBoundingClientRect(); this.zoomAt(1.2, r.left + r.width / 2, r.top + r.height / 2); }
      else if (mod && e.key === '-') { e.preventDefault(); const r = host.getBoundingClientRect(); this.zoomAt(1 / 1.2, r.left + r.width / 2, r.top + r.height / 2); }
      else if (!mod && e.key.toLowerCase() === 'n') this.setTool('note');
      else if (!mod && e.key.toLowerCase() === 't') this.setTool('text');
      else if (!mod && e.key.toLowerCase() === 'r') this.setTool('frame');
      else if (!mod && e.key.toLowerCase() === 'l' && this.sel.size) { e.preventDefault(); this.toggleLock(); }
      else if (!mod && e.key.toLowerCase() === 'v') this.setTool(this.tool === 'connect' ? 'select' : 'connect');
      else if (e.key === 'Escape' && (this.sel.size || this.selEdge || this.tool !== 'select')) { e.stopPropagation(); this.sel.clear(); this.selEdge = null; this.setTool('select'); this.render(); }
    };
    document.addEventListener('keydown', this._key, true); document.addEventListener('keyup', this._key, true);
  }
  destroy() { hideUndo(); document.removeEventListener('keydown', this._key, true); document.removeEventListener('keyup', this._key, true); }
  targetAt(cx, cy, excludeId = null) {
    for (const el of document.elementsFromPoint(cx, cy)) { const ie = el.closest && el.closest('.cv-item'); if (ie && ie.dataset.id !== excludeId && this.host.contains(ie) && !ie.classList.contains('cv-frame')) return this.byId(ie.dataset.id); }
    for (const el of document.elementsFromPoint(cx, cy)) { const ie = el.closest && el.closest('.cv-frame'); if (ie && ie.dataset.id !== excludeId && this.host.contains(ie)) return this.byId(ie.dataset.id); }
    return null;
  }
  editText(it) {
    const el = this.els.get(it.id); if (!el) return; const tx = el.querySelector('.cv-text'); if (!tx) return;
    this.snap(); tx.contentEditable = 'true'; tx.focus();
    const r = document.createRange(); r.selectNodeContents(tx); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    tx.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) tx.blur(); };
    tx.onblur = () => { tx.contentEditable = 'false'; const v = tx.innerText.replace(/\n$/, ''); if (v !== it.text) { it.text = v; this.changed(); } else this.undoStack.pop(); };
  }
  async editFrame(it) { const v = await prompt(t('frame'), it.text || ''); if (v != null) { this.snap(); it.text = v; this.changed(); } }
  async editEdge(id) {
    const e = this.edges().find(x => x.id === id); if (!e) return;
    const v = await prompt(t('edgeLabel'), e.label || '', t('edgeLabelPh'), { empty: true }); if (v === null) return;
    this.snap(); e.label = v; this.changed();
  }
  setEdgeLabel(e, v) { this.snap(); e.label = v; this.changed(); }
  labelMenu(e, x, y, fresh = false) {
    const m = [{ header: t('edgeLabel') }];
    for (const p of t('edgePresets').split('|')) m.push({ label: p, run: () => this.setEdgeLabel(e, p) });
    m.push({ label: t('edgeCustom'), run: () => this.editEdge(e.id) });
    if (fresh) m.push({ label: t('edgeNoLabel'), run: () => {} });
    m.push('-', { header: t('edgeStyle') },
      { label: e.arrow === false ? t('arrowOn') : t('arrowOff'), run: () => { this.snap(); e.arrow = e.arrow === false; this.changed(); } },
      { label: e.dashed ? t('solid') : t('dashed'), run: () => { this.snap(); e.dashed = !e.dashed; this.changed(); } });
    showCtx(x, y, m);
  }
  edgeMenu(id, ev) {
    const e = this.edges().find(x => x.id === id); if (!e) return; this.selEdge = id; this.sel.clear(); this.render();
    showCtx(ev.clientX, ev.clientY, [
      { label: t('edgeLabel') + ' ▸', run: () => setTimeout(() => this.labelMenu(e, ev.clientX, ev.clientY), 0) },
      { label: t('edgeCustom'), run: () => this.editEdge(id) },
      { label: e.arrow === false ? t('arrowOn') : t('arrowOff'), run: () => { this.snap(); e.arrow = e.arrow === false; this.changed(); } },
      { label: e.dashed ? t('solid') : t('dashed'), run: () => { this.snap(); e.dashed = !e.dashed; this.changed(); } },
      { label: t('reverse'), run: () => { this.snap(); [e.from, e.to] = [e.to, e.from]; if (e.bend) e.bend = -e.bend; this.changed(); } },
      { label: t('edgeStraight'), run: () => { this.snap(); e.bend = 0; this.changed(); } },
      { label: t('edgeAutoBend'), run: () => { this.snap(); delete e.bend; this.changed(); } },
      '-', { label: t('delete'), run: () => this.removeSelection() }]);
  }
}
