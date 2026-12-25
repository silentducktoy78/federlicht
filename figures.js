// Figurenvorlage: Figurenkern (prägendes Ereignis, offener und verdeckter Wunsch, Angst, blinder Fleck),
// Stimmprofil, Herkunft, Ereignisse (auch vor Storybeginn), Beziehungen mit gemeinsamem Ereignis,
// Ziele je Szene und Perspektivfigur. Alles liegt in projekt.json (siehe CLAUDE.md im Projektordner).
import { t, quoted, locale } from './i18n.js';
import { state, emit, saveMeta, chapter, entity, entitiesOf, chapterNumber, chapterLabel, uid } from './store.js';
import { h, icon, openModal, closeModal, dialog, confirmBox, toast } from './ui.js';

export const GOAL_EFFECTS = ['advance', 'betray', 'thwart'];
export const SENTENCE = ['short', 'medium', 'long', 'mixed'];
const EFFECT_SIGN = { advance: '↑', betray: '◐', thwart: '✕' };
const POV_GAP = 3; // ab so vielen Szenen ohne eigene Perspektive gilt eine Stimme als zu lange stumm

// ---------- Daten ----------
export function castData() {
  const p = state.project;
  p.cast = p.cast || {};
  p.cast.events = p.cast.events || []; p.cast.relations = p.cast.relations || []; p.cast.layout = p.cast.layout || {};
  return p.cast;
}
export function profileOf(e) { e.profile = e.profile || {}; return e.profile; }
export const eventOf = (id) => id ? castData().events.find(x => x.id === id) : null;
export const relationsOf = (id) => castData().relations.filter(r => r.a === id || r.b === id);
const order = () => state.project.chapters;
const idxOf = (id) => order().findIndex(c => c.id === id);
const nameOf = (id) => (entity(id) || {}).name || '?';
const changed = (kind = 'bibel') => { saveMeta(null, kind); emit('meta'); };

export function eventsSorted() {
  return [...castData().events].sort((a, b) => {
    const ya = a.year ?? Infinity, yb = b.year ?? Infinity;
    if (ya !== yb) return ya - yb;
    const ca = a.chapterId ? idxOf(a.chapterId) : -1, cb = b.chapterId ? idxOf(b.chapterId) : -1;
    return ca - cb || (a.title || '').localeCompare(b.title || '', locale());
  });
}
export const yearLabel = (y) => y == null ? '' : y < 0 ? t('bce').replace('{n}', -y) : String(y);
export const whenOf = (ev) => ev.when || yearLabel(ev.year);
export function eventLabel(ev) { return ev ? [whenOf(ev), ev.title].filter(Boolean).join(' · ') : '—'; }
// Ziele, die in Szenen vorangetrieben, verraten oder durchkreuzt werden
export function goalsInScenes(entityId) {
  const out = [];
  for (const c of order()) for (const g of (c.goals || [])) if (g.entityId === entityId) out.push({ c, g });
  return out;
}
export function goalText(e, which) { const p = e && e.profile; return p ? (which === 'hidden' ? p.wantHidden : p.wantOpen) || '' : ''; }

// Perspektive: wie lange ist eine Stimme schon stumm?
export function povStats() {
  const ch = order(); const by = new Map();
  ch.forEach((c, i) => { if (!c.pov || !entity(c.pov)) return; const s = by.get(c.pov) || { id: c.pov, count: 0, last: -1, maxGap: 0, prev: -1 }; if (s.prev >= 0) s.maxGap = Math.max(s.maxGap, i - s.prev - 1); s.count++; s.last = i; s.prev = i; by.set(c.pov, s); });
  const n = ch.length;
  return [...by.values()].map(s => ({ ...s, since: n - 1 - s.last, warn: n - 1 - s.last >= POV_GAP || s.maxGap >= POV_GAP })).sort((a, b) => b.count - a.count);
}

