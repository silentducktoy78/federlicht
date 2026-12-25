// Glossar: Fachbegriffe, Dialekt und Sondersprache des Buchs (glossar.json im Projektordner)
// Ein Eintrag: { id, term, variants[], category, language, period, equivalent, short, definition, refs[entity-ids], sources[{label, url, file, page}], note, author, created }
// language = Sprache/Herkunft (z. B. „Saarländische Bergmannssprache“, „Französisch“), period = Epoche (z. B. „Französische Zeit 1793–1815“),
// equivalent = Entsprechung in der anderen Sprache (z. B. bei französischen Verwaltungsbegriffen die deutsche).
// Vorkommen in den Kapiteln werden nicht gespeichert, sondern live aus dem Text gesucht.
import { t, locale } from './i18n.js';
import { state, emit, uid, entity, chapterLabel, mdToPlainParas, saveGlossary } from './store.js';
import { h, icon, entityChip, pickEntity, confirmBox, toast, toastUndo } from './ui.js';

let api = {};
export function setGlossaryApi(a) { api = a; }

let sel = null;      // ausgewählter Eintrag (id)
let query = '';
let catFilter = '';

export function glossaryEntry(id) { return state.glossary.find(g => g.id === id); }
export function selectGlossary(id) { sel = id; }

export function normalizeGlossary(data) {
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.entries) ? data.entries : []);
  for (const g of list) {
    g.id = g.id || uid('g'); g.term = (g.term || '').trim();
    g.variants = Array.isArray(g.variants) ? g.variants : (g.variants ? String(g.variants).split(',').map(s => s.trim()).filter(Boolean) : []);
    g.refs = Array.isArray(g.refs) ? g.refs : []; g.sources = Array.isArray(g.sources) ? g.sources : [];
    g.short = g.short || ''; g.definition = g.definition || ''; g.category = g.category || '';
    g.language = g.language || ''; g.period = g.period || ''; g.equivalent = g.equivalent || '';
  }
  return list.filter(g => g.term);
}

export function newGlossaryEntry(term, { author = 'ich' } = {}) {
  const l = state.glossary[state.glossary.length - 1] || {};
  const g = { id: uid('g'), term: term.trim(), variants: [], category: l.category || '', language: l.language || '', period: l.period || '', equivalent: '', short: '', definition: '', refs: [], sources: [], note: '', author, created: new Date().toISOString() };
  state.glossary.push(g); saveGlossary(); return g;
}
export function deleteGlossaryEntry(id) { state.glossary = state.glossary.filter(g => g.id !== id); saveGlossary(); }

