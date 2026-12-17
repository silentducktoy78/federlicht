// Federlicht im Browser: ersetzt die Electron-Brücke (preload.js / main.js) durch window.api.
// Projekte liegen entweder in einem Ordner auf diesem Rechner oder direkt im OneDrive/SharePoint.
import { h, openModal, closeModal, dialog, toast } from '../ui.js';
import { ensureProject, loadProject as readProject, kindOf } from './project-io.js';
import { localSupported, pickLocalFolder, openLocal, NeedsPermission } from './backend-local.js';
import * as od from './backend-onedrive.js';
import { isDemo, openDemo, resetDemo, demoName } from './backend-demo.js';
import { makeBackup, listBackups, readBackup, restoreBackup } from './backup.js';

const SETTINGS_KEY = 'federlicht-settings';
let fs = null, dir = null;
let externalCb = null, sourcesCb = null;

// ---------- Schreibwarteschlange (je Datei nur der neueste Stand, nacheinander, mit Wiederholung) ----------
const queue = new Map();      // rel -> {content, binary}
const lastWritten = new Map(); // rel -> Text, um eigene Änderungen beim Abgleich zu erkennen
let running = false, failCount = 0;
let backupGate = null; // Schreiben wartet, bis die Sicherung zu Sitzungsbeginn fertig ist
let frozen = false;     // nach dem Wiederherstellen nichts mehr schreiben, bis neu geladen ist
function enqueue(rel, content, binary = false) {
  if (frozen) return Promise.resolve();
  queue.set(rel, { content, binary });
  if (!binary) lastWritten.set(rel, content);
  setSaveState();
  return pump();
}
async function pump() {
  if (running) return; running = true;
  try {
    if (backupGate) await backupGate;
    while (queue.size && fs) {
      const [rel, job] = queue.entries().next().value;
      const target = fs;
      try {
        if (job.content === null) await target.remove(rel);
        else if (job.binary) await target.writeBytes(rel, job.content);
        else await target.writeText(rel, job.content);
        if (queue.get(rel) === job) queue.delete(rel);
        failCount = 0;
      } catch (e) {
        console.error('Speichern', rel, e);
        failCount++;
        if (failCount === 1 || failCount % 5 === 0) toast(`Speichern fehlgeschlagen – neuer Versuch läuft (${e.message || e})`);
        setSaveState();
        await new Promise(r => setTimeout(r, Math.min(30000, 2000 * failCount)));
      }
    }
  } finally { running = false; setSaveState(); }
}
export const pendingWrites = () => queue.size + (running ? 1 : 0);
function setSaveState() { document.body.classList.toggle('save-error', failCount > 0 && queue.size > 0); }
window.addEventListener('beforeunload', (e) => { if (queue.size) { e.preventDefault(); e.returnValue = ''; } });

// ---------- Abgleich mit Änderungen von außen (z. B. Claude oder ein anderer Rechner) ----------
let pollTimer = null, tags = new Map(), polling = false;
const tracked = (rel) => /^[^/]+\.json$/.test(rel) || /^kapitel\/[^/]+\.md$/.test(rel);
async function snapshot() {
  const [root, kap] = await Promise.all([fs.list(''), fs.list('kapitel')]);
  const m = new Map();
  for (const e of root) if (e.isFile && tracked(e.name)) m.set(e.name, e.tag);
  for (const e of kap) if (e.isFile && tracked('kapitel/' + e.name)) m.set('kapitel/' + e.name, e.tag);
  return m;
}
async function poll() {
  if (!fs || polling || document.hidden) return;
  polling = true; const myFs = fs, myDir = dir;
  try {
    const now = await snapshot();
    const changed = [];
    for (const [rel, tag] of now) {
      if (tags.get(rel) === tag || queue.has(rel)) continue;
      const txt = await myFs.readText(rel);
      if (txt !== null && txt === lastWritten.get(rel)) continue;
      if (txt !== null) lastWritten.set(rel, txt);
      changed.push(rel);
    }
    tags = now;
    if (changed.length && externalCb && fs === myFs) externalCb({ files: changed, data: await readProject(myFs, myDir) });
  } catch (e) { console.warn('Abgleich', e); }
  finally { polling = false; }
}
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, fs.pollInterval());
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && fs) { poll(); if (sourcesCb) sourcesCb(); }
});

