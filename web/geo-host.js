// Kartenmodul (geokarte/) einbetten – im Konzeptionsbereich (host) oder als Vollbild; Daten in geokarten.json im Projekt
import { state } from '../store.js';
import { $, icon, toast } from '../ui.js';
import { t, getLang } from '../i18n.js';

const FILE = 'geokarten.json';
let frame = null, embedded = false, api = {};
export function setGeoApi(a) { api = a; }
export const geoOpen = () => !!frame && !embedded;

window.federlichtKarteBridge = {
  async load() {
    const txt = await window.api.readProjectText(FILE);
    if (!txt) return null;
    try { return JSON.parse(txt); } catch { toast(t('geoBroken')); return null; }
  },
  async save(obj) { await window.api.writeProjectText(FILE, JSON.stringify(obj, null, 2)); },
  async loadProject() { return state.project; },
  lang() { return getLang(); },
  theme() { return document.body.classList.contains('light') ? 'light' : 'dark'; },
  openEntity(id) { if (!embedded) closeGeo(); api.openEntity && api.openEntity(id); }
};

// host: Element, in das die Karte gesetzt wird (Konzeptionsbereich). Ohne host: eigenes Vollbild.
export function openGeo(host = null) {
  if (!state.project) return;
  if (frame) {
    // noch nicht gespeicherte Kartenänderungen übernehmen (der Aufruf legt sie sofort in die Warteschlange)
    try { if (frame.contentWindow && frame.contentWindow.flushKarte) frame.contentWindow.flushKarte(); } catch (e) { console.warn(e); }
    frame.remove(); frame = null;
  }
  embedded = !!host;
  frame = document.createElement('iframe');
  frame.src = 'geokarte/index.html';
  frame.title = t('geoTitle');
  if (host) { host.innerHTML = ''; host.append(frame); return; }
  const el = $('#geo');
  const body = el.querySelector('.geo-body'); body.innerHTML = '';
  body.append(frame);
  $('#geoClose').innerHTML = icon('close'); $('#geoClose').onclick = closeGeo;
  $('#geoInfo').textContent = state.project.title || '';
  el.classList.remove('hidden');
}
export async function closeGeo() {
  if (!frame) return;
  const f = frame; frame = null;
  try { if (f.contentWindow && f.contentWindow.flushKarte) await f.contentWindow.flushKarte(); } catch (e) { console.warn(e); }
  f.remove(); embedded = false;
  $('#geo').classList.add('hidden');
}
