// Federlicht im Browser: ersetzt die Electron-Brücke (preload.js / main.js) durch window.api.
// Projekte liegen entweder in einem Ordner auf diesem Rechner oder direkt im OneDrive/SharePoint.
import { h, openModal, closeModal, dialog, toast } from '../ui.js';
import { ensureProject, loadProject as readProject, kindOf } from './project-io.js';
import { localSupported, pickLocalFolder, openLocal, NeedsPermission } from './backend-local.js';
import * as od from './backend-onedrive.js';
import { isDemo, openDemo, resetDemo, demoName, demoDir, demoLang, demoOutdated, demoSeen } from './backend-demo.js';
import { t, tf, quoted, getLang, locale, speechLocale } from '../i18n.js';
import { usesDrafts, putDraft, dropDraft, dropDrafts, listDrafts, allDrafts, claim } from './drafts.js';
import { thumbBlob, clearThumbs } from './thumbs.js';
import { makeBackup, listBackups, readBackup, restoreBackup } from './backup.js';

const SETTINGS_KEY = 'federlicht-settings';
let fs = null, dir = null;
let externalCb = null, sourcesCb = null, flushCb = () => {};

// ---------- Schreibwarteschlange (je Datei nur der neueste Stand, nacheinander, mit Wiederholung) ----------
const queue = new Map();      // rel -> {content, binary}
const lastWritten = new Map(); // rel -> Text, um eigene Änderungen beim Abgleich zu erkennen
const writes = new Map();      // rel -> Zähler eigener Schreibaufträge (erkennt Änderungen, die während eines Abgleichs entstehen)
const base = new Map();        // rel -> zuletzt gelesener bzw. erfolgreich geschriebener Text (Grundlage für die Konfliktprüfung)
const sent = new Map();        // rel -> Fassungen, die unterwegs waren, ohne dass eine Bestätigung kam
let running = false, failCount = 0;
let backupGate = null; // Schreiben wartet, bis die Sicherung zu Sitzungsbeginn fertig ist
let frozen = false;     // nach dem Wiederherstellen nichts mehr schreiben, bis neu geladen ist
function draft(rel, content) {
  if (frozen || !usesDrafts(dir)) return;
  if (content === null) dropDraft(dir, rel); else putDraft({ dir, rel, content, known: [base.has(rel) ? base.get(rel) : null, ...(sent.get(rel) || [])] });
}
function enqueue(rel, content, binary = false) {
  if (frozen) return Promise.resolve();
  queue.set(rel, { content, binary }); writes.set(rel, (writes.get(rel) || 0) + 1);
  if (!binary) lastWritten.set(rel, content);
  if (!binary) draft(rel, content);
  setSaveState();
  return pump();
}
async function pump() {
  if (running) return; running = true;
  try {
    if (backupGate) await backupGate;
    while (queue.size && fs) {
      const [rel, job] = queue.entries().next().value;
      const target = fs, tdir = dir;
      if (!job.binary) { sent.set(rel, [...(sent.get(rel) || []).filter(x => x !== job.content).slice(-3), job.content]); }
      try {
        if (job.content === null) await target.remove(rel);
        else if (job.binary) await target.writeBytes(rel, job.content);
        else await target.writeText(rel, job.content);
        if (!job.binary) { if (job.content === null) base.delete(rel); else base.set(rel, job.content); }
        if (target === fs && target.tagOf && target.tagOf(rel) && tags.has(rel)) tags.set(rel, target.tagOf(rel)); // eigene Fassung beim Abgleich nicht wieder herunterladen
        if (target === fs) sent.delete(rel);
        if (queue.get(rel) === job) { queue.delete(rel); if (!job.binary && usesDrafts(tdir)) dropDraft(tdir, rel); }
        failCount = 0;
      } catch (e) {
        if (e && e.conflict && target === fs) {
          try { await resolveConflict(target, rel, job); failCount = 0; continue; }
          catch (e2) { e = e2; }
        }
        console.error('Speichern', rel, e);
        failCount++;
        if (failCount === 1 || failCount % 5 === 0) toast(tf('saveRetry', { e: e.message || e }));
        setSaveState();
        await new Promise(r => setTimeout(r, Math.min(30000, 2000 * failCount)));
      }
    }
  } finally { running = false; setSaveState(); }
}
// Papierkorb: ans Ende der Warteschlange (nach wiederhergestellten Texten), Löschungen von Texten immer erst danach.
// So liegt ein Text zu jedem Zeitpunkt in mindestens einer der beiden Dateien.
function saveTrash(tr) {
  queue.delete('papierkorb.json');
  const p = enqueue('papierkorb.json', json(tr));
  for (const [rel, job] of [...queue]) if (job.content === null) { queue.delete(rel); queue.set(rel, job); }
  return p;
}
export const pendingWrites = () => queue.size + (running ? 1 : 0);
function setSaveState() { document.body.classList.toggle('save-error', failCount > 0 && queue.size > 0); }
window.addEventListener('beforeunload', (e) => { if (queue.size || running) { e.preventDefault(); e.returnValue = ''; } });