// ---------- Projekt öffnen ----------
function rememberDir(d) { dir = d; }
async function openFs(d) {
  if (isDemo(d)) return openDemo(d);
  if (d.startsWith('local:')) {
    try { return await openLocal(d); }
    catch (e) {
      if (!(e instanceof NeedsPermission)) throw e;
      const ok = await ask(`Federlicht braucht erneut Zugriff auf den Ordner „${e.message}“.`, 'Zugriff erlauben', () => openLocal(d, { interactive: true }));
      return ok || null;
    }
  }
  if (d.startsWith('od:')) {
    try { return await od.openOneDrive(d); }
    catch (e) {
      if (!(e instanceof od.AuthNeeded)) throw e;
      const p = od.parseDir(d);
      const ok = await ask('Bitte melde dich bei Microsoft an, um das Projekt aus dem OneDrive zu öffnen.', 'Anmelden', async () => {
        const accs = await od.accounts();
        if (accs.some(a => a.homeAccountId === p.homeId)) await od.reauth(p.homeId); else await od.signIn();
        return od.openOneDrive(d);
      });
      return ok || null;
    }
  }
  return null;
}
// Dialog mit einer Aktion, die eine Nutzergeste braucht (Berechtigung, Anmeldefenster)
function ask(text, label, action) {
  return new Promise(res => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const err = h('p', { class: 'small', style: { color: 'var(--danger, #c55)' } });
    openModal(dialog({ title: 'Federlicht', cls: 'small', body: [h('p', { style: { lineHeight: 1.5 } }, text), err],
      foot: [h('button', { onclick: () => fin(null) }, 'Abbrechen'), h('button', { autofocus: true, onclick: async () => {
        try { fin(await action()); } catch (e) { err.textContent = e.message || String(e); }
      } }, label)] }), { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

async function loadProject(d) {
  try {
    const newFs = await openFs(d);
    if (!newFs) return null;
    if (fs && queue.size) await pump();
    fs = newFs; rememberDir(d); lastWritten.clear(); queue.clear(); ensured.clear();
    await ensureProject(fs, fs.name);
    const data = await readProject(fs, d);
    for (const [k, v] of Object.entries({ 'projekt.json': data.project, 'kommentare.json': data.comments, 'quellen.json': data.links })) lastWritten.set(k, JSON.stringify(v, null, 2));
    tags = await snapshot().catch(() => new Map());
    startPolling();
    const myFs = fs;
    backupGate = makeBackup(myFs).catch(e => { console.warn('Sicherung', e); toast('Sicherung konnte nicht angelegt werden: ' + (e.message || e)); })
      .finally(() => { backupGate = null; if (fs === myFs && queue.size) pump(); });
    return data;
  } catch (e) {
    console.error(e); toast('Projekt konnte nicht geöffnet werden: ' + (e.message || e));
    return null;
  }
}

// ---------- Ordner wählen ----------
function chooseProject(mode) {
  return new Promise(res => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; closeModal(); res(v); };
    const isNew = mode === 'new';
    const card = (title, text, onclick, disabled) => h('button', { class: 'pick-card', disabled, onclick }, h('b', {}, title), h('span', { class: 'muted small' }, text));
    const body = h('div', { class: 'pick-grid' },
      card('OneDrive / Microsoft 365', isNew ? 'Neues Projekt direkt in deinem OneDrive oder einem geteilten Ordner anlegen.' : 'Projektordner aus deinem OneDrive, einem geteilten Ordner oder SharePoint öffnen. Funktioniert an jedem Rechner.',
        async () => { const r = await pickOneDrive(mode); if (r) fin(r); }),
      card('Ordner auf diesem Rechner', localSupported() ? 'Zum Beispiel den synchronisierten OneDrive-Ordner im Explorer.' : 'Nur in Edge oder Chrome verfügbar.',
        async () => { try { const r = await pickLocalFolder(mode); fin(r); } catch (e) { if (e.name !== 'AbortError') toast(e.message); } }, !localSupported()));
    openModal(dialog({ title: isNew ? 'Neues Projekt – wo soll es liegen?' : 'Projekt öffnen', body }), { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

function clientIdForm(onSaved) {
  const inp = h('input', { type: 'text', placeholder: '00000000-0000-0000-0000-000000000000', style: { width: '100%' }, value: od.clientId() });
  return h('div', {},
    h('p', { class: 'small', style: { lineHeight: 1.5 } }, 'Für den Zugriff auf OneDrive braucht Federlicht einmalig eine kostenlose App-Registrierung bei Microsoft. Trag hier die „Anwendungs-ID (Client-ID)“ ein. Wie das geht, steht in der ',
      h('a', { href: 'ANLEITUNG.md', target: '_blank' }, 'Anleitung'), '.'),
    inp, h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { onclick: () => {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); s.msClientId = inp.value.trim(); localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
      onSaved && onSaved();
    } }, 'Speichern')));
}

function pickOneDrive(mode) {
  return new Promise(resolve => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    let account = null, source = 'mine', crumbs = [], folders = [], loading = false, error = '';
    const box = h('div', { class: 'od-picker' });
    const footBox = h('div', { class: 'row', style: { gap: '8px', justifyContent: 'flex-end', width: '100%' } });

    async function load() {
      loading = true; error = ''; draw();
      try {
        if (!crumbs.length) {
          if (source === 'mine') { crumbs = [await od.myRoot(account.homeAccountId)]; folders = await od.childFolders(account.homeAccountId, crumbs[0].driveId, crumbs[0].itemId); }
          else folders = await od.sharedFolders(account.homeAccountId);
        } else { const c = crumbs[crumbs.length - 1]; folders = await od.childFolders(account.homeAccountId, c.driveId, c.itemId); }
      } catch (e) { error = e.message || String(e); folders = []; }
      loading = false; draw();
    }
    async function start() {
      if (!od.configured()) { draw(); return; }
      try {
        const accs = await od.accounts();
        account = accs[0] || null;
        if (account) await load(); else draw();
      } catch (e) { error = e.message; draw(); }
    }
    async function login() {
      try { account = await od.signIn(); crumbs = []; await load(); } catch (e) { if (!/user_cancelled/.test(e.errorCode || e.message)) { error = e.message; draw(); } }
    }
    function draw() {
      box.innerHTML = ''; footBox.innerHTML = '';
      if (!od.configured()) { box.append(clientIdForm(start)); return; }
      if (!account) {
        box.append(h('p', { class: 'small', style: { lineHeight: 1.5 } }, 'Melde dich mit deinem Microsoft-Konto an. Private Konten (z. B. Microsoft 365 Family) und Firmen- oder Schulkonten funktionieren gleichermaßen.'),
          h('button', { onclick: login }, 'Bei Microsoft anmelden'), error ? h('p', { class: 'small', style: { color: '#c55' } }, error) : null);
        return;
      }
      box.append(h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '8px' } },
        h('span', { class: 'small muted' }, account.name ? `${account.name} · ${account.username}` : account.username),
        h('span', {}, h('button', { class: 'plain small', onclick: login }, 'Anderes Konto'), h('button', { class: 'plain small', onclick: async () => { await od.signOut(account); account = null; crumbs = []; draw(); } }, 'Abmelden'))));
      const seg = h('div', { class: 'seg', style: { marginBottom: '8px' } });
      for (const [v, l] of [['mine', 'Mein OneDrive'], ['shared', 'Mit mir geteilt']]) seg.append(h('button', { class: source === v ? 'on' : '', onclick: () => { source = v; crumbs = []; load(); } }, l));
      box.append(seg);
      const bc = h('div', { class: 'small od-crumbs' });
      if (source === 'shared') bc.append(h('a', { onclick: () => { crumbs = []; load(); } }, 'Geteilt'), crumbs.length ? ' / ' : '');
      crumbs.forEach((c, i) => { if (i) bc.append(' / '); bc.append(h('a', { onclick: () => { crumbs = crumbs.slice(0, i + 1); load(); } }, c.name)); });
      box.append(bc);
      const list = h('div', { class: 'od-list' });
      if (loading) list.append(h('div', { class: 'muted small' }, 'Lade …'));
      else if (error) list.append(h('div', { class: 'small', style: { color: '#c55' } }, error));
      else if (!folders.length) list.append(h('div', { class: 'muted small' }, source === 'shared' && !crumbs.length ? 'Keine geteilten Ordner gefunden.' : 'Keine Unterordner.'));
      for (const f of folders) list.append(h('div', { class: 'od-item', onclick: () => { crumbs.push(f); load(); } }, '📁 ', f.name, f.shared ? h('span', { class: 'muted small' }, '  geteilt') : null));
      box.append(list);
      const cur = crumbs[crumbs.length - 1];
      const path = () => crumbs.map(c => c.name).join('/');
      if (mode === 'new') {
        const name = h('input', { type: 'text', placeholder: 'Name des neuen Projekts', style: { flex: 1 } });
        footBox.append(name, h('button', { disabled: !cur, onclick: async () => {
          const n = name.value.trim(); if (!n) { name.focus(); return; }
          try { const f = await od.createFolder(account.homeAccountId, cur.driveId, cur.itemId, n); fin(od.makeDir(account.homeAccountId, f.driveId, f.itemId, path() + '/' + f.name)); }
          catch (e) { error = e.message; draw(); }
        } }, 'Hier anlegen'));
      } else {
        footBox.append(h('button', { disabled: !cur, onclick: () => fin(od.makeDir(account.homeAccountId, cur.driveId, cur.itemId, path())) }, cur ? `„${cur.name}“ öffnen` : 'Ordner wählen'));
      }
    }
    openModal(dialog({ title: mode === 'new' ? 'Neues Projekt im OneDrive' : 'Projektordner im OneDrive', cls: 'wide', body: box, foot: [footBox] }),
      { onClose: () => { if (!done) { done = true; resolve(null); } } });
    start();
  });
}

