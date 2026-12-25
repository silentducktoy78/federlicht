// Quellenordner, Dokumentbetrachter, Verknüpfungen, Konzeptart
import { t, quoted } from './i18n.js';
import { state, emit, on, folderOf, saveLinks, uid, chapter, chapterLabel, entity, linksForFile, folderOfFile, noteEdit } from './store.js';
import { h, icon, openModal, closeModal, dialog, toast, confirmBox } from './ui.js';

let api = {};
export function setSourcesApi(a) { api = a; }

// ---------- Dateilisten & Bild-URLs ----------
const listCache = new Map();
export function listFolder(folder) {
  if (!listCache.has(folder)) listCache.set(folder, window.api.srcList(folder).catch(() => ({ files: [], art: [] })));
  return listCache.get(folder);
}
export function invalidateSources() { listCache.clear(); }
const urlCache = new Map();
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf' };
export async function fileUrl(f) {
  const key = f.rel + '|' + f.mtime;
  if (urlCache.has(key)) return urlCache.get(key);
  const buf = await window.api.srcRead(f.rel);
  const ext = f.name.split('.').pop().toLowerCase();
  const url = URL.createObjectURL(new Blob([buf], { type: MIME[ext] || 'application/octet-stream' }));
  urlCache.set(key, url);
  return url;
}
// Verkleinerte Fassung für Karten, Listen und Hintergrund; das Original kommt erst beim Vergrößern
const thumbCache = new Map();
export function thumbUrl(f, px = 640) {
  const key = f.rel + '|' + f.mtime + '|' + px;
  if (!thumbCache.has(key)) {
    const p = (async () => { const b = window.api.srcThumb ? await window.api.srcThumb(f, px).catch(() => null) : null; return b ? URL.createObjectURL(b) : fileUrl(f); })();
    thumbCache.set(key, p); p.catch(() => thumbCache.delete(key));
  }
  return thumbCache.get(key);
}
const KIND_ICON = { pdf: 'PDF', image: 'BILD', docx: 'DOC', text: 'TXT', other: 'DATEI' };
const linkKinds = () => [['beleg', t('kBeleg')], ['wort', t('kWort')], ['notiz', t('kNotiz')]];
export function kindLabel(k) { return (linkKinds().find(x => x[0] === k) || [0, k])[1]; }

// Dateien aus dem Explorer ablegen
async function dropFiles(ev, folder) {
  ev.preventDefault();
  const paths = [...(ev.dataTransfer.files || [])].map(f => window.api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  const n = await window.api.srcImportPaths(folder, paths);
  if (n.length) noteEdit('quellen'); invalidateSources(); emit('sources'); toast(`${n.length} ${t('filesAdded')}`);
}
function dropZone(el, folder) {
  el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { e.stopPropagation(); el.classList.remove('drop'); dropFiles(e, folder); });
}

