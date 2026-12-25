// Projektdateien lesen/anlegen – unabhängig davon, ob der Ordner lokal oder im OneDrive liegt

import { t, getLang } from '../i18n.js';
import CLAUDE_MD_EN from './claude-md-en.js';

export const CLAUDE_MD = `# Federlicht-Projekt – Hinweise für Claude

Dieses Projekt wird mit der Schreib-App „Federlicht“ bearbeitet. Die App überwacht den Ordner
und lädt Änderungen automatisch neu.

## Dateien
- \`projekt.json\` – Kapitel (Reihenfolge, Metadaten), Figuren, Orte, Gegenstände, Board.
  Jedes Element (Figur, Ort, Gegenstand) \`{id, type: character|location|item, name, aliases, tags, description, notes, color}\`; \`tags\` = freie Kategorien als Liste, z. B. \`["Ökosystem unter Tage", "Tier"]\`.
- \`kapitel/<id>.md\` – Text eines Kapitels/Abschnitts. Absätze durch Leerzeile getrennt.
  *kursiv*, **fett**, direkte Rede: \`<q data-s="FIGUR-ID">„…“</q>\` (data-s darf fehlen).
- \`kommentare.json\` – alle Kommentare (siehe unten).
- \`quellen.json\` – Verknüpfungen zwischen Skriptstellen und Quellendokumenten (siehe unten).
- \`karten.json\` – freie Karten (Mindmaps/Systemkarten): \`[{id, name, items, edges, view}]\`.
  Item: \`{id, type: note|text|frame|image|chapter|entity, x, y, w, h, text, color, ref, file, locked}\` (\`locked: true\` = gesperrt, bitte nicht verschieben), Kante: \`{id, from, to, label, arrow, dashed}\`.
  Notizen und Pfeile des Orte-Boards stehen in projekt.json unter \`storyBoard\`.
- Story Arc in projekt.json: je Kapitel optional \`tension\` (0–10), \`strands\` (Strang-ids), \`beat\` (Markierung wie „Wendepunkt“),
  \`planned\` (true = noch nicht geschrieben). Unter \`arc\`: \`strands\` \`[{id, name, color}]\`,
  \`threads\` (Fäden von der Vorbereitung zur Einlösung) \`[{id, title, kind: hint|prop|secret|promise, from: {chapterId, quote?}, to: {chapterId, quote?} | null, entityId, note}]\`
  (\`to: null\` = noch offen; \`quote\` = optionale wörtliche Textstelle), \`rules\` (Voraussetzungen)
  \`[{id, a, b, before, why}]\` = Figuren a und b müssen sich in einem Kapitel vor \`before\` begegnet sein.
- Figurenvorlage in projekt.json: je Figur optional \`profile\` \`{event, wantOpen, wantHidden, fear, blindSpot, voiceWords, voiceSentence: short|medium|long|mixed, voiceNotices, origin, era}\`
  (\`event\` = id eines Ereignisses = prägendes Ereignis, \`origin\` = Orts-id = Herkunft). Unter \`cast\`:
  \`events\` \`[{id, title, when, year, locationId, chapterId, people: [ids], note}]\` (Zeitachsen-Einträge, \`chapterId: null\` = Vorgeschichte vor Storybeginn),
  \`relations\` \`[{id, a, b, kind: family|love|friend|ally|conflict|uncanny|other, label, eventId, note, bend}]\` (Beziehung zweier Figuren mit Verweis auf ein gemeinsames Ereignis),
  \`eras\` \`[{id, name, color}]\` (Zeitebenen; je Figur \`profile.era\`), \`board\` \`{items, edges, view}\` (Board im Modus Figuren; Figurenkarte = Item \`{type: 'figure', ref: Figuren-id}\`).
  Je Kapitel optional \`pov\` (Figuren-id der Perspektivfigur) und \`goals\` \`[{entityId, which: open|hidden, effect: advance|betray|thwart, note}]\`
  (welches offene bzw. verdeckte Ziel die Szene vorantreibt, verrät oder durchkreuzt).
- \`geokarten.json\` – geografische Karten und Fantasy-Karten des Kartenmoduls: \`{version, settings, activeMap, maps:[{id, name, type: real|fantasy, base, center, zoom, image, scale, places, links, routes}]}\`.
  Kartenkatalog unter \`catalog\`: \`{bases:[ids], overlays:[ids], custom:[{id, kind: xyz|wms|image, name, url, layers, attr, opacity, image, bounds}]}\` – was im Kartenmenü erscheint.
  Ort: \`{id, ref, name, lat, lng, color, note}\` (\`ref\` = Orts-id aus projekt.json), Weg: \`{id, name, points:[[lat,lng]…], mode, terrain, color, note}\`.
- \`glossar.json\` – Glossar des Buchs (Fachbegriffe, Dialekt, Sondersprache): \`{version: 1, entries: [...]}\` (siehe unten).
- \`papierkorb.json\` – Papierkorb der App: gelöschte Kapitel (mit Text) und Elemente samt ihren Verknüpfungen. Bitte nur lesen, nicht verändern.
- \`sitzungen.json\` – Schreibsitzungen: Wörter, konzeptionelle Edits, Bewertung, **Bug-Meldungen (\`bugs\`) und Funktionswünsche (\`wishes\`)**,
  ggf. Diagnoseprotokoll (\`diag\`). Bitte nur lesen, nicht verändern.
- \`quellen/<Typ>/<Name>/\` – Quellendokumente je Element (Figuren, Orte, Gegenstände, Kapitel),
  darin \`Konzeptart/\` für Bilder. Der Ordnername steht im Feld \`folder\` des Elements in projekt.json.

## Kommentare einfügen
\`kommentare.json\` ist ein Array. Ein Kommentar:
\`\`\`json
{
  "id": "c-<eindeutig>",
  "chapterId": "<id aus projekt.json> oder null für eine freie Notiz",
  "quote": "exakter Textausschnitt aus dem Kapitel, an dem der Kommentar hängt",
  "text": "Kommentartext. #tags im Text werden als Tags erkannt.",
  "tags": ["analyse", "todo"],
  "entityIds": ["<ids von Figuren, Orten, Gegenständen aus projekt.json>"],
  "author": "claude",
  "done": false,
  "created": "2026-12-10T08:00:00Z"
}
\`\`\`
- \`quote\` muss wörtlich (ohne Markdown-Zeichen) im Kapiteltext vorkommen; der erste Treffer wird markiert.
  Leere \`quote\` = Kommentar zum ganzen Kapitel.
- \`done: true\` heißt abgehakt: die Notiz steht dann unter „Archiviert“ und wird nicht gelöscht.
- Bestehende Kommentare nicht löschen, außer der Autor bittet darum. Tag \`todo\` = Aufgabe.
- Kapiteltexte bitte nicht verändern, solange nicht ausdrücklich gewünscht.

## Quellen verknüpfen
\`quellen.json\` ist ein Array. Eine Verknüpfung:
\`\`\`json
{
  "id": "q-<eindeutig>",
  "chapterId": "<Kapitel-id>",
  "quote": "exakter Textausschnitt im Kapitel",
  "file": "quellen/Orte/Grube Göttelborn/Chronik.pdf",
  "page": 12,
  "sourceQuote": "Textstelle im Quelldokument (optional)",
  "rect": null,
  "kind": "beleg",
  "note": "Kurze Erläuterung bzw. Worterklärung",
  "author": "claude",
  "created": "2026-12-10T08:00:00Z"
}
\`\`\`
- \`kind\`: \`beleg\` (historischer Nachweis), \`wort\` (Worterklärung, z. B. Dialekt), \`notiz\`.
- \`file\` relativ zum Projektordner; \`page\` nur bei PDFs; \`rect\` ({x,y,w,h}, 0–1) nur bei Bildausschnitten.
- Worterklärungen ohne Quelldatei sind erlaubt (\`file\` leer lassen).

## Glossar
\`glossar.json\` ist ein Objekt \`{"version": 1, "entries": [...]}\`. Ein Eintrag:
\`\`\`json
{
  "id": "g-<eindeutig>",
  "term": "Steiger",
  "variants": ["Obersteiger", "Fahrsteiger"],
  "category": "Bergbau",
  "language": "Bergmannssprache",
  "period": "",
  "equivalent": "",
  "short": "Aufsichtsperson unter Tage",
  "definition": "Ausführlichere Erklärung …",
  "refs": ["<Orts-, Figuren- oder Gegenstands-id aus projekt.json>"],
  "sources": [{ "label": "Titel, Autor, Jahr", "url": "https://…", "file": "", "page": null }],
  "note": "",
  "author": "claude",
  "created": "2026-12-20T08:00:00Z"
}
\`\`\`
- \`term\` und \`variants\` werden im Text erkannt (Groß-/Kleinschreibung egal, übliche Endungen wie -s, -n, -en, -e, -er werden mitgenommen),
  im Editor markiert und beim Darüberfahren mit \`short\` (sonst dem Anfang von \`definition\`) erklärt. Vorkommen werden nicht gespeichert.
- \`category\` = Sachgebiet, \`language\` = Sprache/Herkunft (z. B. „Saarländische Bergmannssprache“, „Französisch“),
  \`period\` = Epoche (z. B. „Französische Zeit 1793–1815“), \`equivalent\` = Entsprechung in der anderen Sprache. Alle optional.
- \`sources\`: \`url\` (https) und/oder \`file\` (relativ zum Projektordner, z. B. in \`quellen/\`), \`page\` optional.
- Nur belegbare Erklärungen eintragen, keine längeren wörtlichen Zitate aus urheberrechtlich geschützten Büchern.
`;