// ---------- Erkennung im Text ----------
// Deutsche Beugung grob mitnehmen (Steiger → Steigers, Steigern; Kaue → Kauen); Groß-/Kleinschreibung egal (Satzanfang)
const reCache = new Map();
export function glossaryRegex(g) {
  const names = [g.term, ...(g.variants || [])].map(s => (s || '').trim()).filter(s => s.length > 1);
  if (!names.length) return null;
  const key = names.join('|');
  if (reCache.has(key)) return reCache.get(key);
  const alt = names.sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?:s|es|n|en|e|er|ern|’s|'s)?(?![\\p{L}\\p{N}])`, 'giu');
  reCache.set(key, re);
  return re;
}
// Schnelle Vorprüfung: kommt das erste Wort eines Namens überhaupt vor? Erst dann lohnt die genaue, teure Suche.
const firstCache = new WeakMap(); // Suchmuster → erste Wörter, klein geschrieben
function mayOccur(g, re, low) {
  let w = firstCache.get(re);
  if (!w) { w = [g.term, ...(g.variants || [])].map(s => (s || '').trim()).filter(s => s.length > 1).map(s => s.split(/\s+/)[0].toLowerCase()); firstCache.set(re, w); }
  return w.some(x => low.includes(x));
}
// Treffer in einem Text: [{start, end, entry}] – überlappende Treffer: längerer gewinnt
export function glossaryHits(text) {
  const out = [], low = text.toLowerCase();
  for (const g of state.glossary) {
    const re = glossaryRegex(g); if (!re || !mayOccur(g, re, low)) continue;
    re.lastIndex = 0; let m;
    while ((m = re.exec(text))) out.push({ start: m.index, end: m.index + m[0].length, entry: g });
  }
  out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const res = []; let last = -1;
  for (const x of out) if (x.start >= last) { res.push(x); last = x.end; }
  return res;
}
// Vorkommen eines Eintrags im ganzen Projekt: [{chapterId, paraIndex, text, count}]
const countCache = new Map(); // Kapitel → { md, n: Map(Suchmuster → Anzahl) }: nur geänderte Kapitel neu zählen
export function glossaryCount(g) {
  const re = glossaryRegex(g); if (!re) return 0;
  let sum = 0;
  for (const c of state.project.chapters) {
    const md = state.texts[c.id] || ''; let e = countCache.get(c.id);
    if (!e || e.md !== md) { e = { md, text: mdToPlainParas(md).join('\n'), n: new Map() }; e.low = e.text.toLowerCase(); countCache.set(c.id, e); }
    let n = e.n.get(re);
    if (n === undefined) { re.lastIndex = 0; n = mayOccur(g, re, e.low) ? (e.text.match(re) || []).length : 0; e.n.set(re, n); }
    sum += n;
  }
  return sum;
}
export function glossaryOccurrences(g) {
  const re = glossaryRegex(g); if (!re) return [];
  const out = [];
  for (const c of state.project.chapters) {
    mdToPlainParas(state.texts[c.id] || '').forEach((txt, idx) => {
      re.lastIndex = 0; const n = (txt.match(re) || []).length;
      if (n) out.push({ chapterId: c.id, paraIndex: idx, text: txt, count: n });
    });
  }
  return out;
}

// ---------- Tooltip-Inhalt (Editor) ----------
export function glossaryTip(g) {
  const box = h('div', { style: { marginBottom: '4px' } },
    h('div', { class: 'k' }, [t('glossary'), g.language, g.period].filter(Boolean).join(' · ')),
    h('div', {}, h('b', {}, g.term), g.variants.length ? h('span', { class: 'muted' }, ' (' + g.variants.slice(0, 4).join(', ') + ')') : null),
    g.equivalent ? h('div', { class: 'muted' }, '≈ ' + g.equivalent) : null,
    h('div', {}, g.short || (g.definition.length > 220 ? g.definition.slice(0, 220) + ' …' : g.definition) || h('span', { class: 'muted' }, t('glossNoDef'))));
  return box;
}