// ---------- Panel für Seitenleiste / Detailansicht ----------
// Offene Panels zeigen neue Dateien sofort, auch im Detailfenster
const panels = new Set();
on((what) => {
  if (what !== 'sources') return;
  for (const p of panels) { if (p.wrap.isConnected) p.load(); else if (Date.now() - p.born > 2000) panels.delete(p); }
});
export function sourcesPanel(obj, { compact = false } = {}) {
  const folder = folderOf(obj);
  const wrap = h('div', { class: 'srcpanel' });
  const artBox = h('div', { class: 'artrow' }, h('span', { class: 'muted small' }, '…'));
  const fileBox = h('div', { class: 'srclist' });
  wrap.append(
    h('div', { class: 'lbl' }, t('conceptArt')), artBox,
    h('div', { class: 'lbl' }, t('sources')), fileBox,
    h('div', { class: 'row', style: { marginTop: '6px', flexWrap: 'wrap' } },
      h('button', { onclick: async () => { const n = await window.api.srcImport(folder); if (n.length) { noteEdit('quellen'); invalidateSources(); emit('sources'); } } }, t('addFiles')),
      h('button', { onclick: async () => { const n = await window.api.srcImport(folder + '/Konzeptart'); if (n.length) { noteEdit('quellen'); invalidateSources(); emit('sources'); } } }, '+ ' + t('conceptArt')),
      h('button', { class: 'plain', title: folder, onclick: () => window.api.srcReveal(folder) }, t('openFolder'))),
    h('div', { class: 'small muted', style: { marginTop: '4px' } }, t('dropHint')));
  dropZone(fileBox, folder); dropZone(artBox, folder + '/Konzeptart');
  const load = () => listFolder(folder).then(({ files, art }) => {
    artBox.innerHTML = '';
    const imgs = art.filter(f => f.kind === 'image');
    for (const [i, f] of imgs.entries()) {
      const im = h('img', { class: 'thumb', title: f.name, onclick: () => openLightbox(imgs, i, folder) });
      thumbUrl(f).then(u => im.src = u).catch(() => {});
      artBox.append(im);
    }
    for (const f of art.filter(f => f.kind !== 'image')) artBox.append(h('a', { class: 'artdoc', onclick: () => openViewer({ folder, file: f.rel }) }, f.name));
    if (!art.length) artBox.append(h('span', { class: 'muted small' }, t('noArt')));
    fileBox.innerHTML = '';
    for (const f of files) {
      const n = linksForFile(f.rel).length;
      fileBox.append(h('div', { class: 'srcitem', onclick: () => openViewer({ folder, file: f.rel }) },
        h('span', { class: 'ft' }, KIND_ICON[f.kind]), h('span', { class: 'n' }, f.name), n ? h('span', { class: 'c' }, `${n} ↔`) : null));
    }
    if (!files.length) fileBox.append(h('div', { class: 'muted small' }, t('noSources')));
  });
  load(); panels.add({ wrap, load, born: Date.now() });
  return wrap;
}

// Titelbild (erstes Konzeptart-Bild) für Karten
export async function coverUrl(obj, px) {
  if (!obj || !obj.folder) return null;
  const { art } = await listFolder(obj.folder);
  const f = art.find(x => x.kind === 'image');
  return f ? thumbUrl(f, px) : null;
}

// ---------- Lightbox ----------
export function openLightbox(items, idx, folder) {
  let i = idx;
  const img = h('img', { class: 'lbimg' });
  const cap = h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '6px' } });
  const show = async () => { img.src = await fileUrl(items[i]); cap.textContent = `${items[i].name.replace(/\.[^.]+$/, '')}  ·  ${i + 1} / ${items.length}`; };
  const step = (d) => { i = (i + d + items.length) % items.length; show(); };
  const body = h('div', { class: 'lightbox', tabindex: '0', onkeydown: (e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); } },
    h('div', { class: 'lbstage' }, items.length > 1 ? h('button', { class: 'plain lbnav', html: icon('prev'), onclick: () => step(-1) }) : null, img, items.length > 1 ? h('button', { class: 'plain lbnav', html: icon('next'), onclick: () => step(1) }) : null), cap);
  openModal(dialog({ title: t('conceptArt'), cls: 'wide', body, foot: [h('button', { onclick: () => window.api.srcOpenExternal(items[i].rel) }, t('openExternal')), h('button', { onclick: () => window.api.srcReveal(folder + '/Konzeptart') }, t('openFolder'))] }));
  show(); setTimeout(() => body.focus(), 30);
}

// ---------- Text in Container finden (leerzeichen-tolerant) ----------
export function findInContainer(root, quote) {
  if (!quote) return null;
  const nodes = []; const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n, compact = '', map = [];
  while ((n = walker.nextNode())) {
    for (let k = 0; k < n.nodeValue.length; k++) { const c = n.nodeValue[k]; if (!/\s/.test(c)) { compact += c.toLowerCase(); map.push([n, k]); } }
  }
  const q = quote.replace(/\s+/g, '').toLowerCase(); if (!q) return null;
  const at = compact.indexOf(q); if (at < 0) return null;
  const [sn, so] = map[at], [en, eo] = map[at + q.length - 1];
  const r = document.createRange(); r.setStart(sn, so); r.setEnd(en, eo + 1); return r;
}
function flashIn(r, scroller) {
  if (!r) return;
  if (CSS.highlights) { CSS.highlights.set('srcflash', new Highlight(r)); }
  const rect = r.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
  scroller.scrollTop += rect.top - sr.top - scroller.clientHeight * 0.3;
}

