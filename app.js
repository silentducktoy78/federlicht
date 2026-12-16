// Federlicht – App-Steuerung
import { t, setLang } from './i18n.js';
import { state, on, emit, normalizeProject, ensureFolders, setEditHook, chapter, chapterLabel, chapterNumber, totalWords, flushAll, hasPendingText, splitParas, mdToPlainParas } from './store.js';
import { $, h, icon, toast, openModal, closeModal, dialog, modalOpen, hideCtx } from './ui.js';
import { stop as stopReading, toggleRead, readerActive } from './reader.js';
import { initEditor, ensureCaret, diag, getDiag, setTextHook, loadChapter, refreshHighlights, setEditorApi, jumpToPara, jumpToComment, editorFocus, updateSpeechHighlights, jumpToQuote } from './editor.js';
import { renderSidebar, setSidebarApi, showBibleEntity, focusComment, currentTab, showTab } from './sidebar.js';
import { startTour, setTourApi, endTour } from './tour.js';
import { openEntity, setPopupApi } from './popup.js';
import { openBoard, closeBoard, renderBoard, setBoardApi, boardOpen, boardEscape, boardShowEntity } from './board.js';
import { setSourcesApi, invalidateSources, coverUrl } from './sources.js';
import { openGeo, closeGeo, setGeoApi, geoOpen } from './web/geo-host.js';
import { startSessions, endSession, countText, countEdit, syncWordCount, closeDialog, openStats, setDiagSource } from './session.js';

const DEFAULTS = { textPos: 0.5, ttsRate: 1, artBg: true, artOpacity: 0.14, lang: 'de', theme: 'dark', font: 'Literata', fontSize: 19, lineHeight: 1.75, width: 38, paraStyle: 'spacing', focus: false, typewriter: false, goal: 1000, spellcheck: true, highlightEntities: true, sidebar: true, recent: [], daily: {} };
const FONTS = ['Literata', 'Merriweather', 'Source Serif 4', 'EB Garamond', 'Atkinson Hyperlegible', 'IBM Plex Mono'];

// ---------- Einstellungen ----------
async function loadSettings() { state.settings = Object.assign({}, DEFAULTS, await window.api.getSettings()); }
function saveSettings() { window.api.setSettings(state.settings); }
function applySettings() {
  const s = state.settings; setLang(s.lang);
  document.documentElement.lang = s.lang;
  document.body.classList.toggle('light', s.theme === 'light');
  document.body.classList.toggle('focus', !!s.focus);
  document.body.classList.toggle('indent', s.paraStyle === 'indent');
  const r = document.documentElement.style;
  r.setProperty('--font', `'${s.font}', Georgia, serif`);
  r.setProperty('--art-op', s.artOpacity); updateArtBg();
  r.setProperty('--size', s.fontSize + 'px'); r.setProperty('--lh', s.lineHeight); r.setProperty('--width', s.width + 'em'); r.setProperty('--pos', s.textPos);
  const artLeft = s.textPos > 0.55; r.setProperty('--free', artLeft ? s.textPos : 1 - s.textPos);
  const ab = $('#artBg'); if (ab) ab.classList.toggle('left', artLeft);
  $('#editor').spellcheck = !!s.spellcheck;
  $('#sidebar').classList.toggle('hidden', !s.sidebar);
  updateSpeechHighlights();
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = t(el.dataset.t));
  const tb = { bToc: ['toc', 'chapters'], bDictate: ['mic', 'dictate'], bRead: ['speaker', 'ttsRead'], bStats: ['trophy', 'stats'], bArc: ['arc', 'conceptHint'], bGeo: ['map', 'geoTitle'], bExport: ['export', 'exportT'], bOptions: ['options', 'options'], bSidebar: ['sidebar', 'sidebar'] };
  for (const [id, [ic, tt]] of Object.entries(tb)) { const b = $('#' + id); b.innerHTML = icon(ic); b.title = t(tt); }
}