// Anmeldung im laufenden Betrieb abgelaufen → Hinweisleiste
od.onAuthNeeded((homeId) => {
  if (document.getElementById('authbar')) return;
  const bar = h('div', { id: 'authbar' }, 'Die Microsoft-Anmeldung ist abgelaufen – Änderungen werden gerade nicht gespeichert. ',
    h('button', { onclick: async () => { try { await od.reauth(homeId); bar.remove(); failCount = 0; pump(); toast('Wieder verbunden'); } catch (e) { toast(e.message); } } }, 'Neu anmelden'));
  document.body.append(bar);
});

// ---------- Dateien (Quellen) ----------
const dropped = new Map(); let dropSeq = 0;
function pickFiles({ multiple = true, accept = '' } = {}) {
  return new Promise(res => {
    const inp = h('input', { type: 'file', multiple, accept, style: { display: 'none' } });
    inp.addEventListener('change', () => { res([...inp.files]); inp.remove(); });
    inp.addEventListener('cancel', () => { res([]); inp.remove(); });
    document.body.append(inp); inp.click();
  });
}
async function uniqueName(rel, name) {
  const existing = new Set((await fs.list(rel)).map(e => e.name));
  if (!existing.has(name)) return name;
  const dot = name.lastIndexOf('.'); const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  let i = 2; while (existing.has(`${base} (${i})${ext}`)) i++;
  return `${base} (${i})${ext}`;
}
async function importFiles(rel, files) {
  if (!fs || !files.length) return [];
  const names = [];
  for (const f of files) {
    const n = await uniqueName(rel, f.name);
    await fs.writeBytes(rel + '/' + n, f);
    names.push(n);
  }
  return names;
}
async function srcList(rel) {
  const map = async (r) => (await fs.list(r)).filter(e => e.isFile && !e.name.startsWith('.') && !e.name.startsWith('~$') && !e.name.endsWith('.tmp'))
    .map(e => ({ name: e.name, rel: r + '/' + e.name, size: e.size, mtime: e.mtime, kind: kindOf(e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  const [files, art] = await Promise.all([map(rel), map(rel + '/Konzeptart')]);
  return { files, art };
}
const ensured = new Set();
async function srcEnsure(rels) {
  for (const rel of rels) {
    if (!fs || ensured.has(rel)) continue;
    ensured.add(rel);
    try { await fs.mkdir(rel + '/Konzeptart'); } catch (e) { ensured.delete(rel); console.warn(e); }
  }
  return true;
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain;charset=utf-8', md: 'text/plain;charset=utf-8', html: 'text/html;charset=utf-8' };
async function openExternal(rel) {
  if (!fs) return;
  const w = window.open('about:blank', '_blank');
  try {
    const url = await fs.webUrl(rel);
    if (url) { w.location = url; return; }
    const bytes = await fs.readBytes(rel);
    const ext = rel.split('.').pop().toLowerCase();
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: MIME[ext] || 'application/octet-stream' }));
    if (MIME[ext]) w.location = blobUrl; else { w.close(); download(blobUrl, rel.split('/').pop()); }
  } catch (e) { w.close(); toast(e.message); }
}
async function reveal(rel) {
  if (!fs) return;
  if (fs.kind === 'demo') { toast('Das Demo-Projekt liegt nur in diesem Browser. Für einen echten Ordner: Optionen → Projekt wechseln → Neues Projekt.'); return; }
  if (fs.kind === 'local') { toast('Im Browser kann der Ordner nicht im Explorer geöffnet werden. Er liegt in „' + fs.name + (rel ? '/' + rel : '') + '“.'); return; }
  const w = window.open('about:blank', '_blank');
  try { if (rel) await fs.mkdir(rel); const url = await fs.webUrl(rel); if (url) w.location = url; else w.close(); } catch (e) { w.close(); toast(e.message); }
}
function download(url, name) { const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); }

// ---------- Export ----------
async function buildDocx(payload) {
  const { buildDocx } = await import('./docx-export.js');
  return buildDocx(payload);
}
async function saveExport({ kind, name, content }) {
  const type = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', json: 'application/json', csv: 'text/csv;charset=utf-8' }[kind] || 'text/markdown;charset=utf-8';
  download(URL.createObjectURL(new Blob([content], { type })), name);
  return name + ' (Downloads)';
}

// ---------- Diktat (Spracherkennung des Browsers) ----------
let rec = null;
function dictate() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return false;
  const btn = document.getElementById('bDictate');
  if (rec) { rec.stop(); return true; }
  rec = new SR();
  const s = getSettingsSync();
  rec.lang = s.lang === 'en' ? 'en-US' : 'de-DE';
  rec.continuous = true; rec.interimResults = false;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal) continue;
      const txt = e.results[i][0].transcript.trim(); if (!txt) continue;
      const ed = document.getElementById('editor'); if (document.activeElement !== ed) ed.focus();
      const sel = getSelection(); let before = '';
      if (sel.rangeCount) { const r = sel.getRangeAt(0); if (r.startContainer.nodeType === 3) before = r.startContainer.textContent.slice(0, r.startOffset).slice(-1); }
      document.execCommand('insertText', false, (before && !/\s/.test(before) ? ' ' : '') + txt);
    }
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed') toast('Bitte erlaube den Zugriff aufs Mikrofon.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Diktat: ' + e.error); };
  rec.onend = () => { rec = null; btn && btn.classList.remove('on'); };
  rec.start(); btn && btn.classList.add('on');
  toast('Diktat läuft – zum Beenden noch einmal klicken.');
  return true;
}

