// Datenmodell, Markdown-Umwandlung, Erkennung von Figuren
import { locale } from './i18n.js';
export const state = {
  dir: null,
  project: null,
  texts: {},      // chapterId -> markdown
  comments: [],
  settings: {},
  currentId: null,
  listeners: new Set()
};

export const PALETTE = ['#8fa3b8', '#b8987a', '#8fa88b', '#b48a8a', '#9d90b3', '#7fa7a3', '#b5a76e', '#a88a72', '#8a9fb0', '#a58fa0', '#9aab7d', '#b39a9a'];

export function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
export function emit(what) { for (const l of state.listeners) l(what); }
export function on(fn) { state.listeners.add(fn); }

// ---------- Speichern (entprellt) ----------
let metaTimer = null, commentTimer = null; const textTimers = {};
let editHook = () => {}, savedAt = 0, inflight = 0;
export function setEditHook(fn) { editHook = fn; }
export function noteEdit(kind = 'quellen') { editHook(kind, null); }
export function lastSavedAt() { return savedAt; }
export function pendingSaves() { return (metaTimer ? 1 : 0) + (commentTimer ? 1 : 0) + Object.keys(textTimers).length + (linkTimer ? 1 : 0) + (glossTimer ? 1 : 0) + inflight; }
function track(p) { inflight++; Promise.resolve(p).then(() => { savedAt = Date.now(); }).finally(() => { inflight--; }); }
// key: Feld-Schlüssel (Tippen im selben Feld zählt als ein Edit), false = keine Zählung
export function saveMeta(key = null, kind = 'konzept') { editHook(kind, key); clearTimeout(metaTimer); metaTimer = setTimeout(() => { metaTimer = null; track(window.api.saveMeta(state.project)); }, 400); }
export function saveComments(key = null) { editHook('kommentare', key); clearTimeout(commentTimer); commentTimer = setTimeout(() => { commentTimer = null; track(window.api.saveComments(state.comments)); }, 300); }
// Entwurf im Browser fast sofort (alle 200 ms), damit auch die letzten Worte vor einem Absturz erhalten bleiben
const draftTimers = {};
function draftText(id) {
  if (draftTimers[id] || !window.api.draftText) return;
  draftTimers[id] = setTimeout(() => { delete draftTimers[id]; if (textTimers[id]) window.api.draftText(id, state.texts[id] || ''); }, 200);
}
export function saveText(id) { draftText(id); clearTimeout(textTimers[id]); textTimers[id] = setTimeout(() => { delete textTimers[id]; track(window.api.saveText(id, state.texts[id] || '')); }, 700); }
export function hasPendingText(id) { return !!textTimers[id]; }
export function flushAll() {
  if (metaTimer) { clearTimeout(metaTimer); metaTimer = null; track(window.api.saveMeta(state.project)); }
  if (commentTimer) { clearTimeout(commentTimer); commentTimer = null; track(window.api.saveComments(state.comments)); }
  if (linkTimer) { clearTimeout(linkTimer); linkTimer = null; track(window.api.saveLinks(state.links)); }
  if (mapsTimer) { clearTimeout(mapsTimer); mapsTimer = null; track(window.api.saveMaps(state.maps)); }
  if (glossTimer) { clearTimeout(glossTimer); glossTimer = null; track(window.api.saveGlossary(glossaryFile())); }
  for (const id of Object.keys(textTimers)) { clearTimeout(textTimers[id]); delete textTimers[id]; track(window.api.saveText(id, state.texts[id] || '')); }
}

// ---------- Markdown <-> HTML ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function splitParas(md) {
  return (md || '').replace(/\r/g, '').split(/\n\s*\n/).map(s => s.replace(/\n/g, ' ')).filter((s, i, a) => s.trim() !== '' || a.length === 1);
}

export function inlineToHtml(src) {
  let out = '', i = 0; const open = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length) { out += esc(src[i + 1]); i += 2; continue; }
    if (src.startsWith('**', i)) {
      if (open.includes('strong')) { out += closeTo(open, 'strong'); } else { out += '<strong>'; open.push('strong'); }
      i += 2; continue;
    }
    if (c === '*') {
      if (open.includes('em')) { out += closeTo(open, 'em'); } else { out += '<em>'; open.push('em'); }
      i += 1; continue;
    }
    if (src.startsWith('<q', i)) {
      const m = /^<q(?:\s+data-s="([^"]*)")?\s*>/.exec(src.slice(i));
      if (m) { out += `<q data-s="${esc(m[1] || '')}">`; open.push('q'); i += m[0].length; continue; }
    }
    if (src.startsWith('</q>', i)) { if (open.includes('q')) out += closeTo(open, 'q'); i += 4; continue; }
    out += esc(c); i++;
  }
  while (open.length) out += `</${open.pop()}>`;
  return out;
}
function closeTo(open, tag) {
  let s = ''; const re = [];
  while (open.length) { const t = open.pop(); s += `</${t}>`; if (t === tag) break; re.unshift(t); }
  for (const t of re) { s += t === 'q' ? '<q data-s="">' : `<${t}>`; open.push(t); }
  return s;
}