// ---------- Kleine Bausteine ----------
const row = (label, ...kids) => h('label', { class: 'arc-dl' }, h('span', {}, label), ...kids);
const full = { width: '100%' };
function entSelect(type, value, emptyLabel = '—') {
  return h('select', { style: full }, h('option', { value: '' }, emptyLabel),
    entitiesOf(type).map(e => h('option', { value: e.id, selected: e.id === value ? true : null }, e.name)));
}
function chapterSelect(value, emptyLabel) {
  return h('select', { style: full }, h('option', { value: '' }, emptyLabel),
    order().map(c => h('option', { value: c.id, selected: c.id === value ? true : null }, (c.parent ? '   ' : '') + chapterLabel(c.id))));
}
function eventSelect(value) {
  return h('select', { style: full }, h('option', { value: '' }, '—'),
    eventsSorted().map(ev => h('option', { value: ev.id, selected: ev.id === value ? true : null }, eventLabel(ev))));
}
function peopleChecks(selected) {
  const set = new Set(selected || []);
  const box = h('div', { class: 'fg-checks' }, entitiesOf('character').map(e => h('label', { class: 'fg-check' },
    h('input', { type: 'checkbox', checked: set.has(e.id) ? true : null, onchange: (ev) => { ev.target.checked ? set.add(e.id) : set.delete(e.id); } }),
    h('span', { class: 'dot', style: { background: e.color } }), e.name)));
  box.value = () => [...set];
  return box;
}
const shortChapter = (id) => { const n = chapterNumber(id); if (n) return t('chapter') + ' ' + n; const tt = (chapter(id) || {}).title || '?'; return tt.length > 22 ? tt.slice(0, 21) + '…' : tt; };
const dot = (c) => h('span', { class: 'dot', style: { background: c } });

// ---------- Ereignis ----------
export function editEvent(ev, preset = {}, done = () => {}) {
  const cast = castData(); const isNew = !ev;
  const d = ev ? { ...ev } : { id: uid('ev'), title: '', when: '', year: null, locationId: null, chapterId: null, people: [], note: '', ...preset };
  const title = h('input', { value: d.title, placeholder: t('fgEventPh'), autofocus: true, style: full });
  const when = h('input', { value: d.when || '', placeholder: t('fgWhenPh'), style: full });
  const year = h('input', { type: 'number', value: d.year ?? '', placeholder: t('fgYearPh'), style: full });
  const loc = entSelect('location', d.locationId);
  const chap = chapterSelect(d.chapterId, '— ' + t('fgBackstory') + ' —');
  const people = peopleChecks(d.people);
  const note = h('textarea', { rows: 3 }, d.note || '');
  const save = () => {
    const y = parseInt(year.value, 10);
    Object.assign(d, { title: title.value.trim() || t('untitled'), when: when.value.trim(), year: Number.isFinite(y) ? y : null, locationId: loc.value || null, chapterId: chap.value || null, people: people.value(), note: note.value.trim() });
    if (isNew) cast.events.push(d); else Object.assign(ev, d);
    closeModal(); changed('konzept'); done(isNew ? d : ev);
  };
  const del = async () => {
    if (!await confirmBox(t('fgDelEventQ'), t('delete'))) return;
    cast.events = cast.events.filter(x => x !== ev);
    for (const r of cast.relations) if (r.eventId === ev.id) r.eventId = null;
    for (const e of state.project.entities) if (e.profile && e.profile.event === ev.id) e.profile.event = null;
    closeModal(); changed('konzept'); done(null);
  };
  openModal(dialog({ title: isNew ? t('fgNewEvent') : t('fgEvent'), cls: 'arc-dlg', body: [
    row(t('fgEventTitle'), title),
    h('div', { class: 'fg-two' }, row(t('fgWhen'), when), row(t('fgYear'), year)),
    row(t('location'), loc), row(t('fgInChapter'), chap), row(t('fgPeople'), people), row(t('notes'), note)],
  foot: [!isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: del }, t('delete')) : null,
    h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))] }));
}