// ---------- Seitenleiste ----------
export function renderGlossary(b, rerender) {
  if (sel && glossaryEntry(sel)) return renderEntry(b, glossaryEntry(sel), rerender);
  sel = null;
  const facets = (g) => [g.category, g.language, g.period].filter(Boolean);
  const cats = [...new Set(state.glossary.flatMap(facets))].sort((a, c) => a.localeCompare(c, locale()));
  const add = () => { const q = query.trim(); if (!q) return inp.focus(); const ex = findTerm(q); const g = ex || newGlossaryEntry(q); query = ''; sel = g.id; emit('glossary'); };
  const inp = h('input', { 'data-k': 'gq', placeholder: t('search') + ' / ' + t('glossTermPh'), value: query, oninput: (e) => { query = e.target.value; rerender(); }, onkeydown: (e) => {
    if (e.key !== 'Enter') return;
    // Enter öffnet zuerst einen Treffer; neu angelegt wird nur, wenn die Suche nichts findet (sonst über „Neu anlegen“)
    const q = query.trim(); if (!q) return;
    const hit = findTerm(q) || list[0];
    if (hit) { sel = hit.id; query = ''; rerender(); } else add();
  } });
  b.append(h('div', { class: 'row' }, inp, h('button', { onclick: add }, t('newEntity'))));
  if (cats.length > 1) {
    const s = h('div', { style: { marginTop: '8px' } });
    for (const c of ['', ...cats]) s.append(h('span', { class: 'tag' + (catFilter === c ? ' on' : ''), onclick: () => { catFilter = c; rerender(); } }, c || t('allComments')));
    b.append(s);
  }
  const q = query.trim().toLowerCase();
  const list = state.glossary
    .filter(g => (!catFilter || facets(g).includes(catFilter)) && (!q || g.term.toLowerCase().includes(q) || g.variants.some(v => v.toLowerCase().includes(q)) || (g.short + ' ' + g.definition + ' ' + g.equivalent).toLowerCase().includes(q)))
    .sort((a, c) => a.term.localeCompare(c.term, locale()));
  const box = h('div', { class: 'list glosslist', style: { marginTop: '8px' } });
  let letter = '';
  for (const g of list) {
    const L = firstLetter(g);
    if (L !== letter) { letter = L; box.append(h('div', { class: 'gl-letter' }, L)); }
    const n = glossaryCount(g);
    box.append(h('div', { class: 'item', title: g.short || g.definition.slice(0, 200), onclick: () => { sel = g.id; rerender(); } },
      h('span', { class: 'n' }, g.term, g.short ? h('span', { class: 'muted small' }, ' – ' + g.short.slice(0, 60) + (g.short.length > 60 ? '…' : '')) : null),
      h('span', { class: 'c' }, n || '')));
  }
  if (!state.glossary.length) box.append(h('div', { class: 'muted small', style: { lineHeight: 1.5 } }, t('glossEmpty')));
  else if (!list.length) box.append(h('div', { class: 'muted small' }, t('glossNoHit')));
  b.append(box);
  if (state.glossary.length) b.append(h('div', { class: 'row', style: { marginTop: '12px' } },
    h('span', { class: 'muted small', style: { flex: 1 } }, t('glossCount').replace('{n}', state.glossary.length)),
    h('button', { class: 'plain small', onclick: exportGlossary }, t('glossExport'))));
}

const firstLetter = (g) => (g.term.trim()[0] || '?').toLocaleUpperCase(locale());
function findTerm(term) { const l = term.toLowerCase(); return state.glossary.find(g => g.term.toLowerCase() === l || g.variants.some(v => v.toLowerCase() === l)); }

