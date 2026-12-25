// Federlicht – App-Steuerung
import { normalizeTrash, setTrashApi } from './trash.js';
import './web/api.js'; // zuerst: stellt window.api bereit
import { t, tf, setLang, loadLang, getLang, locale, LANGS } from './i18n.js';
import { state, on, emit, newChapter, normalizeProject, ensureFolders, setEditHook, chapter, chapterLabel, chapterNumber, totalWords, flushAll, hasPendingText, splitParas, mdToPlainParas } from './store.js';
import { $, h, icon, toast, openModal, closeModal, dialog, modalOpen, hideCtx, showCtx, confirmBox } from './ui.js';
import { stop as stopReading, toggleRead, readerActive, onReader } from './reader.js';
import { initEditor, ensureCaret, diag, getDiag, setTextHook, loadChapter, refreshHighlights, setEditorApi, jumpToPara, jumpToComment, editorFocus, updateSpeechHighlights, jumpToQuote } from './editor.js';
import { renderSidebar, setSidebarApi, showBibleEntity, showGlossaryEntry, focusComment, currentTab, showTab } from './sidebar.js';
import { openPause } from './pause.js';
import { bugButton } from './contact.js';
import { startTour, setTourApi, endTour } from './tour.js';
import { openEntity, setPopupApi } from './popup.js';
import { openBoard, closeBoard, renderBoard, reloadBoard, setBoardApi, boardOpen, boardEscape, boardShowEntity, boardKey, conceptViews, showView } from './board.js';
import { setSourcesApi, invalidateSources, coverUrl } from './sources.js';
import { setGlossaryApi, normalizeGlossary } from './glossary.js';
import { openGeo, closeGeo, setGeoApi, geoOpen } from './web/geo-host.js';
import { startSessions, endSession, countText, countEdit, syncWordCount, closeDialog, openStats, setDiagSource } from './session.js';

const DEFAULTS = { textPos: 0.5, ttsRate: 1, artBg: true, artOpacity: 0.14, theme: 'dark', font: 'Literata', fontSize: 19, lineHeight: 1.75, width: 38, paraStyle: 'spacing', focus: false, typewriter: false, goal: 1000, spellcheck: true, highlightEntities: true, highlightGlossary: true, sidebar: true, recent: [], daily: {} };
const FONTS = ['Literata', 'Merriweather', 'Source Serif 4', 'EB Garamond', 'Atkinson Hyperlegible', 'IBM Plex Mono'];

