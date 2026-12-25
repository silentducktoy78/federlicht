// Speicher-Backend: OneDrive / SharePoint über Microsoft Graph.
// Anmeldung mit MSAL (privates Microsoft-Konto, Microsoft 365 Family, Arbeits- oder Schulkonto).
import { t as tr, tf, locale } from '../i18n.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = ['User.Read', 'Files.ReadWrite.All'];

let pca = null, pcaClientId = null;
let authListener = null;
export function onAuthNeeded(fn) { authListener = fn; }

export const builtInClientId = () => ((window.FEDERLICHT_CONFIG && window.FEDERLICHT_CONFIG.msClientId) || '').trim();
// Selbst eingetragene ID; leer, wenn die eingebaute gilt (ältere Fassungen haben auch die eingebaute gespeichert)
export function ownClientId() {
  const own = (JSON.parse(localStorage.getItem('federlicht-settings') || '{}').msClientId || '').trim();
  return own === builtInClientId() ? '' : own;
}
const clientId = () => ownClientId() || builtInClientId();
export const configured = () => !!clientId();

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(tf('errLoad', { f: src }))); document.head.append(s); });
}
async function client() {
  const id = clientId();
  if (!id) throw new Error(tr('errClientId'));
  if (pca && pcaClientId === id) return pca;
  if (!window.msal) await loadScript(new URL('../vendor/msal-browser.min.js', import.meta.url).href);
  pca = new window.msal.PublicClientApplication({
    auth: {
      clientId: id,
      authority: 'https://login.microsoftonline.com/common',
      redirectUri: new URL('../auth-redirect.html', import.meta.url).href
    },
    cache: { cacheLocation: 'localStorage' }
  });
  await pca.initialize();
  // Rückkehr von einer automatischen Anmeldung per Weiterleitung (siehe renewByRedirect)
  try { await pca.handleRedirectPromise(); }
  catch (e) { redirectError = e; }
  pcaClientId = id;
  return pca;
}
let redirectError = null;
export function takeRedirectError() { const e = redirectError; redirectError = null; return e; }

export async function accounts() { try { return (await client()).getAllAccounts(); } catch { return []; } }
// Verständliche Meldung bei blockiertem Fenster; in Meldungen von Microsoft steht manchmal die Anwendungs-ID, die gehört nicht in die Oberfläche
function loginError(e) {
  if (/popup_window_error|empty_window_error/.test(e.errorCode)) e.message = tr('errPopup');
  else e.message = String(e.message).replaceAll(clientId(), '…');
  throw e;
}
export async function signIn() {
  const c = await client();
  const r = await c.loginPopup({ scopes: SCOPES, prompt: 'select_account' }).catch(loginError);
  return r.account;
}
export async function signOut(account) {
  const c = await client();
  await c.logoutPopup({ account, mainWindowRedirectUri: location.href.split('#')[0] }).catch(() => {});
}
async function findAccount(homeId) {
  const c = await client();
  return c.getAllAccounts().find(a => a.homeAccountId === homeId) || null;
}

export class AuthNeeded extends Error {}