// ---------- Beziehung ----------
export function deleteRelation(r) { const cast = castData(); cast.relations = cast.relations.filter(x => x !== r); changed('bibel'); }
export function editRelation(r, preset = {}, done = () => {}) {
  const cast = castData(); const isNew = !r;
  const d = r ? { ...r } : { id: uid('rel'), a: null, b: null, kind: 'other', label: '', eventId: null, note: '', ...preset };
  const a = entSelect('character', d.a), b = entSelect('character', d.b);
  const label = h('input', { value: d.label || '', placeholder: t('fgRelPh'), style: full, autofocus: true });
  const kind = h('select', { style: full }, REL_KINDS.map(k => h('option', { value: k.id, selected: k.id === (d.kind || 'other') ? true : null }, '● ' + t('fgKind_' + k.id))));
  const tint = () => { kind.style.color = relKind(kind.value).color; }; kind.onchange = tint; tint();
  const evSel = eventSelect(d.eventId);
  const newEv = h('button', { class: 'plain small', onclick: (e) => { e.preventDefault(); editEvent(null, { people: [a.value, b.value].filter(Boolean) }, (ev) => { if (ev) { evSel.append(h('option', { value: ev.id }, eventLabel(ev))); evSel.value = ev.id; } }); } }, '+ ' + t('fgNewEvent'));
  const note = h('textarea', { rows: 3, placeholder: t('fgRelNotePh') }, d.note || '');
  const save = () => {
    if (!a.value || !b.value || a.value === b.value) { toast(t('fgRelNeedTwo')); return; }
    Object.assign(d, { a: a.value, b: b.value, kind: kind.value, label: label.value.trim(), eventId: evSel.value || null, note: note.value.trim() });
    if (isNew) cast.relations.push(d); else Object.assign(r, d);
    closeModal(); changed('bibel'); done(isNew ? d : r);
  };
  openModal(dialog({ title: isNew ? t('fgNewRel') : t('fgRel'), cls: 'arc-dlg', body: [
    h('div', { class: 'fg-two' }, row(t('character') + ' A', a), row(t('character') + ' B', b)),
    h('div', { class: 'fg-two' }, row(t('fgKind'), kind), row(t('fgRelLabel'), label)), row(t('fgSharedEvent'), evSel, newEv), row(t('notes'), note)],
  foot: [!isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (!await confirmBox(t('fgRelDelQ').replace('{a}', nameOf(r.a)).replace('{b}', nameOf(r.b)), t('delete'))) return; closeModal(); deleteRelation(r); done(null); } }, t('delete')) : null,
    h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))] }));
}

// ---------- Ziel in einer Szene ----------
export function editGoal(c, g, done = () => {}) {
  const isNew = !g;
  const d = g ? { ...g } : { entityId: c.pov || c.present.find(id => (entity(id) || {}).type === 'character') || null, which: 'open', effect: 'advance', note: '' };
  const who = entSelect('character', d.entityId);
  const which = h('select', { style: full }, ['open', 'hidden'].map(w => h('option', { value: w, selected: w === d.which ? true : null }, t(w === 'open' ? 'fgWantOpen' : 'fgWantHidden'))));
  const preview = h('div', { class: 'fg-preview' });
  const drawPrev = () => { const txt = goalText(entity(who.value), which.value); preview.textContent = txt ? quoted(txt) : t('fgGoalEmpty'); preview.classList.toggle('muted', !txt); };
  who.onchange = drawPrev; which.onchange = drawPrev; drawPrev();
  const effect = h('select', { style: full }, GOAL_EFFECTS.map(x => h('option', { value: x, selected: x === d.effect ? true : null }, t('fgEffect_' + x))));
  const note = h('input', { value: d.note || '', placeholder: t('fgGoalNotePh'), style: full });
  const save = () => {
    if (!who.value) { toast(t('fgPickCharacter')); return; }
    Object.assign(d, { entityId: who.value, which: which.value, effect: effect.value, note: note.value.trim() });
    c.goals = c.goals || [];
    if (isNew) c.goals.push(d); else Object.assign(g, d);
    closeModal(); changed('board'); done();
  };
  openModal(dialog({ title: (isNew ? t('fgNewGoal') : t('fgGoal')) + ' · ' + (chapterNumber(c.id) || c.title), cls: 'arc-dlg', body: [
    row(t('character'), who), row(t('fgWhichGoal'), which, preview), row(t('fgEffect'), effect), row(t('notes'), note)],
  foot: [!isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (!await confirmBox(t('fgGoalDelQ'), t('delete'))) return; c.goals = c.goals.filter(x => x !== g); closeModal(); changed('board'); done(); } }, t('delete')) : null,
    h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))] }));
}
export function goalLine(c, g, onEdit) {
  const e = entity(g.entityId); if (!e) return null;
  const txt = goalText(e, g.which);
  return h('div', { class: 'fg-goal fx-' + g.effect, onclick: onEdit, title: txt || '' },
    h('span', { class: 'fg-sign' }, EFFECT_SIGN[g.effect] || '·'),
    h('span', {}, h('b', { style: { color: e.color } }, e.name), ' · ', t(g.which === 'hidden' ? 'fgWantHidden' : 'fgWantOpen'), ' ', t('fgEffectVerb_' + g.effect),
      g.note ? h('span', { class: 'muted small' }, ' – ' + g.note) : null));
}

