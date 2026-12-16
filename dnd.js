// Dateien aus dem Explorer auf Elemente ziehen: Bilder -> Konzeptart, sonst -> Quellen; Umschalt = fragen
import { t } from './i18n.js';
import { emit, folderOf, noteEdit } from './store.js';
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
    if (target === 'auto') {
      n += (await copyTo(folder + '/Konzeptart', paths.filter(p => IMG.test(p)))).length;
      n += (await copyTo(folder, paths.filter(p => !IMG.test(p)))).length;
    } else n += (await copyTo(target === 'art' ? folder + '/Konzeptart' : folder, paths)).length;
    if (n) noteEdit('quellen');
    invalidateSources(); emit('sources');
    toast(`${n} ${t('filesAdded')} → ${name}`);
  };
  if (ask) showCtx(x, y, [{ header: name }, { label: t('asConceptArt'), run: () => go('art') }, { label: t('asSource'), run: () => go('src') }]);
  else await go('auto');
}
// Macht ein Element zum Ablageziel für Dateien. getObj liefert Kapitel oder Element.
export function fileDrop(el, getObj) {
  if (!el) return el;
  const hasFiles = (e) => [...(e.dataTransfer.types || [])].includes('Files');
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