async function token(homeId, { interactive = false } = {}) {
  const c = await client();
  const account = await findAccount(homeId);
  if (account) {
    try { return (await c.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
    catch (e) { if (!interactive && !(e instanceof window.msal.InteractionRequiredAuthError)) throw e; }
  }
  if (!interactive) throw new AuthNeeded(tr('errAuth'));
  const r = await c.acquireTokenPopup({ scopes: SCOPES, account: account || undefined, loginHint: account ? account.username : undefined }).catch(loginError);
  return r.accessToken;
}
export async function reauth(homeId) { await token(homeId, { interactive: true }); }

// Beim Start ohne Klick neu anmelden: Microsoft-Seite kurz aufrufen und sofort zurückkehren.
// Das klappt, wenn bei Microsoft „Angemeldet bleiben“ bestätigt wurde. Höchstens ein Versuch in drei Minuten,
// damit nie eine Schleife entsteht; danach greift der Anmeldedialog.
const REDIRECT_FLAG = 'federlicht-auth-redirect';
export function redirectTriedRecently() {
  return Date.now() - (+sessionStorage.getItem(REDIRECT_FLAG) || 0) < 3 * 60 * 1000;
}
export async function renewByRedirect(homeId) {
  const c = await client();
  const account = await findAccount(homeId);
  if (!account) return false;
  sessionStorage.setItem(REDIRECT_FLAG, String(Date.now()));
  await c.acquireTokenRedirect({ scopes: SCOPES, account, loginHint: account.username, redirectStartPage: location.href });
  return new Promise(() => {}); // die Seite wird verlassen
}

// Nur auf diesem Gerät abmelden: gespeicherte Anmeldedaten aus dem Browser löschen.
export async function forgetAll() {
  const c = await client();
  await c.clearCache();
}

async function gfetch(homeId, url, opts = {}, attempt = 0) {
  let tk;
  try { tk = await token(homeId); }
  catch (e) { if (e instanceof AuthNeeded && authListener) authListener(homeId); throw e; }
  const headers = Object.assign({ Authorization: 'Bearer ' + tk }, opts.headers || {});
  const r = await fetch(url.startsWith('http') ? url : GRAPH + url, Object.assign({}, opts, { headers, cache: 'no-store' }));
  if ((r.status === 429 || r.status === 503 || r.status === 504) && attempt < 4) {
    const wait = (+r.headers.get('Retry-After') || 2 ** attempt) * 1000;
    await new Promise(res => setTimeout(res, wait));
    return gfetch(homeId, url, opts, attempt + 1);
  }
  return r;
}
async function gjson(homeId, url, opts) {
  const r = await gfetch(homeId, url, opts);
  if (!r.ok) { const t = await r.text().catch(() => ''); const e = new Error(`OneDrive ${r.status}: ${t.slice(0, 200)}`); e.status = r.status; throw e; }
  return r.status === 204 ? null : r.json();
}

// ---------- Ordnerauswahl ----------
export async function me(homeId) { return gjson(homeId, '/me?$select=displayName,mail,userPrincipalName'); }
export async function myRoot(homeId) {
  const d = await gjson(homeId, '/me/drive/root?$select=id,name,parentReference');
  return { driveId: d.parentReference.driveId, itemId: d.id, name: 'OneDrive' };
}
export async function childFolders(homeId, driveId, itemId) {
  let url = `/drives/${driveId}/items/${itemId}/children?$select=id,name,folder,remoteItem,file&$top=200`;
  const out = [];
  while (url) {
    const j = await gjson(homeId, url);
    for (const it of j.value) {
      if (it.folder) out.push({ driveId, itemId: it.id, name: it.name });
      else if (it.remoteItem && it.remoteItem.folder) out.push({ driveId: it.remoteItem.parentReference.driveId, itemId: it.remoteItem.id, name: it.name, shared: true });
    }
    url = j['@odata.nextLink'] || null;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, locale(), { numeric: true }));
}
export async function sharedFolders(homeId) {
  const j = await gjson(homeId, '/me/drive/sharedWithMe?$top=200');
  return (j.value || []).filter(it => it.remoteItem && it.remoteItem.folder)
    .map(it => ({ driveId: it.remoteItem.parentReference.driveId, itemId: it.remoteItem.id, name: it.remoteItem.name || it.name, shared: true }))
    .sort((a, b) => a.name.localeCompare(b.name, locale(), { numeric: true }));
}
export async function createFolder(homeId, driveId, parentId, name) {
  const j = await gjson(homeId, `/drives/${driveId}/items/${parentId}/children`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' })
  });
  return { driveId, itemId: j.id, name: j.name };
}

// Kennung: "od:<Konto>|<Laufwerk>|<Ordner-id>/<Anzeigepfad>"
export function makeDir(homeId, driveId, itemId, displayPath) { return `od:${homeId}|${driveId}|${itemId}/${displayPath}`; }
export function parseDir(dir) {
  const body = dir.slice(3); const slash = body.indexOf('/');
  const [homeId, driveId, itemId] = (slash < 0 ? body : body.slice(0, slash)).split('|');
  return { homeId, driveId, itemId, display: slash < 0 ? '' : body.slice(slash + 1) };
}

export async function openOneDrive(dir) {
  const p = parseDir(dir);
  await client();
  if (!(await findAccount(p.homeId))) throw new AuthNeeded(tr('errNoLogin'));
  const fs = new OneDriveFS(p);
  await fs.init();
  return fs;
}

const enc = (rel) => rel.split('/').filter(Boolean).map(encodeURIComponent).join('/');
const CHUNK = 320 * 1024 * 12; // 3,75 MB