// ---------- Einstellungen ----------
function getSettingsSync() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; } }
function setSettings(s) {
  const cur = getSettingsSync();
  if (cur.msClientId && !s.msClientId) s = Object.assign({}, s, { msClientId: cur.msClientId });
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); return Promise.resolve(true);
}

function describeDir(d) {
  if (isDemo(d)) return { name: 'Demo: Reise um die Erde in 80 Tagen', where: 'Beispielprojekt · Änderungen nur in diesem Browser' };
  if (d.startsWith('local:')) { const name = d.slice(6).split('/').slice(1).join('/'); return { name, where: 'auf diesem Rechner' }; }
  if (d.startsWith('od:')) { const p = od.parseDir(d); return { name: p.display.split('/').pop() || 'OneDrive', where: 'OneDrive · ' + p.display }; }
  return { name: d.split(/[\\/]/).pop(), where: d };
}
function optionsExtra() {
  return [backupSection(), h('div', { class: 'lbl', style: { marginTop: '22px' } }, 'Microsoft-Konto (OneDrive)'), clientIdForm(() => toast('Gespeichert'))];
}

// ---------- Sicherungen (Optionen) ----------
function backupSection() {
  const box = h('div', { class: 'backup-list' });
  const wrap = h('div', {}, h('div', { class: 'lbl', style: { marginTop: '22px' } }, 'Sicherungen'),
    h('div', { class: 'muted small', style: { marginBottom: '6px', lineHeight: 1.5 } }, 'Bei jedem Öffnen des Projekts entsteht eine Sicherung aller Texte (Kapitel, Projekt, Kommentare, Quellen, Karten) im Ordner „Sicherungen“. Aufbewahrt: alles aus 7 Tagen, mindestens die letzten 3.'),
    box);
  const fmt = (b) => new Date(b.time).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const draw = async () => {
    box.innerHTML = '';
    if (!fs || fs.kind === 'demo') { box.append(h('div', { class: 'muted small' }, 'Im Demo-Projekt gibt es keine Sicherungen.')); return; }
    box.append(h('div', { class: 'muted small' }, 'Lade …'));
    let list; try { list = await listBackups(fs); } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted small' }, e.message)); return; }
    box.innerHTML = '';
    if (!list.length) box.append(h('div', { class: 'muted small' }, 'Noch keine Sicherung vorhanden.'));
    for (const b of list) box.append(h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', margin: '3px 0' } },
      h('span', { style: { flex: 1 } }, fmt(b), b.name.includes('vor-wiederherstellen') ? h('span', { class: 'muted small' }, '  (vor Wiederherstellen)') : null, h('span', { class: 'muted small' }, '  ' + Math.max(1, Math.round(b.size / 1024)) + ' KB')),
      h('button', { class: 'plain small', onclick: async () => { try { const d = await readBackup(fs, b.rel); download(URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })), (fs.name || 'Projekt') + ' Sicherung ' + b.name); } catch (e) { toast(e.message); } } }, 'Herunterladen'),
      h('button', { class: 'plain small', onclick: () => restore(b, fmt(b)) }, 'Wiederherstellen')));
    box.append(h('div', { class: 'row', style: { marginTop: '6px' } }, h('button', { class: 'small', onclick: async () => { try { await pump(); const n = await makeBackup(fs, { force: true }); toast(n ? 'Sicherung angelegt' : 'Nichts zu sichern'); draw(); } catch (e) { toast(e.message); } } }, 'Jetzt sichern')));
  };
  const restore = async (b, when) => {
    const { confirmBox } = await import('../ui.js');
    if (!await confirmBox(`Den Stand vom ${when} wiederherstellen? Alle Kapitel und Projektdaten werden durch diese Sicherung ersetzt. Der aktuelle Stand wird vorher noch gesichert.`, 'Wiederherstellen')) return;
    try {
      await pump(); if (queue.size) throw new Error('Es gibt noch ungespeicherte Änderungen – bitte kurz warten und erneut versuchen.');
      toast('Stelle wieder her …');
      const n = await restoreBackup(fs, b.rel);
      frozen = true; queue.clear(); clearInterval(pollTimer);
      toast(n + ' Dateien wiederhergestellt – Federlicht lädt neu …');
      setTimeout(() => location.reload(), 900);
    } catch (e) { toast('Wiederherstellen fehlgeschlagen: ' + (e.message || e)); }
  };
  draw();
  return wrap;
}

