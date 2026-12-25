// Vorlesen (Web Speech API), aktueller Satz wird markiert
// - bevorzugt natürliche Stimmen (Edge: "… Online (Natural)"), dann Google, dann alte Windows-Stimmen
// - flüssig: der nächste Abschnitt steht schon in der Warteschlange, kein cancel() zwischen Sätzen
// - fähige Stimmen lesen ganze Absätze am Stück, die Markierung folgt über onboundary
// - echte Pause mit pause()/resume(), sonst Weiterlesen ab Satzanfang
import { t, getLang, locale } from './i18n.js';
import { state } from './store.js';
import { $, h, icon, toast } from './ui.js';

let queue = [], idx = 0, playing = false, paused = false, token = 0, bar = null, counter = null;
let live = []; // Referenzen halten, sonst räumt Chrome Utterances weg und onend kommt nie
const synth = window.speechSynthesis;
const MAX_CHUNK = 1200; // Zeichen pro Utterance bei Absatz-Modus

function voices() { return synth ? synth.getVoices() : []; }
function rank(v) {
  let s = 0;
  if (v.lang.toLowerCase().startsWith(getLang())) s += 100;
  if (/natural/i.test(v.name)) s += 50;
  else if (/online/i.test(v.name)) s += 40;
  else if (/google/i.test(v.name)) s += 20;
  return s;
}
const isNatural = (v) => /natural|online/i.test(v.name);
function pickVoice() {
  const vs = voices(); const want = state.settings.ttsVoice;
  return vs.find(v => v.name === want) || [...vs].sort((a, b) => rank(b) - rank(a))[0] || null;
}
// Stimmen, die Wortgrenzen melden und pause()/resume() zuverlässig können.
// Google-Online-Stimmen in Chrome können beides nicht (und brechen lange Texte ab) -> Satz für Satz.
function capable(v) { return !!v && (v.localService || isNatural(v)); }

// Sätze ab Cursor bzw. innerhalb der Markierung sammeln
function buildQueue() {
  const ed = $('#editor'); const sel = getSelection();
  const inEd = sel.rangeCount && ed.contains(sel.anchorNode);
  const range = inEd ? sel.getRangeAt(0) : null;
  const seg = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(getLang(), { granularity: 'sentence' }) : null;
  const out = []; let pi = 0;
  for (const p of ed.children) {
    pi++;
    const nodes = []; let text = '';
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { nodes.push([n, text.length]); text += n.nodeValue; }
    const parts = seg ? [...seg.segment(text)].map(s => [s.index, s.index + s.segment.length]) : [[0, text.length]];
    for (const [a, b] of parts) {
      const s = text.slice(a, b); if (!s.trim()) continue;
      const r = document.createRange(); let ok = 0;
      for (const [node, start] of nodes) {
        const end = start + node.nodeValue.length;
        if (!(ok & 1) && a >= start && a <= end) { r.setStart(node, a - start); ok |= 1; }
        if ((ok & 1) && b >= start && b <= end) { r.setEnd(node, b - start); ok |= 2; break; }
      }
      if (ok !== 3) continue;
      if (range) {
        // Satz endet vor dem Cursor/Markierungsanfang -> überspringen; beginnt nach Markierungsende -> überspringen
        if (r.comparePoint(range.startContainer, range.startOffset) === 1) continue;
        if (!range.collapsed && r.comparePoint(range.endContainer, range.endOffset) === -1) continue;
      }
      out.push({ range: r, text: s.trim(), para: pi });
    }
  }
  return out;
}

function mark(r) {
  if (!CSS.highlights) return;
  if (!r) { CSS.highlights.delete('tts'); return; }
  CSS.highlights.set('tts', new Highlight(r));
  const rect = r.getBoundingClientRect(); const wrap = $('#editorWrap'); const wr = wrap.getBoundingClientRect();
  if (rect.top < wr.top + 60 || rect.bottom > wr.bottom - 80) wrap.scrollTo({ top: wrap.scrollTop + rect.top - wr.top - wrap.clientHeight * 0.35, behavior: 'smooth' });
}

function setIdx(k) {
  if (k === idx && CSS.highlights && CSS.highlights.has('tts')) return;
  idx = k; mark(queue[k].range);
  if (counter) counter.textContent = `${idx + 1}/${queue.length}`;
}

// Abschnitt ab Satz i: ganzer Rest des Absatzes (fähige Stimme) oder ein einzelner Satz
function chunkFrom(i, v) {
  let j = i;
  if (capable(v)) {
    let len = queue[i].text.length;
    while (j + 1 < queue.length && queue[j + 1].para === queue[i].para && len + queue[j + 1].text.length < MAX_CHUNK) { j++; len += queue[j].text.length + 1; }
  }
  const offs = []; let text = '';
  for (let k = i; k <= j; k++) { if (text) text += ' '; offs.push(text.length); text += queue[k].text; }
  return { from: i, to: j, text, offs };
}

