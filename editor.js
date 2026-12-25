// Schreibfläche
import { t, quoted } from './i18n.js';
import { state, emit, saveText, mdToHtml, editorToMd, entity, entityRegex, paraKey, setPassageStatus, saveMeta, newEntity, addComment, commentTags, chapter } from './store.js';
import { openSynonyms, wordRangeAt } from './synonyms.js';
import { $, h, showCtx, prependCtx, pickEntity, toast, prompt } from './ui.js';
import { threadFromText } from './arc.js';
import { openViewer, openLinkInfo, kindLabel } from './sources.js';
import { glossaryHits, glossaryTip, newGlossaryEntry, glossaryEntry } from './glossary.js';

const ed = () => $('#editor');
let hits = [];          // [{range, entityId, para}]
let commentRanges = []; // [{range, comment}]
let linkRanges = [];    // [{range, link}]
let glossRanges = [];   // [{range, entry}]
let hlTimer = null;
let api = {};           // Rückrufe von app.js: openEntity, openComment, showComments
export function setEditorApi(a) { api = a; }

export function loadChapter(id, { keepScroll = false } = {}) {
  state.currentId = id;
  histLoad(id);
  const wrap = $('#editorWrap'); const st = wrap.scrollTop;
  ed().innerHTML = mdToHtml(state.texts[id] || '');
  ed().dataset.ph = t('emptyChapter');
  updateEmpty();
  if (keepScroll) wrap.scrollTop = st; else wrap.scrollTop = 0;
  refreshHighlights(true);
}

// ---------- Rückgängig / Wiederholen ----------
// Eigener Verlauf je Kapitel: Das Rückgängig des Browsers verliert den Faden, sobald Rede markiert, Absätze
// aufgeräumt oder Kapitel gewechselt werden. Gemerkt wird der Kapiteltext samt Cursorposition.
const hist = new Map(); // Projekt|Kapitel → { undo, redo, cur: { md, caret }, at, start }
let beforeCaret = null;
const histOf = (id) => { const k = state.dir + '|' + id; if (!hist.has(k)) hist.set(k, { undo: [], redo: [], cur: { md: state.texts[id] || '', caret: null }, at: 0, start: 0 }); return hist.get(k); };
function histPush(x, caret) { x.undo.push({ md: x.cur.md, caret: caret || x.cur.caret }); if (x.undo.length > 200) x.undo.shift(); x.redo.length = 0; }
function histLoad(id) { const x = histOf(id), md = state.texts[id] || ''; if (x.cur.md !== md) { histPush(x); x.cur = { md, caret: null }; } x.at = 0; }
function histNote(md) {
  const x = histOf(state.currentId); if (md === x.cur.md) return;
  const now = Date.now(), typing = Math.abs(md.length - x.cur.md.length) <= 2;
  // zusammenhängendes Tippen zu einem Schritt bündeln
  if (!typing || now - x.at > 1200 || now - x.start > 5000) { histPush(x, beforeCaret); x.start = now; } else x.redo.length = 0;
  x.at = typing ? now : 0; x.cur = { md, caret: caretPos() };
}
function caretPos() {
  const s = getSelection(); const p = currentPara(); if (!s.rangeCount || !p) return null;
  const r = document.createRange(); r.selectNodeContents(p); try { r.setEnd(s.focusNode, s.focusOffset); } catch { return null; }
  return { p: paraIndexOf(p), o: r.toString().length };
}
function setCaret(c) {
  const e = ed(); if (!c) return; const p = e.children[Math.min(c.p, e.children.length - 1)]; if (!p) return;
  const map = paraTextMap(p), o = Math.min(c.o, map.text.length);
  const r = (map.nodes.length && rangeFor(map, o, o)) || document.createRange(); if (!map.nodes.length) r.setStart(p, 0);
  r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const b = r.getBoundingClientRect().height ? r.getBoundingClientRect() : p.getBoundingClientRect(), wrap = $('#editorWrap'), w = wrap.getBoundingClientRect();
  if (b.top < w.top + 20 || b.bottom > w.bottom - 40) wrap.scrollTop += b.top - w.top - wrap.clientHeight * 0.4;
}
function histStep(from, to) {
  if (composing || !state.currentId) return;
  const x = histOf(state.currentId); if (!x[from].length) return;
  x[to].push({ md: x.cur.md, caret: caretPos() }); x.cur = x[from].pop(); x.at = 0;
  state.texts[state.currentId] = x.cur.md; ed().innerHTML = mdToHtml(x.cur.md);
  saveText(state.currentId); textHook(state.currentId, false); updateEmpty();
  ed().focus({ preventScroll: true }); setCaret(x.cur.caret); refreshHighlights(); emit('text');
}
export const undoText = () => histStep('undo', 'redo'), redoText = () => histStep('redo', 'undo');