function renderEntry(b, g, rerender) {
  const oldTerm = g.term.trim() || '?'; // ein leerer Begriff wird nicht übernommen
  const k = (f) => f + ':' + g.id;
  const save = (f) => saveGlossary(k(f));
  b.append(h('div', { class: 'row' },
    h('button', { class: 'plain', html: icon('back'), title: t('synBack'), onclick: () => { sel = null; rerender(); } }),
    h('input', { 'data-k': 'gterm', value: g.term, style: { flex: 1, fontSize: '16px', fontFamily: 'var(--font)' }, oninput: (e) => { g.term = e.target.value; save('term'); }, onchange: () => { if (!g.term.trim()) g.term = oldTerm; emit('glossary'); } })));
  b.append(h('div', { class: 'lbl' }, t('glossVariants')));
  b.append(h('input', { 'data-k': 'gvar', value: g.variants.join(', '), placeholder: t('glossVariantsPh'), style: { width: '100%' },
    oninput: (e) => { g.variants = e.target.value.split(',').map(s => s.trim()).filter(Boolean); save('variants'); }, onchange: () => emit('glossary') }));
  b.append(h('div', { class: 'lbl' }, t('glossCategory')));
  const dl = h('datalist', { id: 'glosscats' }, ...[...new Set(state.glossary.map(x => x.category).filter(Boolean))].map(c => h('option', { value: c })));
  b.append(h('input', { 'data-k': 'gcat', list: 'glosscats', value: g.category, placeholder: t('glossCategoryPh'), style: { width: '100%' }, oninput: (e) => { g.category = e.target.value.trim(); save('category'); } }), dl);
  const opts = (f) => [...new Set(state.glossary.map(x => x[f]).filter(Boolean))].map(c => h('option', { value: c }));
  b.append(h('div', { class: 'row', style: { gap: '8px', marginTop: '0' } },
    h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'lbl' }, t('glossLanguage')),
      h('input', { 'data-k': 'glang', list: 'glosslangs', value: g.language, placeholder: t('glossLanguagePh'), style: { width: '100%' }, oninput: (e) => { g.language = e.target.value.trim(); save('language'); } }), h('datalist', { id: 'glosslangs' }, ...opts('language'))),
    h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'lbl' }, t('glossPeriod')),
      h('input', { 'data-k': 'gper', list: 'glosspers', value: g.period, placeholder: t('glossPeriodPh'), style: { width: '100%' }, oninput: (e) => { g.period = e.target.value.trim(); save('period'); } }), h('datalist', { id: 'glosspers' }, ...opts('period')))));
  b.append(h('div', { class: 'lbl' }, t('glossEquivalent')));
  b.append(h('input', { 'data-k': 'geq', value: g.equivalent, placeholder: t('glossEquivalentPh'), style: { width: '100%' }, oninput: (e) => { g.equivalent = e.target.value; save('equivalent'); } }));
  b.append(h('div', { class: 'lbl' }, t('glossShort')));
  b.append(h('input', { 'data-k': 'gshort', value: g.short, placeholder: t('glossShortPh'), style: { width: '100%' }, oninput: (e) => { g.short = e.target.value; save('short'); } }));
  b.append(h('div', { class: 'lbl' }, t('glossDef')));
  b.append(h('textarea', { 'data-k': 'gdef', rows: 5, oninput: (e) => { g.definition = e.target.value; save('definition'); } }, g.definition));

  // Verknüpfungen zu Figuren, Orten, Gegenständen
  b.append(h('div', { class: 'lbl' }, t('glossRefs')));
  const refs = h('div');
  for (const id of g.refs) { const e = entity(id); if (e) refs.append(entityChip(e, { onClick: () => api.openEntity && api.openEntity(e.id), onRemove: () => { g.refs = g.refs.filter(x => x !== id); saveGlossary(); rerender(); } })); }
  refs.append(h('span', { class: 'chip dashed', onclick: async () => {
    const e = await pickEntity({ title: t('glossRefs'), types: ['location', 'character', 'item'], exclude: g.refs });
    if (e) { g.refs.push(e.id); saveGlossary(); rerender(); }
  } }, '+ ' + t('glossLink')));
  b.append(refs);

  // Quellen
  b.append(h('div', { class: 'lbl' }, t('glossSources')));
  g.sources.forEach((s, i) => {
    const label = s.label || s.url || s.file || '?';
    b.append(h('div', { class: 'gl-src' },
      /^https?:\/\//i.test(s.url || '') ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, label) : s.file ? h('a', { onclick: () => window.api.srcOpenExternal(s.file) }, label) : h('span', {}, label),
      s.page ? h('span', { class: 'muted small' }, ', S. ' + s.page) : null,
      h('span', { class: 'x', title: t('delete'), onclick: () => { g.sources.splice(i, 1); saveGlossary(); rerender(); toastUndo(t('glossSrcRemoved'), () => { g.sources.splice(i, 0, s); saveGlossary(); emit('glossary'); }); } }, '×')));
  });
  const sLabel = h('input', { placeholder: t('glossSrcLabel'), style: { flex: 1, minWidth: 0 } });
  const sUrl = h('input', { placeholder: 'https://… ' + t('glossSrcOpt'), style: { flex: 1, minWidth: 0 } });
  const addSrc = () => {
    const label = sLabel.value.trim(), url = sUrl.value.trim();
    if (!label && !url) return sLabel.focus();
    if (url && !/^https?:\/\//i.test(url)) { toast(t('glossUrlHint')); return; }
    g.sources.push({ label, url }); saveGlossary(); rerender();
  };
  sUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') addSrc(); });
  b.append(h('div', { class: 'row', style: { marginTop: '4px' } }, sLabel, sUrl, h('button', { html: icon('plus'), title: t('glossAddSrc'), onclick: addSrc })));

  b.append(h('div', { class: 'lbl' }, t('notes')));
  b.append(h('textarea', { 'data-k': 'gnote', rows: 2, oninput: (e) => { g.note = e.target.value; save('note'); } }, g.note || ''));

  // Vorkommen in den Kapiteln
  const occ = glossaryOccurrences(g);
  b.append(h('div', { class: 'lbl' }, `${t('usedIn')} (${occ.reduce((s, o) => s + o.count, 0)})`));
  if (!occ.length) b.append(h('div', { class: 'muted small' }, t('glossNotUsed')));
  let lastCh = null;
  for (const o of occ.slice(0, 80)) {
    if (o.chapterId !== lastCh) { lastCh = o.chapterId; b.append(h('div', { class: 'small muted', style: { margin: '10px 0 4px' } }, chapterLabel(o.chapterId))); }
    b.append(h('div', { class: 'passage' }, h('div', { class: 'meta' }, h('a', { onclick: () => api.gotoPara && api.gotoPara(o.chapterId, o.paraIndex) }, `¶ ${o.paraIndex + 1}`)), snippet(o.text, g)));
  }
  b.append(h('div', { class: 'row', style: { marginTop: '16px' } },
    g.author === 'claude' ? h('span', { class: 'muted small', style: { flex: 1 } }, t('glossByClaude')) : h('span', { style: { flex: 1 } }),
    h('button', { class: 'danger', onclick: async () => { if (await confirmBox(t('glossDeleteQ').replace('{t}', g.term), t('delete'))) { deleteGlossaryEntry(g.id); sel = null; emit('glossary'); } } }, t('delete'))));
}