// ---------- Figurenansicht: Abschnitte ----------
// Für Figuren: Kern, Stimmprofil, Herkunft, Beziehungen, Ziele in Szenen. ctx.openEntity(id) optional.
export function profileSection(e, ctx = {}) {
  if (e.type === 'location') return locationSection(e, ctx);
  if (e.type !== 'character') return [];
  const p = profileOf(e);
  const save = (key) => saveMeta(key + ':' + e.id, 'bibel');
  const area = (key, ph, rows = 2) => h('textarea', { rows, placeholder: ph, oninput: (ev) => { p[key] = ev.target.value; save(key); } }, p[key] || '');
  const evBox = h('div', { class: 'fg-event' });
  const drawEv = () => {
    const ev = eventOf(p.event);
    evBox.replaceChildren(
      ev ? h('span', { class: 'fg-evchip', onclick: () => editEvent(ev, {}, () => drawEv()) }, h('b', {}, whenOf(ev)), ' ', ev.title,
        ev.locationId ? h('span', { class: 'muted small' }, ' · ' + nameOf(ev.locationId)) : null) : h('span', { class: 'muted small' }, t('fgNoEvent')),
      h('select', { class: 'fg-mini', title: t('fgPickEvent'), onchange: (x) => { p.event = x.target.value || null; if (x.target.value === '__new') { p.event = null; editEvent(null, { people: [e.id] }, (nev) => { if (nev) p.event = nev.id; changed(); drawEv(); }); return; } changed(); drawEv(); } },
        h('option', { value: '' }, ev ? t('fgChange') : t('fgPick')), eventsSorted().map(x => h('option', { value: x.id }, eventLabel(x))), h('option', { value: '__new' }, '+ ' + t('fgNewEvent'))));
  };
  drawEv();
  const origin = entSelect('location', p.origin);
  origin.onchange = () => { p.origin = origin.value || null; changed(); };
  const era = h('select', { onchange: (ev) => { if (ev.target.value === '__new') { editEra(null, () => { const l = erasOf(); p.era = l.length ? l[l.length - 1].id : null; changed(); }); return; } p.era = ev.target.value || null; changed(); } },
    h('option', { value: '' }, '—'), erasOf().map(x => h('option', { value: x.id, selected: x.id === p.era ? true : null }, x.name)), h('option', { value: '__new' }, '+ ' + t('fgNewEra')));
  const sentence = h('select', { onchange: (ev) => { p.voiceSentence = ev.target.value; changed(); } }, h('option', { value: '' }, '—'),
    SENTENCE.map(s => h('option', { value: s, selected: p.voiceSentence === s ? true : null }, t('fgSent_' + s))));

  const relBox = h('div');
  const drawRel = () => {
    relBox.replaceChildren(...relationsOf(e.id).map(r => {
      const other = entity(r.a === e.id ? r.b : r.a); const ev = eventOf(r.eventId);
      return h('div', { class: 'fg-rel', onclick: () => editRelation(r, {}, drawRel) },
        h('span', { class: 'fg-kdot', style: { background: relKind(r.kind).color }, title: t('fgKind_' + relKind(r.kind).id) }), h('span', {}, h('b', {}, other ? other.name : '?'), r.label ? ' · ' + r.label : '',
          ev ? h('span', { class: 'muted small' }, ' · ' + t('fgVia') + ' ' + eventLabel(ev)) : null));
    }), h('button', { class: 'plain small', onclick: () => editRelation(null, { a: e.id }, drawRel) }, '+ ' + t('fgNewRel')));
  };
  drawRel();

  const goals = goalsInScenes(e.id);
  const povN = order().filter(c => c.pov === e.id).length;
  const goalBox = h('div', {}, goals.length ? goals.map(({ c, g }) => h('div', { class: 'fg-goal fx-' + g.effect, onclick: () => ctx.openChapter && ctx.openChapter(c.id) },
    h('span', { class: 'fg-sign' }, EFFECT_SIGN[g.effect]), h('span', {}, (chapterNumber(c.id) || '–') + ' · ' + (c.title || '') + ' – ' + t(g.which === 'hidden' ? 'fgWantHidden' : 'fgWantOpen') + ' ' + t('fgEffectVerb_' + g.effect))))
    : h('div', { class: 'muted small' }, t('fgNoGoals')),
  h('div', { class: 'muted small', style: { marginTop: '4px' } }, t('fgPovCount').replace('{n}', povN)));

  return [
    h('div', { class: 'lbl' }, t('fgCore')),
    h('div', { class: 'fg-f' }, h('span', { class: 'muted' }, t('fgEventShaping')), evBox),
    h('div', { class: 'fg-cols' },
      h('label', {}, h('span', { class: 'muted small' }, t('fgWantOpen')), area('wantOpen', t('fgWantOpenPh'), 3)),
      h('label', {}, h('span', { class: 'muted small' }, t('fgWantHidden')), area('wantHidden', t('fgWantHiddenPh'), 3))),
    h('div', { class: 'fg-cols' },
      h('label', {}, h('span', { class: 'muted small' }, t('fgFear')), area('fear', t('fgFearPh'))),
      h('label', {}, h('span', { class: 'muted small' }, t('fgBlind')), area('blindSpot', t('fgBlindPh')))),
    h('div', { class: 'lbl' }, t('fgVoice')),
    h('div', { class: 'opt' },
      h('span', { class: 'muted' }, t('fgWords')), h('input', { value: p.voiceWords || '', placeholder: t('fgWordsPh'), oninput: (ev) => { p.voiceWords = ev.target.value; save('voiceWords'); } }),
      h('span', { class: 'muted' }, t('fgSentence')), sentence,
      h('span', { class: 'muted' }, t('fgNotices')), area('voiceNotices', t('fgNoticesPh')),
      h('span', { class: 'muted' }, t('fgOrigin')), origin,
      h('span', { class: 'muted' }, t('fgEra')), era),
    h('div', { class: 'lbl' }, t('fgRelations')), relBox,
    h('div', { class: 'lbl' }, t('fgGoalsArc')), goalBox
  ];
}
// Orte: wer kommt von hier, was ist hier geschehen
function locationSection(e) {
  const from = entitiesOf('character').filter(c => c.profile && c.profile.origin === e.id);
  const evs = eventsSorted().filter(ev => ev.locationId === e.id);
  if (!from.length && !evs.length) return [];
  return [h('div', { class: 'lbl' }, t('fgLinkedHere')),
    from.length ? h('div', { class: 'fg-f' }, h('span', { class: 'muted' }, t('fgOriginOf')), h('span', {}, from.map(c => c.name).join(', '))) : null,
    ...evs.map(ev => h('div', { class: 'fg-rel', onclick: () => editEvent(ev) }, dot('var(--hl-comment-line)'), h('span', {}, eventLabel(ev), (ev.people || []).length ? h('span', { class: 'muted small' }, ' · ' + ev.people.map(nameOf).join(', ')) : null)))];
}