function updateEmpty() { const e = ed(); e.classList.toggle('empty', e.textContent.trim() === '' && e.querySelectorAll('p').length <= 1); }

// ---------- Diagnose (für Bug-Meldungen, v. a. Diktat) ----------
const diagLog = [];
export function diag(type, data = '') {
  diagLog.push(`${new Date().toISOString().slice(11, 23)} ${type} ${data}`.trim());
  if (diagLog.length > 400) diagLog.shift();
}
export function getDiag() { return diagLog.slice(); }
let composing = false, pastePending = false, textHook = () => {};
export function isComposing() { return composing; }
export function setTextHook(fn) { textHook = fn; }

function normalize() {
  const e = ed();
  // Auswahl merken, damit das Aufräumen den Cursor nicht verliert (wichtig für Win+H)
  const sel = getSelection(); const an = sel.rangeCount ? sel.anchorNode : null; const ao = sel.rangeCount ? sel.anchorOffset : 0;
  let moved = false;
  // lose Textknoten oder Inline-Elemente in <p> packen
  for (const n of [...e.childNodes]) {
    if (n.nodeType === 3 && n.nodeValue.trim() === '') { if (n.nodeValue === '') n.remove(); continue; }
    if (n.nodeType === 3 || (n.nodeType === 1 && !['P', 'DIV'].includes(n.tagName))) {
      const p = document.createElement('p'); e.insertBefore(p, n); p.append(n); moved = true;
    } else if (n.nodeType === 1 && n.tagName === 'DIV') {
      const p = document.createElement('p'); p.innerHTML = n.innerHTML; e.replaceChild(p, n);
    }
  }
  if (!e.children.length) e.innerHTML = '<p><br></p>';
  // leere <q> entfernen, <span style> von Chromium auflösen
  e.querySelectorAll('span').forEach(s => { s.replaceWith(...s.childNodes); moved = true; });
  e.querySelectorAll('q').forEach(q => { if (!q.textContent && !q.contains(an)) q.remove(); });
  if (moved && an && e.contains(an)) { try { const r = document.createRange(); r.setStart(an, Math.min(ao, an.nodeType === 3 ? an.nodeValue.length : an.childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); diag('normalize-restore'); } catch {} }
}
// Cursor sicher in einen Absatz setzen (vor dem Diktat)
export function ensureCaret() {
  const e = ed(); e.focus();
  const sel = getSelection();
  if (sel.rangeCount && e.contains(sel.anchorNode) && sel.anchorNode !== e) return;
  if (!e.children.length) e.innerHTML = '<p><br></p>';
  const p = e.lastElementChild; const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
  sel.removeAllRanges(); sel.addRange(r); diag('ensureCaret');
}

export function syncFromEditor() {
  if (!state.currentId) return;
  if (composing) return; // während Spracheingabe/IME nichts am DOM ändern
  normalize();
  state.texts[state.currentId] = editorToMd(ed());
  histNote(state.texts[state.currentId]);
  saveText(state.currentId);
  textHook(state.currentId, pastePending);
  updateEmpty();
  emit('text');
  clearTimeout(hlTimer); hlTimer = setTimeout(() => refreshHighlights(), 350);
}

// ---------- Hervorhebungen (CSS Custom Highlight API, verändert den Text nicht) ----------
function paraTextMap(p) {
  const nodes = []; let text = '';
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let n; while ((n = walker.nextNode())) { nodes.push({ node: n, start: text.length }); text += n.nodeValue.replace(/\u00a0/g, ' '); } // gleiche Länge, damit Zitate und Namen auch bei geschützten Leerzeichen passen
  return { text, nodes };
}
function rangeFor(map, start, end) {
  const r = document.createRange(); let sSet = false;
  for (const { node, start: s } of map.nodes) {
    const e = s + node.nodeValue.length;
    if (!sSet && start >= s && start <= e) { r.setStart(node, start - s); sSet = true; }
    if (sSet && end >= s && end <= e) { r.setEnd(node, end - s); return r; }
  }
  return null;
}
export function refreshHighlights() {
  if (!window.CSS || !CSS.highlights) return;
  const e = ed(); hits = []; commentRanges = []; linkRanges = []; glossRanges = [];
  const entRanges = [], cmRanges = [], lkRanges = [], glRanges = [];
  const rejected = new Set(state.project.rejected);
  const paras = [...e.children];
  const maps = paras.map(paraTextMap);
  if (state.settings.highlightEntities !== false) {
    for (const ent of state.project.entities) {
      const re = entityRegex(ent); if (!re) continue;
      maps.forEach((map, pi) => {
        if (rejected.has(`${ent.id}|${state.currentId}|${paraKey(map.text)}`)) return;
        re.lastIndex = 0; let m;
        while ((m = re.exec(map.text))) {
          const r = rangeFor(map, m.index, m.index + m[0].length);
          if (r) { entRanges.push(r); hits.push({ range: r, entityId: ent.id, para: pi }); }
        }
      });
    }
  }
  if (state.settings.highlightGlossary !== false && state.glossary.length) {
    maps.forEach(map => {
      for (const x of glossaryHits(map.text)) { const r = rangeFor(map, x.start, x.end); if (r) { glRanges.push(r); glossRanges.push({ range: r, entry: x.entry }); } }
    });
  }
  updateSpeechHighlights();
  for (const c of state.comments.filter(c => c.chapterId === state.currentId && c.quote && !c.done)) {
    const r = findQuote(maps, c);
    if (r) { cmRanges.push(r); commentRanges.push({ range: r, comment: c }); }
  }
  for (const l of (state.links || []).filter(l => l.chapterId === state.currentId && l.quote)) {
    const r = findQuote(maps, l);
    if (r) { lkRanges.push(r); linkRanges.push({ range: r, link: l }); }
  }
  CSS.highlights.set('srclink', new Highlight(...lkRanges));
  CSS.highlights.set('gloss', new Highlight(...glRanges));
  CSS.highlights.set('ent', new Highlight(...entRanges));
  CSS.highlights.set('comment', new Highlight(...cmRanges));
}
// Rede hervorheben; im Fokusmodus nur im aktuellen Absatz (sonst überstrahlt sie die Abdunkelung)
export function updateSpeechHighlights() {
  if (!window.CSS || !CSS.highlights) return;
  const speech = [], open = [];
  if (state.settings.highlightEntities !== false) {
    const scope = state.settings.focus ? ed().querySelectorAll('p.cur q') : ed().querySelectorAll('q');
    scope.forEach(q => { const r = document.createRange(); r.selectNodeContents(q); (q.dataset.s ? speech : open).push(r); });
  }
  CSS.highlights.set('speech', new Highlight(...speech));
  CSS.highlights.set('speechopen', new Highlight(...open));
}
function findQuote(maps, c) {
  const quote = c.quote.replace(/\u00a0/g, ' '), order = maps.map((_, i) => i);
  if (c.paraIndex != null && maps[c.paraIndex]) { order.splice(c.paraIndex, 1); order.unshift(c.paraIndex); }
  for (const i of order) { const k = maps[i].text.indexOf(quote); if (k >= 0) return rangeFor(maps[i], k, k + quote.length); }
  return null;
}
export function quoteFound(c) { if (!c.quote) return true; const maps = [...ed().children].map(paraTextMap); return !!findQuote(maps, c); }

export function flashRange(r) {
  if (!r || !CSS.highlights) return;
  CSS.highlights.set('flash', new Highlight(r));
  const rect = r.getBoundingClientRect(); const wrap = $('#editorWrap');
  wrap.scrollTop += rect.top - wrap.getBoundingClientRect().top - wrap.clientHeight * 0.35;
  setTimeout(() => CSS.highlights.delete('flash'), 1800);
}
export function jumpToPara(idx) {
  const p = ed().children[idx]; if (!p) return;
  const r = document.createRange(); r.selectNodeContents(p);
  const sel = getSelection(); const c = document.createRange(); c.setStart(p, 0); c.collapse(true); sel.removeAllRanges(); sel.addRange(c);
  ed().focus(); flashRange(r);
}
export function jumpToComment(c) {
  const hit = commentRanges.find(x => x.comment.id === c.id);
  if (hit) { const sel = getSelection(); const r = hit.range.cloneRange(); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); flashRange(hit.range); }
  else if (c.quote) { const maps = [...ed().children].map(paraTextMap); const r = findQuote(maps, c); if (r) flashRange(r); else toast(t('quoteMissing')); }
}