// Die Datei wurde seit dem letzten Lesen auf einem anderen Gerät (oder von Claude) geändert.
// Nur eine Änderung der Metadaten: neu versuchen. Echte Änderung: eigene Fassung als Konfliktkopie ablegen
// und die neuere Fassung über den Abgleich laden – es wird nichts überschrieben.
async function resolveConflict(target, rel, job) {
  const remote = await target.readText(rel);
  await target.refreshTag(rel);
  if (remote === null || remote === job.content || (base.has(rel) && remote === base.get(rel))) {
    await target.writeText(rel, job.content);
    base.set(rel, job.content); sent.delete(rel);
    if (queue.get(rel) === job) { queue.delete(rel); dropDraft(dir, rel); }
    return;
  }
  if (rel === 'papierkorb.json') { // auf zwei Geräten gelöscht: beide Papierkörbe zusammenführen
    try {
      const a = JSON.parse((queue.get(rel) || job).content), b = JSON.parse(remote), ids = new Set(a.items.map(x => x.id));
      const merged = json({ ...a, items: [...a.items, ...b.items.filter(x => !ids.has(x.id))].sort((x, y) => String(y.deleted).localeCompare(String(x.deleted))) });
      await target.writeText(rel, merged);
      queue.delete(rel); dropDraft(dir, rel); sent.delete(rel); base.set(rel, merged); lastWritten.set(rel, merged);
      if (externalCb && target === fs) externalCb({ files: [rel], data: { ...await readProject(target, dir), texts: {} } });
      return;
    } catch (e) { if (e && e.conflict) throw e; console.warn('Papierkorb zusammenführen', e); }
  }
  // echte Änderung anderswo: neueste eigene Fassung sichern, nichts überschreiben, fremde Fassung sofort laden.
  // Wer währenddessen weiterschreibt, bekommt auch das in die Kopie: so lange nachziehen, bis nichts Neues mehr da ist.
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-');
  const name = rel.replace(/\//g, ' - ').replace(/(\.[^.]+)$/, ` (${t('conflictWord')} ${stamp})$1`);
  for (let saved = null; ;) {
    if (target === fs) flushCb();
    const mine = (queue.get(rel) || job).content;
    if (mine === saved) break;
    await target.writeText('Konflikte/' + name, mine); saved = mine;
  }
  queue.delete(rel); dropDraft(dir, rel); sent.delete(rel);
  base.set(rel, remote); lastWritten.set(rel, remote);
  toast(tf('conflictSaved', { f: rel, k: 'Konflikte/' + name }), 12000);
  if (externalCb && target === fs) { try { externalCb({ files: [rel], data: externalData(new Map([[rel, remote]])) }); } catch (e) { console.warn('Neu laden nach Konflikt', e); } }
}

// Warten, bis alles geschrieben ist. Gelingt das nicht, fragen statt still zu verwerfen.
async function drain(ms = 15000) {
  for (;;) {
    const until = Date.now() + ms;
    while ((queue.size || running) && Date.now() < until) { if (!running) pump(); await new Promise(r => setTimeout(r, 150)); }
    if (!queue.size && !running) return true;
    const { confirmBox } = await import('../ui.js');
    const go = await confirmBox(tf('drainQ', { n: queue.size || 1 }), t('drainWait'));
    if (!go) {
      const really = await confirmBox(t('drainDropQ'), t('drainDrop'));
      if (really) { await dropDrafts(dir); return false; }
    }
  }
}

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
// Aus den geänderten Dateien das zusammenstellen, was die App übernehmen soll (nur diese, nicht das ganze Projekt)
const FIELD = { 'projekt.json': 'project', 'kommentare.json': 'comments', 'quellen.json': 'links', 'karten.json': 'maps', 'glossar.json': 'glossaryRaw', 'papierkorb.json': 'trash' };
function externalData(files) {
  const data = { dir, texts: {} };
  for (const [rel, txt] of files) {
    const m = /^kapitel\/(.+)\.md$/.exec(rel);
    if (m) data.texts[m[1]] = txt; else if (FIELD[rel]) data[FIELD[rel]] = JSON.parse(txt);
  }
  return data;
}
async function poll() {
  if (!fs || polling || document.hidden) return;
  polling = true; const myFs = fs; lastPoll = Date.now();
  try {
    const seen = new Map(writes), now = await snapshot(), read = new Map();
    const stale = (rel) => queue.has(rel) || writes.get(rel) !== seen.get(rel); // hier inzwischen selbst geändert
    for (const [rel, tag] of now) if (tags.get(rel) !== tag && !stale(rel)) read.set(rel, await myFs.readText(rel));
    // Kapitel, die ein neues projekt.json erstmals nennt, deren Datei aber schon länger da ist
    if (read.get('projekt.json')) {
      let chs = []; try { chs = JSON.parse(read.get('projekt.json')).chapters || []; } catch { /* unten */ }
      for (const c of chs) { const rel = 'kapitel/' + c.id + '.md'; if (now.has(rel) && !base.has(rel) && !read.has(rel)) read.set(rel, await myFs.readText(rel)); }
    }
    if (fs !== myFs) return;
    // Ab hier ohne Warten: erst offene Eingaben einreihen, dann entscheiden. Wo hier etwas offen ist, bleibt die alte
    // Kennung stehen; das Speichern erkennt den Konflikt dann selbst und legt eine Kopie an.
    flushCb();
    const changed = new Map();
    for (const [rel, txt] of read) {
      const keep = () => { if (tags.has(rel)) now.set(rel, tags.get(rel)); else now.delete(rel); };
      if (stale(rel)) { keep(); continue; }
      if (txt === null) continue;
      if (rel.endsWith('.json')) { try { JSON.parse(txt); } catch { keep(); continue; } } // halb geschrieben: beim nächsten Mal
      base.set(rel, txt); if (myFs.setTag) myFs.setTag(rel, now.get(rel));
      if (txt === lastWritten.get(rel)) continue;
      lastWritten.set(rel, txt); changed.set(rel, txt);
    }
    for (const rel of now.keys()) if (!read.has(rel) && tags.has(rel) && stale(rel)) now.set(rel, tags.get(rel));
    tags = now;
    if (changed.size && externalCb) externalCb({ files: [...changed.keys()], data: externalData(changed) });
  } catch (e) { console.warn('Abgleich', e); }
  finally { polling = false; }
}
// Ohne Eingaben seltener nachsehen, das schont Akku und Funkverbindung; die erste Eingabe holt den Abgleich sofort nach
const QUIET = 2 * 60000, SLOW = 60000;
let lastInput = Date.now(), lastPoll = 0;
for (const ev of ['keydown', 'pointerdown', 'input']) window.addEventListener(ev, () => {
  const n = Date.now(), was = n - lastInput > QUIET; lastInput = n;
  if (was && fs) poll();
}, { capture: true, passive: true });
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { if (Date.now() - lastInput < QUIET || Date.now() - lastPoll >= SLOW - 500) poll(); }, fs.pollInterval());
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && fs) { poll(); if (sourcesCb) sourcesCb(); }
});

