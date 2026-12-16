// Kartenmodul (geokarte/) als Vollbild-Ansicht einbetten; Daten in geokarten.json im Projekt
import { state } from '../store.js';
import { $, icon, toast } from '../ui.js';

const FILE = 'geokarten.json';
let frame = null, api = {};
export function setGeoApi(a) { api = a; }
export const geoOpen = () => !!frame;

window.federlichtKarteBridge = {
  async load() {
    const txt = await window.api.readProjectText(FILE);
    if (!txt) return null;
    try { return JSON.parse(txt); } catch { toast('geokarten.json ist beschädigt – es wird mit einer leeren Karte begonnen.'); return null; }
  },
  async save(obj) { await window.api.writeProjectText(FILE, JSON.stringify(obj, null, 2)); },
  async loadProject() { return state.project; },
  openEntity(id) { closeGeo(); api.openEntity && api.openEntity(id); }
};

export function openGeo() {
  if (!state.project) return;
  const el = $('#geo');
  const body = el.querySelector('.geo-body'); body.innerHTML = '';
  frame = document.createElement('iframe');
  frame.src = 'geokarte/index.html';
  frame.title = 'Karten';
  body.append(frame);
  $('#geoClose').innerHTML = icon('close'); $('#geoClose').onclick = closeGeo;
  $('#geoInfo').textContent = state.project.title || '';
  el.classList.remove('hidden');
}
export async function closeGeo() {
  if (!frame) return;
  try { if (frame.contentWindow && frame.contentWindow.flushKarte) await frame.contentWindow.flushKarte(); } catch (e) { console.warn(e); }
  frame.remove(); frame = null;
  $('#geo').classList.add('hidden');
}
