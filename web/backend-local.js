// Speicher-Backend: Ordner auf diesem Rechner (File System Access API, Edge/Chrome).
// Liegt der Ordner im synchronisierten OneDrive-Ordner, landet alles automatisch in der Cloud.
import { tf } from '../i18n.js';

const DB = 'federlicht-handles';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('h', mode); const st = tx.objectStore('h');
    const r = fn(st); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error);
  });
}
const putHandle = (id, h) => idbDo('readwrite', st => st.put(h, id));
const getHandle = (id) => idbDo('readonly', st => st.get(id));

export const localSupported = () => typeof window.showDirectoryPicker === 'function';

// Ordner wählen → Kennung "local:<id>/<Ordnername>"
export async function pickLocalFolder(mode) {
  const handle = await window.showDirectoryPicker({ id: 'federlicht', mode: 'readwrite', startIn: 'documents' });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await putHandle(id, handle);
  return `local:${id}/${handle.name}`;
}

export class NeedsPermission extends Error {}

export async function openLocal(dir, { interactive = false } = {}) {
  const id = dir.slice(6).split('/')[0];
  const root = await getHandle(id);
  if (!root) return null;
  let perm = await root.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted' && interactive) perm = await root.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') throw new NeedsPermission(root.name);
  return new LocalFS(root);
}

const parts = (rel) => rel.split('/').filter(Boolean);

class LocalFS {
  constructor(root) { this.root = root; this.name = root.name; this.kind = 'local'; }
  async dirHandle(rel, create = false) {
    let d = this.root;
    for (const p of parts(rel)) d = await d.getDirectoryHandle(p, { create });
    return d;
  }
  async fileHandle(rel, create = false) {
    const ps = parts(rel); const name = ps.pop();
    const d = await this.dirHandle(ps.join('/'), create);
    return d.getFileHandle(name, { create });
  }
  async readFile(rel) {
    // Nur „gibt es nicht“ zählt als fehlend. Andere Fehler (Berechtigung, Sperre) weiterreichen, sonst würde z. B. projekt.json neu angelegt.
    try { return await (await this.fileHandle(rel)).getFile(); }
    catch (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null; throw e; }
  }
  async readText(rel) { const f = await this.readFile(rel); return f ? f.text() : null; }
  async readBytes(rel) { const f = await this.readFile(rel); if (!f) throw new Error(tf('errNotFound', { f: rel })); return new Uint8Array(await f.arrayBuffer()); }
  async write(rel, content) {
    const fh = await this.fileHandle(rel, true);
    const w = await fh.createWritable(); await w.write(content); await w.close();
  }
  writeText(rel, s) { return this.write(rel, s); }
  writeBytes(rel, b) { return this.write(rel, b); }
  async remove(rel) {
    const ps = parts(rel); const name = ps.pop();
    try { const d = await this.dirHandle(ps.join('/')); await d.removeEntry(name); } catch {}
  }
  async mkdir(rel) { await this.dirHandle(rel, true); }
  async list(rel) {
    let d; try { d = await this.dirHandle(rel); } catch { return []; }
    const out = [];
    for await (const [name, h] of d.entries()) {
      if (h.kind === 'file') { const f = await h.getFile(); out.push({ name, isFile: true, size: f.size, mtime: f.lastModified, tag: f.lastModified + ':' + f.size }); }
      else out.push({ name, isFile: false, size: 0, mtime: 0, tag: '' });
    }
    return out;
  }
  async exists(rel) { try { return (await this.readFile(rel)) !== null; } catch { return false; } }
  async webUrl() { return null; }
  pollInterval() { return 3000; }
}