// ---------- Projekt öffnen ----------
function rememberDir(d) { dir = d; }
let demoStale = false; // Demo geöffnet, aber mit Änderungen, die zu einem älteren mitgelieferten Stand gehören
async function openFs(d) {
  if (isDemo(d)) return openDemo(d);
  if (d.startsWith('local:')) {
    try { return await openLocal(d); }
    catch (e) {
      if (!(e instanceof NeedsPermission)) throw e;
      const ok = await ask(tf('permAsk', { n: e.message }), t('permAllow'), () => openLocal(d, { interactive: true }));
      return ok || null;
    }
  }
  if (d.startsWith('od:')) {
    try { return await od.openOneDrive(d); }
    catch (e) {
      if (!(e instanceof od.AuthNeeded)) throw e;
      const p = od.parseDir(d);
      // Erst ohne Klick versuchen (nur wenn noch kein Projekt offen ist, damit nichts Ungespeichertes verloren geht)
      const failed = od.takeRedirectError();
      if (!fs && !failed && !od.redirectTriedRecently() && (await od.accounts()).some(a => a.homeAccountId === p.homeId)) {
        toast(t('msRenew'));
        await od.renewByRedirect(p.homeId).catch(() => {});
      }
      const ok = await ask(t('msAsk'), t('msLoginShort'), async () => {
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
      foot: [h('button', { onclick: () => fin(null) }, t('cancel')), h('button', { autofocus: true, onclick: async () => {
        try { fin(await action()); } catch (e) { err.textContent = e.message || String(e); }
      } }, label)] }), { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

// Texte nachtragen, die beim letzten Mal nicht mehr angekommen sind (Fenster geschlossen, Absturz, kein Netz).
// Ist die Datei inzwischen anderswo geändert worden, wird nichts überschrieben: der Entwurf kommt nach „Konflikte/“.
async function recoverDrafts(myFs, d, data) {
  const redo = new Map(); if (!usesDrafts(d) || !await claim(d)) return redo;
  const copies = [];
  for (const x of await listDrafts(d)) {
    const remote = base.has(x.rel) ? base.get(x.rel) : await myFs.readText(x.rel);
    if (remote === x.content) { await dropDraft(d, x.rel); continue; }
    let val = null; if (x.rel.endsWith('.json')) { try { val = JSON.parse(x.content); } catch { await dropDraft(d, x.rel); continue; } }
    if (!x.known.includes(remote)) {
      if (x.rel !== 'sitzungen.json') {
        const name = x.rel.replace(/\//g, ' - ').replace(/(\.[^.]+)$/, ` (${t('draftWord')} ${new Date(x.time).toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')})$1`);
        await myFs.writeText('Konflikte/' + name, x.content); copies.push(name);
      }
      await dropDraft(d, x.rel); continue;
    }
    redo.set(x.rel, x.content);
    const m = /^kapitel\/(.+)\.md$/.exec(x.rel);
    if (m) data.texts[m[1]] = x.content; else if (x.rel === 'sitzungen.json') data.sessions = val; else if (FIELD[x.rel]) data[FIELD[x.rel]] = val;
  }
  // Ein nachgetragenes projekt.json kann Kapitel nennen, die das ältere noch nicht kannte
  for (const c of data.project.chapters || []) if (data.texts[c.id] === undefined) data.texts[c.id] = (await myFs.readText('kapitel/' + c.id + '.md')) ?? '';
  if (copies.length) toast(tf('draftCopies', { f: copies.join(', ') }), 12000);
  else if ([...redo.keys()].some(r => r !== 'sitzungen.json')) toast(t('draftsBack'), 8000);
  return redo;
}

async function loadProject(d) {
  try {
    const newFs = await openFs(d);
    if (!newFs) return null;
    if (fs && (queue.size || running)) await drain();
    fs = newFs; rememberDir(d); lastWritten.clear(); base.clear(); queue.clear(); sent.clear(); ensured.clear();
    demoStale = fs.kind === 'demo' && demoOutdated(fs); // vor dem ersten Schreiben prüfen
    await ensureProject(fs, fs.name);
    const data = await readProject(fs, d);
    for (const [k, v] of Object.entries({ 'projekt.json': data.project, 'kommentare.json': data.comments, 'quellen.json': data.links, ...(data.glossaryRaw ? { 'glossar.json': data.glossaryRaw } : {}) })) { lastWritten.set(k, JSON.stringify(v, null, 2)); }
    for (const [rel, txt] of Object.entries(data.rawFiles || {})) base.set(rel, txt);
    for (const [id, md] of Object.entries(data.texts || {})) base.set('kapitel/' + id + '.md', md);
    const redo = await recoverDrafts(fs, d, data);
    tags = await snapshot().catch(() => new Map());
    if (fs.setTag) for (const [rel, tag] of tags) fs.setTag(rel, tag);
    startPolling();
    const myFs = fs;
    backupGate = makeBackup(myFs).catch(e => { console.warn('Sicherung', e); toast(t('backupFail') + ' ' + (e.message || e)); })
      .finally(() => { backupGate = null; if (fs === myFs && queue.size) pump(); });
    for (const [rel, txt] of redo) enqueue(rel, txt);
    return data;
  } catch (e) {
    console.error(e); toast(t('openFail') + ' ' + (e.message || e));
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
      card('OneDrive / Microsoft 365', isNew ? t('pickOdNew') : t('pickOdOpen'),
        async () => { const r = await pickOneDrive(mode); if (r) fin(r); }),
      card(t('pickLocal'), localSupported() ? t('pickLocalHint') : t('pickLocalNA'),
        async () => { try { const r = await pickLocalFolder(mode); fin(r); } catch (e) { if (e.name !== 'AbortError') toast(e.message); } }, !localSupported()));
    openModal(dialog({ title: isNew ? t('pickNewT') : t('openProject'), body }), { onClose: () => { if (!done) { done = true; res(null); } } });
  });
}

// Eigene App-Registrierung: nur für Firmen oder selbst gehostete Fassungen. Die eingebaute ID wird nie angezeigt.
function clientIdForm(onSaved) {
  const inp = h('input', { type: 'text', 'aria-label': t('clientIdLabel'), placeholder: t('clientIdLabel'), style: { width: '100%' }, value: od.ownClientId() });
  return h('div', {},
    h('p', { class: 'small', style: { lineHeight: 1.5 } }, t(od.builtInClientId() ? 'clientIdInfo' : 'errClientId') + ' ',
      h('a', { href: t('setupUrl'), target: '_blank', rel: 'noopener' }, t('setupGuide'))),
    inp, h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { onclick: () => {
      const s = getSettingsSync(); s.msClientId = inp.value.trim(); localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
      onSaved && onSaved();
    } }, t('save'))));
}
function advancedBox() {
  return h('details', { class: 'adv' }, h('summary', { class: 'small' }, t('advanced')), clientIdForm(() => toast(t('saved'))));
}
// Vor der Anmeldung: was Microsoft gleich abfragt und warum
function consentInfo() {
  return h('div', { class: 'ms-why small' }, h('b', {}, t('msWhyT')), h('ul', {}, ...t('msWhy').map(x => h('li', {}, x))),
    h('a', { href: t('guideUrl'), target: '_blank' }, t('msMore')));
}
function signOutBox() {
  return h('div', {},
    h('p', { class: 'small muted', style: { lineHeight: 1.5, marginTop: '14px' } }, t('signOutInfo')),
    h('div', { class: 'row' }, h('button', { onclick: async () => {
      if (fs && fs.kind === 'onedrive' && (queue.size || running)) await drain();
      const left = (await allDrafts()).filter(x => x.dir.startsWith('od:') && x.rel !== 'sitzungen.json');
      const { confirmBox } = await import('../ui.js');
      if (left.length && !await confirmBox(tf('signOutDrafts', { n: left.length }), t('signOutAnyway'))) return;
      try { for (const x of await allDrafts()) if (x.dir.startsWith('od:')) await dropDrafts(x.dir); await clearThumbs(); await od.forgetAll(); toast(t('signedOut')); } catch (e) { toast(e.message || String(e)); }
    } }, t('signOutHere'))));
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
        box.append(h('p', { class: 'small', style: { lineHeight: 1.5 } }, t('msLoginInfo')), consentInfo(),
          h('button', { onclick: login }, t('msLogin')), ...(error ? [h('p', { class: 'small', style: { color: '#c55' } }, error)] : []));
        return;
      }
      box.append(h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '8px' } },
        h('span', { class: 'small muted' }, account.name ? `${account.name} · ${account.username}` : account.username),
        h('span', {}, h('button', { class: 'plain small', onclick: login }, t('otherAccount')), h('button', { class: 'plain small', onclick: async () => { await od.signOut(account); account = null; crumbs = []; draw(); } }, t('signOut')))));
      const seg = h('div', { class: 'seg', style: { marginBottom: '8px' } });
      for (const [v, l] of [['mine', t('odMine')], ['shared', t('odShared')]]) seg.append(h('button', { class: source === v ? 'on' : '', onclick: () => { source = v; crumbs = []; load(); } }, l));
      box.append(seg);
      const bc = h('div', { class: 'small od-crumbs' });
      if (source === 'shared') bc.append(h('a', { onclick: () => { crumbs = []; load(); } }, t('odSharedShort')), crumbs.length ? ' / ' : '');
      crumbs.forEach((c, i) => { if (i) bc.append(' / '); bc.append(h('a', { onclick: () => { crumbs = crumbs.slice(0, i + 1); load(); } }, c.name)); });
      box.append(bc);
      const list = h('div', { class: 'od-list' });
      if (loading) list.append(h('div', { class: 'muted small' }, t('loading')));
      else if (error) list.append(h('div', { class: 'small', style: { color: '#c55' } }, error));
      else if (!folders.length) list.append(h('div', { class: 'muted small' }, source === 'shared' && !crumbs.length ? t('odNoShared') : t('odNoSub')));
      for (const f of folders) list.append(h('div', { class: 'od-item', onclick: () => { crumbs.push(f); load(); } }, '📁 ', f.name, f.shared ? h('span', { class: 'muted small' }, '  ' + t('odSharedTag')) : null));
      box.append(list);
      const cur = crumbs[crumbs.length - 1];
      const path = () => crumbs.map(c => c.name).join('/');
      if (mode === 'new') {
        const name = h('input', { type: 'text', placeholder: t('newProjectName'), style: { flex: 1 } });
        footBox.append(name, h('button', { disabled: !cur, onclick: async () => {
          const n = name.value.trim(); if (!n) { name.focus(); return; }
          try { const f = await od.createFolder(account.homeAccountId, cur.driveId, cur.itemId, n); fin(od.makeDir(account.homeAccountId, f.driveId, f.itemId, path() + '/' + f.name)); }
          catch (e) { error = e.message; draw(); }
        } }, t('createHere')));
      } else {
        footBox.append(h('button', { disabled: !cur, onclick: () => fin(od.makeDir(account.homeAccountId, cur.driveId, cur.itemId, path())) }, cur ? tf('openNamed', { n: quoted(cur.name) }) : t('pickFolder')));
      }
    }
    openModal(dialog({ title: mode === 'new' ? t('odNewT') : t('odOpenT'), cls: 'wide', body: box, foot: [footBox] }),
      { onClose: () => { if (!done) { done = true; resolve(null); } } });
    start();
  });
}