// ---------- Projekt ----------
async function openProject(dir) {
  flushAll(); endSession();
  const data = await window.api.loadProject(dir);
  if (!data) return showWelcome();
  state.dir = data.dir; state.project = normalizeProject(data.project); state.texts = data.texts; state.comments = Array.isArray(data.comments) ? data.comments : [];
  state.links = Array.isArray(data.links) ? data.links : [];
  state.maps = Array.isArray(data.maps) ? data.maps : [];
  startSessions(data.sessions);
  invalidateSources(); ensureFolders();
  const s = state.settings;
  s.recent = [dir, ...s.recent.filter(x => x !== dir)].slice(0, 8); s.lastProject = dir;
  const today = new Date().toISOString().slice(0, 10);
  const d = s.daily[dir];
  if (!d || d.date !== today) s.daily[dir] = { date: today, baseline: totalWords() };
  saveSettings();
  $('#welcome').classList.add('hidden'); $('#app').classList.remove('hidden');
  updateDemoBar();
  const last = s.lastChapter && s.lastChapter[dir];
  openChapter(chapter(last) ? last : state.project.chapters[0].id);
}
function showWelcome() {
  $('#app').classList.add('hidden'); closeBoard(); $('#welcome').classList.remove('hidden'); endTour(true); updateDemoBar();
  const r = $('#wRecent'); r.innerHTML = '';
  for (const d of state.settings.recent || []) { const i = window.api.describeDir ? window.api.describeDir(d) : { name: d.split(/[\\/]/).pop(), where: d }; r.append(h('div', { onclick: () => openProject(d), title: i.where }, i.name, h('span', { class: 'muted small' }, '  ' + i.where))); }
}
async function chooseAndOpen(mode) { const d = await window.api.chooseProject(mode); if (d) openProject(d); }

// ---------- Demo-Projekt ----------
const isDemoOpen = () => !!(window.api.isDemo && window.api.isDemo() && state.dir);
async function openDemo({ tour = true } = {}) {
  if (!window.api.demoDir) return;
  await openProject(window.api.demoDir);
  if (tour && isDemoOpen()) setTimeout(() => startTour(), 400);
}
function updateDemoBar() {
  let bar = $('#demobar');
  if (!isDemoOpen()) { if (bar) bar.classList.add('hidden'); return; }
  if (!bar) {
    bar = h('div', { id: 'demobar' },
      h('span', { class: 'tag' }, 'Demo'),
      h('span', { class: 'muted' }, 'Änderungen bleiben nur in diesem Browser'),
      h('button', { class: 'plain', onclick: () => startTour() }, 'Rundgang'),
      h('button', { class: 'plain', onclick: resetDemoProject }, 'Zurücksetzen'),
      h('button', { onclick: () => { flushAll(); endSession(); state.dir = null; chooseAndOpen('new'); } }, 'Eigenes Projekt'));
    document.body.append(bar);
  }
  bar.classList.remove('hidden');
}
async function resetDemoProject() {
  if (!confirm('Alle Änderungen am Demo-Projekt verwerfen und den Ausgangszustand wiederherstellen?')) return;
  flushAll(); endSession(); closeGeo(); closeBoard();
  const dir = state.dir; state.dir = null;
  await window.api.resetDemo(dir);
  if (state.settings.lastChapter) delete state.settings.lastChapter[dir];
  await openProject(dir);
  toast('Demo zurückgesetzt');
}

// Erstes Konzeptart-Bild des Kapitels (sonst des übergeordneten Kapitels) als Hintergrund
let artReq = 0;
async function updateArtBg() {
  const el = $('#artBg'); if (!el) return;
  const c = state.project && chapter(state.currentId);
  if (!c || !state.settings.artBg) { el.classList.add('off'); return; }
  const req = ++artReq;
  let url = await coverUrl(c);
  if (!url && c.parent) url = await coverUrl(chapter(c.parent));
  if (req !== artReq) return;
  if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.remove('off'); } else el.classList.add('off');
}
function openChapter(id) {
  if (!chapter(id)) return;
  flushAll();
  loadChapter(id);
  state.settings.lastChapter = state.settings.lastChapter || {}; state.settings.lastChapter[state.dir] = id; saveSettings();
  updateTop(); renderSidebar(); updateArtBg();
  if (boardOpen()) renderBoard();
  editorFocus();
}
function gotoPara(chapterId, idx) { if (boardOpen()) closeBoard(); if (chapterId !== state.currentId) openChapter(chapterId); setTimeout(() => jumpToPara(idx), 30); }
function gotoComment(c) { if (c.chapterId !== state.currentId) openChapter(c.chapterId); setTimeout(() => jumpToComment(c), 30); }

function updateTop() {
  const c = chapter(state.currentId); if (!c) return;
  $('#tTitle').innerHTML = ''; $('#tTitle').append(h('span', {}, (state.project.title ? state.project.title + '  ·  ' : '')), h('b', {}, `${chapterNumber(c.id) ? chapterNumber(c.id) + '  ' : ''}${c.title || ''}`));
  const tw = totalWords(); const d = state.settings.daily[state.dir] || { baseline: tw };
  const todayW = Math.max(0, tw - d.baseline); const goal = state.settings.goal || 0;
  $('#tWords').textContent = goal ? `${todayW.toLocaleString(state.settings.lang)} / ${goal.toLocaleString(state.settings.lang)} ${t('today')}` : `${tw.toLocaleString(state.settings.lang)} ${t('words')}`;
  $('#tWords').title = `${tw.toLocaleString()} ${t('words')} gesamt`;
  const gb = $('#goalbar'); gb.classList.toggle('hidden', !goal);
  gb.firstElementChild.style.width = goal ? Math.min(100, todayW / goal * 100) + '%' : '0';
  if (goal && todayW >= goal && !updateTop.reached) { updateTop.reached = true; toast(t('goalReached') + ' ✓'); }
}

