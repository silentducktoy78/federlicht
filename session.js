// Schreibsitzungen: Wörter & konzeptionelle Edits zählen, Abschlussdialog, Bestenliste
import { t, locale } from './i18n.js';
import { state, uid, chapterWords, flushAll, pendingSaves, lastSavedAt } from './store.js';
import { h, openModal, closeModal, dialog } from './ui.js';

const IDLE = 30 * 60 * 1000;
let sessions = [], cur = null, lastAct = 0, saveTimer = null;
const wc = {};                 // Kapitel -> letzte Wortzahl
let pausedMs = 0, pauseAt = 0;   // Kaffeepausen dieser Sitzung zählen nicht als Schreibzeit
let lastKey = null, lastKeyAt = 0, lastGenericAt = 0;
let getDiag = () => [];
export function setDiagSource(fn) { getDiag = fn; }

function fresh() { pausedMs = 0; return { id: uid('s'), start: new Date().toISOString(), end: new Date().toISOString(), minutes: 0, words: 0, deleted: 0, pasted: 0, edits: 0, editKinds: {}, chapters: [], rating: null, mood: '', bugs: '', wishes: '', diag: null }; }
function persist(now = false) {
  clearTimeout(saveTimer);
  const go = () => { if (state.dir && window.api.saveSessions) window.api.saveSessions(sessions); };
  if (now) go(); else saveTimer = setTimeout(go, 3000);
}
function finish(s, endMs) {
  s.end = new Date(endMs || Date.now()).toISOString();
  s.minutes = Math.max(0, Math.round((new Date(s.end) - new Date(s.start) - pausedMs) / 60000));
}
function empty(s) { return !s.words && !s.edits && !s.pasted && !s.deleted && !s.rating && !s.mood && !s.bugs && !s.wishes; }

export function startSessions(list) {
  sessions = (Array.isArray(list) ? list : []).filter(s => !empty(s));
  for (const c of state.project.chapters) wc[c.id] = chapterWords(c.id);
  cur = fresh(); lastAct = Date.now(); pauseAt = 0;
  sessions.push(cur);
}
// Pause: Uhr anhalten; danach läuft dieselbe Sitzung weiter, auch nach mehr als 30 Minuten
export function pauseSession() { pauseAt = Date.now(); }
export function resumeSession() {
  if (!pauseAt) return;
  const ms = Date.now() - pauseAt; pauseAt = 0;
  if (cur) { pausedMs += ms; lastAct += ms; }
}
export function endSession() {
  if (!cur) return;
  finish(cur, lastAct);
  if (empty(cur)) sessions = sessions.filter(s => s !== cur);
  persist(true); cur = null;
}
function activity() {
  if (!cur) return;
  const now = Date.now();
  if (now - lastAct > IDLE) { // Leerlauf: neue Sitzung beginnen
    finish(cur, lastAct); if (empty(cur)) sessions = sessions.filter(s => s !== cur);
    cur = fresh(); sessions.push(cur);
  }
  lastAct = now; finish(cur, now); persist();
}