// Anmeldung im laufenden Betrieb abgelaufen → Hinweisleiste
od.onAuthNeeded((homeId) => {
  if (document.getElementById('authbar')) return;
  const bar = h('div', { id: 'authbar' }, t('authExpired') + ' ',
    h('button', { onclick: async () => { try { await od.reauth(homeId); bar.remove(); failCount = 0; pump(); toast(t('reconnected')); } catch (e) { toast(e.message); } } }, t('signInAgain')));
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
    .map(e => ({ id: e.id, name: e.name, rel: r + '/' + e.name, size: e.size, mtime: e.mtime, kind: kindOf(e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale(), { numeric: true }));
  const [files, art] = await Promise.all([map(rel), map(rel + '/Konzeptart')]);
  return { files, art };
}
const ensured = new Set();
async function srcEnsure(rels) {
  // Vorhandene Ordner je Typ auf einmal abfragen, statt jeden einzeln anzulegen (sonst bei jedem Start zwei Anfragen je Element)
  const todo = rels.filter(r => !ensured.has(r)), myFs = fs;
  if (fs && todo.length > 2) {
    for (const top of new Set(todo.map(r => r.split('/').slice(0, -1).join('/')))) {
      try { const have = new Set((await myFs.list(top)).filter(e => !e.isFile).map(e => top + '/' + e.name)); if (fs !== myFs) return true; for (const r of todo) if (have.has(r)) ensured.add(r); } catch (e) { console.warn(e); }
    }
  }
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
  if (fs.kind === 'demo') { toast(t('revealDemo')); return; }
  if (fs.kind === 'local') { toast(tf('revealLocal', { p: fs.name + (rel ? '/' + rel : '') })); return; }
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
  rec.lang = speechLocale();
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
  rec.onerror = (e) => { if (e.error === 'not-allowed') toast(t('micAllow')); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(t('dictation') + ': ' + e.error); };
  rec.onend = () => { rec = null; btn && btn.classList.remove('on'); };
  rec.start(); btn && btn.classList.add('on');
  toast(t('dictateOn'));
  return true;
}

// ---------- Einstellungen ----------
function getSettingsSync() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; } }
function setSettings(s) {
  const cur = getSettingsSync();
  s = Object.assign({}, s, { msClientId: cur.msClientId }); // wird nur unter „Erweitert“ geändert, die App kennt evtl. einen alten Stand
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); return Promise.resolve(true);
}

