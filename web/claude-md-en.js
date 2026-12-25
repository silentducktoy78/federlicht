// Englische Fassung der CLAUDE.md, die Federlicht in Projektordner legt (Deutsch: project-io.js).
// Für alle Sprachen außer Deutsch. Bei Änderungen am Projektformat beide Fassungen pflegen.
export default `# Federlicht project – notes for Claude

This project is edited with the writing app “Federlicht”. The app watches the folder
and reloads changes automatically. Write comments and notes in the language of the manuscript.

## Files
Folder and file names are fixed and partly German. Please do not rename them.
- \`projekt.json\` – chapters (order, metadata), characters, locations, items, board.
  Each element (character, location, item): \`{id, type: character|location|item, name, aliases, tags, description, notes, color}\`; \`tags\` = free categories as a list, e.g. \`["Underground ecosystem", "Animal"]\`.
- \`kapitel/<id>.md\` – text of a chapter/section. Paragraphs are separated by a blank line.
  *italic*, **bold**, direct speech: \`<q data-s="CHARACTER-ID">“…”</q>\` (data-s may be missing).
- \`kommentare.json\` – all comments (see below).
- \`quellen.json\` – links between passages of the manuscript and source documents (see below).
- \`karten.json\` – free boards (mind maps/system maps): \`[{id, name, items, edges, view}]\`.
  Item: \`{id, type: note|text|frame|image|chapter|entity, x, y, w, h, text, color, ref, file, locked}\` (\`locked: true\` = locked, please do not move), edge: \`{id, from, to, label, arrow, dashed}\`.
  Notes and arrows of the location board are in projekt.json under \`storyBoard\`.
- Story arc in projekt.json: per chapter optional \`tension\` (0–10), \`strands\` (strand ids), \`beat\` (a marker such as “Turning point”),
  \`planned\` (true = not written yet). Under \`arc\`: \`strands\` \`[{id, name, color}]\`,
  \`threads\` (from setup to payoff) \`[{id, title, kind: hint|prop|secret|promise, from: {chapterId, quote?}, to: {chapterId, quote?} | null, entityId, note}]\`
  (\`to: null\` = still open; \`quote\` = optional verbatim passage), \`rules\` (preconditions)
  \`[{id, a, b, before, why}]\` = characters a and b must have met in a chapter before \`before\`.
- Character template in projekt.json: per character optional \`profile\` \`{event, wantOpen, wantHidden, fear, blindSpot, voiceWords, voiceSentence: short|medium|long|mixed, voiceNotices, origin, era}\`
  (\`event\` = id of an event = formative event, \`origin\` = location id = where the character comes from). Under \`cast\`:
  \`events\` \`[{id, title, when, year, locationId, chapterId, people: [ids], note}]\` (timeline entries, \`chapterId: null\` = backstory before the novel begins),
  \`relations\` \`[{id, a, b, kind: family|love|friend|ally|conflict|uncanny|other, label, eventId, note, bend}]\` (relation between two characters, pointing to a shared event),
  \`eras\` \`[{id, name, color}]\` (time levels; per character \`profile.era\`), \`board\` \`{items, edges, view}\` (board in character mode; character card = item \`{type: 'figure', ref: character id}\`).
  Per chapter optional \`pov\` (character id of the point-of-view character) and \`goals\` \`[{entityId, which: open|hidden, effect: advance|betray|thwart, note}]\`
  (which open or hidden goal the scene advances, betrays or thwarts).
- \`geokarten.json\` – geographic and fantasy maps of the map module: \`{version, settings, activeMap, maps:[{id, name, type: real|fantasy, base, center, zoom, image, scale, places, links, routes}]}\`.
  Map catalogue under \`catalog\`: \`{bases:[ids], overlays:[ids], custom:[{id, kind: xyz|wms|image, name, url, layers, attr, opacity, image, bounds}]}\` – what appears in the map menu.
  Place: \`{id, ref, name, lat, lng, color, note}\` (\`ref\` = location id from projekt.json), route: \`{id, name, points:[[lat,lng]…], mode, terrain, color, note}\`.
- \`glossar.json\` – glossary of the book (technical terms, dialect, jargon): \`{version: 1, entries: [...]}\` (see below).
- \`papierkorb.json\` – trash of the app: deleted chapters (with text) and elements including their links. Read only, please do not change.
- \`sitzungen.json\` – writing sessions: words, conceptual edits, rating, **bug reports (\`bugs\`) and feature wishes (\`wishes\`)**,
  possibly a diagnostic log (\`diag\`). Read only, please do not change.
- \`quellen/<type>/<name>/\` – source documents per element (\`Figuren\` = characters, \`Orte\` = locations, \`Gegenstände\` = items, \`Kapitel\` = chapters),
  with \`Konzeptart/\` inside for images. The folder name is in the \`folder\` field of the element in projekt.json.

## Adding comments
\`kommentare.json\` is an array. A comment:
\`\`\`json
{
  "id": "c-<unique>",
  "chapterId": "<id from projekt.json> or null for a free note",
  "quote": "exact excerpt from the chapter that the comment is attached to",
  "text": "Comment text. #tags in the text are recognised as tags.",
  "tags": ["analysis", "todo"],
  "entityIds": ["<ids of characters, locations, items from projekt.json>"],
  "author": "claude",
  "done": false,
  "created": "2026-12-10T08:00:00Z"
}
\`\`\`
- \`quote\` must occur verbatim (without Markdown characters) in the chapter text; the first match is highlighted.
  An empty \`quote\` = comment on the whole chapter.
- \`done: true\` means ticked off: the note then appears under “Archived” and is not deleted.
- Do not delete existing comments unless the author asks for it. Tag \`todo\` = task.
- Please do not change chapter texts unless explicitly asked to.

## Linking sources
\`quellen.json\` is an array. A link:
\`\`\`json
{
  "id": "q-<unique>",
  "chapterId": "<chapter id>",
  "quote": "exact excerpt from the chapter",
  "file": "quellen/Orte/Old Mine/Chronicle.pdf",
  "page": 12,
  "sourceQuote": "passage in the source document (optional)",
  "rect": null,
  "kind": "beleg",
  "note": "Short explanation or definition of a word",
  "author": "claude",
  "created": "2026-12-10T08:00:00Z"
}
\`\`\`
- \`kind\`: \`beleg\` (historical evidence), \`wort\` (explanation of a word, e.g. dialect), \`notiz\` (note).
- \`file\` is relative to the project folder; \`page\` only for PDFs; \`rect\` ({x,y,w,h}, 0–1) only for parts of an image.
- Word explanations without a source file are allowed (leave \`file\` empty).

## Glossary
\`glossar.json\` is an object \`{"version": 1, "entries": [...]}\`. An entry:
\`\`\`json
{
  "id": "g-<unique>",
  "term": "overman",
  "variants": ["deputy overman"],
  "category": "Mining",
  "language": "Miners' jargon",
  "period": "",
  "equivalent": "",
  "short": "Supervisor underground",
  "definition": "Longer explanation …",
  "refs": ["<location, character or item id from projekt.json>"],
  "sources": [{ "label": "Title, author, year", "url": "https://…", "file": "", "page": null }],
  "note": "",
  "author": "claude",
  "created": "2026-12-20T08:00:00Z"
}
\`\`\`
- \`term\` and \`variants\` are recognised in the text (ignoring case; common endings such as -s, -n, -en, -e, -er are included),
  highlighted in the editor and explained on hover with \`short\` (otherwise the beginning of \`definition\`). Occurrences are not stored.
- \`category\` = subject area, \`language\` = language/origin, \`period\` = historical period, \`equivalent\` = the matching term in the other language. All optional.
- \`sources\`: \`url\` (https) and/or \`file\` (relative to the project folder, e.g. in \`quellen/\`), \`page\` optional.
- Only enter explanations that can be backed up, and no longer verbatim quotations from copyrighted books.
`;