// ---------- Zeitleiste: Ereignisse und Vorgeschichte ----------
export function eventStrip(redraw) {
  const evs = eventsSorted();
  const cards = evs.map(ev => h('div', { class: 'fg-tlev' + (ev.chapterId ? '' : ' back'), onclick: () => editEvent(ev, {}, redraw), title: ev.note || '' },
    h('div', { class: 'w' }, whenOf(ev) || '—'),
    h('div', { class: 't' }, ev.title),
    h('div', { class: 's' }, [ev.locationId ? '⌖ ' + nameOf(ev.locationId) : '', ev.chapterId ? '→ ' + shortChapter(ev.chapterId) : t('fgBackstory')].filter(Boolean).join(' · ')),
    h('div', { class: 'p' }, (ev.people || []).map(id => { const p = entity(id); return p ? h('span', { class: 'fg-pdot', style: { background: p.color }, title: p.name }, p.name.split(/\s+/)[0]) : null; }))));
  return h('div', { class: 'fg-strip' },
    h('div', { class: 'fg-striph' }, h('b', {}, t('fgEvents')), h('span', { class: 'muted small' }, t('fgEventsHint')), h('span', { style: { flex: 1 } }),
      h('button', { class: 'plain', onclick: () => editEvent(null, {}, redraw) }, '+ ' + t('fgNewEvent'))),
    h('div', { class: 'fg-strip-row' }, cards.length ? cards : h('span', { class: 'muted small' }, t('fgNoEvents'))));
}

// ---------- Board, Modus „Figuren“ ----------
// Figuren liegen als Karten (type 'figure') auf einem freien Board (cast.board); Beziehungen werden als
// farbige Linien gezeichnet. Die Linien sind abgeleitet: Gespeichert bleibt jede Beziehung in cast.relations.
export const REL_KINDS = [
  { id: 'family', color: '#d9a35f' }, { id: 'love', color: '#e07a9a' }, { id: 'friend', color: '#6fbf8e' },
  { id: 'ally', color: '#6aa6e0' }, { id: 'conflict', color: '#e0685a' }, { id: 'uncanny', color: '#a98be0' }, { id: 'other', color: '#9a9a92' }
];
export const ERA_COLORS = ['#c9a46a', '#7fa7c9', '#7fc0a8', '#b79bdc', '#d98f7a', '#a6b86f'];
export const relKind = (id) => REL_KINDS.find(k => k.id === id) || REL_KINDS[REL_KINDS.length - 1];
export const erasOf = () => { const c = castData(); c.eras = c.eras || []; return c.eras; };
export const eraOf = (e) => { const id = e && e.profile && e.profile.era; return id ? erasOf().find(x => x.id === id) : null; };
const FIG_W = 172, FIG_H = 78;
const LEGEND_KEY = 'federlicht.legend';
let legendOpen = true; try { legendOpen = localStorage.getItem(LEGEND_KEY) !== 'zu'; } catch (_) {}
export const figFilter = { kinds: new Set(), eras: new Set(), legend: legendOpen }; // ausgeblendete Arten / Zeitebenen, Legende offen