const json = (v) => JSON.stringify(v, null, 2);
window.api = {
  getSettings: () => Promise.resolve(getSettingsSync()),
  setSettings,
  chooseProject,
  loadProject,
  saveMeta: (p) => enqueue('projekt.json', json(p)),
  saveText: (id, md) => enqueue('kapitel/' + id + '.md', md),
  deleteText: (id) => enqueue('kapitel/' + id + '.md', null),
  saveComments: (l) => enqueue('kommentare.json', json(l)),
  saveLinks: (l) => enqueue('quellen.json', json(l)),
  saveMaps: (l) => enqueue('karten.json', json(l)),
  saveSessions: (l) => enqueue('sitzungen.json', json(l)),
  srcEnsure, srcList,
  srcRead: (rel) => fs.readBytes(rel),
  srcImport: async (rel) => importFiles(rel, await pickFiles()),
  srcImportPaths: (rel, tokens) => importFiles(rel, tokens.map(t => dropped.get(t)).filter(Boolean)),
  srcWriteFile: (rel, content) => typeof content === 'string' ? enqueue(rel, content) : enqueue(rel, content, true),
  srcOpenExternal: openExternal,
  srcReveal: reveal,
  pathForFile: (f) => { const k = 'drop:' + (++dropSeq); dropped.set(k, f); setTimeout(() => dropped.delete(k), 60000); return k; },
  onSourcesChange: (cb) => { sourcesCb = cb; },
  revealProject: () => reveal(''),
  buildDocx, saveExport, dictate,
  replaceMisspelling: () => {}, addToDictionary: () => {},
  onExternalChange: (cb) => { externalCb = cb; },
  onSpell: null, onClosing: null,
  closingDone: () => {}, closingAck: () => {}, closingCancel: () => {},
  openTextFile: async ({ ext }) => { const [f] = await pickFiles({ multiple: false, accept: '.' + ext }); return f ? f.text() : null; },
  platform: 'web',
  // nur im Browser
  describeDir, optionsExtra, pendingWrites,
  readProjectText: (rel) => fs ? fs.readText(rel) : Promise.resolve(null),
  writeProjectText: (rel, text) => enqueue(rel, text),
  projectName: () => fs ? fs.name : '',
  // Demo-Projekt
  demoDir: 'demo:80-tage',
  isDemo: () => !!fs && fs.kind === 'demo',
  resetDemo: async (d) => { queue.clear(); lastWritten.clear(); resetDemo(demoName(d)); }
};