// ---------- Einstellungen ----------
async function loadSettings() { state.settings = Object.assign({}, DEFAULTS, await window.api.getSettings(), { lang: getLang() }); }
function saveSettings() { window.api.setSettings(state.settings); }
function applySettings() {
  const s = state.settings; setLang(s.lang);
  document.documentElement.lang = s.lang; document.title = 'Federlicht – ' + t('docTitle');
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
  document.querySelectorAll('[data-href]').forEach(el => { el.href = t(el.dataset.href); });
  $('#wDemo').title = t('demoHint'); document.querySelector('link[rel=manifest]').href = t('manifest');
  // Obere Leiste: Symbol, Bezeichnung und Kürzel (das Kürzel steht nur im Tooltip)
  const tb = { bPause: ['coffee', 'pauseT'], bToc: ['toc', 'chapters'], bDictate: ['mic', 'dictate'], bRead: ['speaker', 'ttsReadShort', 'F5'], bFocus: ['focus', 'focusMode', 'Strg+Alt+F'], bArc: ['arc', 'concept', 'F3'], bArcMenu: ['down', 'tbViews'], bGeo: ['map', 'geoTitle'], bExport: ['export', 'exportT'], bOptions: ['options', 'options', 'Strg+,'], bMore: ['more', 'tbMore'], bSidebar: ['sidebar', 'sidebar', 'F2'] };
  for (const [id, [ic, tt, key]] of Object.entries(tb)) {
    const b = $('#' + id); b.innerHTML = icon(ic); b.title = t(tt) + (key ? ` (${s.lang === 'de' ? key : key.replace('Strg', 'Ctrl')})` : ''); b.setAttribute('aria-label', t(tt));
  }
  $('#bArc').append(h('span', { class: 'tb-label' }, t('concept')));
  fullState(); toolState();
}
// Eingeschaltetes sichtbar machen (Fokus, Vorlesen, Diktat, Seitenleiste, Inhaltsverzeichnis)
function toolState() {
  const s = state.settings;
  const on = { bFocus: !!s.focus, bRead: readerActive(), bSidebar: !!s.sidebar, bToc: !!s.sidebar && currentTab() === 'toc' };
  for (const [id, v] of Object.entries(on)) { $('#' + id).classList.toggle('on', v); $('#' + id).setAttribute('aria-pressed', v); }
}
// Vollbild: derselbe Knopf schaltet ein und wieder aus (auch auf dem Tablet, dort verschwindet die Adressleiste)
function fullState() {
  const on = !!document.fullscreenElement, b = $('#bFull');
  b.classList.toggle('hidden', !document.fullscreenEnabled);
  b.innerHTML = icon(on ? 'unfull' : 'full'); b.title = t(on ? 'fullOff' : 'fullOn'); b.setAttribute('aria-label', b.title); b.classList.toggle('on', on);
}
async function toggleFull() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (matchMedia('(display-mode: fullscreen)').matches) toast(t('fullF11'));
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch { toast(t('fullNA')); }
}
async function takeBreak() {
  if (!state.dir) return;
  hideCtx(); stopReading();
  if ($('#bDictate').classList.contains('on')) { // Diktat beenden und den letzten Satz noch ankommen lassen
    window.api.dictate();
    for (let i = 0; i < 15 && $('#bDictate').classList.contains('on'); i++) await new Promise(r => setTimeout(r, 100));
  }
  flushAll(); openPause({ save: saveSettings, demo: isDemoOpen() });
}
function below(el, items) { const r = el.getBoundingClientRect(); showCtx(r.left, r.bottom + 4, items); }
function chapterMenu() {
  below($('#tTitle'), [...state.project.chapters.map(c => ({ label: (c.parent ? '\u2003' : '') + chapterLabel(c.id), cls: c.id === state.currentId ? 'cur' : '', run: () => openChapter(c.id) })), '-',
    { label: t('addChapter'), run: () => { const n = newChapter({}); emit('struct'); openChapter(n.id); } }]);
  const cur = $('#ctx .cur'); if (cur) cur.scrollIntoView({ block: 'center' });
}
function viewMenu() {
  const vs = conceptViews(); const item = (v) => ({ label: v.label, icon: v.icon, key: v.key, run: () => openBoard(v.id ? { map: v.id } : { kind: v.kind }) });
  const own = vs.filter(v => v.map);
  below($('#bArc'), [...vs.filter(v => !v.map).map(item), ...(own.length ? [{ header: t('csOwnBoards') }, ...own.map(item)] : [])]);
}
// Schmales Fenster: was in der Leiste keinen Platz hat
function moreMenu() {
  const items = ['bDictate', 'bRead', 'bFocus', '-', 'bArc', 'bGeo', '-', 'bStats', 'bExport', 'bOptions'];
  below($('#bMore'), items.map(id => id === '-' ? '-' : $('#' + id).offsetParent ? null : { label: id === 'bStats' ? t('stats') : $('#' + id).getAttribute('aria-label'), run: () => id === 'bArc' ? viewMenu() : $('#' + id).click() }).filter(Boolean).filter((x, i, a) => x !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-')));
}

// ---------- Projekt ----------
async function openProject(dir) {
  flushAll(); endSession();
  const data = await window.api.loadProject(dir);
  if (!data) return showWelcome();
  state.dir = data.dir; state.project = normalizeProject(data.project); state.texts = data.texts; state.comments = Array.isArray(data.comments) ? data.comments : [];
  state.links = Array.isArray(data.links) ? data.links : [];
  state.maps = Array.isArray(data.maps) ? data.maps : [];
  state.glossary = normalizeGlossary(data.glossaryRaw);
  state.trash = normalizeTrash(data.trash);
  startSessions(data.sessions);
  invalidateSources(); ensureFolders();
  const s = state.settings;
  s.recent = [dir, ...s.recent.filter(x => x !== dir)].slice(0, 8); s.lastProject = dir;
  dailyBase();
  saveSettings();
  $('#welcome').classList.add('hidden'); $('#app').classList.remove('hidden');
  updateDemoBar();
  const last = s.lastChapter && s.lastChapter[dir];
  openChapter(chapter(last) ? last : state.project.chapters[0].id);
  if (isDemoOpen() && window.api.demoOutdated()) await offerNewDemo();
}
function showWelcome() {
  $('#app').classList.add('hidden'); closeBoard(); $('#welcome').classList.remove('hidden'); endTour(true); updateDemoBar();
  $('#wLang').replaceChildren(...langButtons());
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
  if (bar && bar.lang !== getLang()) { bar.remove(); bar = null; }
  if (!isDemoOpen()) { if (bar) bar.classList.add('hidden'); return; }
  if (!bar) {
    bar = h('div', { id: 'demobar', lang: getLang() },
      h('span', { class: 'tag' }, 'Demo'),
      h('span', { class: 'muted' }, t('demoLocal')),
      h('button', { class: 'plain', onclick: () => startTour() }, t('tour')),
      h('button', { class: 'plain', onclick: resetDemoProject }, t('demoReset')),
      h('button', { onclick: () => { flushAll(); endSession(); state.dir = null; chooseAndOpen('new'); } }, t('demoOwn')));
    document.body.append(bar);
  }
  bar.classList.remove('hidden');
}
async function resetDemoProject() {
  if (!confirm(t('demoResetQ'))) return;
  await freshDemo();
  toast(t('demoResetDone'));
}
// Die mitgelieferte Demo ist neuer als der Stand, den dieser Browser gespeichert hat
async function offerNewDemo() {
  const ok = await confirmBox(t('demoNewQ'), t('demoNewOk'));
  if (ok) await freshDemo(); else window.api.demoSeen();
}
async function freshDemo() {
  flushAll(); endSession(); closeGeo(); closeBoard();
  const dir = state.dir; state.dir = null;
  await window.api.resetDemo(dir);
  if (state.settings.lastChapter) delete state.settings.lastChapter[dir];
  await openProject(dir);
}

// Erstes Konzeptart-Bild des Kapitels (sonst des übergeordneten Kapitels) als Hintergrund
let artReq = 0;
async function updateArtBg() {
  const el = $('#artBg'); if (!el) return;
  const c = state.project && chapter(state.currentId);
  if (!c || !state.settings.artBg) { el.classList.add('off'); return; }
  const req = ++artReq;
  let url = await coverUrl(c, 1600);
  if (!url && c.parent) url = await coverUrl(chapter(c.parent), 1600);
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
function gotoPara(chapterId, idx) { if (!chapter(chapterId)) return; if (boardOpen()) closeBoard(); if (chapterId !== state.currentId) openChapter(chapterId); setTimeout(() => jumpToPara(idx), 30); }
function gotoComment(c) { if (!c.chapterId || !chapter(c.chapterId)) return; if (c.chapterId !== state.currentId) openChapter(c.chapterId); setTimeout(() => jumpToComment(c), 30); }

// Ausgangswert für „heute“ (Ortszeit); wer über Mitternacht schreibt, beginnt einen neuen Tag
function dailyBase() {
  const n = new Date(), today = [n.getFullYear(), String(n.getMonth() + 1).padStart(2, '0'), String(n.getDate()).padStart(2, '0')].join('-');
  const all = state.settings.daily = state.settings.daily || {};
  if (!all[state.dir] || all[state.dir].date !== today) { all[state.dir] = { date: today, baseline: totalWords() }; updateTop.reached = false; saveSettings(); }
  return all[state.dir];
}
function updateTop() {
  const c = chapter(state.currentId); if (!c) return;
  $('#tTitle').innerHTML = ''; $('#tTitle').append(h('span', {}, (state.project.title ? state.project.title + '  ·  ' : '')), h('b', {}, `${chapterNumber(c.id) ? chapterNumber(c.id) + '  ' : ''}${c.title || ''}`));
  const tw = totalWords(); const d = dailyBase();
  const todayW = Math.max(0, tw - d.baseline); const goal = state.settings.goal || 0;
  $('#tWords').textContent = goal ? `${todayW.toLocaleString(locale())} / ${goal.toLocaleString(locale())} ${t('today')}` : `${tw.toLocaleString(locale())} ${t('words')}`;
  $('#bStats').title = `${t('stats')} · ${t('wordsTotal').replace('{n}', tw.toLocaleString(locale()))}`; $('#bStats').setAttribute('aria-label', $('#bStats').title);
  $('#tTitle').title = t('tbChapters');
  const gb = $('#goalbar'); gb.classList.toggle('hidden', !goal);
  gb.firstElementChild.style.width = goal ? Math.min(100, todayW / goal * 100) + '%' : '0';
  if (goal && todayW >= goal && !updateTop.reached) { updateTop.reached = true; toast(t('goalReached') + ' ✓'); }
}

// ---------- Optionen ----------
// Sprache wechseln; ein offenes Demo-Projekt wechselt mit
async function switchLang(l) {
  try { await loadLang(l); } catch (e) { toast(e.message); return; }
  state.settings.lang = l; saveSettings(); applySettings(); endTour(true);
  if (state.dir && isDemoOpen() && state.dir !== window.api.demoDir) { closeGeo(); closeBoard(); await openProject(window.api.demoDir); }
  else if (state.dir) { updateDemoBar(); updateTop(); refreshHighlights(); renderSidebar(); if (boardOpen()) reloadBoard(); }
  else showWelcome();
}
const langButtons = (then) => LANGS.map(([v, l]) => h('button', { class: getLang() === v ? 'on' : '', lang: v, onclick: async () => { if (getLang() === v) return; await switchLang(v); then && then(); } }, l));
function openOptions() {
  if (modalOpen()) return; // nicht über ein offenes Fenster stapeln
  const s = state.settings;
  const set = (k, v) => { s[k] = v; saveSettings(); applySettings(); updateTop(); refreshHighlights(); renderSidebar(); };
  const seg = (k, opts) => { const el = h('div', { class: 'seg' }); const draw = () => { el.innerHTML = ''; for (const [v, l] of opts) el.append(h('button', { class: s[k] === v ? 'on' : '', onclick: () => { set(k, v); draw(); } }, l)); }; draw(); return el; };
  const range = (k, min, max, step, fmt) => { const out = h('span', { class: 'muted small', style: { width: '48px', display: 'inline-block', textAlign: 'right' } }, fmt(s[k])); return h('div', { class: 'row' }, h('input', { type: 'range', min, max, step, value: s[k], oninput: (e) => { set(k, +e.target.value); out.textContent = fmt(+e.target.value); } }), out); };
  const chk = (k) => h('input', { type: 'checkbox', checked: !!s[k], style: { justifySelf: 'start' }, onchange: (e) => set(k, e.target.checked) });
  const body = h('div', { class: 'opt' },
    h('span', {}, t('language')), h('div', { class: 'seg' }, ...langButtons(() => { closeModal(); openOptions(); })),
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
    h('span', {}, t('highlightGlossary')), chk('highlightGlossary'),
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
  openModal(dialog({ title: t('options'), body: [h('div', { class: 'row', style: { margin: '10px 0 16px' } }, bugButton()), body, ...extra] }));
}

// ---------- Export ----------
function exportChapters(scope) { return (scope === 'chapter' ? [chapter(state.currentId)] : state.project.chapters).map(c => ({ title: `${chapterNumber(c.id) ? chapterNumber(c.id) + '  ' : ''}${c.title || ''}`.trim(), level: c.parent ? 1 : 0, md: state.texts[c.id] || '' })); }
function toPlainMd(md) { return splitParas(md).map(p => p.replace(/<q[^>]*>/g, '').replace(/<\/q>/g, '')).join('\n\n'); }
function openExport() {
  let scope = 'project';
  const segEl = h('div', { class: 'seg' });
  const draw = () => { segEl.innerHTML = ''; for (const [v, l] of [['project', t('wholeProject')], ['chapter', t('thisChapter')]]) segEl.append(h('button', { class: scope === v ? 'on' : '', onclick: () => { scope = v; draw(); } }, l)); }; draw();
  const base = (state.project.title || t('manuscript')).replace(/[^\p{L}\p{N} _-]/gu, '').trim() || t('manuscript');
  const doMd = async () => {
    const chs = exportChapters(scope);
    const md = (state.project.title && scope === 'project' ? `# ${state.project.title}\n\n` : '') + chs.map(c => `${c.level ? '###' : '##'} ${c.title}\n\n${toPlainMd(c.md)}`).join('\n\n') + '\n';
    const p = await window.api.saveExport({ kind: 'md', name: base + '.md', content: md }); if (p) { closeModal(); toast(t('exported') + p); }
  };
  const doDocx = async () => {
    const buf = await window.api.buildDocx({ title: scope === 'project' ? state.project.title : '', chapters: exportChapters(scope), font: state.settings.font });
    const p = await window.api.saveExport({ kind: 'docx', name: base + '.docx', content: buf }); if (p) { closeModal(); toast(t('exported') + p); }
  };
  openModal(dialog({ title: t('exportT'), cls: 'small', body: [segEl, h('p', { class: 'muted small' }, t('exportHint'))], foot: [h('button', { onclick: doMd }, t('exportMd')), h('button', { onclick: doDocx }, t('exportDocx'))] }));
}

// ---------- Externe Änderungen (z. B. Claude) ----------
function onExternal({ files, data }) {
  if (!state.dir || data.dir !== state.dir) return;
  let msg = t('reloaded');
  if (files.some(f => f.endsWith('projekt.json'))) state.project = normalizeProject(data.project);
  if (files.some(f => f.endsWith('kommentare.json'))) state.comments = Array.isArray(data.comments) ? data.comments : state.comments;
  if (files.some(f => f.endsWith('karten.json'))) state.maps = Array.isArray(data.maps) ? data.maps : state.maps;
  for (const f of files) { const m = /kapitel\/(.+)\.md$/.exec(f); if (m) setTimeout(() => syncWordCount(m[1]), 0); }
  if (files.some(f => f.endsWith('glossar.json'))) state.glossary = normalizeGlossary(data.glossaryRaw);
  if (files.some(f => f.endsWith('papierkorb.json'))) state.trash = normalizeTrash(data.trash);
  if (files.some(f => f.endsWith('quellen.json'))) state.links = Array.isArray(data.links) ? data.links : state.links;
  // data.texts enthält nur Kapitel, die sich wirklich außerhalb geändert haben
  for (const [id, txt] of Object.entries(data.texts)) {
    if (id === state.currentId) {
      if (txt !== state.texts[id]) {
        if (hasPendingText(id)) { msg = t('conflict'); }
        state.texts[id] = txt; loadChapter(id, { keepScroll: true });
      }
    } else state.texts[id] = txt;
  }
  if (!chapter(state.currentId)) openChapter(state.project.chapters[0].id);
  refreshHighlights(); renderSidebar(); updateTop(); if (boardOpen()) { if (files.some(f => /(projekt|karten)\.json$/.test(f))) reloadBoard(); else renderBoard(); }
  toast(msg);
}

// ---------- Start ----------
async function init() {
  await loadSettings(); applySettings();
  onReader(toolState);
  const shared = {
    openEntity: (id) => boardOpen() ? boardShowEntity(id) : openEntity(id),
    openChapter: (id) => { if (boardOpen()) closeBoard(); openChapter(id); },
    openBoard: (o) => openBoard(o || {}),
    gotoPara, gotoComment,
    showComments: (c) => { if (!state.settings.sidebar) { state.settings.sidebar = true; saveSettings(); applySettings(); } focusComment(c); },
    showGlossary: (id) => { if (!state.settings.sidebar) { state.settings.sidebar = true; saveSettings(); applySettings(); } showGlossaryEntry(id); },
    showInBible: (id) => { if (!state.settings.sidebar) { state.settings.sidebar = true; saveSettings(); applySettings(); } showBibleEntity(id); }
  };
  shared.gotoQuote = (chapterId, quote, paraIndex) => { if (!chapter(chapterId)) { toast(t('quoteMissing')); return; } if (boardOpen()) closeBoard(); if (chapterId !== state.currentId) openChapter(chapterId); setTimeout(() => jumpToQuote(quote, paraIndex), 30); };
  setGeoApi(shared);
  setEditorApi(shared); setSidebarApi(shared); setPopupApi(shared); setBoardApi(shared); setSourcesApi(shared); setGlossaryApi(shared); setTrashApi(shared);
  initEditor();

  let sbTimer;
  on((what) => {
    if (what === 'text') { updateTop(); clearTimeout(sbTimer); sbTimer = setTimeout(() => { if (currentTab() !== 'toc' || true) renderSidebar(); }, 1500); return; }
    if (what === 'sources') { renderSidebar(); updateArtBg(); if (boardOpen()) renderBoard(); return; }
    if (what === 'links' || what === 'glossary') { refreshHighlights(); renderSidebar(); return; }
    if (what === 'meta' || what === 'struct') ensureFolders();
    if (what === 'meta') { refreshHighlights(); renderSidebar(); if (boardOpen()) renderBoard(); updateTop(); }
    if (what === 'comments') { refreshHighlights(); renderSidebar(); }
    if (what === 'struct' || what === 'title') { renderSidebar(); updateTop(); if (boardOpen()) renderBoard(); }
  });

  $('#wNew').onclick = () => chooseAndOpen('new'); $('#wOpen').onclick = () => chooseAndOpen('open');
  if ($('#wDemo')) $('#wDemo').onclick = () => openDemo();
  setTourApi({ showTab, showView, closeBoard: () => { if (boardOpen()) closeBoard(); }, closeSidebar: () => { if (state.settings.sidebar) toggleSidebar(); }, ensureSidebar: () => { if (!state.settings.sidebar) toggleSidebar(); }, newProject: () => { flushAll(); endSession(); state.dir = null; chooseAndOpen('new'); } });
  $('#bSidebar').onclick = toggleSidebar;
  for (const id of ['bFull', 'bPause']) $('#' + id).addEventListener('mousedown', (e) => e.preventDefault()); // Cursor bleibt im Text
  $('#bFull').onclick = toggleFull; $('#bPause').onclick = takeBreak;
  document.addEventListener('fullscreenchange', fullState);
  $('#bToc').onclick = () => { if (!state.settings.sidebar) toggleSidebar(); showTab('toc'); toolState(); };
  $('#tTitle').onclick = chapterMenu;
  $('#bArcMenu').onclick = viewMenu; $('#bArc').oncontextmenu = (e) => { e.preventDefault(); viewMenu(); };
  $('#bMore').onclick = moreMenu;
  $('#bFocus').addEventListener('mousedown', (e) => e.preventDefault()); $('#bFocus').onclick = toggleFocus;
  $('#tabs').addEventListener('click', toolState);
  $('#bArc').onclick = () => openBoard();
  $('#bGeo').onclick = () => openBoard({ kind: 'atlas' });
  // Browser: beim Verlassen/Verstecken sofort speichern
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.dir) flushAll(); });
  window.addEventListener('pagehide', () => { if (state.dir) { flushAll(); endSession(); } });
  // Beim Schließen zuerst die entprellten Änderungen in die Warteschlange legen, dann warnen, falls noch etwas offen ist
  window.addEventListener('beforeunload', (e) => { if (!state.dir) return; flushAll(); if (window.api.pendingWrites && window.api.pendingWrites()) { e.preventDefault(); e.returnValue = ''; } });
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
    else if (boardOpen() && !modalOpen() && boardKey(e)) e.preventDefault();
    else if (e.key === 'F3') { e.preventDefault(); if (modalOpen() || !state.dir) return; boardOpen() ? closeBoard() : openBoard(); }
    else if (mod && e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFocus(); }
    else if (mod && e.key === ',') { e.preventDefault(); openOptions(); }
    else if (e.key === 'Escape') { if (modalOpen()) closeModal(); else if (readerActive()) stopReading(); else if (boardOpen()) { if (!boardEscape()) closeBoard(); } else if (geoOpen()) closeGeo(); hideCtx(); }
  });
  window.api.onExternalChange(onExternal);
  if (window.api.onBeforeSync) window.api.onBeforeSync(() => { if (state.dir) flushAll(); });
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
  // ?lang=… hat i18n.js schon ausgewertet; aus der Adresse nehmen, sonst gälte es bei jedem Neuladen wieder
  const params = new URLSearchParams(location.search);
  if (params.has('lang')) saveSettings();
  if (params.has('demo') || params.has('lang')) history.replaceState(null, '', location.pathname);
  if (params.has('demo')) {
    await openDemo({ tour: params.get('tour') !== '0' });
  } else if (state.settings.lastProject) await openProject(state.settings.lastProject); else showWelcome();
}
function toggleFocus() { state.settings.focus = !state.settings.focus; saveSettings(); applySettings(); }
function toggleSidebar() { state.settings.sidebar = !state.settings.sidebar; saveSettings(); applySettings(); if (state.settings.sidebar) renderSidebar(); }

init();