function snippet(text, g) {
  const re = glossaryRegex(g); re.lastIndex = 0; const m = re.exec(text);
  if (!m) return text.slice(0, 200);
  const a = Math.max(0, m.index - 90), e = Math.min(text.length, m.index + m[0].length + 110);
  return h('span', {}, a ? '… ' : '', text.slice(a, m.index), h('b', {}, m[0]), text.slice(m.index + m[0].length, e), e < text.length ? ' …' : '');
}

// Glossar als Markdown (z. B. für den Anhang des Buchs)
async function exportGlossary() {
  const groups = new Map();
  for (const g of [...state.glossary].sort((a, c) => a.term.localeCompare(c.term, locale()))) {
    const L = firstLetter(g); if (!groups.has(L)) groups.set(L, []); groups.get(L).push(g);
  }
  let md = `# ${t('glossary')}${state.project.title ? ' – ' + state.project.title : ''}\n`;
  for (const [L, list] of groups) {
    md += `\n## ${L}\n`;
    for (const g of list) {
      const meta = [g.language, g.period].filter(Boolean).join(', ');
      md += `\n**${g.term}**${g.variants.length ? ' (' + g.variants.join(', ') + ')' : ''}${meta ? ' *[' + meta + ']*' : ''}${g.equivalent ? ' – ≈ ' + g.equivalent : ''}: ${g.definition || g.short}\n`;
      const src = g.sources.map(s => s.url ? `[${s.label || s.url}](${s.url})` : (s.label || s.file)).filter(Boolean);
      if (src.length) md += `  *${t('glossSources')}: ${src.join('; ')}*\n`;
    }
  }
  const base = (state.project.title || t('project')).replace(/[^\p{L}\p{N} _-]/gu, '').trim() || t('project');
  const p = await window.api.saveExport({ kind: 'md', name: `${base} – ${t('glossary')}.md`, content: md });
  if (p) toast(t('exported') + p);
}