export function mdToHtml(md) {
  const paras = splitParas(md);
  if (!paras.length) return '<p><br></p>';
  return paras.map(p => `<p>${inlineToHtml(p) || '<br>'}</p>`).join('');
}

const mdEsc = (s) => s.replace(/\\/g, '\\\\').replace(/\*/g, '\\*').replace(/</g, '\\<');
// Geschützte Leerzeichen aus dem Editor werden normale; nur vor ? ! ; : » % € und nach « bleiben sie (französischer Satz)
function nodeToMd(node) {
  let s = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { s += mdEsc(n.nodeValue.replace(/(«)?\u00a0([?!;:»%€])?/g, (m, a, b) => a || b ? m : ' ')); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName;
    const inner = nodeToMd(n);
    if (tag === 'BR') continue;
    if (!inner.trim() && tag !== 'Q') { s += inner; continue; }
    if (tag === 'EM' || tag === 'I') s += wrapKeepSpace(inner, '*');
    else if (tag === 'STRONG' || tag === 'B') s += wrapKeepSpace(inner, '**');
    else if (tag === 'Q') s += inner ? `<q data-s="${(n.dataset.s || '').replace(/"/g, '')}">${inner}</q>` : '';
    else s += inner;
  }
  return s;
}
function wrapKeepSpace(inner, mark) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  return m[1] + mark + m[2] + mark + m[3];
}
export function editorToMd(root) {
  const paras = [];
  for (const el of root.children) {
    if (el.tagName === 'P' || el.tagName === 'DIV') paras.push(nodeToMd(el).trim());
  }
  return paras.filter(p => p !== '').join('\n\n');
}

// Reintext je Absatz. Zwischenspeicher, weil Glossar, Bibel und Zeitleiste dieselben Texte sehr oft brauchen.
// Beim Tippen ändert sich nur ein Absatz: deshalb auch je Absatz merken, der Rest des Kapitels kommt aus dem Speicher.
const plainCache = new Map(), paraCache = new Map();
export function mdToPlainParas(md) {
  const hit = plainCache.get(md); if (hit) return hit;
  const div = document.createElement('div');
  const out = splitParas(md).map(p => {
    let x = paraCache.get(p);
    if (x === undefined) { if (paraCache.size > 20000) paraCache.clear(); div.innerHTML = inlineToHtml(p); x = div.textContent; paraCache.set(p, x); }
    return x;
  });
  if (plainCache.size > 400) plainCache.clear(); // beim Tippen entsteht je Anschlag eine neue Fassung
  plainCache.set(md, out);
  return out;
}
export function speechInPara(mdPara) {
  const res = []; const re = /<q(?:\s+data-s="([^"]*)")?\s*>/g; let m;
  while ((m = re.exec(mdPara))) if (m[1]) res.push(m[1]);
  return res;
}

export function countWords(text) { const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu); return m ? m.length : 0; }
// Wortzahl je Kapitel merken: beim Tippen wird nur das geänderte Kapitel neu gezählt, nicht der ganze Roman
const wordCache = new Map(); // Kapitel → { md, n }
export function chapterWords(id) {
  const md = state.texts[id] || '', hit = wordCache.get(id);
  if (hit && hit.md === md) return hit.n;
  const n = countWords(mdToPlainParas(md).join(' ')); wordCache.set(id, { md, n }); return n;
}
export function totalWords() { return state.project.chapters.reduce((s, c) => s + chapterWords(c.id), 0); }

// ---------- Projektstruktur ----------
export function chapter(id) { return state.project.chapters.find(c => c.id === id); }
export function entity(id) { return state.project.entities.find(e => e.id === id); }
export function entitiesOf(type) { return state.project.entities.filter(e => e.type === type).sort((a, b) => a.name.localeCompare(b.name, locale())); }
export function chapterNumber(id) {
  let n = 0, m = 0;
  for (const c of state.project.chapters) {
    const num = c.numbered !== false;
    if (!c.parent) { if (num) n++; m = 0; } else if (num) m++;
    if (c.id === id) { if (!num) return ''; return c.parent ? `${n}.${m}` : `${n}`; }
  }
  return '';
}
export function chapterLabel(id) { const c = chapter(id); if (!c) return '?'; const n = chapterNumber(id); return n ? `${n} · ${c.title || ''}` : (c.title || ''); }

