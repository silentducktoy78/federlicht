// Vorlesen mit Windows-Stimmen (Web Speech API), aktueller Satz wird markiert
import { t } from './i18n.js';
import { state } from './store.js';
import { $, h, icon, toast } from './ui.js';

let queue = [], idx = 0, playing = false, token = 0, bar = null;
const synth = window.speechSynthesis;

function voices() { return synth ? synth.getVoices() : []; }
function pickVoice() {
  const vs = voices(); const want = state.settings.ttsVoice;
  return vs.find(v => v.name === want) || vs.find(v => /^de/i.test(v.lang)) || vs[0] || null;
}

// Sätze ab Cursor bzw. innerhalb der Markierung sammeln
function buildQueue() {
  const ed = $('#editor'); const sel = getSelection();
  const inEd = sel.rangeCount && ed.contains(sel.anchorNode);
  const range = inEd ? sel.getRangeAt(0) : null;
  const seg = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('de', { granularity: 'sentence' }) : null;
  const out = [];
  for (const p of ed.children) {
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
      out.push({ range: r, text: s.trim() });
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

function speak(i) {
  if (i < 0) i = 0;
  if (i >= queue.length) { stop(); return; }
  idx = i; playing = true; const my = ++token;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(queue[i].text);
  const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'de-DE';
  u.rate = state.settings.ttsRate || 1;
  u.onend = () => { if (my === token && playing) speak(idx + 1); };
  u.onerror = (e) => { if (my === token && e.error !== 'interrupted' && e.error !== 'canceled') { toast('Vorlesen: ' + e.error); stop(); } };
  mark(queue[i].range); drawBar();
  synth.speak(u);
}
function pause() { playing = false; token++; synth.cancel(); drawBar(); }
export function stop() { playing = false; token++; if (synth) synth.cancel(); mark(null); queue = []; if (bar) { bar.remove(); bar = null; } }
export function readerActive() { return !!bar; }

export function toggleRead() {
  if (!synth) { toast(t('ttsNA')); return; }
  if (bar && queue.length) { playing ? pause() : speak(idx); return; }
  queue = buildQueue();
  if (!queue.length) { toast(t('ttsNothing')); return; }
  if (!voices().length) synth.onvoiceschanged = () => drawBar();
  speak(0);
}

function drawBar() {
  if (!bar) { bar = h('div', { id: 'ttsbar' }); document.body.append(bar); }
  bar.innerHTML = '';
  const vs = voices().filter(v => /^de|^en/i.test(v.lang));
  const cur = pickVoice();
  bar.append(
    h('button', { class: 'plain', title: t('ttsPrev'), html: icon('prev'), onclick: () => speak(idx - 1) }),
    h('button', { class: 'plain', title: playing ? t('ttsPause') : t('ttsPlay'), onclick: () => (playing ? pause() : speak(idx)) }, playing ? '❚❚' : '▶'),
    h('button', { class: 'plain', title: t('ttsNext'), html: icon('next'), onclick: () => speak(idx + 1) }),
    h('span', { class: 'small muted' }, `${idx + 1}/${queue.length}`),
    h('span', { class: 'small muted' }, t('ttsRate')),
    h('input', { type: 'range', min: 0.6, max: 1.8, step: 0.05, value: state.settings.ttsRate || 1, style: { width: '90px' }, onchange: (e) => { state.settings.ttsRate = +e.target.value; window.api.setSettings(state.settings); if (playing) speak(idx); } }),
    vs.length ? h('select', { style: { maxWidth: '190px' }, onchange: (e) => { state.settings.ttsVoice = e.target.value; window.api.setSettings(state.settings); if (playing) speak(idx); } },
      ...vs.map(v => h('option', { value: v.name, selected: cur && v.name === cur.name }, v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '') + ' (' + v.lang + ')'))) : null,
    h('button', { class: 'plain', title: t('close'), html: icon('close'), onclick: stop }));
}