function hitAt(x, y) {
  const pos = document.caretRangeFromPoint(x, y); if (!pos) return {};
  const inRange = (r) => { try { return r.comparePoint(pos.startContainer, pos.startOffset) === 0 && pos.startContainer.nodeType === 3; } catch { return false; } };
  return { ent: hits.find(hh => inRange(hh.range)), cm: commentRanges.find(c => inRange(c.range)), lk: linkRanges.filter(c => inRange(c.range)), gl: glossRanges.find(c => inRange(c.range)), pos };
}
export function jumpToQuote(quote, paraIndex) {
  const maps = [...ed().children].map(paraTextMap); const r = findQuote(maps, { quote, paraIndex });
  if (r) { const sel = getSelection(); const c = r.cloneRange(); c.collapse(true); sel.removeAllRanges(); sel.addRange(c); flashRange(r); } else toast(t('quoteMissing'));
}

// ---------- Quelle verknüpfen (Strg+L) ----------
function linkSelection() {
  const sel = getSelection(); const quote = sel.rangeCount && ed().contains(sel.anchorNode) ? sel.toString().replace(/\s+/g, ' ').trim() : '';
  if (!quote) { toast(t('selectFirst')); return; }
  const p = currentPara();
  // Vorauswahl: Ordner des ersten erkannten Elements in diesem Absatz, sonst des Kapitels
  const hit = p ? hits.find(x => x.para === paraIndexOf(p)) : null;
  const owner = hit ? entity(hit.entityId) : chapter(state.currentId);
  openViewer({ folder: owner ? (owner.folder || null) : null, linkMode: { chapterId: state.currentId, quote, paraIndex: p ? paraIndexOf(p) : null } });
}