// ---------- Optionen ----------
function openOptions() {
  const s = state.settings;
  const set = (k, v) => { s[k] = v; saveSettings(); applySettings(); updateTop(); refreshHighlights(); renderSidebar(); };
  const seg = (k, opts) => { const el = h('div', { class: 'seg' }); const draw = () => { el.innerHTML = ''; for (const [v, l] of opts) el.append(h('button', { class: s[k] === v ? 'on' : '', onclick: () => { set(k, v); draw(); } }, l)); }; draw(); return el; };
  const range = (k, min, max, step, fmt) => { const out = h('span', { class: 'muted small', style: { width: '48px', display: 'inline-block', textAlign: 'right' } }, fmt(s[k])); return h('div', { class: 'row' }, h('input', { type: 'range', min, max, step, value: s[k], oninput: (e) => { set(k, +e.target.value); out.textContent = fmt(+e.target.value); } }), out); };
  const chk = (k) => h('input', { type: 'checkbox', checked: !!s[k], style: { justifySelf: 'start' }, onchange: (e) => set(k, e.target.checked) });
  const body = h('div', { class: 'opt' },
    h('span', {}, t('language')), seg('lang', [['de', 'Deutsch'], ['en', 'English']]),
    h('span', {}, t('theme')), seg('theme', [['dark', t('dark')], ['light', t('light')]]),
    h('span', {}, t('font')), h('select', { onchange: (e) => set('font', e.target.value) }, ...FONTS.map(f => h('option', { value: f, selected: s.font === f, style: { fontFamily: f } }, f))),
    h('span', {}, t('fontSize')), range('fontSize', 14, 28, 1, v => v + ' px'),
    h('span', {}, t('lineHeight')), range('lineHeight', 1.3, 2.3, 0.05, v => v.toFixed(2)),
    h('span', {}, t('textWidth')), range('width', 26, 60, 1, v => v + ' em'),
    h('span', {}, t('textPos')), range('textPos', 0, 1, 0.01, v => v < 0.45 ? '◀ ' + Math.round((0.5 - v) * 200) + ' %' : v > 0.55 ? Math.round((v - 0.5) * 200) + ' % ▶' : t('centered')),
    h('span', {}, t('paraStyle')), seg('paraStyle', [['spacing', t('spacing')], ['indent', t('indent')]]),
    h('span', {}, t('focusMode')), chk('focus'),
    h('span', {}, t('typewriter')), chk('typewriter'),
    h('span', {}, t('spellcheck')), chk('spellcheck'),
    h('span', {}, t('highlightEntities')), chk('highlightEntities'),
    h('span', {}, t('artBg')), chk('artBg'),
    h('span', {}, t('artOpacity')), range('artOpacity', 0.04, 0.4, 0.01, v => Math.round(v * 100) + ' %'),
    h('span', {}, t('dailyGoal')), h('input', { type: 'number', min: 0, step: 100, value: s.goal, style: { width: '110px' }, onchange: (e) => set('goal', Math.max(0, +e.target.value || 0)) }));
  const extra = [
    h('div', { class: 'lbl', style: { marginTop: '22px' } }, t('project')),
    h('div', { class: 'row' }, h('button', { onclick: () => window.api.revealProject() }, t('revealFolder')), h('button', { onclick: () => { closeModal(); closeGeo(); flushAll(); endSession(); state.dir = null; showWelcome(); } }, t('switchProject'))),
    ...(window.api.optionsExtra ? window.api.optionsExtra() : []),
    h('div', { class: 'lbl', style: { marginTop: '22px' } }, t('shortcuts')),
    h('div', { class: 'muted small', style: { lineHeight: 1.7 } }, t('shortcutList'))
  ];
  openModal(dialog({ title: t('options'), body: [body, ...extra] }));
}