function enqueue(i, my) {
  if (i >= queue.length) return;
  const v = pickVoice(); const c = chunkFrom(i, v);
  const u = new SpeechSynthesisUtterance(c.text);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = locale();
  u.rate = state.settings.ttsRate || 1;
  let queuedNext = false;
  u.onstart = () => {
    if (my !== token) return;
    setIdx(c.from);
    // nächsten Abschnitt sofort nachschieben -> keine Lücke zwischen den Sätzen
    if (!queuedNext) { queuedNext = true; enqueue(c.to + 1, my); }
  };
  u.onboundary = (e) => {
    if (my !== token) return;
    let k = c.from;
    for (let s = 0; s < c.offs.length; s++) if (e.charIndex >= c.offs[s]) k = c.from + s;
    if (k !== idx) setIdx(k);
  };
  u.onend = () => {
    live = live.filter(x => x !== u);
    if (my !== token) return;
    if (c.to + 1 >= queue.length) { stop(); return; }
    // Sicherheitsnetz, falls der Nachfolger nicht in der Warteschlange gelandet ist
    if (!synth.speaking && !synth.pending) startAt(c.to + 1);
  };
  u.onerror = (e) => {
    live = live.filter(x => x !== u);
    if (my === token && e.error !== 'interrupted' && e.error !== 'canceled') { toast(t('ttsReadShort') + ': ' + e.error); stop(); }
  };
  live.push(u);
  synth.speak(u);
}

function hardCancel() { synth.cancel(); if (synth.paused) synth.resume(); live = []; }

function startAt(i) {
  if (i < 0) i = 0;
  if (i >= queue.length) { stop(); return; }
  const my = ++token;
  hardCancel();
  playing = true; paused = false;
  idx = -1; setIdx(i); drawBar();
  enqueue(i, my);
}

function pause() {
  playing = false;
  if (capable(pickVoice()) && synth.speaking) { synth.pause(); paused = true; }
  else { token++; hardCancel(); paused = false; }
  drawBar();
}
function resume() {
  if (!paused) { startAt(idx); return; }
  paused = false; playing = true; synth.resume(); drawBar();
  // manche Browser setzen nach resume() nicht fort -> ab Satzanfang neu
  const my = token;
  setTimeout(() => { if (my === token && playing && (synth.paused || !synth.speaking)) startAt(idx); }, 600);
}

export function stop() {
  playing = false; paused = false; token++;
  if (synth) hardCancel();
  mark(null); queue = []; counter = null;
  if (bar) { bar.remove(); bar = null; changedCb(); }
}
let changedCb = () => {};
export function onReader(cb) { changedCb = cb; }
export function readerActive() { return !!bar; }

export function toggleRead() {
  if (!synth) { toast(t('ttsNA')); return; }
  if (bar && queue.length) { playing ? pause() : resume(); return; }
  queue = buildQueue();
  if (!queue.length) { toast(t('ttsNothing')); return; }
  if (!voices().length) synth.onvoiceschanged = () => { if (bar) drawBar(); };
  startAt(0);
}

function drawBar() {
  if (!bar) { bar = h('div', { id: 'ttsbar' }); document.body.append(bar); changedCb(); }
  bar.innerHTML = '';
  const vs = voices().filter(v => /^(de|en|es|it)/i.test(v.lang)).sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
  const cur = pickVoice();
  const hasNatural = vs.some(v => v.lang.toLowerCase().startsWith(getLang()) && isNatural(v));
  counter = h('span', { class: 'small muted' }, `${idx + 1}/${queue.length}`);
  bar.append(
    h('button', { class: 'plain', title: t('ttsPrev'), html: icon('prev'), onclick: () => startAt(idx - 1) }),
    h('button', { class: 'plain', title: playing ? t('ttsPause') : t('ttsPlay'), onclick: () => (playing ? pause() : resume()) }, playing ? '❚❚' : '▶'),
    h('button', { class: 'plain', title: t('ttsNext'), html: icon('next'), onclick: () => startAt(idx + 1) }),
    counter,
    h('span', { class: 'small muted' }, t('ttsRate')),
    h('input', { type: 'range', min: 0.6, max: 1.8, step: 0.05, value: state.settings.ttsRate || 1, style: { width: '90px' }, onchange: (e) => { state.settings.ttsRate = +e.target.value; window.api.setSettings(state.settings); if (playing || paused) startAt(idx); } }),
    vs.length ? h('select', { style: { maxWidth: '210px' }, onchange: (e) => { state.settings.ttsVoice = e.target.value; window.api.setSettings(state.settings); if (playing || paused) startAt(idx); } },
      ...vs.map(v => h('option', { value: v.name, selected: cur && v.name === cur.name },
        (isNatural(v) ? '✦ ' : '') + v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '').replace(/ Online \(Natural\)/, '') + ' (' + v.lang + ')'))) : null,
    hasNatural ? null : h('span', { class: 'small muted', title: t('ttsHintLong') }, t('ttsHint')),
    h('button', { class: 'plain', title: t('close'), html: icon('close'), onclick: stop }));
}