// Tooltip für verknüpfte Stellen
let tipTimer = null;
function showTip(ev) {
  const tip = $('#tip');
  const { lk = [], gl } = hitAt(ev.clientX, ev.clientY);
  if (!lk.length && !gl) { tip.classList.add('hidden'); return; }
  tip.innerHTML = '';
  if (gl) tip.append(glossaryTip(gl.entry));
  for (const { link: l } of lk) tip.append(h('div', { style: { marginBottom: '4px' } }, h('div', { class: 'k' }, kindLabel(l.kind) + (l.file ? ' · ' + l.file.split('/').pop() + (l.page ? `, ${t('pageShort')} ${l.page}` : '') : '')), l.note || (l.sourceQuote ? quoted(l.sourceQuote.slice(0, 160)) : '')));
  tip.append(h('div', { class: 'k', style: { marginTop: '2px' } }, lk.length ? t('ctrlClickOpen') : t('glossCtrlClick')));
  tip.classList.remove('hidden');
  tip.style.left = Math.min(ev.clientX + 14, innerWidth - 360) + 'px'; tip.style.top = (ev.clientY + 18) + 'px';
}

// ---------- Auswahl-Hilfen ----------
function currentPara() {
  const sel = getSelection(); if (!sel.rangeCount) return null;
  let n = sel.anchorNode; while (n && n.parentNode !== ed()) n = n.parentNode;
  return n && n.nodeType === 1 ? n : null;
}
function paraIndexOf(p) { return [...ed().children].indexOf(p); }
function enclosingQ(node) { while (node && node !== ed()) { if (node.nodeType === 1 && node.tagName === 'Q') return node; node = node.parentNode; } return null; }