// ---------- Export ----------
function exportChapters(scope) { return (scope === 'chapter' ? [chapter(state.currentId)] : state.project.chapters).map(c => ({ title: `${chapterNumber(c.id) ? chapterNumber(c.id) + '  ' : ''}${c.title || ''}`.trim(), level: c.parent ? 1 : 0, md: state.texts[c.id] || '' })); }
function toPlainMd(md) { return splitParas(md).map(p => p.replace(/<q[^>]*>/g, '').replace(/<\/q>/g, '')).join('\n\n'); }
function openExport() {
  let scope = 'project';
  const segEl = h('div', { class: 'seg' });
  const draw = () => { segEl.innerHTML = ''; for (const [v, l] of [['project', t('wholeProject')], ['chapter', t('thisChapter')]]) segEl.append(h('button', { class: scope === v ? 'on' : '', onclick: () => { scope = v; draw(); } }, l)); }; draw();
  const base = (state.project.title || 'Manuskript').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Manuskript';
  const doMd = async () => {
    const chs = exportChapters(scope);
    const md = (state.project.title && scope === 'project' ? `# ${state.project.title}\n\n` : '') + chs.map(c => `${c.level ? '###' : '##'} ${c.title}\n\n${toPlainMd(c.md)}`).join('\n\n') + '\n';
    const p = await window.api.saveExport({ kind: 'md', name: base + '.md', content: md }); if (p) { closeModal(); toast(t('exported') + p); }
  };
  const doDocx = async () => {
    const buf = await window.api.buildDocx({ title: scope === 'project' ? state.project.title : '', chapters: exportChapters(scope), font: state.settings.font });
    const p = await window.api.saveExport({ kind: 'docx', name: base + '.docx', content: buf }); if (p) { closeModal(); toast(t('exported') + p); }
  };
  openModal(dialog({ title: t('exportT'), cls: 'small', body: [segEl, h('p', { class: 'muted small' }, 'Kommentare und Markierungen werden nicht exportiert.')], foot: [h('button', { onclick: doMd }, t('exportMd')), h('button', { onclick: doDocx }, t('exportDocx'))] }));
}

// ---------- Externe Änderungen (z. B. Claude) ----------
function onExternal({ files, data }) {
  if (!state.dir || data.dir !== state.dir) return;
  let msg = t('reloaded');
  if (files.some(f => f.endsWith('projekt.json'))) state.project = normalizeProject(data.project);
  if (files.some(f => f.endsWith('kommentare.json'))) state.comments = Array.isArray(data.comments) ? data.comments : state.comments;
  if (files.some(f => f.endsWith('karten.json'))) state.maps = Array.isArray(data.maps) ? data.maps : state.maps;
  for (const f of files) { const m = /kapitel\/(.+)\.md$/.exec(f); if (m) setTimeout(() => syncWordCount(m[1]), 0); }
  if (files.some(f => f.endsWith('quellen.json'))) state.links = Array.isArray(data.links) ? data.links : state.links;
  for (const [id, txt] of Object.entries(data.texts)) {
    if (id === state.currentId) {
      if (txt !== state.texts[id] && files.some(f => f.includes(id))) {
        if (hasPendingText(id)) { msg = t('conflict'); }
        state.texts[id] = txt; loadChapter(id, { keepScroll: true });
      }
    } else state.texts[id] = txt;
  }
  if (!chapter(state.currentId)) openChapter(state.project.chapters[0].id);
  refreshHighlights(); renderSidebar(); updateTop(); if (boardOpen()) renderBoard();
  toast(msg);
}