class OneDriveFS {
  constructor({ homeId, driveId, itemId, display }) {
    this.homeId = homeId; this.base = `/drives/${driveId}/items/${itemId}`; this.kind = 'onedrive';
    this.name = (display || '').split('/').filter(Boolean).pop() || 'OneDrive';
    this.directContent = true; this.made = new Set();
    this.etags = new Map(); // rel -> eTag der Fassung, die Federlicht zuletzt kannte (für If-Match)
  }
  tagOf(rel) { return this.etags.get(rel); }
  setTag(rel, tag) { if (tag && /^"?\{/.test(tag)) this.etags.set(rel, tag); }
  async refreshTag(rel) {
    const r = await gfetch(this.homeId, this.at(rel) + '?$select=eTag');
    if (r.status === 404) { this.etags.delete(rel); return; }
    if (r.ok) { const j = await r.json(); if (j.eTag) this.etags.set(rel, j.eTag); }
  }
  async init() { const j = await gjson(this.homeId, this.base + '?$select=name,webUrl'); this.name = j.name; this.rootUrl = j.webUrl; }
  at(rel) { const e = enc(rel); return e ? `${this.base}:/${e}:` : this.base; }

  async readResponse(rel) {
    if (this.directContent) {
      try {
        const r = await gfetch(this.homeId, this.at(rel) + '/content');
        if (r.status === 404) return null;
        if (!r.ok) throw Object.assign(new Error('OneDrive ' + r.status), { status: r.status });
        return r;
      } catch (e) { if (e.status || e instanceof AuthNeeded) throw e; this.directContent = false; }
    }
    // Rückfall: vorab signierte Download-Adresse (falls die Weiterleitung blockiert wird)
    const m = await gfetch(this.homeId, this.at(rel) + '?$select=id,@microsoft.graph.downloadUrl');
    if (m.status === 404) return null;
    if (!m.ok) throw new Error('OneDrive ' + m.status);
    const url = (await m.json())['@microsoft.graph.downloadUrl'];
    return fetch(url, { cache: 'no-store' });
  }
  async readText(rel) { const r = await this.readResponse(rel); return r ? r.text() : null; }
  async readBytes(rel) { const r = await this.readResponse(rel); if (!r) throw new Error(tf('errNotFound', { f: rel })); return new Uint8Array(await r.arrayBuffer()); }

  // Fertige Vorschau vom OneDrive (Kantenlänge px); null, wenn es keine gibt
  async thumb(f, px) {
    if (!f.id) return null;
    const r = await gfetch(this.homeId, `${this.base.split('/items/')[0]}/items/${f.id}/thumbnails/0/c${px}x${px}/content`);
    if (!r.ok) return null;
    const b = await r.blob(); return b.size && !/json|html/.test(b.type) ? b : null;
  }
  async write(rel, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    if (blob.size <= CHUNK) {
      // If-Match: nur schreiben, wenn die Datei seit dem letzten Lesen/Schreiben nicht anderswo geändert wurde
      const known = this.etags.get(rel);
      const headers = known ? { 'Content-Type': type, 'If-Match': known } : { 'Content-Type': type };
      let r = await gfetch(this.homeId, this.at(rel) + '/content', { method: 'PUT', headers, body: blob });
      if (r.status === 412) throw Object.assign(new Error(tr('conflictWord') + ': ' + rel), { conflict: true });
      if (r.status === 404 || r.status === 409) { await this.mkdir(rel.split('/').slice(0, -1).join('/')); r = await gfetch(this.homeId, this.at(rel) + '/content', { method: 'PUT', headers: { 'Content-Type': type }, body: blob }); }
      if (!r.ok) throw new Error(`${tr('errSave')} (${r.status}): ${rel}`);
      try { const j = await r.json(); if (j && j.eTag) this.etags.set(rel, j.eTag); } catch { this.etags.delete(rel); }
      return;
    }
    this.etags.delete(rel);
    const s = await gjson(this.homeId, this.at(rel) + '/createUploadSession', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
    for (let off = 0; off < blob.size; off += CHUNK) {
      const end = Math.min(off + CHUNK, blob.size);
      const r = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${off}-${end - 1}/${blob.size}` }, body: blob.slice(off, end) });
      if (!r.ok) throw new Error(`${tr('errUpload')} (${r.status}): ${rel}`);
    }
  }
  writeText(rel, s) { return this.write(rel, s, rel.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8'); }
  writeBytes(rel, b) { return this.write(rel, b, 'application/octet-stream'); }
  async remove(rel) { this.etags.delete(rel); const r = await gfetch(this.homeId, this.at(rel), { method: 'DELETE' }); if (!r.ok && r.status !== 404) throw new Error(tr('errDelete') + ': ' + rel); }
  async mkdir(rel) {
    const ps = rel.split('/').filter(Boolean);
    for (let i = 0; i < ps.length; i++) {
      const parent = ps.slice(0, i).join('/'), here = ps.slice(0, i + 1).join('/');
      if (this.made.has(here)) continue;
      const r = await gfetch(this.homeId, this.at(parent) + '/children', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: ps[i], folder: {}, '@microsoft.graph.conflictBehavior': 'fail' })
      });
      if (!r.ok && r.status !== 409) throw new Error(tr('errMkdir') + ': ' + here);
      this.made.add(here);
    }
  }
  async list(rel) {
    let url = this.at(rel) + '/children?$select=id,name,size,lastModifiedDateTime,file,folder,eTag&$top=500';
    const out = [];
    while (url) {
      const r = await gfetch(this.homeId, url);
      if (r.status === 404) return [];
      if (!r.ok) throw new Error('OneDrive ' + r.status);
      const j = await r.json();
      for (const it of j.value) out.push({ id: it.id, name: it.name, isFile: !!it.file, size: it.size || 0, mtime: Date.parse(it.lastModifiedDateTime) || 0, tag: it.eTag || it.lastModifiedDateTime });
      url = j['@odata.nextLink'] || null;
    }
    return out;
  }
  async exists(rel) { const r = await gfetch(this.homeId, this.at(rel) + '?$select=id'); return r.ok; }
  async webUrl(rel = '') { if (!rel) return this.rootUrl; const r = await gfetch(this.homeId, this.at(rel) + '?$select=webUrl'); return r.ok ? (await r.json()).webUrl : null; }
  pollInterval() { return 15000; }
}