// ---------- Direkte Rede (Strg+R) ----------
const OPEN_Q = '„"»«‚\'“'; const CLOSE_Q = '“"«»‘\'”';
async function markSpeech() {
  beforeCaret = caretPos();
  const sel = getSelection(); if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const existing = enclosingQ(range.startContainer);
  if (existing && range.collapsed) return chooseSpeaker(existing);
  let q;
  if (range.collapsed) {
    q = document.createElement('q'); q.dataset.s = ''; q.textContent = quoted('');
    range.insertNode(q);
    const r = document.createRange(); r.setStart(q.firstChild, t('q1').length); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
  } else {
    const frag = range.extractContents();
    frag.querySelectorAll && frag.querySelectorAll('q').forEach(x => x.replaceWith(...x.childNodes));
    q = document.createElement('q'); q.dataset.s = '';
    const txt = frag.textContent;
    if (!OPEN_Q.includes(txt.trimStart()[0] || '')) q.append(t('q1'));
    q.append(frag);
    if (!CLOSE_Q.includes(txt.trimEnd().slice(-1))) q.append(t('q2'));
    range.insertNode(q);
    const r = document.createRange(); r.setStartAfter(q); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
  }
  syncFromEditor();
  await chooseSpeaker(q);
}
async function chooseSpeaker(q) {
  const saved = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
  const e = await pickEntity({ title: t('speaker'), types: ['character'] });
  if (e) { q.dataset.s = e.id; syncFromEditor(); emit('meta'); }
  ed().focus();
  if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
}

// ---------- Kommentar (Strg+K) ----------
async function commentSelection() {
  const sel = getSelection(); const quote = sel.rangeCount ? sel.toString().trim() : '';
  const p = currentPara();
  const text = await prompt(t('ctxComment') + (quote ? ` – ${quoted(quote.slice(0, 40) + (quote.length > 40 ? '…' : ''))}` : ''), '', t('commentPh'));
  if (!text) { ed().focus(); return; }
  const c = addComment({ chapterId: state.currentId, quote: quote.split('\n')[0], text, paraIndex: p ? paraIndexOf(p) : null });
  refreshHighlights(); emit('comments'); api.showComments && api.showComments(c);
}

