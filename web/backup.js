// Sicherungen: beim Öffnen eines Projekts (= Beginn einer Sitzung) eine Datei Sicherungen/JJJJ-MM-TT_HHMM.json
// mit allen wichtigen Textdateien. Aufbewahrt wird alles aus den letzten 7 Tagen, mindestens aber die letzten 3.
import { t } from '../i18n.js';
export const BACKUP_DIR = 'Sicherungen';
const KEEP_DAYS = 7, KEEP_MIN = 3, MIN_GAP_MIN = 30;
const DATA_FILES = ['kommentare.json', 'quellen.json', 'karten.json', 'glossar.json', 'geokarten.json'];
const NAME = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(?:-([\w-]+))?\.json$/;

const important = (name) => /\.(json|md)$/i.test(name) && !name.startsWith('.') && !name.startsWith('~$');
const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; }
function timeOf(name) { const m = NAME.exec(name); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; }

export async function listBackups(fs) {
  const items = (await fs.list(BACKUP_DIR).catch(() => [])).filter(e => e.isFile && NAME.test(e.name));
  return items.map(e => ({ name: e.name, rel: BACKUP_DIR + '/' + e.name, size: e.size, time: timeOf(e.name) })).sort((a, b) => b.time - a.time);
}

async function collect(fs) {
  const files = {};
  const [root, kap] = await Promise.all([fs.list(''), fs.list('kapitel')]);
  const rels = [...root.filter(e => e.isFile && important(e.name)).map(e => e.name), ...kap.filter(e => e.isFile && /\.md$/i.test(e.name)).map(e => 'kapitel/' + e.name)];
  for (let i = 0; i < rels.length; i += 8) { // in kleinen Gruppen parallel lesen
    const part = rels.slice(i, i + 8);
    const texts = await Promise.all(part.map(r => fs.readText(r)));
    part.forEach((r, k) => { if (texts[k] !== null) files[r] = texts[k]; });
  }
  return files;
}

// Legt eine Sicherung an. force: auch wenn die letzte jünger als 30 Minuten ist. tag: Zusatz im Namen (z. B. "vor-wiederherstellen")
export async function makeBackup(fs, { force = false, tag = '' } = {}) {
  if (!fs || fs.kind === 'demo') return null;
  const list = await listBackups(fs);
  if (!force && list.length && Date.now() - list[0].time < MIN_GAP_MIN * 60000) return null;
  const files = await collect(fs);
  if (!Object.keys(files).length) return null;
  let name = stamp() + (tag ? '-' + tag : '') + '.json';
  if (list.some(b => b.name === name)) name = stamp() + '-' + Math.random().toString(36).slice(2, 6) + '.json';
  const payload = { format: 'federlicht-sicherung', version: 1, created: new Date().toISOString(), project: fs.name, files };
  await fs.mkdir(BACKUP_DIR);
  await fs.writeText(BACKUP_DIR + '/' + name, JSON.stringify(payload));
  await prune(fs);
  return name;
}

export async function prune(fs) {
  const list = await listBackups(fs);
  const limit = Date.now() - KEEP_DAYS * 86400000;
  for (const [i, b] of list.entries()) if (i >= KEEP_MIN && b.time < limit) await fs.remove(b.rel).catch(() => {});
}

export async function readBackup(fs, rel) {
  const txt = await fs.readText(rel); if (!txt) throw new Error(t('backupUnreadable'));
  const d = JSON.parse(txt); if (d.format !== 'federlicht-sicherung' || !d.files) throw new Error(t('backupForeign'));
  return d;
}

// Stellt alle Dateien der Sicherung wieder her (vorher wird der aktuelle Stand gesichert)
export async function restoreBackup(fs, rel) {
  const d = await readBackup(fs, rel);
  await makeBackup(fs, { force: true, tag: 'vor-wiederherstellen' });
  for (const [path, text] of Object.entries(d.files)) {
    if (path.includes('..') || path.startsWith('/') || path.startsWith(BACKUP_DIR + '/')) continue;
    if (path === 'papierkorb.json') continue; // der Papierkorb bleibt, wie er ist: sonst ginge seither Gelöschtes verloren
    await fs.writeText(path, text);
  }
  // Projektdaten, die es zum Zeitpunkt der Sicherung noch nicht gab, entfernen – sonst mischen sich alter und neuer Stand
  // (sie stecken in der eben angelegten Sicherung „vor-wiederherstellen“)
  const root = await fs.list('');
  for (const e of root) if (e.isFile && DATA_FILES.includes(e.name) && !(e.name in d.files)) await fs.remove(e.name);
  return Object.keys(d.files).length;
}