export function castBoard() {
  const cast = castData();
  if (!cast.board) {
    // Übernahme aus der früheren Netzansicht: Positionen (0–1) auf eine Fläche von 1400 × 900 übertragen
    const linked = new Set(cast.relations.flatMap(r => [r.a, r.b]));
    const items = [];
    entitiesOf('character').forEach((e, i) => {
      const l = cast.layout[e.id];
      if (!l && !linked.has(e.id)) return;
      const ang = -Math.PI / 2 + i * 0.7;
      const x = l ? l.x * 1400 : 700 + 420 * Math.cos(ang), y = l ? l.y * 900 : 450 + 320 * Math.sin(ang);
      items.push({ id: uid('it'), type: 'figure', ref: e.id, x: Math.round(x - FIG_W / 2), y: Math.round(y - FIG_H / 2), w: FIG_W, h: FIG_H });
    });
    cast.board = { items, edges: [], view: null };
  }
  cast.board.items = cast.board.items || []; cast.board.edges = cast.board.edges || [];
  return cast.board;
}
export const figureItemOf = (entityId) => castBoard().items.find(i => i.type === 'figure' && i.ref === entityId);
export const isRelEdge = (id) => typeof id === 'string' && id.startsWith('rel:');
export const relOfEdge = (id) => isRelEdge(id) ? castData().relations.find(r => r.id === id.slice(4)) : null;

