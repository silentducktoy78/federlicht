// Vorschaubilder: Konzeptart liegt oft mit mehreren MB je Bild vor. Für Karten, Listen und den Hintergrund reicht eine
// verkleinerte Fassung. Sie kommt fertig vom OneDrive oder wird hier einmal verkleinert und bleibt im Browser gespeichert.
const DB = 'federlicht-vorschau', KEEP = 400, SMALL = 150 * 1024;
let dbp = null;
function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('t').createIndex('used', 'used');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => { const tx = db.transaction('t', mode), r = fn(tx.objectStore('t')); tx.oncomplete = () => res(r && r.result); tx.onerror = tx.onabort = () => rej(tx.error); });
}
async function prune() {
  const n = await run('readonly', st => st.count()); if (n <= KEEP) return;
  let left = n - KEEP + 40; // die am längsten nicht benutzten
  await run('readwrite', st => { st.index('used').openCursor().onsuccess = (e) => { const c = e.target.result; if (c && left-- > 0) { c.delete(); c.continue(); } }; });
}
export async function clearThumbs() { try { await run('readwrite', st => st.clear()); } catch (e) { console.warn('Vorschau', e); } }

async function shrink(bytes, px) {
  const bmp = await createImageBitmap(new Blob([bytes]));
  const k = Math.min(1, px / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Verkleinern nicht möglich')), 'image/webp', 0.85));
}

// Höchstens drei Bilder zugleich laden, damit Schreiben und Speichern Vorrang behalten
let busy = 0; const waiting = [];
async function slot(fn) {
  if (busy >= 3) await new Promise(r => waiting.push(r));
  busy++;
  try { return await fn(); } finally { busy--; const n = waiting.shift(); if (n) n(); }
}

// f: { rel, name, size, mtime, id }. Ergebnis: Blob oder null (dann das Original nehmen)
export async function thumbBlob(fs, dir, f, px) {
  if (!fs || fs.kind === 'demo' || /\.svg$/i.test(f.name) || (f.size && f.size < SMALL)) return null;
  const key = [dir, f.rel, f.mtime, f.size, px].join('|');
  try {
    const hit = await run('readonly', st => st.get(key));
    if (hit) { run('readwrite', st => st.put({ ...hit, used: Date.now() }, key)).catch(() => {}); return hit.blob; }
  } catch (e) { console.warn('Vorschau', e); }
  return slot(async () => {
    let blob = fs.thumb ? await fs.thumb(f, px).catch(() => null) : null;
    if (!blob) blob = await shrink(await fs.readBytes(f.rel), px);
    run('readwrite', st => st.put({ blob, used: Date.now() }, key)).then(prune).catch(e => console.warn('Vorschau', e));
    return blob;
  });
}
