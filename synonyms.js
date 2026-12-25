// Synonyme im Editor (Alt+Klick oder Rechtsklick) – Quelle: OpenThesaurus.de
// Klick ersetzt das Wort (Strg+Z macht es rückgängig), Umschalt+Klick zeigt die Synonyme des Synonyms.
import { t, getLang } from './i18n.js';
import { h } from './ui.js';

const API = 'https://www.openthesaurus.de/synonyme/search?format=application/json&baseform=true&similar=true&supersynsets=true&subsynsets=true&q=';
// Nachschlagewerke zum Weiterklicken, passend zur Sprache der Oberfläche. Die Synonyme selbst gibt es bei OpenThesaurus nur auf Deutsch.
const DICTS = {
  de: [['DWDS', 'https://www.dwds.de/wb/'], ['Duden', 'https://www.duden.de/suchen/dudenonline/']],
  en: [['Merriam-Webster', 'https://www.merriam-webster.com/thesaurus/'], ['Thesaurus.com', 'https://www.thesaurus.com/browse/']],
  es: [['RAE', 'https://dle.rae.es/'], ['WordReference', 'https://www.wordreference.com/sinonimos/']],
  it: [['Treccani', 'https://www.treccani.it/vocabolario/ricerca/'], ['Virgilio', 'https://sapere.virgilio.it/parole/sinonimi-e-contrari/']],
  fr: [['CNRTL', 'https://www.cnrtl.fr/synonymie/'], ['Larousse', 'https://www.larousse.fr/dictionnaires/francais/']],
};
const cache = new Map(); // höchstens 60 Abfragen/Minute erlaubt -> jedes Wort nur einmal holen
let pop = null, ctx = null; // ctx: { range, editor, onReplace, history: [] }
const WORD = /[\p{L}\p{M}\-']/u;

// Wort an einer (eingeklappten) Position bzw. in einer Markierung bestimmen
export function wordRangeAt(range) {
  if (!range) return null;
  if (!range.collapsed) {
    const s = range.toString().trim();
    return s && !/\s/.test(s) && s.length < 60 ? range.cloneRange() : null;
  }
  const node = range.startContainer; if (node.nodeType !== 3) return null;
  const txt = node.nodeValue; let a = range.startOffset, b = range.startOffset;
  while (a > 0 && WORD.test(txt[a - 1])) a--;
  while (b < txt.length && WORD.test(txt[b])) b++;
  while (a < b && /[-']/.test(txt[a])) a++;
  while (b > a && /[-']/.test(txt[b - 1])) b--;
  if (b - a < 2) return null;
  const r = document.createRange(); r.setStart(node, a); r.setEnd(node, b); return r;
}

async function lookup(word) {
  const key = word.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const p = fetch(API + encodeURIComponent(word)).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  cache.set(key, p);
  try { return await p; } catch (e) { cache.delete(key); throw e; }
}

function matchCase(orig, syn) {
  // Großschreibung am Satzanfang übernehmen (Substantive sind ohnehin groß)
  if (/^\p{Lu}/u.test(orig) && /^\p{Ll}/u.test(syn) && !/^\p{Lu}{2,}/u.test(orig)) return syn[0].toUpperCase() + syn.slice(1);
  return syn;
}

export function closeSynonyms() {
  if (pop) { pop.remove(); pop = null; }
  document.removeEventListener('pointerdown', outside, true);
  document.removeEventListener('keydown', onKey, true);
  ctx = null;
}
function outside(e) { if (pop && !pop.contains(e.target)) closeSynonyms(); }
function onKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSynonyms(); }
}

// range: Wort im Editor; x/y: Bildschirmposition; onReplace(): nach dem Ersetzen (Speichern)
export function openSynonyms(range, x, y, { editor, onReplace } = {}) {
  closeSynonyms();
  const word = range.toString().trim(); if (!word) return;
  ctx = { range: range.cloneRange(), orig: word, editor, onReplace, history: [], filter: 'all' };
  pop = h('div', { id: 'synpop' });
  document.body.append(pop);
  place(x, y);
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', onKey, true); }, 0);
  show(word);
}

function place(x, y) {
  const w = Math.min(380, window.innerWidth - 16);
  pop.style.width = w + 'px';
  pop.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + 'px';
  const below = y + 14, maxH = Math.min(440, window.innerHeight - 16);
  pop.style.maxHeight = maxH + 'px';
  pop.style.top = (below + 200 > window.innerHeight ? Math.max(8, y - Math.min(maxH, 320) - 10) : below) + 'px';
}

function replaceWith(term) {
  if (!ctx) return;
  const { range, editor, onReplace, orig } = ctx;
  const val = matchCase(orig, term);
  if (editor) editor.focus({ preventScroll: true });
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  document.execCommand('insertText', false, val); // eigene Undo-Stufe im Browser
  closeSynonyms();
  if (onReplace) onReplace(val);
}

async function show(word) {
  if (!pop) return;
  ctx.history.push(word);
  const head = h('div', { class: 'syn-head' },
    ctx.history.length > 1 ? h('button', { class: 'plain syn-back', title: t('synBack'), onclick: () => { ctx.history.pop(); show(ctx.history.pop()); } }, '‹') : null,
    h('b', {}, word),
    h('span', { class: 'small muted', style: { flex: 1 } }, ''),
    h('button', { class: 'plain', title: t('close'), onclick: closeSynonyms }, '×'));
  const body = h('div', { class: 'syn-body' }, h('div', { class: 'small muted' }, t('synLoading')));
  pop.innerHTML = ''; pop.append(head, body, foot(word));
  let data;
  try { data = await lookup(word); }
  catch { if (pop && ctx.history[ctx.history.length - 1] === word) body.innerHTML = '', body.append(h('div', { class: 'small muted' }, t('synErr'))); return; }
  if (!pop || ctx.history[ctx.history.length - 1] !== word) return;
  render(body, word, data);
}

function render(body, word, data) {
  body.innerHTML = '';
  const self = word.toLowerCase();
  const bases = (data.baseforms || []).filter(b => b.toLowerCase() !== self);
  const sets = (data.synsets || []).map(s => ({
    cats: s.categories || [],
    terms: (s.terms || []).filter(x => x.term.toLowerCase() !== self && !(bases.length && bases.some(b => b.toLowerCase() === x.term.toLowerCase()))),
    sup: (s.supersynsets || []).flat().map(x => x.term),
    sub: (s.subsynsets || []).flat().map(x => x.term),
  })).filter(s => s.terms.length || s.sup.length || s.sub.length);

  if (bases.length) body.append(h('div', { class: 'small muted syn-note' }, t('synBase') + ' ' + bases.join(', ')));
  if (!sets.length) {
    body.append(h('div', { class: 'small muted' }, t('synNone')));
    const sim = (data.similarterms || []).map(s => s.term).filter(x => x.toLowerCase() !== self).slice(0, 6);
    if (sim.length) body.append(h('div', { class: 'syn-row' }, h('span', { class: 'small muted' }, t('synSimilar')), ...sim.map(s => chip({ term: s }, true))));
    return;
  }

  // Filter nach Sprachebene (gehoben, umgangssprachlich, …)
  const levels = [...new Set(sets.flatMap(s => s.terms.map(x => x.level).filter(Boolean)))];
  if (levels.length) {
    const bar = h('div', { class: 'syn-filter' });
    const opts = [['all', t('synAll')], ['neutral', t('synNeutral')], ...levels.map(l => [l, l])];
    for (const [k, lab] of opts) bar.append(h('button', { class: 'plain' + (ctx.filter === k ? ' on' : ''), onclick: () => { ctx.filter = k; render(body, word, data); } }, lab));
    body.append(bar);
  }
  const keep = (x) => ctx.filter === 'all' || (ctx.filter === 'neutral' ? !x.level : x.level === ctx.filter);

  let shown = 0;
  sets.forEach((s, i) => {
    const terms = s.terms.filter(keep);
    if (!terms.length && ctx.filter !== 'all') return;
    const grp = h('div', { class: 'syn-grp' });
    const label = s.cats.length ? s.cats.join(', ') : t('synMeaning') + ' ' + (i + 1);
    grp.append(h('div', { class: 'syn-cat small muted' }, label));
    if (terms.length) grp.append(h('div', { class: 'syn-row' }, ...terms.map(x => chip(x))));
    if (ctx.filter === 'all') {
      if (s.sup.length) grp.append(h('div', { class: 'syn-row rel' }, h('span', { class: 'small muted' }, t('synSuper')), ...s.sup.slice(0, 10).map(x => chip({ term: x }, false, true))));
      if (s.sub.length) grp.append(h('div', { class: 'syn-row rel' }, h('span', { class: 'small muted' }, t('synSub')), ...s.sub.slice(0, 14).map(x => chip({ term: x }, false, true))));
    }
    body.append(grp); shown++;
  });
  if (!shown) body.append(h('div', { class: 'small muted' }, t('synNone')));
}

function chip(x, similar = false, rel = false) {
  return h('button', { class: 'syn-chip' + (rel ? ' rel' : ''), title: similar ? t('synShowThis') : t('synHint'),
    onclick: (e) => { if (similar || e.shiftKey) show(x.term); else replaceWith(x.term); } },
    x.term, x.level ? h('i', {}, ' ' + x.level) : null);
}

function foot(word) {
  const q = encodeURIComponent(word);
  const link = (lab, url) => h('a', { href: url, target: '_blank', rel: 'noopener' }, lab);
  return h('div', { class: 'syn-foot small' },
    h('div', { class: 'muted' }, t('synHint')),
    h('div', { class: 'syn-links' },
      ...DICTS[getLang()].map(([name, url]) => link(name, url + q)),
      link('Wiktionary', `https://${getLang()}.wiktionary.org/wiki/${q}`),
      link('OpenThesaurus', 'https://www.openthesaurus.de/synonyme/' + q)),
    h('div', { class: 'muted' }, t('synSource'), ' ', link('OpenThesaurus.de', 'https://www.openthesaurus.de')));
}