// Linien neu aus den Beziehungen bauen (in das gemeinsame Array der Zeichenfläche)
export function syncRelEdges(arr) {
  const cast = castData(); const board = castBoard();
  const item = (eid) => board.items.find(i => i.type === 'figure' && i.ref === eid);
  const out = [];
  for (const r of cast.relations) {
    const A = item(r.a), B = item(r.b); if (!A || !B) continue;
    const k = relKind(r.kind), ev = eventOf(r.eventId);
    const hidden = figFilter.kinds.has(k.id) || figFilter.eras.has((eraOf(entity(r.a)) || {}).id) || figFilter.eras.has((eraOf(entity(r.b)) || {}).id);
    const lb = r.label || ''; out.push({ id: 'rel:' + r.id, from: A.id, to: B.id, label: lb.length > 30 ? lb.slice(0, 29) + '…' : lb, sub: ev ? '◆ ' + whenOf(ev) : '', arrow: false, dashed: !r.eventId, color: k.color,
      cls: 'rel' + (hidden ? ' dim' : ''), bend: r.bend, title: [nameOf(r.a) + ' – ' + nameOf(r.b), t('fgKind_' + k.id), r.label, ev ? t('fgSharedEvent') + ': ' + eventLabel(ev) : t('fgNoSharedEvent'), r.note].filter(Boolean).join('\n') });
  }
  arr.splice(0, arr.length, ...out);
  arr.synced = new Set(out.map(e => e.id)); // was zuletzt gezeichnet wurde
  return arr;
}
// Nach einer Änderung auf der Zeichenfläche: Biegung übernehmen, gelöschte Linien = gelöschte Beziehungen
export function applyRelEdges(arr) {
  const cast = castData(); const board = castBoard(); const ids = new Set(board.items.map(i => i.id));
  const byId = new Map(arr.map(e => [e.id, e]));
  const removed = [];
  for (const r of cast.relations) {
    const A = figureItemOf(r.a), B = figureItemOf(r.b);
    if (!A || !B) continue; // eine Figur liegt nicht auf dem Board: Beziehung bleibt
    const e = byId.get('rel:' + r.id);
    if (!e) { if (ids.has(A.id) && ids.has(B.id) && arr.synced && arr.synced.has('rel:' + r.id)) removed.push(r); continue; }
    if (e.bend == null) delete r.bend; else r.bend = e.bend;
  }
  if (removed.length) cast.relations = cast.relations.filter(r => !removed.includes(r));
  return removed.length;
}
export function renderFigure(it, el, { highlight = null } = {}) {
  const e = entity(it.ref);
  if (!e) { el.append(h('div', { class: 'muted small' }, '?')); return; }
  const era = eraOf(e), p = e.profile || {};
  el.style.setProperty('--c', e.color); el.style.setProperty('--era', era ? era.color : 'transparent');
  if (figFilter.eras.size && figFilter.eras.has(era ? era.id : '__none')) el.classList.add('dim');
  if (highlight === e.id) el.classList.add('flash');
  const n = relationsOf(e.id).length;
  el.title = [e.name, p.wantOpen ? t('fgWantOpen') + ': ' + p.wantOpen : '', p.wantHidden ? t('fgWantHidden') + ': ' + p.wantHidden : '', p.fear ? t('fgFear') + ': ' + p.fear : ''].filter(Boolean).join('\n');
  el.append(h('div', { class: 'fg-av', style: { borderColor: e.color, color: e.color } }, e.name.split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()),
    h('div', { class: 'fg-body' }, h('div', { class: 'fg-nm' }, e.name),
      h('div', { class: 'fg-meta' }, era ? h('span', { class: 'fg-era', style: { background: era.color } }, era.name) : null, n ? h('span', { class: 'muted' }, '⟷ ' + n) : null,
        p.event ? h('span', { class: 'fg-evmk', title: t('fgEventShaping') + ': ' + eventLabel(eventOf(p.event)) }, '◆') : null)));
}
// Legende und Filter (unten links auf dem Board)
export function figureLegend(redraw) {
  const used = new Set(castData().relations.map(r => relKind(r.kind).id));
  const kinds = REL_KINDS.filter(k => used.has(k.id) || k.id !== 'other');
  const chip = (on, color, label, toggle, ctx) => h('button', { class: 'fg-lchip' + (on ? '' : ' off'), onclick: toggle, oncontextmenu: ctx }, h('span', { class: 'sw', style: { background: color } }), label);
  const eras = erasOf();
  const toggle = h('button', { class: 'plain fg-ltoggle', title: t('fgLegend'), onclick: () => { figFilter.legend = !figFilter.legend; try { localStorage.setItem(LEGEND_KEY, figFilter.legend ? 'auf' : 'zu'); } catch (_) {} redraw(); } }, figFilter.legend ? '▾ ' + t('fgLegend') : '▸ ' + t('fgLegend'));
  if (!figFilter.legend) return h('div', { class: 'fg-legend closed' }, toggle, (figFilter.kinds.size || figFilter.eras.size) ? h('span', { class: 'small', style: { color: 'var(--hl-comment-line)' } }, t('fgFiltered')) : null);
  return h('div', { class: 'fg-legend' }, toggle,
    h('div', { class: 'fg-lrow' }, h('span', { class: 'fg-lt' }, t('fgRelKinds')),
      kinds.map(k => chip(!figFilter.kinds.has(k.id), k.color, t('fgKind_' + k.id), () => { figFilter.kinds.has(k.id) ? figFilter.kinds.delete(k.id) : figFilter.kinds.add(k.id); redraw(); }))),
    h('div', { class: 'fg-lrow' }, h('span', { class: 'fg-lt' }, t('fgEras')),
      eras.map(er => chip(!figFilter.eras.has(er.id), er.color, er.name, () => { figFilter.eras.has(er.id) ? figFilter.eras.delete(er.id) : figFilter.eras.add(er.id); redraw(); }, (ev) => { ev.preventDefault(); editEra(er, redraw); })),
      h('button', { class: 'fg-lchip add', onclick: () => editEra(null, redraw) }, '+ ' + t('fgEra'))),
    h('div', { class: 'fg-lhint' }, t('fgBoardHint')));
}
export function editEra(er, done = () => {}) {
  const eras = erasOf(); const isNew = !er;
  const d = er ? { ...er } : { id: uid('era'), name: '', color: ERA_COLORS[eras.length % ERA_COLORS.length] };
  const name = h('input', { value: d.name, placeholder: t('fgEraPh'), autofocus: true, style: full });
  let color = d.color;
  const sw = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } });
  const drawSw = () => sw.replaceChildren(...ERA_COLORS.map(c => h('span', { style: { width: '22px', height: '22px', borderRadius: '50%', background: c, cursor: 'pointer', outline: c === color ? '2px solid var(--strong)' : 'none', outlineOffset: '2px' }, onclick: () => { color = c; drawSw(); } })));
  drawSw();
  const save = () => { const n = name.value.trim(); if (!n) return; Object.assign(d, { name: n, color }); if (isNew) eras.push(d); else Object.assign(er, d); closeModal(); changed('bibel'); done(); };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  openModal(dialog({ title: isNew ? t('fgNewEra') : t('fgEra'), cls: 'small', body: [row(t('fgEraName'), name), row(t('color'), sw)],
    foot: [!isNew ? h('button', { class: 'danger', style: { marginRight: 'auto' }, onclick: async () => { if (!await confirmBox(t('fgEraDelQ').replace('{n}', er.name), t('delete'))) return; castData().eras = eras.filter(x => x !== er); for (const e of state.project.entities) if (e.profile && e.profile.era === er.id) e.profile.era = null; closeModal(); changed('bibel'); done(); } }, t('delete')) : null,
      h('button', { onclick: closeModal }, t('cancel')), h('button', { onclick: save }, t('ok'))] }));
}
// Detailbereich für eine Beziehung
export function relationDetail(r, { onEdit, onOpenEntity }) {
  const ev = eventOf(r.eventId), k = relKind(r.kind);
  const who = (id) => { const e = entity(id); return e ? h('span', { class: 'fg-who', onclick: () => onOpenEntity(id) }, dot(e.color), e.name) : '?'; };
  return {
    title: h('div', { class: 'row', style: { flex: 1, gap: '8px' } }, h('span', { class: 'sw', style: { width: '12px', height: '12px', borderRadius: '3px', background: k.color, flex: 'none' } }), h('b', {}, t('fgRel'))),
    body: [h('div', { class: 'fg-relhead' }, who(r.a), h('span', { class: 'muted' }, '⟷'), who(r.b)),
      h('div', { class: 'fg-f' }, h('span', { class: 'muted' }, t('fgKind')), h('span', {}, t('fgKind_' + k.id))),
      h('div', { class: 'fg-f' }, h('span', { class: 'muted' }, t('fgRelLabel')), h('span', {}, r.label || '—')),
      h('div', { class: 'fg-f' }, h('span', { class: 'muted' }, t('fgSharedEvent')), ev ? h('span', { class: 'arc-edit', onclick: () => editEvent(ev, {}, onEdit) }, eventLabel(ev)) : h('span', { class: 'muted' }, t('fgNoSharedEvent'))),
      r.note ? h('p', { style: { lineHeight: 1.5 } }, r.note) : null],
    foot: [h('button', { onclick: () => editRelation(r, {}, onEdit) }, t('fgEdit'))]
  };
}