const IMG = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];
export function kindOf(name) {
  const e = (name.split('.').pop() || '').toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (IMG.includes(e)) return 'image';
  if (e === 'docx') return 'docx';
  if (['txt', 'md', 'csv', 'json', 'html', 'htm'].includes(e)) return 'text';
  return 'other';
}
const parse = (s, fb) => { if (s == null) return fb; try { return JSON.parse(s); } catch { return fb; } };

// fs: Backend mit readText/writeText/list/mkdir/exists (siehe backend-*.js)
export async function ensureProject(fs, title) {
  let pj = await fs.readText('projekt.json');
  if (pj == null) {
    const id = 'k-' + Date.now().toString(36);
    const proj = {
      version: 1, title,
      chapters: [{ id, title: t('chapter') + ' 1', parent: null, summary: '', locationId: null, chrono: 1, chronoLabel: '', present: [], appearing: [], todos: [] }],
      entities: [], locationsOrder: [], markers: [], rejected: [], manualLinks: [], stats: {}
    };
    await fs.writeText('projekt.json', JSON.stringify(proj, null, 2));
    await fs.writeText('kapitel/' + id + '.md', '');
  }
  const root = await fs.list('');
  const has = (n) => root.some(e => e.name === n);
  if (!has('kommentare.json')) await fs.writeText('kommentare.json', '[]');
  if (!has('quellen.json')) await fs.writeText('quellen.json', '[]');
  if (!has('quellen')) await fs.mkdir('quellen');
  if (!has('kapitel')) await fs.mkdir('kapitel');
  const old = has('CLAUDE.md') ? await fs.readText('CLAUDE.md') : null;
  // Deutsch oder Englisch; eine aktuelle Fassung in der anderen Sprache bleibt stehen (Projekt mit mehreren Leuten)
  if (old === null || (/^# Federlicht[- ][Pp]roje[kc]t/.test(old) && old !== CLAUDE_MD && old !== CLAUDE_MD_EN)) await fs.writeText('CLAUDE.md', getLang() === 'de' ? CLAUDE_MD : CLAUDE_MD_EN);
}

export async function loadProject(fs, dir) {
  const rawFiles = {};
  const raw = async (f) => { const s = await fs.readText(f); if (s !== null) rawFiles[f] = s; return s; };
  const project = parse(await raw('projekt.json'), null);
  if (!project) throw new Error(t('errProject'));
  const [comments, links, maps, sessions] = await Promise.all(['kommentare.json', 'quellen.json', 'karten.json', 'sitzungen.json'].map(async f => parse(await raw(f), [])));
  const glossaryRaw = parse(await raw('glossar.json'), null);
  const trash = parse(await raw('papierkorb.json'), null);
  const texts = {};
  await Promise.all((project.chapters || []).map(async ch => { texts[ch.id] = (await fs.readText('kapitel/' + ch.id + '.md')) ?? ''; }));
  return { dir, project, comments, texts, links, maps, sessions, glossaryRaw, trash, rawFiles };
}
