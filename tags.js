// Tags / Kategorien für Figuren, Orte und Gegenstände: Eingabe, Filterleiste, Anzeige
import { t } from './i18n.js';
import { allTags, cleanTag, hasTag } from './store.js';
import { h } from './ui.js';

let dlCount = 0;
// Eingabe im Detailfenster: vorhandene Tags als Chips (× entfernt), Feld mit Vorschlägen aus dem Projekt
export function tagEditor(e, onChange) {
  const box = h('div', { class: 'tagedit' });
  const listId = 'tagdl-' + (++dlCount);
  const draw = () => {
    box.innerHTML = '';
    for (const tg of e.tags) box.append(h('span', { class: 'tagchip' }, '#' + tg,
      // mousedown statt click: sonst verliert das Eingabefeld zuerst den Fokus, baut die Chips neu und der Klick geht ins Leere
      h('span', { class: 'x', title: t('remove'), onmousedown: (ev) => {
        ev.preventDefault();
        const i = box.querySelector('input'); const pending = i ? i.value : ''; if (i) i.value = ''; // sonst übernimmt das Entfernen des Felds den Text als Tag
        e.tags = e.tags.filter(x => x !== tg); onChange(); draw();
        const j = box.querySelector('input'); if (j && pending) j.value = pending;
      } }, '×')));
    const add = (v) => {
      for (const part of v.split(',')) { const tg = cleanTag(part); if (tg && !hasTag(e, tg)) e.tags.push(tg); }
      onChange(); draw(); setTimeout(() => { const i = box.querySelector('input'); if (i) i.focus(); }, 0);
    };
    const inp = h('input', { list: listId, placeholder: e.tags.length ? t('tagAdd') : t('tagPh'),
      onkeydown: (ev) => { if ((ev.key === 'Enter' || ev.key === ',') && ev.target.value.trim()) { ev.preventDefault(); add(ev.target.value); } else if (ev.key === 'Backspace' && !ev.target.value && e.tags.length) { e.tags.pop(); onChange(); draw(); } },
      onchange: (ev) => { if (ev.target.value.trim()) add(ev.target.value); } });
    const dl = h('datalist', { id: listId }, ...allTags().filter(o => !hasTag(e, o.tag)).map(o => h('option', { value: o.tag })));
    box.append(inp, dl);
  };
  draw();
  return box;
}

// Filterleiste: ein Klick wählt einen Tag (mehrere = alle müssen passen), „alle“ hebt auf
export function tagFilterBar(type, selected, onChange) {
  const tags = allTags(type);
  if (!tags.length) return null;
  const bar = h('div', { class: 'tagbar' });
  bar.append(h('span', { class: 'tagchip' + (selected.size ? '' : ' on'), onclick: () => { selected.clear(); onChange(); } }, t('tagAll')));
  for (const o of tags) {
    const k = o.tag.toLowerCase();
    bar.append(h('span', { class: 'tagchip' + (selected.has(k) ? ' on' : ''), onclick: () => { selected.has(k) ? selected.delete(k) : selected.add(k); onChange(); } }, '#' + o.tag, h('span', { class: 'n' }, String(o.n))));
  }
  return bar;
}
export function passesTags(e, selected) { for (const k of selected) if (!hasTag(e, k)) return false; return true; }

// Kurzanzeige auf Karten und in Listen
export function tagLine(e, max = 4) {
  if (!e.tags || !e.tags.length) return null;
  const more = e.tags.length - max;
  return h('div', { class: 'taglist' }, ...e.tags.slice(0, max).map(tg => h('span', { class: 'tagchip sm' }, '#' + tg)), more > 0 ? h('span', { class: 'tagchip sm' }, '+' + more) : null);
}