// ---------- Betrachter ----------
let pdfjs = null;
async function loadPdfjs() {
  if (!pdfjs) { pdfjs = await import('./vendor/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href; }
  return pdfjs;
}

async function renderPdf(view, buf, { page = 1, quote = '' } = {}) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
  const first = await doc.getPage(1);
  const width = Math.max(300, view.clientWidth - 40);
  const base = first.getViewport({ scale: 1 });
  const scale = width / base.width;
  const pages = [];
  const rendered = new Map();
  const renderPage = (n) => {
    if (rendered.has(n)) return rendered.get(n);
    const p = (async () => {
      const div = pages[n - 1];
      const pg = await doc.getPage(n);
      const vp = pg.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const canvas = h('canvas', { width: Math.floor(vp.width * dpr), height: Math.floor(vp.height * dpr), style: { width: vp.width + 'px', height: vp.height + 'px' } });
      div.style.height = vp.height + 'px'; div.style.width = vp.width + 'px';
      div.style.setProperty('--scale-factor', scale); div.style.setProperty('--total-scale-factor', scale);
      div.append(canvas);
      await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      const tl = h('div', { class: 'textLayer' }); div.append(tl);
      await new lib.TextLayer({ textContentSource: pg.streamTextContent(), container: tl, viewport: vp }).render();
    })();
    rendered.set(n, p); return p;
  };
  const io = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) renderPage(+e.target.dataset.page); }, { root: view, rootMargin: '400px' });
  for (let n = 1; n <= doc.numPages; n++) {
    const div = h('div', { class: 'pdfpage', 'data-page': n, style: { width: base.width * scale + 'px', height: base.height * scale + 'px' } });
    view.append(h('div', { class: 'pagelabel' }, `${t('page')} ${n}`), div); pages.push(div); io.observe(div);
  }
  if (page > 1 || quote) {
    const target = Math.min(page, doc.numPages);
    await renderPage(target);
    pages[target - 1].scrollIntoView({ block: 'start' });
    if (quote) flashIn(findInContainer(pages[target - 1], quote), view);
  }
  view._currentPage = () => { const vr = view.getBoundingClientRect(); let best = 1; for (const d of pages) { if (d.getBoundingClientRect().top - vr.top < vr.height * 0.4) best = +d.dataset.page; } return best; };
}

function renderImage(view, url, { rect = null, selectable = false } = {}) {
  const img = h('img', { src: url, class: 'srcimg', draggable: 'false' });
  const box = h('div', { class: 'imgbox' }, img);
  const sel = h('div', { class: 'imgsel hidden' }); box.append(sel);
  const draw = (r) => { if (!r) { sel.classList.add('hidden'); return; } Object.assign(sel.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }); sel.classList.remove('hidden'); };
  draw(rect); view._rect = null;
  if (selectable) {
    let start = null;
    box.addEventListener('mousedown', (e) => { const b = img.getBoundingClientRect(); start = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; e.preventDefault(); });
    window.addEventListener('mousemove', (e) => {
      if (!start) return; const b = img.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
      const r = { x: Math.min(start[0], x), y: Math.min(start[1], y), w: Math.abs(x - start[0]), h: Math.abs(y - start[1]) };
      view._rect = r.w > 0.01 && r.h > 0.01 ? r : null; draw(view._rect);
    });
    window.addEventListener('mouseup', () => { start = null; });
  }
  view.append(box);
}

