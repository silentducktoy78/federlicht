// Sicherheitsnetz im Browser: Jeder Schreibauftrag liegt zuerst auf diesem Gerät (IndexedDB) und wird erst gelöscht,
// wenn er im OneDrive bzw. im Projektordner angekommen ist. Stirbt das Fenster vorher oder fehlt das Netz,
// trägt Federlicht die Texte beim nächsten Öffnen des Projekts nach.
// Entwurf: { dir, rel, content, known: [Fassungen, auf denen er aufbaut oder die schon unterwegs waren], time }
const DB = 'federlicht-entwuerfe';
let dbp = null;
function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('d', { keyPath: ['dir', 'rel'] });
      r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
      r.onerror = () => rej(r.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}
// Aufträge laufen in der Reihenfolge ihres Aufrufs: ein späteres Löschen überholt nie ein früheres Speichern
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction('d', mode, { durability: 'relaxed' }), r = fn(tx.objectStore('d'));
    tx.oncomplete = () => res(r && r.result); tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
const quiet = (p) => p.catch(e => { console.warn('Entwurf', e); return null; });
const ofDir = (dir) => IDBKeyRange.bound([dir], [dir, []]);

export const usesDrafts = (dir) => /^(od|local):/.test(dir || ''); // die Demo liegt ohnehin im Browser
export const putDraft = (d) => quiet(run('readwrite', st => st.put({ ...d, time: Date.now() })));
export const dropDraft = (dir, rel) => quiet(run('readwrite', st => st.delete([dir, rel])));
export const dropDrafts = (dir) => quiet(run('readwrite', st => st.delete(ofDir(dir))));
export const listDrafts = async (dir) => (await quiet(run('readonly', st => st.getAll(ofDir(dir))))) || [];
export const allDrafts = async () => (await quiet(run('readonly', st => st.getAll()))) || [];

// Nur ein Fenster trägt nach: Ist das Projekt schon in einem anderen offen, gehören die Entwürfe diesem
let release = null;
export async function claim(dir) {
  if (release) { release(); release = null; }
  if (!navigator.locks) return true;
  return new Promise(res => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 1500); // beim Neuladen gibt die alte Seite erst kurz danach frei
    navigator.locks.request('federlicht:' + dir, { signal: stop.signal }, () => {
      clearTimeout(timer); res(true);
      return new Promise(r => { release = r; });
    }).catch(() => res(false));
  });
}