export function newChapter({ afterId = null, parent = null, title = '', locationId = null } = {}) {
  const chs = state.project.chapters;
  const c = { id: uid('k'), title, parent, summary: '', locationId, chrono: null, chronoLabel: '', present: [], appearing: [], todos: [] };
  let idx = chs.length;
  if (afterId) {
    idx = chs.findIndex(x => x.id === afterId) + 1;
    const after = chapter(afterId);
    if (!parent && after) { while (idx < chs.length && chs[idx].parent) idx++; }
  } else if (parent) {
    idx = chs.findIndex(x => x.id === parent) + 1;
    while (idx < chs.length && chs[idx].parent === parent) idx++;
  }
  chs.splice(idx, 0, c);
  if (!c.title) c.title = (parent ? 'Abschnitt ' : 'Kapitel ') + chapterNumber(c.id);
  const prev = chs[idx - 1]; c.chrono = prev && prev.chrono != null ? prev.chrono + 0.5 : idx + 1;
  normalizeChrono();
  state.texts[c.id] = '';
  window.api.saveText(c.id, '');
  saveMeta();
  return c;
}
export function deleteChapter(id) {
  const ids = [id, ...state.project.chapters.filter(c => c.parent === id).map(c => c.id)];
  state.project.chapters = state.project.chapters.filter(c => !ids.includes(c.id));
  state.project.markers = state.project.markers.filter(m => !ids.includes(m.chapterId));
  // Notizen nicht mitlöschen: sie bleiben als freie Notizen erhalten
  for (const c of state.comments) if (ids.includes(c.chapterId)) { c.chapterId = null; c.paraIndex = null; }
  if (state.project.cast) for (const ev of state.project.cast.events || []) if (ids.includes(ev.chapterId)) ev.chapterId = null;
  // Fäden und Voraussetzungen behalten, aber nicht auf ein gelöschtes Kapitel zeigen lassen (die Übersicht meldet sie als unvollständig)
  if (state.project.arc) {
    for (const th of state.project.arc.threads || []) {
      if (th.from && ids.includes(th.from.chapterId)) th.from = { chapterId: null };
      if (th.to && ids.includes(th.to.chapterId)) th.to = null;
    }
    for (const r of state.project.arc.rules || []) if (ids.includes(r.before)) r.before = null;
  }
  // offene Text-Speicherung verwerfen, sonst legt sie die gelöschte Datei kurz darauf leer wieder an
  for (const i of ids) { clearTimeout(textTimers[i]); delete textTimers[i]; delete state.texts[i]; }
  if (!state.project.chapters.length) newChapter({});
  track(window.api.saveMeta(state.project)); // erst das Projekt, dann die Textdateien: bricht die Verbindung ab, fehlt kein Text
  for (const i of ids) window.api.deleteText(i);
  saveMeta(); saveComments();
}
// Kapitel (mit Abschnitten) verschieben
export function moveChapter(id, dir) {
  const chs = state.project.chapters; const c = chapter(id);
  const block = (cid) => { const i = chs.findIndex(x => x.id === cid); let j = i + 1; if (!chapter(cid).parent) while (j < chs.length && chs[j].parent === cid) j++; return [i, j]; };
  const [i, j] = block(id);
  const siblings = chs.filter(x => x.parent === c.parent);
  const si = siblings.indexOf(c); const other = siblings[si + dir];
  if (!other) return;
  const part = chs.splice(i, j - i);
  const [oi, oj] = block(other.id);
  chs.splice(dir > 0 ? oj : oi, 0, ...part);
  saveMeta();
}
// Für die Board-Ansicht: Kapitel an neue Position (Index in Erzählfolge) verschieben
export function moveChapterTo(id, beforeId) {
  const chs = state.project.chapters; const c = chapter(id);
  const [i, j] = (() => { const i = chs.findIndex(x => x.id === id); let j = i + 1; if (!c.parent) while (j < chs.length && chs[j].parent === id) j++; return [i, j]; })();
  const part = chs.splice(i, j - i);
  let k = beforeId ? chs.findIndex(x => x.id === beforeId) : chs.length;
  if (k < 0) k = chs.length;
  if (!c.parent) { while (k < chs.length && k > 0 && chs[k].parent) k++; }
  else {
    // Ein Abschnitt gehört immer zu dem Kapitel, hinter dem er steht (sonst würde er mit dem falschen Kapitel gelöscht)
    if (k === 0 && chs.length) k = 1;
    const prev = chs[k - 1]; c.parent = prev ? prev.parent || prev.id : null;
  }
  chs.splice(k, 0, ...part);
  saveMeta();
}
export function normalizeChrono() {
  const sorted = [...state.project.chapters].sort((a, b) => (a.chrono ?? 1e9) - (b.chrono ?? 1e9));
  sorted.forEach((c, i) => c.chrono = i + 1);
}