async function renderDoc(view, buf, kind, quote) {
  const div = h('div', { class: 'srctext' });
  if (kind === 'docx') {
    if (!window.mammoth) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/mammoth.browser.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
    const r = await window.mammoth.convertToHtml({ arrayBuffer: buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf });
    const tmp = new DOMParser().parseFromString(r.value, 'text/html');
    tmp.querySelectorAll('script,style,iframe,object,embed').forEach(x => x.remove());
    tmp.querySelectorAll('*').forEach(el => { for (const a of [...el.attributes]) if (a.name.startsWith('on') || (a.name === 'href' && !/^(https?:|mailto:|#)/i.test(a.value.trim()))) el.removeAttribute(a.name); });
    div.append(...tmp.body.childNodes);
  } else {
    div.textContent = new TextDecoder('utf-8').decode(buf); div.style.whiteSpace = 'pre-wrap';
  }
  view.append(div);
  if (quote) setTimeout(() => flashIn(findInContainer(div, quote), view), 30);
}

// Öffnet den Quellbetrachter. linkMode = {chapterId, quote, paraIndex} zum Anlegen einer Verknüpfung.
export async function openViewer({ folder = null, file = null, link = null, linkMode = null } = {}) {
  if (link && link.file) { file = link.file; folder = folderOfFile(file); }
  const owners = [...state.project.chapters.map(c => [c, chapterLabel(c.id), t('chapters')]), ...['character', 'location', 'item'].flatMap(ty => state.project.entities.filter(e => e.type === ty).map(e => [e, e.name, t(ty === 'character' ? 'characters' : ty === 'location' ? 'locations' : 'items')]))];
  if (!folder) folder = owners.length ? folderOf(owners[0][0]) : null;
  let current = file, files = [];
  const listEl = h('div', { class: 'vlist' });
  const view = h('div', { class: 'vview' });
  const sel = h('select', { style: { width: '100%' }, onchange: (e) => { folder = e.target.value; current = null; loadList(); } });
  let lastGroup = null, og = null;
  for (const [o, label, group] of owners) {
    if (group !== lastGroup) { og = h('optgroup', { label: group }); sel.append(og); lastGroup = group; }
    og.append(h('option', { value: folderOf(o), selected: folderOf(o) === folder }, label));
  }
  // Kopfleiste: Verknüpfen oder bestehende Verknüpfung
  const pickInfo = linkMode ? h('div', { class: 'small', style: { color: 'var(--strong)' } }) : null;
  let kind = link ? link.kind : 'beleg';
  const note = h('input', { placeholder: t('notePh'), value: link ? (link.note || '') : '', style: { flex: 1, minWidth: '160px' } });
  const kindSeg = h('div', { class: 'seg' });
  const drawKind = () => { kindSeg.innerHTML = ''; for (const [k, l] of linkKinds()) kindSeg.append(h('button', { class: kind === k ? 'on' : '', onclick: () => { kind = k; drawKind(); if (link) { link.kind = k; saveLinks(); emit('links'); } } }, l)); };
  drawKind();
  let bar = null;
  if (linkMode) {
    bar = h('div', { class: 'vbar' },
      h('div', { class: 'small muted' }, t('scriptPassage') + ': ', h('span', { class: 'vq' }, quoted(linkMode.quote.slice(0, 140) + (linkMode.quote.length > 140 ? '…' : '')))),
      h('div', { class: 'small muted' }, t('selectInSource')), pickInfo,
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, kindSeg, note,
        h('button', { onclick: () => save(false) }, t('linkNow')),
        h('button', { class: 'plain', onclick: () => save(true) }, t('linkNoFile'))));
  } else if (link) {
    note.addEventListener('input', () => { link.note = note.value; saveLinks('note:' + link.id); });
    bar = h('div', { class: 'vbar' },
      h('div', { class: 'small muted' }, `${chapterLabel(link.chapterId)}: `, h('span', { class: 'vq' }, quoted(link.quote))),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, kindSeg, note,
        h('button', { onclick: () => { closeModal(); api.gotoQuote(link.chapterId, link.quote, link.paraIndex); } }, t('toScript')),
        h('button', { class: 'danger', onclick: async () => { if (await confirmBox(t('removeLink') + '?', t('delete'))) { state.links = state.links.filter(x => x.id !== link.id); saveLinks(); emit('links'); closeModal(); } } }, t('removeLink'))));
  }
  // Markierung im Dokument merken (geht sonst beim Klick ins Notizfeld verloren)
  let picked = null;
  const onSel = () => {
    const s = getSelection();
    if (s.rangeCount && !s.isCollapsed && view.contains(s.anchorNode)) {
      const pg = s.anchorNode.parentElement && s.anchorNode.parentElement.closest('[data-page]');
      picked = { text: s.toString().replace(/\s+/g, ' ').trim().slice(0, 600), page: pg ? +pg.dataset.page : null };
      if (pickInfo) pickInfo.textContent = '✓ ' + quoted(picked.text.slice(0, 80) + (picked.text.length > 80 ? '…' : '')) + (picked.page ? ` (${t('page')} ${picked.page})` : '');
    }
  };
  document.addEventListener('selectionchange', onSel);
  function save(noFile) {
    let sourceQuote = '', page = null, rect = null;
    if (!noFile && !current) { toast(t('pickFile')); return; }
    if (!noFile) {
      if (picked) { sourceQuote = picked.text; page = picked.page; }
      if (!page && view._currentPage) page = view._currentPage();
      if (view._rect) rect = view._rect;
    }
    const l = { id: uid('q'), chapterId: linkMode.chapterId, quote: linkMode.quote, paraIndex: linkMode.paraIndex, file: noFile ? '' : current, page: noFile ? null : page, sourceQuote, rect, kind, note: note.value.trim(), author: 'ich', created: new Date().toISOString() };
    state.links.push(l); saveLinks(); emit('links'); closeModal(); toast(t('linked'));
  }
  async function loadList() {
    listEl.innerHTML = '';
    if (!folder) return;
    const { files: fs_, art } = await listFolder(folder);
    files = [...fs_, ...art.map(a => ({ ...a, name: t('conceptArt') + ' / ' + a.name }))];
    for (const f of files) listEl.append(h('div', { class: 'srcitem' + (f.rel === current ? ' on' : ''), onclick: () => { current = f.rel; loadList(); show(); } },
      h('span', { class: 'ft' }, KIND_ICON[f.kind]), h('span', { class: 'n' }, f.name), linksForFile(f.rel).length ? h('span', { class: 'c' }, linksForFile(f.rel).length + ' ↔') : null));
    if (!files.length) listEl.append(h('div', { class: 'muted small' }, t('noSources')));
    listEl.append(h('div', { class: 'row', style: { marginTop: '8px', flexWrap: 'wrap' } },
      h('button', { onclick: async () => { const n = await window.api.srcImport(folder); if (n.length) { invalidateSources(); current = folder + '/' + n[0]; await loadList(); show(); emit('sources'); } } }, t('addFiles')),
      h('button', { class: 'plain', onclick: () => window.api.srcReveal(folder) }, t('openFolder'))));
    dropZone(listEl, folder);
  }
  async function show() {
    view.innerHTML = ''; view._rect = null; view._currentPage = null; picked = null; if (pickInfo) pickInfo.textContent = '';
    if (CSS.highlights) CSS.highlights.delete('srcflash');
    const f = files.find(x => x.rel === current) || (current ? { rel: current, name: current.split('/').pop(), kind: kindFromName(current) } : null);
    if (!f) { view.append(h('div', { class: 'muted', style: { padding: '30px' } }, t('pickFile'))); return; }
    const useLink = link && link.file === f.rel ? link : null;
    // Liste der Verknüpfungen zu dieser Datei
    const ls = linksForFile(f.rel);
    const head = h('div', { class: 'vhead' }, h('b', {}, f.name), h('span', { style: { flex: 1 } }),
      h('button', { class: 'plain', onclick: () => window.api.srcOpenExternal(f.rel) }, t('openExternal')));
    view.append(head);
    if (ls.length && !linkMode) {
      const lb = h('div', { class: 'vlinks' });
      for (const l of ls) lb.append(h('div', { class: 'vlink' + (useLink && useLink.id === l.id ? ' on' : ''), onclick: () => { closeModal(); openViewer({ link: l }); } },
        h('span', { class: 'tag' }, kindLabel(l.kind)), ` ${quoted(l.quote.slice(0, 50))} · ${chapterLabel(l.chapterId)}` + (l.page ? ` · ${t('pageShort')} ${l.page}` : '')));
      view.append(lb);
    }
    try {
      if (f.kind === 'pdf') await renderPdf(view, await window.api.srcRead(f.rel), { page: useLink ? useLink.page || 1 : 1, quote: useLink ? useLink.sourceQuote : '' });
      else if (f.kind === 'image') renderImage(view, await fileUrl(f), { rect: useLink ? useLink.rect : null, selectable: !!linkMode });
      else if (f.kind === 'docx' || f.kind === 'text') await renderDoc(view, await window.api.srcRead(f.rel), f.kind, useLink ? useLink.sourceQuote : '');
      else view.append(h('div', { class: 'muted', style: { padding: '30px' } }, t('fileTypeNA')));
    } catch (err) { console.error(err); view.append(h('div', { class: 'muted', style: { padding: '30px' } }, t('fileTypeNA') + ' (' + err.message + ')')); }
  }
  const layout = h('div', { class: 'viewer' }, h('div', { class: 'vside' }, sel, listEl), view);
  openModal(dialog({ title: linkMode ? t('linkSource') : t('sources'), cls: 'huge', body: [bar, layout] }), { onClose: () => { document.removeEventListener('selectionchange', onSel); if (CSS.highlights) CSS.highlights.delete('srcflash'); } });
  await loadList(); show();
}
function kindFromName(n) { const e = n.split('.').pop().toLowerCase(); if (e === 'pdf') return 'pdf'; if (MIME[e]) return 'image'; if (e === 'docx') return 'docx'; if (['txt', 'md', 'csv', 'json', 'html', 'htm'].includes(e)) return 'text'; return 'other'; }

// Verknüpfung ohne Datei (Worterklärung) anzeigen/bearbeiten
export function openLinkInfo(l) {
  if (l.file) return openViewer({ link: l });
  let kind = l.kind;
  const note = h('textarea', { rows: 4, oninput: (e) => { l.note = e.target.value; saveLinks('note:' + l.id); } }, l.note || '');
  const seg = h('div', { class: 'seg' });
  const draw = () => { seg.innerHTML = ''; for (const [k, lb] of linkKinds()) seg.append(h('button', { class: kind === k ? 'on' : '', onclick: () => { kind = k; l.kind = k; saveLinks(); draw(); } }, lb)); }; draw();
  openModal(dialog({ title: quoted(l.quote.slice(0, 50)), cls: 'small', body: [seg, h('div', { class: 'lbl' }, t('description')), note],
    foot: [h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (!await confirmBox(t('removeLink') + '?', t('delete'))) return; state.links = state.links.filter(x => x.id !== l.id); saveLinks(); emit('links'); closeModal(); } }, t('removeLink')),
      h('button', { onclick: () => { closeModal(); openViewer({ linkMode: { chapterId: l.chapterId, quote: l.quote, paraIndex: l.paraIndex } }); } }, t('addFileToLink')),
      h('button', { onclick: () => { closeModal(); emit('links'); } }, t('ok'))] }), { onClose: () => emit('links') });
}

// Liste der Verknüpfungen eines Kapitels (für die Seitenleiste)
export function chapterLinksList(chapterId) {
  const ls = state.links.filter(l => l.chapterId === chapterId);
  const box = h('div');
  for (const l of ls) box.append(h('div', { class: 'vlink', onclick: () => api.gotoQuote(l.chapterId, l.quote, l.paraIndex) },
    h('span', { class: 'tag' }, kindLabel(l.kind)), ` ${quoted(l.quote.slice(0, 40) + (l.quote.length > 40 ? '…' : ''))}`,
    l.note ? h('div', { class: 'small muted' }, l.note.slice(0, 120)) : null,
    h('div', { class: 'small' }, h('a', { onclick: (e) => { e.stopPropagation(); openLinkInfo(l); } }, l.file ? '↗ ' + l.file.split('/').pop() + (l.page ? ` · ${t('pageShort')} ${l.page}` : '') : '↗ ' + t('kWort')))));
  if (!ls.length) box.append(h('div', { class: 'muted small' }, t('noLinks')));
  return box;
}
