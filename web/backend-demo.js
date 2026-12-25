// Speicher-Backend für das Demo-Projekt: Die Dateien liegen fertig unter demo/<name>/ im Repository.
// Änderungen landen nur in diesem Browser (localStorage); „Demo zurücksetzen“ verwirft sie.
// Kennung: "demo:<name>", z. B. "demo:80-tage"
import { t as tr, tf } from '../i18n.js';

const PREFIX = 'federlicht-demo:';
const key = (name, rel) => `${PREFIX}${name}:${rel}`;

export const isDemo = (dir) => typeof dir === 'string' && dir.startsWith('demo:');
// Je Sprache ein eigener Ordner unter demo/
const DEMOS = { de: '80-tage', en: '80-days', es: '80-dias', it: '80-giorni', fr: '80-jours' };
export const demoDir = (lang) => 'demo:' + (DEMOS[lang] || DEMOS.en);
export const demoLang = (dir) => Object.keys(DEMOS).find(l => DEMOS[l] === demoName(dir)) || 'de';
export const demoName = (dir) => dir.slice(5).split('/')[0];

export async function openDemo(dir) {
  const name = demoName(dir);
  const base = new URL(`../demo/${name}/`, import.meta.url);
  const res = await fetch(new URL('manifest.json', base), { cache: 'no-cache' });
  if (!res.ok) throw new Error(tf('errNotFound', { f: name }));
  const manifest = await res.json();
  return new DemoFS(name, base, manifest);
}

// Mitgelieferter Stand der Demo: Wer sie in diesem Browser schon verändert hat, sieht sonst weiter die alten Dateien.
// true = es gibt lokale Änderungen, die zu einem älteren Stand gehören
export function demoOutdated(fs) {
  const k = `federlicht-demo-stand:${fs.id}`;
  try {
    if (localStorage.getItem(k) === fs.version) return false;
    const p = `${PREFIX}${fs.id}:`;
    if (Object.keys(localStorage).some(x => x.startsWith(p))) return true;
    localStorage.setItem(k, fs.version);
  } catch {}
  return false;
}
export function demoSeen(fs) { try { localStorage.setItem(`federlicht-demo-stand:${fs.id}`, fs.version); } catch {} }

// Alle Änderungen am Demo-Projekt in diesem Browser verwerfen
export function resetDemo(name) {
  const p = `${PREFIX}${name}:`;
  for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(p)) localStorage.removeItem(k); }
}

const parts = (rel) => rel.split('/').filter(Boolean);

class DemoFS {
  constructor(name, base, manifest) {
    this.id = name; this.base = base; this.kind = 'demo';
    this.name = manifest.name || name;
    this.version = manifest.version || '';
    this.shipped = new Set(manifest.files || []);
    // Bilder, die sich alle Sprachen teilen, liegen nur einmal da: Pfad im Projekt -> Pfad neben dem Demo-Ordner
    this.shared = manifest.shared || {}; for (const f of Object.keys(this.shared)) this.shipped.add(f);
    this.cache = new Map();   // rel -> Text der mitgelieferten Datei
    this.bytes = new Map();   // rel -> Uint8Array (eingefügte Bilder/Dokumente, nur für diese Sitzung)
    this.dirs = new Set();
  }
  local(rel) { try { return localStorage.getItem(key(this.id, rel)); } catch { return null; } }
  deleted(rel) { return this.local(rel) === '\u0000deleted'; }
  // Der Stand hängt an der Adresse, damit ausgetauschte Bilder nicht aus dem Browser-Cache kommen
  url(rel) { return new URL((this.shared[rel] ? '../' + this.shared[rel] : rel).split('/').map(encodeURIComponent).join('/') + '?v=' + encodeURIComponent(this.version), this.base); }
  async shippedText(rel) {
    if (!this.shipped.has(rel)) return null;
    if (this.cache.has(rel)) return this.cache.get(rel);
    const r = await fetch(this.url(rel), { cache: 'no-cache' });
    const t = r.ok ? await r.text() : null;
    this.cache.set(rel, t);
    return t;
  }
  async readText(rel) {
    if (this.bytes.has(rel)) return new TextDecoder().decode(this.bytes.get(rel));
    const l = this.local(rel);
    if (l === '\u0000deleted') return null;
    if (l !== null) return l;
    return this.shippedText(rel);
  }
  async readBytes(rel) {
    if (this.bytes.has(rel)) return this.bytes.get(rel);
    const l = this.local(rel);
    if (l !== null && l !== '\u0000deleted') return new TextEncoder().encode(l);
    if (l === null && this.shipped.has(rel)) { // Bilder nicht als Text lesen, das würde sie beschädigen
      const r = await fetch(this.url(rel));
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
    }
    throw new Error(tf('errNotFound', { f: rel }));
  }
  async writeText(rel, s) {
    try { localStorage.setItem(key(this.id, rel), s); }
    catch { this.bytes.set(rel, new TextEncoder().encode(s)); }
    this.dirs.add(parts(rel).slice(0, -1).join('/'));
  }
  async writeBytes(rel, b) {
    const data = b instanceof Uint8Array ? b : new Uint8Array(await b.arrayBuffer());
    this.bytes.set(rel, data);
    this.dirs.add(parts(rel).slice(0, -1).join('/'));
  }
  async remove(rel) {
    this.bytes.delete(rel);
    try { localStorage.setItem(key(this.id, rel), '\u0000deleted'); } catch {}
  }
  async mkdir(rel) { const ps = parts(rel); for (let i = 1; i <= ps.length; i++) this.dirs.add(ps.slice(0, i).join('/')); }
  allFiles() {
    const set = new Set();
    for (const f of this.shipped) if (f !== 'manifest.json') set.add(f);
    const p = `${PREFIX}${this.id}:`;
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(p)) set.add(k.slice(p.length)); }
    for (const f of this.bytes.keys()) set.add(f);
    return [...set].filter(f => !this.deleted(f) || this.bytes.has(f));
  }
  async list(rel) {
    const pre = parts(rel).join('/'); const depth = parts(rel).length;
    const out = new Map();
    for (const f of this.allFiles()) {
      const ps = parts(f);
      if (pre && ps.slice(0, depth).join('/') !== pre) continue;
      if (ps.length === depth + 1) {
        const loc = this.local(f); const size = this.bytes.has(f) ? this.bytes.get(f).length : (loc !== null ? loc.length : 1);
        out.set(ps[depth], { name: ps[depth], isFile: true, size, mtime: 0, tag: (loc !== null ? 'l' : 's') + ':' + size });
      } else if (ps.length > depth + 1) out.set(ps[depth], { name: ps[depth], isFile: false, size: 0, mtime: 0, tag: '' });
    }
    for (const d of this.dirs) {
      const ps = parts(d);
      if (ps.length === depth + 1 && (!pre || ps.slice(0, depth).join('/') === pre) && !out.has(ps[depth])) out.set(ps[depth], { name: ps[depth], isFile: false, size: 0, mtime: 0, tag: '' });
    }
    return [...out.values()];
  }
  async exists(rel) { return (await this.readText(rel)) !== null || this.bytes.has(rel); }
  async webUrl() { return null; }
  pollInterval() { return 60000; }
}
