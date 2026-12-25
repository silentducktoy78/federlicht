// Dateien aus dem Explorer auf Elemente ziehen: Bilder -> Konzeptart, sonst -> Quellen; Umschalt = fragen
import { t } from './i18n.js';
import { emit, folderOf, noteEdit, safeName } from './store.js';
import { showCtx, toast } from './ui.js';
import { invalidateSources } from './sources.js';

const IMG = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

async function copyTo(folder, paths) {
  if (!paths.length) return [];
  const n = await window.api.srcImportPaths(folder, paths);
  return n;
}
export async function routeFiles(obj, paths, { ask = false, x = 200, y = 200 } = {}) {
  if (!obj || !paths.length) return;
  const folder = folderOf(obj);
  const name = obj.name || obj.title || '';
  const go = async (target) => {
    let n = 0;
    try { n = await copy(target); } catch (e) { console.error(e); toast(t('filesFailed') + ' (' + (e.message || e) + ')', 8000); return; }
    if (n) noteEdit('quellen');
    invalidateSources(); emit('sources');
    toast(`${n} ${t('filesAdded')} → ${name}`);
  };
  const copy = async (target) => {
    let n = 0;
    if (target === 'auto') {
      n += (await copyTo(folder + '/Konzeptart', paths.filter(p => IMG.test(p)))).length;
      n += (await copyTo(folder, paths.filter(p => !IMG.test(p)))).length;
    } else n += (await copyTo(target === 'art' ? folder + '/Konzeptart' : folder, paths)).length;
    return n;
  };
  if (ask) showCtx(x, y, [{ header: name }, { label: t('asConceptArt'), run: () => go('art') }, { label: t('asSource'), run: () => go('src') }]);
  else await go('auto');
}
// Bilder (oder Dateien) aus der Zwischenablage: Strg+V in einem Feld des Elements. Text wird ganz normal eingefügt.
function pasteFiles(ev, getObj) {
  const cd = ev.clipboardData; const files = cd ? [...cd.files] : [];
  if (!files.length) return;
  const txt = cd.getData('text/plain').trim();
  if (txt && !files.some(f => f.name === txt)) return; // z. B. aus Word kopiert: der Text zählt, das mitgelieferte Bild nicht
  ev.preventDefault(); ev.stopPropagation();
  const obj = getObj(); if (!obj) { toast(t('pasteNoTarget')); return; }
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const named = files.map(f => {
    if (!/^image\.\w+$/i.test(f.name)) return f; // Browser nennen jedes kopierte Bild „image.png“
    return new File([f], `${safeName(obj.name || obj.title)} ${day}.${f.name.split('.').pop().toLowerCase()}`, { type: f.type });
  });
  toast(t('pasteSaving'), 20000);
  routeFiles(obj, named.map(f => window.api.pathForFile(f)));
}
// Macht ein Element zum Ablageziel für Dateien (Ziehen und Einfügen). getObj liefert Kapitel oder Element.
// Mehrfach aufrufbar: Es gilt immer das zuletzt gesetzte Ziel, die Ereignisse werden nur einmal angemeldet.
const targets = new WeakMap();
export function fileDrop(el, getObj) {
  if (!el) return el;
  const known = targets.has(el); targets.set(el, getObj); if (known) return el;
  getObj = () => { const f = targets.get(el); return f ? f() : null; };
  el.addEventListener('paste', (e) => { if (targets.get(el)) pasteFiles(e, getObj); });
  const hasFiles = (e) => targets.get(el) && [...(e.dataTransfer.types || [])].includes('Files');
  el.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop'); });
  el.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation(); el.classList.remove('drop');
    const paths = [...e.dataTransfer.files].map(f => window.api.pathForFile(f)).filter(Boolean);
    routeFiles(getObj(), paths, { ask: e.shiftKey, x: e.clientX, y: e.clientY });
  });
  return el;
}
export function noFileDrop(el) { if (targets.has(el)) targets.set(el, null); }