// ---------- Story Arc: Felder der Szene ----------
export function sceneFields(c, redraw, field) {
  const pov = h('select', { style: { width: '100%' }, onchange: (e) => { c.pov = e.target.value || null; if (!c.pov) delete c.pov; changed('board'); redraw(); } },
    h('option', { value: '' }, '—'), entitiesOf('character').map(e => h('option', { value: e.id, selected: e.id === c.pov ? true : null }, e.name)));
  const goals = (c.goals || []).map(g => goalLine(c, g, () => editGoal(c, g, redraw)));
  return [field(t('fgPov'), pov),
    h('div', { class: 'arc-fl' }, t('fgSceneGoals')), ...goals,
    h('button', { class: 'plain small', style: { alignSelf: 'flex-start' }, onclick: () => editGoal(c, null, redraw) }, '+ ' + t('fgNewGoal'))];
}
// Übersicht: Stimmen (Perspektiven) und Lücken
export function voicesCard() {
  const st = povStats(); const n = order().length; const without = order().filter(c => !c.pov).length;
  return h('section', { class: 'arc-card' },
    h('h3', { class: 'arc-title plain' }, t('fgVoices')),
    st.length ? st.map(v => h('div', { class: 'arc-link' + (v.warn ? ' bad' : '') },
      h('span', { class: 'dot', style: { background: (entity(v.id) || {}).color } }),
      h('span', {}, h('b', {}, nameOf(v.id)), ' · ' + t('fgPovScenes').replace('{n}', v.count) + (v.since > 0 ? ' · ' + t('fgPovSince').replace('{n}', v.since) : '') + (v.maxGap >= POV_GAP ? ' · ' + t('fgPovGap').replace('{n}', v.maxGap) : ''))))
      : h('p', { class: 'muted small' }, t('fgNoPov')),
    without && st.length ? h('p', { class: 'muted small' }, t('fgPovMissing').replace('{n}', without).replace('{m}', n)) : null);
}