// ---------- Start ----------
async function init() {
  await loadSettings(); applySettings();
  const shared = {
    openEntity: (id) => boardOpen() ? boardShowEntity(id) : openEntity(id),
    openChapter: (id) => { if (boardOpen()) closeBoard(); openChapter(id); },
    openBoard: (o) => openBoard(o || {}),
    gotoPara, gotoComment,
    showComments: (c) => { if (!state.settings.sidebar) { state.settings.sidebar = true; saveSettings(); applySettings(); } focusComment(c); },
    showInBible: (id) => { if (!state.settings.sidebar) { state.settings.sidebar = true; saveSettings(); applySettings(); } showBibleEntity(id); }
  };
  shared.gotoQuote = (chapterId, quote, paraIndex) => { if (boardOpen()) closeBoard(); if (chapterId !== state.currentId) openChapter(chapterId); setTimeout(() => jumpToQuote(quote, paraIndex), 30); };
  setGeoApi(shared);
  setEditorApi(shared); setSidebarApi(shared); setPopupApi(shared); setBoardApi(shared); setSourcesApi(shared);
  initEditor();

  let sbTimer;
  on((what) => {
    if (what === 'text') { updateTop(); clearTimeout(sbTimer); sbTimer = setTimeout(() => { if (currentTab() !== 'toc' || true) renderSidebar(); }, 1500); return; }
    if (what === 'sources') { renderSidebar(); updateArtBg(); if (boardOpen()) renderBoard(); return; }
    if (what === 'links') { refreshHighlights(); renderSidebar(); return; }
    if (what === 'meta' || what === 'struct') ensureFolders();
    if (what === 'meta') { refreshHighlights(); renderSidebar(); if (boardOpen()) renderBoard(); updateTop(); }
    if (what === 'comments') { refreshHighlights(); renderSidebar(); }
    if (what === 'struct' || what === 'title') { renderSidebar(); updateTop(); if (boardOpen()) renderBoard(); }
  });

  $('#wNew').onclick = () => chooseAndOpen('new'); $('#wOpen').onclick = () => chooseAndOpen('open');
  if ($('#wDemo')) $('#wDemo').onclick = () => openDemo();
  setTourApi({ showTab, ensureSidebar: () => { if (!state.settings.sidebar) toggleSidebar(); }, newProject: () => { flushAll(); endSession(); state.dir = null; chooseAndOpen('new'); } });
  $('#bSidebar').onclick = toggleSidebar;
  $('#bToc').onclick = () => { if (!state.settings.sidebar) toggleSidebar(); import('./sidebar.js').then(m => m.showTab('toc')); };
  $('#bArc').onclick = () => openBoard();
  $('#bGeo').onclick = () => openBoard({ kind: 'atlas' });
  // Browser: beim Verlassen/Verstecken sofort speichern
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.dir) flushAll(); });
  window.addEventListener('pagehide', () => { if (state.dir) { flushAll(); endSession(); } });
  $('#bOptions').onclick = openOptions;
  $('#bExport').onclick = openExport;
  // Mikrofon: Fokus im Editor halten (mousedown nicht weitergeben), Cursor sicher setzen, dann Win+H
  $('#bDictate').addEventListener('mousedown', (e) => e.preventDefault());
  $('#bDictate').onclick = async () => { ensureCaret(); diag('dictate-click'); const ok = await window.api.dictate(); diag('dictate-sent', ok); if (!ok) toast(t('dictateNA')); setTimeout(() => { if (document.activeElement !== $('#editor')) { diag('refocus'); ensureCaret(); } }, 900); };
  $('#bRead').addEventListener('mousedown', (e) => e.preventDefault());
  $('#bRead').onclick = () => toggleRead();

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'F2' || (mod && e.key === '.')) { e.preventDefault(); toggleSidebar(); }
    else if (e.key === 'F5') { e.preventDefault(); toggleRead(); }
    else if (mod && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); state.settings.textPos = Math.max(0, Math.min(1, Math.round((state.settings.textPos + (e.key === 'ArrowLeft' ? -0.05 : 0.05)) * 100) / 100)); saveSettings(); applySettings(); }
    else if (e.key === 'F3') { e.preventDefault(); boardOpen() ? closeBoard() : openBoard(); }
    else if (mod && e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); state.settings.focus = !state.settings.focus; saveSettings(); applySettings(); }
    else if (mod && e.key === ',') { e.preventDefault(); openOptions(); }
    else if (e.key === 'Escape') { if (modalOpen()) closeModal(); else if (readerActive()) stopReading(); else if (boardOpen()) { if (!boardEscape()) closeBoard(); } else if (geoOpen()) closeGeo(); hideCtx(); }
  });
  window.api.onExternalChange(onExternal);
  if (window.api.onSourcesChange) window.api.onSourcesChange(() => { invalidateSources(); emit('sources'); });
  if (window.api.onClosing) window.api.onClosing(async () => {
    window.api.closingAck();
    if (!state.dir) { window.api.closingDone(); return; }
    while (document.querySelector('#modal:not(.hidden)')) closeModal();
    const r = await closeDialog();
    if (r === 'quit') { flushAll(); await new Promise(res => setTimeout(res, 400)); window.api.closingDone(); }
    else window.api.closingCancel();
  });
  setEditHook((kind, key) => countEdit(kind, key));
  setTextHook((id, pasted) => countText(id, pasted));
  setDiagSource(getDiag);
  $('#bStats').onclick = openStats;

  // Aufruf von der Startseite: app.html?demo öffnet das Beispielprojekt mit Rundgang
  const params = new URLSearchParams(location.search);
  if (params.has('demo')) {
    history.replaceState(null, '', location.pathname);
    await openDemo({ tour: params.get('tour') !== '0' });
  } else if (state.settings.lastProject) await openProject(state.settings.lastProject); else showWelcome();
}
function toggleSidebar() { state.settings.sidebar = !state.settings.sidebar; saveSettings(); applySettings(); if (state.settings.sidebar) renderSidebar(); }

init();