export function newEntity(type, name) {
  const used = new Set(state.project.entities.map(e => e.color));
  const color = PALETTE.find(c => !used.has(c)) || PALETTE[state.project.entities.length % PALETTE.length];
  const e = { id: uid(type[0]), type, name: name.trim(), aliases: [], tags: [], description: '', notes: '', color };
  state.project.entities.push(e);
  if (type === 'location') state.project.locationsOrder.push(e.id);
  saveMeta();
  return e;
}
export function deleteEntity(id) {
  const p = state.project;
  p.entities = p.entities.filter(e => e.id !== id);
  p.locationsOrder = p.locationsOrder.filter(x => x !== id);
  p.markers = p.markers.filter(m => m.entityId !== id && m.locationId !== id);
  p.manualLinks = p.manualLinks.filter(m => m.entityId !== id);
  p.rejected = p.rejected.filter(r => !r.startsWith(id + '|'));
  for (const c of p.chapters) {
    c.present = c.present.filter(x => x !== id); c.appearing = c.appearing.filter(x => x !== id);
    if (c.locationId === id) c.locationId = null;
    if (c.pov === id) delete c.pov;
    if (c.goals) c.goals = c.goals.filter(g => g.entityId !== id);
  }
  if (p.cast) {
    p.cast.relations = (p.cast.relations || []).filter(r => r.a !== id && r.b !== id);
    for (const ev of p.cast.events || []) { ev.people = (ev.people || []).filter(x => x !== id); if (ev.locationId === id) ev.locationId = null; }
    if (p.cast.layout) delete p.cast.layout[id];
    if (p.cast.board) p.cast.board.items = (p.cast.board.items || []).filter(i => !(i.type === 'figure' && i.ref === id));
  }
  if (p.arc) {
    p.arc.rules = (p.arc.rules || []).filter(r => r.a !== id && r.b !== id);
    for (const th of p.arc.threads || []) if (th.entityId === id) th.entityId = null;
  }
  let gl = false, cm = false;
  for (const g of state.glossary) if ((g.refs || []).includes(id)) { g.refs = g.refs.filter(x => x !== id); gl = true; }
  for (const c of state.comments) if ((c.entityIds || []).includes(id)) { c.entityIds = c.entityIds.filter(x => x !== id); cm = true; }
  if (gl) saveGlossary(false); if (cm) saveComments();
  for (const e of p.entities) if (e.profile && e.profile.origin === id) e.profile.origin = null;
  saveMeta();
}