function describeDir(d) {
  if (isDemo(d)) return { name: t('demoName_' + demoLang(d)), where: t('demoWhere') };
  if (d.startsWith('local:')) { const name = d.slice(6).split('/').slice(1).join('/'); return { name, where: t('onThisPc') }; }
  if (d.startsWith('od:')) { const p = od.parseDir(d); return { name: p.display.split('/').pop() || 'OneDrive', where: 'OneDrive · ' + p.display }; }
  return { name: d.split(/[\\/]/).pop(), where: d };
}
function optionsExtra() {
  return [backupSection(), h('div', { class: 'lbl', style: { marginTop: '22px' } }, t('msAccount')), signOutBox(), advancedBox()];
}

// ---------- Sicherungen (Optionen) ----------
function backupSection() {
  const box = h('div', { class: 'backup-list' });
  const wrap = h('div', {}, h('div', { class: 'lbl', style: { marginTop: '22px' } }, t('backups')),
    h('div', { class: 'muted small', style: { marginBottom: '6px', lineHeight: 1.5 } }, t('backupInfo')),
    box);
  const fmt = (b) => new Date(b.time).toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const draw = async () => {
    box.innerHTML = '';
    if (!fs || fs.kind === 'demo') { box.append(h('div', { class: 'muted small' }, t('backupDemo'))); return; }
    box.append(h('div', { class: 'muted small' }, t('loading')));
    let list; try { list = await listBackups(fs); } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted small' }, e.message)); return; }
    box.innerHTML = '';
    if (!list.length) box.append(h('div', { class: 'muted small' }, t('backupNone')));
    for (const b of list) box.append(h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', margin: '3px 0' } },
      h('span', { style: { flex: 1 } }, fmt(b), b.name.includes('vor-wiederherstellen') ? h('span', { class: 'muted small' }, '  ' + t('backupBefore')) : null, h('span', { class: 'muted small' }, '  ' + Math.max(1, Math.round(b.size / 1024)) + ' KB')),
      h('button', { class: 'plain small', onclick: async () => { try { const d = await readBackup(fs, b.rel); download(URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })), (fs.name || t('project')) + ' ' + t('backupWord') + ' ' + b.name); } catch (e) { toast(e.message); } } }, t('download')),
      h('button', { class: 'plain small', onclick: () => restore(b, fmt(b)) }, t('restore'))));
    box.append(h('div', { class: 'row', style: { marginTop: '6px' } }, h('button', { class: 'small', onclick: async () => { try { await pump(); const n = await makeBackup(fs, { force: true }); toast(n ? t('backupMade') : t('backupNothing')); draw(); } catch (e) { toast(e.message); } } }, t('backupNow'))));
  };
  const restore = async (b, when) => {
    const { confirmBox } = await import('../ui.js');
    if (!await confirmBox(tf('restoreQ', { d: when }), t('restore'))) return;
    try {
      if (!await drain(8000)) return; if (queue.size) throw new Error(t('restoreWait'));
      toast(t('restoring'));
      const n = await restoreBackup(fs, b.rel);
      frozen = true; queue.clear(); await dropDrafts(dir); clearInterval(pollTimer);
      toast(tf('restored', { n }));
      setTimeout(() => location.reload(), 900);
    } catch (e) { toast(t('restoreFail') + ' ' + (e.message || e)); }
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
  draftText: (id, md) => draft('kapitel/' + id + '.md', md),
  deleteText: (id) => { queue.delete('kapitel/' + id + '.md'); return enqueue('kapitel/' + id + '.md', null); },
  saveTrash,
  saveComments: (l) => enqueue('kommentare.json', json(l)),
  saveLinks: (l) => enqueue('quellen.json', json(l)),
  saveMaps: (l) => enqueue('karten.json', json(l)),
  saveGlossary: (g) => enqueue('glossar.json', json(g)),
  saveSessions: (l) => enqueue('sitzungen.json', json(l)),
  srcEnsure, srcList,
  srcRead: (rel) => fs.readBytes(rel),
  srcThumb: (f, px) => thumbBlob(fs, dir, f, px),
  srcImport: async (rel) => importFiles(rel, await pickFiles()),
  srcImportPaths: (rel, tokens) => importFiles(rel, tokens.map(t => dropped.get(t)).filter(Boolean)),
  srcWriteFile: (rel, content) => typeof content === 'string' ? enqueue(rel, content) : enqueue(rel, content, true),
  srcOpenExternal: openExternal,
  srcReveal: reveal,
  pathForFile: (f) => { const k = 'drop:' + (++dropSeq) + '/' + f.name; /* Name anhängen: daran erkennen die Ablageziele Bilder */ dropped.set(k, f); setTimeout(() => dropped.delete(k), 60000); return k; },
  onSourcesChange: (cb) => { sourcesCb = cb; },
  revealProject: () => reveal(''),
  buildDocx, saveExport, dictate,
  replaceMisspelling: () => {}, addToDictionary: () => {},
  onExternalChange: (cb) => { externalCb = cb; },
  onBeforeSync: (cb) => { flushCb = cb; },
  onSpell: null, onClosing: null,
  closingDone: () => {}, closingAck: () => {}, closingCancel: () => {},
  openTextFile: async ({ ext }) => { const [f] = await pickFiles({ multiple: false, accept: '.' + ext }); return f ? f.text() : null; },
  platform: 'web',
  // nur im Browser
  describeDir, optionsExtra, pendingWrites,
  readProjectText: async (rel) => { if (!fs) return null; const txt = await fs.readText(rel); if (txt !== null && !queue.has(rel)) base.set(rel, txt); return txt; },
  writeProjectText: (rel, text) => enqueue(rel, text),
  projectName: () => fs ? fs.name : '',
  // Demo-Projekt
  get demoDir() { return demoDir(getLang()); }, // Demo-Projekt in der Sprache der Oberfläche
  isDemo: () => !!fs && fs.kind === 'demo',
  demoOutdated: () => demoStale,
  demoSeen: () => { demoStale = false; if (fs && fs.kind === 'demo') demoSeen(fs); },
  resetDemo: async (d) => { queue.clear(); lastWritten.clear(); resetDemo(demoName(d)); }
};