// Wörter: nur Zuwachs zählt als „geschrieben“; Einfügen wird getrennt gezählt
export function countText(chapterId, pasted = false) {
  if (!cur) return;
  const n = chapterWords(chapterId); const old = wc[chapterId] ?? n; wc[chapterId] = n;
  const d = n - old; if (!d) return;
  if (pasted) cur.pasted += Math.max(0, d);
  else { if (d > 0) cur.words += d; else cur.deleted -= d; }
  if (!cur.chapters.includes(chapterId)) cur.chapters.push(chapterId);
  activity();
}
export function syncWordCount(chapterId) { wc[chapterId] = chapterWords(chapterId); }
// Konzeptionelle Änderung; gleiche Taste (z. B. Tippen in einem Feld) innerhalb von 20 s zählt einmal
export function countEdit(kind = 'konzept', key = null) {
  if (!cur || key === false) return;
  const now = Date.now();
  if (key) { if (key === lastKey && now - lastKeyAt < 20000) { lastKeyAt = now; activity(); return; } lastKey = key; lastKeyAt = now; }
  else { if (now - lastGenericAt < 400) return; lastGenericAt = now; }
  cur.edits++; cur.editKinds[kind] = (cur.editKinds[kind] || 0) + 1;
  activity();
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const stars = (n) => n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';
function top(key) { return sessions.filter(s => s[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 3); }
function rank(key, s) { const l = sessions.filter(x => x[key] > 0).sort((a, b) => b[key] - a[key]); const i = l.indexOf(s); return i >= 0 ? i + 1 : null; }

function topList(key, unit) {
  const box = h('div', { class: 'toplist' });
  const l = top(key);
  if (!l.length) box.append(h('div', { class: 'muted small' }, t('noSessions')));
  l.forEach((s, i) => box.append(h('div', { class: 'toprow' + (s === cur ? ' now' : '') },
    h('span', { class: 'medal' }, ['1', '2', '3'][i]),
    h('span', { class: 'n' }, fmtDate(s.start) + (s === cur ? ' · ' + t('now') : '')),
    h('span', {}, `${s[key].toLocaleString(locale())} ${unit}`),
    h('span', { class: 'muted small' }, `${s.minutes} min ${stars(s.rating)}`))));
  return box;
}
function curStats() {
  if (!cur) return h('div');
  finish(cur, Date.now());
  const rw = rank('words', cur), re = rank('edits', cur);
  return h('div', { class: 'statgrid' },
    h('div', {}, h('b', {}, String(cur.words)), h('span', {}, t('wordsWritten'))),
    h('div', {}, h('b', {}, String(cur.edits)), h('span', {}, t('conceptEdits'))),
    h('div', {}, h('b', {}, cur.minutes + ' min'), h('span', {}, t('duration'))),
    (rw && rw <= 3) || (re && re <= 3) ? h('div', { class: 'rankmsg' }, [rw && rw <= 3 ? t('rankWords').replace('{n}', rw) : '', re && re <= 3 ? t('rankEdits').replace('{n}', re) : ''].filter(Boolean).join(' · ')) : null,
    cur.pasted ? h('div', { class: 'small muted', style: { gridColumn: '1 / -1' } }, `${t('pastedWords')}: ${cur.pasted}`) : null);
}

export function openStats() {
  const recent = sessions.slice().reverse().slice(0, 10);
  openModal(dialog({ title: t('stats'), body: [
    h('div', { class: 'lbl' }, t('thisSession')), curStats(),
    h('div', { class: 'lbl' }, t('topWriting')), topList('words', t('words')),
    h('div', { class: 'lbl' }, t('topConcept')), topList('edits', t('edits')),
    h('div', { class: 'lbl' }, t('recentSessions')),
    h('div', { class: 'toplist' }, ...recent.map(s => h('div', { class: 'toprow' + (s === cur ? ' now' : '') },
      h('span', { class: 'n' }, fmtDate(s.start)), h('span', {}, `${s.words} ${t('wShort')} · ${s.edits} ${t('eShort')}`), h('span', { class: 'muted small' }, `${s.minutes} min ${stars(s.rating)}`)))),
    h('div', { class: 'small muted', style: { marginTop: '12px' } }, t('sessionFileHint'))
  ] }));
}

// Abschlussdialog beim Beenden. Ergebnis: 'quit' oder 'cancel'
export async function closeDialog() {
  flushAll();
  await new Promise(r => setTimeout(r, 500));
  return new Promise(res => {
    let done = false, rating = cur ? cur.rating : null;
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const starRow = h('div', { class: 'stars' });
    const drawStars = () => { starRow.innerHTML = ''; for (let i = 1; i <= 5; i++) starRow.append(h('button', { class: 'plain star' + (rating >= i ? ' on' : ''), onclick: () => { rating = rating === i ? null : i; drawStars(); } }, rating >= i ? '★' : '☆')); };
    drawStars();
    const mood = h('textarea', { rows: 2, placeholder: t('moodPh') }, cur ? cur.mood : '');
    const bugs = h('textarea', { rows: 2, placeholder: t('bugsPh') });
    const wishes = h('textarea', { rows: 2, placeholder: t('wishesPh') });
    const diagChk = h('input', { type: 'checkbox' });
    const pend = pendingSaves();
    const savedAt = lastSavedAt();
    const saveNote = h('div', { class: 'savenote' + (pend ? ' warn' : '') },
      h('b', {}, pend ? t('savePending') : '✓ ' + t('allSaved')),
      h('div', {}, t('saveExplain')),
      h('div', { class: 'small muted' }, (savedAt ? t('lastSaved') + ' ' + new Date(savedAt).toLocaleTimeString(locale()) + ' · ' : '') + (state.dir || '')));
    const save = () => {
      if (cur) {
        cur.rating = rating; cur.mood = mood.value.trim();
        cur.bugs = [cur.bugs, bugs.value.trim()].filter(Boolean).join('\n');
        cur.wishes = [cur.wishes, wishes.value.trim()].filter(Boolean).join('\n');
        if (diagChk.checked) cur.diag = getDiag();
      }
      endSession(); fin('quit');
    };
    openModal(dialog({ title: t('endSession'), body: [
      saveNote,
      h('div', { class: 'lbl' }, t('thisSession')), curStats(),
      h('div', { class: 'lbl' }, t('moodQ')), starRow, mood,
      h('div', { class: 'lbl' }, t('bugsQ')), bugs,
      h('label', { class: 'small muted', style: { display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px' } }, diagChk, t('attachDiag')),
      h('div', { class: 'lbl' }, t('wishesQ')), wishes
    ], foot: [
      h('button', { style: { marginRight: 'auto' }, onclick: () => fin('cancel') }, t('backToWriting')),
      h('button', { class: 'plain', onclick: () => { endSession(); fin('quit'); } }, t('skipQuit')),
      h('button', { onclick: save }, t('saveQuit'))
    ] }), { onClose: () => { if (!done) { done = true; res('cancel'); } } });
  });
}