// ---------- Tags / Kategorien (Figuren, Orte, Gegenstände) ----------
export function cleanTag(s) { return (s || '').replace(/^#/, '').replace(/\s+/g, ' ').trim(); }
// Alle vergebenen Tags mit Anzahl, optional nur für einen Typ
export function allTags(type = null) {
  const m = new Map();
  for (const e of state.project.entities) if (!type || e.type === type) for (const tg of e.tags || []) { const k = tg.toLowerCase(); const o = m.get(k) || { tag: tg, n: 0 }; o.n++; m.set(k, o); }
  return [...m.values()].sort((a, b) => a.tag.localeCompare(b.tag, locale()));
}
export function hasTag(e, tag) { const k = tag.toLowerCase(); return (e.tags || []).some(x => x.toLowerCase() === k); }
// Suche: Name, Alias, Beschreibung, Tags; „#tag“ sucht nur in Tags
export function entityMatches(e, q) {
  q = (q || '').trim().toLowerCase(); if (!q) return true;
  if (q.startsWith('#')) {
    // Gibt es den Tag genau so, zählt nur er („#held“ findet nicht „Helden“); sonst schon beim Tippen Teiltreffer zeigen
    const k = q.slice(1).trim(); if (!k) return (e.tags || []).length > 0;
    if (allTags().some(o => o.tag.toLowerCase() === k)) return hasTag(e, k);
    return (e.tags || []).some(x => x.toLowerCase().includes(k));
  }
  return e.name.toLowerCase().includes(q) || (e.aliases || []).some(a => a.toLowerCase().includes(q)) || (e.description || '').toLowerCase().includes(q) || (e.tags || []).some(x => x.toLowerCase().includes(q));
}

// ---------- Erkennung ----------
const reCache = new Map();
export function entityRegex(e) {
  const names = [e.name, ...(e.aliases || [])].map(s => s.trim()).filter(s => s.length > 1);
  const key = e.id + '|' + names.join('|');
  if (reCache.has(key)) return reCache.get(key);
  if (!names.length) return null;
  const alt = names.sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?:s|’s|'s)?(?![\\p{L}\\p{N}])`, 'gu');
  reCache.set(key, re);
  return re;
}
export function paraKey(text) { return text.replace(/\u00a0/g, ' ').trim().slice(0, 60); }

// Alle Vorkommen (Absätze) eines Elements im Projekt
export function passagesFor(entityId) {
  const e = entity(entityId); if (!e) return [];
  const re = entityRegex(e);
  const rejected = new Set(state.project.rejected);
  const confirmed = new Set(state.project.confirmed || []);
  const out = [];
  for (const c of state.project.chapters) {
    const md = state.texts[c.id] || '';
    const mdParas = splitParas(md); const plain = mdToPlainParas(md);
    plain.forEach((txt, idx) => {
      const key = paraKey(txt);
      const id = `${entityId}|${c.id}|${key}`;
      const speech = speechInPara(mdParas[idx] || '').includes(entityId);
      let hit = false; if (re) { re.lastIndex = 0; hit = re.test(txt); }
      const manual = state.project.manualLinks.some(m => m.entityId === entityId && m.chapterId === c.id && m.key === key);
      if (!hit && !speech && !manual) return;
      if (rejected.has(id) && !speech && !manual) return;
      out.push({ chapterId: c.id, paraIndex: idx, text: txt, key, speech, manual, status: speech || manual || confirmed.has(id) ? 'confirmed' : 'open' });
    });
  }
  return out;
}
export function setPassageStatus(entityId, chapterId, key, status) {
  const id = `${entityId}|${chapterId}|${key}`;
  const p = state.project; p.confirmed = p.confirmed || [];
  p.rejected = p.rejected.filter(x => x !== id); p.confirmed = p.confirmed.filter(x => x !== id);
  p.manualLinks = p.manualLinks.filter(m => !(m.entityId === entityId && m.chapterId === chapterId && m.key === key && status === 'rejected'));
  if (status === 'rejected') p.rejected.push(id);
  if (status === 'confirmed') p.confirmed.push(id);
  saveMeta();
}
// Welche Elemente kommen in einem Kapitel vor?
export function entitiesInChapter(chapterId) {
  const md = state.texts[chapterId] || ''; const plain = mdToPlainParas(md).join('\n');
  const speech = new Set(speechInPara(md));
  return state.project.entities.filter(e => { const re = entityRegex(e); if (speech.has(e.id)) return true; if (!re) return false; re.lastIndex = 0; return re.test(plain); });
}
export function usedInChapters(entityId) {
  const set = new Set(passagesFor(entityId).map(p => p.chapterId));
  for (const c of state.project.chapters) if (c.present.includes(entityId) || c.appearing.includes(entityId) || c.locationId === entityId) set.add(c.id);
  for (const m of state.project.markers) if (m.entityId === entityId) set.add(m.chapterId);
  return state.project.chapters.filter(c => set.has(c.id));
}

// ---------- Kommentare ----------
export function parseTags(text) { return [...new Set((text.match(/#[\p{L}\p{N}_-]+/gu) || []).map(s => s.slice(1).toLowerCase()))]; }
export function commentTags(c) { return [...new Set([...(c.tags || []).map(s => s.toLowerCase()), ...parseTags(c.text || '')])]; }
// chapterId darf null sein (freie Notiz). entityIds: zugeordnete Figuren, Orte, Gegenstände. done = archiviert.
export function addComment({ chapterId = null, quote, text, author = 'ich', paraIndex = null, entityIds = [] }) {
  const c = { id: uid('c'), chapterId, quote: quote || '', paraIndex, text, tags: [], entityIds: [...entityIds], author, done: false, created: new Date().toISOString() };
  state.comments.push(c); saveComments(); return c;
}

// Projekt normalisieren (fehlende Felder ergänzen, z. B. wenn Claude Dateien schreibt)
export function normalizeProject(p) {
  p.chapters = p.chapters || []; p.entities = p.entities || []; p.locationsOrder = p.locationsOrder || [];
  p.markers = p.markers || []; p.rejected = p.rejected || []; p.confirmed = p.confirmed || []; p.manualLinks = p.manualLinks || [];
  for (const c of p.chapters) {
    c.present = c.present || []; c.appearing = c.appearing || []; c.todos = c.todos || []; c.summary = c.summary || '';
    if (c.parent === undefined || (c.parent && !p.chapters.some(x => x.id === c.parent))) c.parent = null;
  }
  for (const e of p.entities) { e.aliases = e.aliases || []; e.tags = Array.isArray(e.tags) ? e.tags : []; if (!e.color) e.color = PALETTE[0]; }
  p.boardMode = p.boardMode || 'narrative';
  for (const e of p.entities) if (e.type === 'location' && !p.locationsOrder.includes(e.id)) p.locationsOrder.push(e.id);
  p.locationsOrder = p.locationsOrder.filter(id => p.entities.some(e => e.id === id));
  return p;
}

// ---------- Quellen & Konzeptart ----------
state.links = [];
state.maps = [];
state.glossary = [];
state.trash = []; // Papierkorb (trash.js)
let linkTimer = null, mapsTimer = null, glossTimer = null;
// Glossar (glossar.json): { version, entries: [...] }
function glossaryFile() { return { version: 1, entries: state.glossary }; }
export function saveGlossary(key = null) { editHook('glossar', key); clearTimeout(glossTimer); glossTimer = setTimeout(() => { glossTimer = null; track(window.api.saveGlossary(glossaryFile())); }, 400); }
export function saveLinks(key = null) { editHook('quellen', key); clearTimeout(linkTimer); linkTimer = setTimeout(() => { linkTimer = null; track(window.api.saveLinks(state.links)); }, 300); }
export function saveMaps(key = null) { editHook('karten', key); clearTimeout(mapsTimer); mapsTimer = setTimeout(() => { mapsTimer = null; track(window.api.saveMaps(state.maps)); }, 500); }
const TYPE_DIR = { character: 'Figuren', location: 'Orte', item: 'Gegenstände', chapter: 'Kapitel' };
export function safeName(s) { return (s || 'Ohne Titel').replace(/\s*[\/\\]\s*/g, ' - ').replace(/[<>:"|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80) || 'Ohne Titel'; }
// Ordner eines Elements (wird einmal vergeben und bleibt stabil)
export function folderOf(obj) {
  if (!obj) return null;
  if (obj.folder) return obj.folder;
  const isCh = !obj.type;
  const base = isCh ? `${chapterNumber(obj.id) ? chapterNumber(obj.id).padStart(2, '0') + ' ' : ''}${obj.title}` : obj.name;
  const dir = `quellen/${TYPE_DIR[isCh ? 'chapter' : obj.type]}/${safeName(base)}`;
  // auch Ordner von Einträgen im Papierkorb bleiben vergeben, sonst mischen sich deren Dateien mit neuen
  const binned = state.trash.flatMap(x => x.kind === 'chapter' ? x.chapters : [x.entity]);
  const used = new Set([...state.project.entities, ...state.project.chapters, ...binned].map(x => x.folder).filter(Boolean));
  let f = dir, i = 2; while (used.has(f)) f = `${dir} (${i++})`;
  obj.folder = f; saveMeta(false);
  return f;
}
let ensureTimer = null;
export function ensureFolders() {
  clearTimeout(ensureTimer);
  ensureTimer = setTimeout(() => {
    if (!state.project || !window.api.srcEnsure) return;
    const rels = [...state.project.entities, ...state.project.chapters].map(folderOf);
    window.api.srcEnsure(rels);
  }, 300);
}
// Ordner des Elements, zu dem eine Datei gehört (Konzeptart liegt eine Ebene tiefer)
export function folderOfFile(rel) { return /\/Konzeptart\/[^/]+$/.test(rel) ? rel.replace(/\/Konzeptart\/[^/]+$/, '') : rel.replace(/\/[^/]+$/, ''); }
export function ownerOfFile(rel) {
  const dir = folderOfFile(rel);
  return [...state.project.entities, ...state.project.chapters].find(x => x.folder === dir) || null;
}
export function linksForFile(rel) { return state.links.filter(l => l.file === rel); }