// ---------- Typewriter / Fokus ----------
function caretUpdate() {
  if (composing) return;
  const p = currentPara();
  ed().querySelectorAll('p.cur').forEach(x => x !== p && x.classList.remove('cur'));
  if (p && !p.classList.contains('cur')) { p.classList.add('cur'); if (state.settings.focus) updateSpeechHighlights(); }
  if (state.settings.typewriter) {
    const sel = getSelection(); if (!sel.rangeCount || !ed().contains(sel.anchorNode)) return;
    const r = sel.getRangeAt(0).cloneRange(); r.collapse(true);
    let rect = r.getBoundingClientRect(); if (!rect.height && p) rect = p.getBoundingClientRect();
    const wrap = $('#editorWrap'); const wr = wrap.getBoundingClientRect();
    const target = wr.top + wrap.clientHeight * 0.45;
    if (Math.abs(rect.top - target) > 4) wrap.scrollTo({ top: wrap.scrollTop + rect.top - target, behavior: 'smooth' });
  }
}

// ---------- Initialisierung ----------
export function initEditor() {
  const e = ed();
  document.execCommand('defaultParagraphSeparator', false, 'p');
  e.addEventListener('compositionstart', () => { composing = true; diag('compositionstart'); });
  e.addEventListener('compositionupdate', (ev) => diag('compositionupdate', (ev.data || '').length));
  e.addEventListener('compositionend', (ev) => { composing = false; diag('compositionend', (ev.data || '').length); syncFromEditor(); });
  e.addEventListener('beforeinput', (ev) => {
    if (ev.inputType === 'historyUndo') { ev.preventDefault(); undoText(); } else if (ev.inputType === 'historyRedo') { ev.preventDefault(); redoText(); } else if (!composing) beforeCaret = caretPos();
  });
  e.addEventListener('beforeinput', (ev) => diag('beforeinput', `${ev.inputType} len=${(ev.data || '').length} comp=${ev.isComposing}`));
  e.addEventListener('focus', () => diag('focus')); e.addEventListener('blur', () => diag('blur', document.activeElement ? document.activeElement.tagName + '#' + document.activeElement.id : ''));
  e.addEventListener('input', (ev) => {
    if (ev.isComposing || composing) { diag('input-composing'); return; }
    syncFromEditor(); if (state.settings.typewriter) caretUpdate(); document.body.classList.add('quiet');
  });
  document.addEventListener('mousemove', () => document.body.classList.remove('quiet'));
  document.addEventListener('selectionchange', () => { if (e.contains(getSelection().anchorNode)) caretUpdate(); });

  e.addEventListener('keydown', (ev) => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && !ev.altKey && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redoText() : undoText(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redoText(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'i') { ev.preventDefault(); document.execCommand('italic'); syncFromEditor(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'b') { ev.preventDefault(); document.execCommand('bold'); syncFromEditor(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'r') { ev.preventDefault(); markSpeech(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'k') { ev.preventDefault(); commentSelection(); }
    else if (mod && !ev.altKey && ev.key.toLowerCase() === 'l') { ev.preventDefault(); linkSelection(); }
    else if (mod && ['u', 'e', 'j'].includes(ev.key.toLowerCase())) ev.preventDefault(); // keine weitere Formatierung
    else if (ev.key === 'Enter' && ev.shiftKey) { ev.preventDefault(); document.execCommand('insertParagraph'); }
    else if (ev.key === 'Enter') {
      // Rede-Markierung nicht in den neuen Absatz mitnehmen
      const q = enclosingQ(getSelection().anchorNode);
      if (q) { setTimeout(() => { const p = currentPara(); if (p) p.querySelectorAll('q').forEach(x => { if (x.textContent === '' ) x.remove(); }); syncFromEditor(); }, 0); }
    }
  });

  e.addEventListener('mousemove', (ev) => { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(ev), 120); });
  e.addEventListener('mouseleave', () => { clearTimeout(tipTimer); $('#tip').classList.add('hidden'); });
  e.addEventListener('paste', (ev) => {
    ev.preventDefault();
    const text = (ev.clipboardData.getData('text/plain') || '').replace(/\r/g, '');
    const lines = text.split(/\n/).map(s => s.trim());
    const paras = []; for (const l of lines) if (l) paras.push(l);
    if (!paras.length) return;
    pastePending = true;
    try {
      if (paras.length === 1) document.execCommand('insertText', false, paras[0]);
      else {
        const escp = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        document.execCommand('insertHTML', false, paras.map(p => `<p>${escp(p)}</p>`).join(''));
      }
      syncFromEditor();
    } finally { pastePending = false; }
  });
  e.addEventListener('drop', (ev) => ev.preventDefault());

  e.addEventListener('click', (ev) => {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      // Alt+Klick: Synonyme zum Wort unter dem Mauszeiger
      const { pos } = hitAt(ev.clientX, ev.clientY); const wr = wordRangeAt(pos);
      if (wr) { ev.preventDefault(); $('#tip').classList.add('hidden'); openSynonyms(wr, ev.clientX, ev.clientY, { editor: e, onReplace: () => syncFromEditor() }); }
      return;
    }
    if (!(ev.ctrlKey || ev.metaKey)) return;
    const { ent, cm, lk, gl } = hitAt(ev.clientX, ev.clientY);
    if (lk && lk.length) { ev.preventDefault(); $('#tip').classList.add('hidden'); openLinkInfo(lk[0].link); }
    else if (gl && !ent) { ev.preventDefault(); $('#tip').classList.add('hidden'); api.showGlossary(gl.entry.id); }
    else if (ent) { ev.preventDefault(); api.openEntity(ent.entityId); }
    else if (cm) { api.showComments(cm.comment); }
    else { const q = enclosingQ(ev.target); if (q && q.dataset.s) api.openEntity(q.dataset.s); }
  });

  e.addEventListener('contextmenu', (ev) => {
    if (ev.shiftKey) return; // Umschalt+Rechtsklick: Browser-Menü mit Rechtschreibvorschlägen
    ev.preventDefault();
    const { ent, cm, lk, gl, pos } = hitAt(ev.clientX, ev.clientY);
    const sel = getSelection();
    const selText = sel.rangeCount && !sel.isCollapsed && e.contains(sel.anchorNode) ? sel.toString().trim() : '';
    if (!selText && pos) { sel.removeAllRanges(); sel.addRange(pos); }
    const p = currentPara(); const pIdx = p ? paraIndexOf(p) : -1; const pKey = p ? paraKey(p.textContent) : '';
    const q = pos ? enclosingQ(pos.startContainer) : null;
    const items = [];
    const synR = wordRangeAt(selText ? sel.getRangeAt(0) : pos);
    if (synR) { items.push({ label: t('ctxSynonyms') + ' ' + quoted(synR.toString().slice(0, 24)) + `  (${t('altClick')})`, run: () => openSynonyms(synR, ev.clientX, ev.clientY, { editor: e, onReplace: () => syncFromEditor() }) }); items.push('-'); }
    if (ent) {
      const en = entity(ent.entityId);
      items.push({ label: t('ctxOpen') + en.name, color: en.color, run: () => api.openEntity(en.id) });
      items.push({ label: t('ctxNotThis'), run: () => { setPassageStatus(en.id, state.currentId, pKey, 'rejected'); refreshHighlights(); emit('meta'); } });
      items.push({ label: t('ctxAssign'), run: async () => {
        const other = await pickEntity({ title: t('ctxAssign'), types: [en.type, ...['character', 'location', 'item'].filter(x => x !== en.type)], exclude: [en.id] });
        if (!other) return;
        setPassageStatus(en.id, state.currentId, pKey, 'rejected');
        state.project.manualLinks.push({ entityId: other.id, chapterId: state.currentId, key: pKey });
        saveMeta(); refreshHighlights(); emit('meta');
      } });
      items.push('-');
    }
    if (gl) { items.push({ label: t('ctxGlossOpen') + gl.entry.term, run: () => api.showGlossary(gl.entry.id) }); items.push('-'); }
    if (cm) { items.push({ label: '✎ ' + cm.comment.text.slice(0, 40), run: () => api.showComments(cm.comment) }); items.push('-'); }
    if (lk && lk.length) { for (const { link: l } of lk) items.push({ label: t('ctxOpenLink') + kindLabel(l.kind) + (l.file ? ' – ' + l.file.split('/').pop() : ''), run: () => openLinkInfo(l) }); items.push('-'); }
    if (q) {
      const sp = q.dataset.s && entity(q.dataset.s);
      items.push({ label: t('ctxSpeaker') + (sp ? ` (${sp.name})` : ''), run: () => chooseSpeaker(q) });
      items.push({ label: t('ctxUnSpeech'), run: () => { q.replaceWith(...q.childNodes); syncFromEditor(); } });
      items.push('-');
    }
    if (selText) {
      items.push({ label: t('ctxSpeech') + '  (Strg+R)', run: () => markSpeech() });
      items.push({ label: t('ctxComment') + '  (Strg+K)', run: () => commentSelection() });
      items.push({ label: t('ctxLinkSource') + '  (Strg+L)', run: () => linkSelection() });
      items.push({ label: t('ctxThreadFrom'), run: () => threadFromText('from', state.currentId, selText) });
      items.push({ label: t('ctxThreadTo'), run: () => threadFromText('to', state.currentId, selText) });
      items.push({ header: t('ctxNewAs') + ' ' + quoted(selText.slice(0, 24)) });
      for (const ty of ['character', 'location', 'item']) items.push({ label: '+ ' + t(ty === 'location' ? 'place' : ty), run: () => { const en = newEntity(ty, selText); refreshHighlights(); emit('meta'); api.openEntity(en.id); } });
      if (selText.length <= 60) items.push({ label: '+ ' + t('ctxGlossAdd'), run: () => { const g = newGlossaryEntry(selText); emit('glossary'); api.showGlossary(g.id); } });
      items.push({ label: t('ctxAlias'), run: async () => {
        const en = await pickEntity({ title: t('ctxAlias'), types: ['character', 'location', 'item'], allowNew: false });
        if (en && !en.aliases.includes(selText)) { en.aliases.push(selText); saveMeta(); refreshHighlights(); emit('meta'); }
      } });
      items.push('-');
    } else {
      items.push({ label: t('ctxComment') + '  (Strg+K)', run: () => commentSelection() });
    }
    if (p) items.push({ label: t('ctxLinkPara'), run: async () => {
      const en = await pickEntity({ title: t('ctxLinkPara'), types: ['character', 'location', 'item'] });
      if (en) { state.project.manualLinks.push({ entityId: en.id, chapterId: state.currentId, key: pKey }); saveMeta(); emit('meta'); toast('↔ ' + en.name); }
    } });
    items.push('-');
    items.push({ label: t('ctxCut'), run: () => { document.execCommand('cut'); syncFromEditor(); } });
    items.push({ label: t('ctxCopy'), run: () => document.execCommand('copy') });
    items.push({ label: t('ctxPaste'), run: async () => { try { const txt = await navigator.clipboard.readText(); const dt = new DataTransfer(); dt.setData('text/plain', txt); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); } catch { document.execCommand('paste'); } } });
    showCtx(ev.clientX, ev.clientY, items);
  });

  // Rechtschreibvorschläge aus dem Hauptprozess
  if (window.api.onSpell) window.api.onSpell(({ word, suggestions }) => {
    if (!word) return;
    const its = suggestions.slice(0, 5).map(s => ({ label: s, cls: 'sugg', run: () => { window.api.replaceMisspelling(s); setTimeout(syncFromEditor, 50); } }));
    its.push({ label: t('ctxAddDict'), run: () => { window.api.addToDictionary(word); } });
    setTimeout(() => prependCtx(its), 0);
  });
}

export function editorFocus() { ed().focus(); }
export function insertSpeechShortcut() { markSpeech(); }
export function commentShortcut() { commentSelection(); }
