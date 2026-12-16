"use strict";
/* ==========================================================================
   Federlicht – Kartenmodul
   Daten: karte.json im Projektordner (Format siehe defaultData()).
   Einbindung in Federlicht: window.federlichtKarte = { load(): Promise<obj|null>,
     save(obj): Promise, loadProject(): Promise<projekt.json-Objekt> } bereitstellen.
   Ohne diese Brücke speichert das Modul im Browser (localStorage) und bietet
   Export/Import als JSON an.
   ========================================================================== */

/* ---------- Reiseschätzung: Kategorien ---------- */
const MODES = [
  // id, Name, km/h auf gutem Weg, Typ (foot | animal | wheel | water | rail)
  {id:"fuss",      name:"Zu Fuß",                     kmh:4.5, kind:"foot"},
  {id:"fusslast",  name:"Zu Fuß mit Last / Gruppe",   kmh:3.5, kind:"foot"},
  {id:"eilbote",   name:"Eilbote / Laufschritt",      kmh:8,   kind:"foot"},
  {id:"pferdschritt", name:"Pferd im Schritt",        kmh:6,   kind:"animal"},
  {id:"reiter",    name:"Reiter, Reisetempo",         kmh:10,  kind:"animal"},
  {id:"kutsche",   name:"Kutsche",                    kmh:7,   kind:"wheel"},
  {id:"fuhrwerk",  name:"Fuhrwerk / Ochsenkarren",    kmh:3,   kind:"wheel"},
  {id:"fahrrad",   name:"Fahrrad",                    kmh:15,  kind:"wheel"},
  {id:"auto",      name:"Auto (Landstraße)",          kmh:60,  kind:"motor"},
  {id:"zug",       name:"Zug (Regionalbahn)",         kmh:50,  kind:"rail"},
  {id:"kahn",      name:"Ruderboot / Kahn",           kmh:4,   kind:"water"},
  {id:"segel",     name:"Segelschiff",                kmh:9,   kind:"water"},
  {id:"dampfer",   name:"Dampfschiff (19. Jh.)",      kmh:20,  kind:"water"},
  {id:"dampfzug",  name:"Dampfeisenbahn (19. Jh.)",   kmh:35,  kind:"rail"},
  {id:"elefant",   name:"Elefant",                    kmh:5,   kind:"animal"},
  {id:"schlitten", name:"Segelschlitten auf Schnee",  kmh:25,  kind:"wheel"},
];
const TERRAIN = [
  // id, Name, Faktor auf die Geschwindigkeit, Zugänglichkeit
  {id:"strasse",  name:"Befestigte Straße",          f:1.00},
  {id:"feldweg",  name:"Feld- oder Waldweg",         f:0.85},
  {id:"pfad",     name:"Schmaler Pfad",              f:0.70},
  {id:"huegel",   name:"Hügelig, steil",             f:0.60},
  {id:"quer",     name:"Querfeldein, Unterholz",     f:0.50},
  {id:"gebirge",  name:"Gebirge, Geröll",            f:0.35},
  {id:"sumpf",    name:"Sumpf, Morast",              f:0.30},
  {id:"stollen",  name:"Unter Tage, Stollen",        f:0.35},
  {id:"wasser",   name:"Wasserweg",                  f:1.00},
  {id:"schiene",  name:"Schienenstrecke",            f:1.00},
];
/* Was mit welchem Gelände (nicht) zusammenpasst */
function compat(mode, terr){
  const k = mode.kind, t = terr.id;
  if (k==="water") return t==="wasser" ? {f:1} : {f:0, warn:"Boote brauchen einen Wasserweg."};
  if (k==="rail")  return t==="schiene" ? {f:1} : {f:0, warn:"Der Zug fährt nur auf einer Schienenstrecke."};
  if (t==="wasser") return {f:0, warn:"Über Wasser braucht es ein Boot."};
  if (t==="schiene") return k==="foot" ? {f:0.8} : {f:0, warn:"Neben den Gleisen geht es nur zu Fuß."};
  if (k==="motor"){
    if (t==="strasse") return {f:1};
    if (t==="feldweg") return {f:0.5};
    return {f:0, warn:"Hier kommt kein Auto durch."};
  }
  if (k==="wheel"){
    if (["strasse","feldweg"].includes(t)) return {f:terr.f};
    if (t==="pfad"||t==="huegel") return {f:terr.f*0.6, warn:"Mit Rädern nur mühsam befahrbar."};
    return {f:0, warn:"Mit Rädern hier kaum passierbar."};
  }
  if (k==="animal"){
    if (t==="stollen") return {f:0, warn:"Unter Tage kein Reittier."};
    if (t==="gebirge"||t==="sumpf") return {f:terr.f*0.8, warn:"Für Tiere gefährlich, oft muss geführt werden."};
    return {f:terr.f};
  }
  return {f:terr.f}; // zu Fuß
}
function estimate(km, modeId, terrId){
  const mode = MODES.find(m=>m.id===modeId)||MODES[0];
  const terr = TERRAIN.find(t=>t.id===terrId)||TERRAIN[0];
  const c = compat(mode, terr);
  if (!c.f) return {hours:null, warn:c.warn, mode, terr};
  const v = mode.kmh * c.f;
  return {hours: km / v, kmh:v, warn:c.warn, mode, terr};
}
function fmtHours(h){
  if (h==null) return "nicht möglich";
  if (h < 1/60) return "unter 1 Min.";
  const tot = Math.round(h*60);
  const H = Math.floor(tot/60), M = tot%60;
  let s = H ? `${H} Std.${M?` ${M} Min.`:""}` : `${M} Min.`;
  const hpd = data.settings.hoursPerDay || 8;
  if (h > hpd) {
    const d = h / hpd;
    s += ` · ≈ ${d<10 ? d.toFixed(1).replace(".",",") : Math.round(d)} Reisetage`;
  }
  return s;
}
function fmtKm(km){
  if (km==null || isNaN(km)) return "–";
  if (km < 1) return `${Math.round(km*1000)} m`;
  return `${km < 10 ? km.toFixed(2).replace(".",",") : km.toFixed(1).replace(".",",")} km`;
}

/* ---------- Daten ---------- */
const STORE_KEY = "federlicht-karte-v1";
const uid = p => p + "-" + Math.random().toString(36).slice(2,9);
const COLORS = ["#111111","#8a3b00","#2f5d50","#5a4a8a","#8a2b2b","#6b6b6b","#1f4e79","#7a6a1f"];

function defaultData(){
  return {
    version: 1,
    settings: {hoursPerDay: 8, gray: true},
    activeMap: "m-start",
    maps: [{ id: "m-start", name: "Karte", type: "real", base: "osm", center: [50.5, 9.5], zoom: 6, places: [], links: [], routes: [] }]
  };
}

let data = null;
let projectLocations = []; // aus projekt.json
const bridge = window.federlichtKarte || null;

async function loadData(){
  if (bridge && bridge.load){ try{ const d = await bridge.load(); if (d) return normalize(d);}catch(e){console.warn(e)} }
  try{ const s = localStorage.getItem(STORE_KEY); if (s) return normalize(JSON.parse(s)); }catch(e){}
  return defaultData();
}
function normalize(d){
  d.settings = Object.assign({hoursPerDay:8, gray:true}, d.settings||{});
  d.maps = (d.maps||[]).map(m=>Object.assign({places:[],links:[],routes:[]}, m));
  if (!d.maps.length) d.maps = defaultData().maps;
  if (!d.maps.find(m=>m.id===d.activeMap)) d.activeMap = d.maps[0].id;
  return d;
}
let saveTimer = null;
function save(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async ()=>{
    saveTimer = null;
    const json = JSON.parse(JSON.stringify(data));
    if (bridge && bridge.save){
      try{ await bridge.save(json); setSaveHint("Gespeichert in geokarten.json im Projektordner"); return; }catch(e){ console.warn(e); }
    }
    try{ localStorage.setItem(STORE_KEY, JSON.stringify(json)); setSaveHint("Im Browser gespeichert · für die Ablage: Export"); }
    catch(e){ setSaveHint("Speichern im Browser nicht möglich (Kartenbild zu groß?) – bitte Export nutzen."); }
  }, 600);
}
window.flushKarte = async function(){
  if (!saveTimer) return;
  clearTimeout(saveTimer); saveTimer = null;
  if (bridge && bridge.save) await bridge.save(JSON.parse(JSON.stringify(data)));
};
function setSaveHint(t){ document.getElementById("saveHint").textContent = t; }
const curMap = () => data.maps.find(m=>m.id===data.activeMap);

/* ---------- Karte ---------- */
let map, baseLayer, imageLayer;
const layers = {places:null, links:null, routes:null, draft:null};
let tool = "select";
let selected = null; // {type:'place'|'route'|'link', id}
let draft = null;    // {kind:'route'|'measure'|'scale'|'link', points:[], from}
let pendingRef = null; // Projekt-Ort, der beim nächsten Klick gesetzt wird

const BASES = {
  osm:  {name:"OpenStreetMap", url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende', max:19},
  topo: {name:"OpenTopoMap (Gelände)", url:"https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attr:'Kartendaten &copy; OpenStreetMap-Mitwirkende, SRTM · Darstellung &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)', max:17},
};

/* Zuschaltbare Fachebenen über echten Karten (WMS) */
const BERGBAU_WMS = "https://geoportal.saarland.de/arcgis/services/Internet/Bergbau_Internet/MapServer/WMSServer";
const HIST_WMS = "https://geoportal.saarland.de/owsproxy/00000000000000000000000000000000/ab93f249fdcf35edf2b1d581f136b9d2";
const HIST_ATTR = 'Historische Karten: &copy; GeoBasis DE/LVGL-SL (<a href="https://www.govdata.de/dl-de/by-2-0">dl-de/by-2-0</a>)';
const OVERLAYS = {
  // Historische Karten (Landesamt für Vermessung, Saarland). Der Dienst kennt kein EPSG:3857,
  // deshalb werden die Kacheln in Längen/Breiten (EPSG:4326) abgerufen.
  hist_tranchot: {
    name: "Tranchot-Karte (1803–1820)", group: "Historische Karten",
    note: "Kartenaufnahme der Rheinlande durch Tranchot und v. Müffling, fast das ganze Saarland.",
    url: HIST_WMS, layers: "0", version: "1.1.1", crs: "EPSG4326", transparent: true,
    attr: HIST_ATTR, opacity: 1, z: 240,
  },
  hist_generalstab: {
    name: "Preußische Generalstabskarte (1816–1847)", group: "Historische Karten",
    note: "Maßstab 1:86.400 – Überblick, wenig Details.",
    url: HIST_WMS, layers: "2", version: "1.1.1", crs: "EPSG4326", transparent: true,
    attr: HIST_ATTR, opacity: 1, z: 241,
  },
  hist_urmtb: {
    name: "Ur-Messtischblätter (Mitte 19. Jh.)", group: "Historische Karten",
    note: "1:25.000 – Dörfer, Wälder, Wege sehr detailliert.",
    url: HIST_WMS, layers: "3", version: "1.1.1", crs: "EPSG4326", transparent: true,
    attr: HIST_ATTR, opacity: 1, z: 242,
  },
  bergbau_sl: {
    name: "Bergbau Saarland", group: "Fachkarten",
    note: "Oberbergamt. Einzelne Stollen sind nicht öffentlich. Ab Zoom 14 nur vergrößert.",
    url: BERGBAU_WMS, version: "1.3.0", transparent: true,
    attr: 'Bergbau: &copy; <a href="https://geoportal.saarland.de/">GDI-SL</a>, Oberbergamt des Saarlandes (CC BY 4.0)',
    // Der Dienst zeichnet nur bis etwa 1:47.000 – darüber hinaus werden die Bilder von Zoom 13 vergrößert.
    maxNativeZoom: 13, opacity: 0.75, z: 250,
    legend: [
      ["Bergwerkseigentum_Steinkohle_alles", "Grubenfeld (Bergwerkseigentum Steinkohle)"],
      ["Grenzen_bergbaulicher_Einwirkungen", "Grenze bergbaulicher Einwirkungen"],
      ["Abbauflaechen", "Abbaufläche (tiefer Abbau)"],
      ["Abbaurichtung", "Abbaurichtung"],
      ["Bergaufsicht_Saar", "Betriebsfläche unter Bergaufsicht"],
      ["Bergaufsicht_Saar_weitere_Betriebsflaechen", "Weitere Betriebsfläche"],
      ["Bergaufsicht_Saar_Berghalden", "Bergehalde"],
      ["Bergaufsicht_Saar_Absinkweiher", "Absinkweiher"],
      ["Bergaufsicht_Saar_Wasserhaltung", "Wasserhaltung"],
      ["Steinkohle", "Standort Steinkohle (Schacht/Anlage)"],
      ["Besucherbergwerke", "Besucherbergwerk"],
    ],
  },
};
for (const o of Object.values(OVERLAYS)) if (!o.layers && o.legend) o.layers = o.legend.map(l=>l[0]).join(",");
const legendUrl = (o, layer) => `${o.url}?request=GetLegendGraphic&version=1.3.0&format=image/png&layer=${encodeURIComponent(layer)}`;

let overlayLayers = {};
let legendCtl = null;
function ovlOpacity(m, id){ const v = m.overlayOpacity && m.overlayOpacity[id]; return v!=null ? v : OVERLAYS[id].opacity; }
function applyOverlays(){
  const m = curMap();
  for (const l of Object.values(overlayLayers)) map.removeLayer(l);
  overlayLayers = {};
  if (m.type === "real"){
    for (const [id, o] of Object.entries(OVERLAYS)){
      if (!(m.overlays && m.overlays[id])) continue;
      const pane = "ovl-" + o.z;
      if (!map.getPane(pane)){ map.createPane(pane); map.getPane(pane).style.zIndex = o.z; } // über der Grundkarte, nicht ausgegraut
      const opts = {
        layers: o.layers, format: "image/png", transparent: o.transparent, version: o.version,
        attribution: o.attr, opacity: ovlOpacity(m, id), maxZoom: (BASES[m.base]||BASES.osm).max, pane,
      };
      if (o.maxNativeZoom) opts.maxNativeZoom = o.maxNativeZoom;
      if (o.crs) opts.crs = L.CRS[o.crs];
      overlayLayers[id] = L.tileLayer.wms(o.url, opts).addTo(map);
    }
  }
  renderLegend();
}

/* Legende unten rechts – nur für aktive Ebenen, die eine brauchen; ein- und ausklappbar */
function renderLegend(){
  if (!map) return;
  const m = curMap();
  const active = m.type==="real" ? Object.entries(OVERLAYS).filter(([id,o])=>o.legend && m.overlays && m.overlays[id]) : [];
  if (!legendCtl){
    legendCtl = L.control({position:"bottomright"});
    legendCtl.onAdd = ()=>{ const d = L.DomUtil.create("div", "legend"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
  }
  if (!active.length){ legendCtl.remove(); return; }
  if (!legendCtl._map) legendCtl.addTo(map);
  const box = legendCtl.getContainer();
  const open = data.settings.legend !== false;
  box.classList.toggle("open", open);
  box.innerHTML = open
    ? `<div class="lg-head"><b>Legende</b><button class="lg-x" title="Legende ausblenden">✕</button></div>` +
      active.map(([id,o])=>`<div class="lg-grp">${esc(o.name)}</div>` +
        o.legend.map(([layer,label])=>`<div class="lg-row"><img src="${legendUrl(o,layer)}" alt="" loading="lazy">${esc(label)}</div>`).join("")).join("")
    : `<button class="lg-open" title="Legende einblenden">Legende</button>`;
  box.querySelector("button").onclick = ()=>{ data.settings.legend = !open; save(); renderLegend(); renderLists(); };
}

function buildMap(){
  if (map){ map.remove(); map = null; legendCtl = null; }
  const m = curMap();
  const opts = {zoomControl:true, doubleClickZoom:false, attributionControl:true};
  if (m.type === "fantasy"){
    opts.crs = L.CRS.Simple; opts.minZoom = -5; opts.maxZoom = 4; opts.zoomSnap = 0.25;
  }
  map = L.map("map", opts);
  document.getElementById("mapwrap").classList.toggle("gray", !!data.settings.gray && m.type==="real");

  if (m.type === "real"){
    const b = BASES[m.base] || BASES.osm;
    baseLayer = L.tileLayer(b.url, {attribution:b.attr, maxZoom:b.max}).addTo(map);
    map.setView(m.center || [49.3,7.0], m.zoom || 10);
    L.control.scale({imperial:false}).addTo(map);
    applyOverlays();
  } else {
    if (m.image && m.image.src){
      const bounds = [[0,0],[m.image.h, m.image.w]];
      imageLayer = L.imageOverlay(m.image.src, bounds).addTo(map);
      if (m.center) map.setView(m.center, m.zoom ?? 0); else map.fitBounds(bounds);
    } else {
      map.setView([0,0], 0);
      status("Diese Fantasy-Karte hat noch kein Bild – „Bild laden“ in der Seitenleiste.", 5000);
    }
  }
  layers.links = L.layerGroup().addTo(map);
  layers.routes = L.layerGroup().addTo(map);
  layers.places = L.layerGroup().addTo(map);
  layers.draft = L.layerGroup().addTo(map);

  map.on("moveend", ()=>{ const c = map.getCenter(); m.center=[c.lat,c.lng]; m.zoom=map.getZoom(); save(); });
  map.on("click", onMapClick);
  map.on("dblclick", e=>{ if (draft && (draft.kind==="route")) finishRoute(); });
  map.on("mousemove", onMouseMove);
  renderAll();
  updateFantasyScale();
}

/* Entfernung in km zwischen zwei LatLng auf der aktuellen Karte */
function distKm(a, b){
  const m = curMap();
  if (m.type === "real") return L.latLng(a).distanceTo(L.latLng(b)) / 1000;
  const dx = b[1]-a[1], dy = b[0]-a[0];
  const units = Math.sqrt(dx*dx + dy*dy);
  return m.scale && m.scale.kmPerUnit ? units * m.scale.kmPerUnit : null;
}
function pathKm(points){
  let s = 0;
  for (let i=1;i<points.length;i++){ const d = distKm(points[i-1], points[i]); if (d==null) return null; s += d; }
  return s;
}

/* ---------- Darstellung ---------- */
function pinIcon(p, sel){
  return L.divIcon({className:"pin"+(sel?" sel":""), html:`<div class="p" style="background:${p.color||"#111"}"></div>`, iconSize:[22,22], iconAnchor:[6,20]});
}
function renderAll(){ renderLayers(); renderLists(); renderDetail(); }
function renderLayers(){
  const m = curMap();
  layers.places.clearLayers(); layers.links.clearLayers(); layers.routes.clearLayers();
  for (const l of m.links){
    const a = m.places.find(p=>p.id===l.from), b = m.places.find(p=>p.id===l.to);
    if (!a||!b) continue;
    const isSel = selected && selected.type==="link" && selected.id===l.id;
    const line = L.polyline([[a.lat,a.lng],[b.lat,b.lng]], {color:"#111", weight:isSel?4:2, dashArray:"6 6", opacity:.8}).addTo(layers.links);
    if (l.label) line.bindTooltip(l.label, {permanent:true, direction:"center", className:"lbl"});
    line.on("click", e=>{ L.DomEvent.stop(e); if (tool==="select") select("link", l.id); });
  }
  for (const r of m.routes){
    const isSel = selected && selected.type==="route" && selected.id===r.id;
    const line = L.polyline(r.points, {color:r.color||"#8a3b00", weight:isSel?6:4, opacity:.9}).addTo(layers.routes);
    const km = pathKm(r.points);
    line.bindTooltip(`${r.name} · ${fmtKm(km)}`, {sticky:true, className:"lbl"});
    line.on("click", e=>{ L.DomEvent.stop(e); if (tool==="select") select("route", r.id); });
    if (isSel){
      r.points.forEach((pt, i)=>{
        const v = L.marker(pt, {draggable:true, icon:L.divIcon({className:"", html:'<div class="vtx"></div>', iconSize:[13,13], iconAnchor:[6.5,6.5]})}).addTo(layers.routes);
        v.on("drag", ev=>{ const ll = ev.target.getLatLng(); r.points[i]=[ll.lat,ll.lng]; line.setLatLngs(r.points); });
        v.on("dragend", ()=>{ save(); renderAll(); });
        v.on("contextmenu", ev=>{ L.DomEvent.stop(ev); if (r.points.length>2){ r.points.splice(i,1); save(); renderAll(); } });
      });
    }
  }
  for (const p of m.places){
    const isSel = selected && selected.type==="place" && selected.id===p.id;
    const mk = L.marker([p.lat,p.lng], {icon:pinIcon(p,isSel), draggable: tool==="select" || tool==="place", keyboard:false, riseOnHover:true}).addTo(layers.places);
    mk.bindTooltip(p.name, {permanent:true, direction:"right", offset:[8,-10], className:"lbl"});
    mk.on("click", e=>{ L.DomEvent.stop(e); onPlaceClick(p); });
    mk.on("dragend", e=>{ const ll = e.target.getLatLng(); p.lat=ll.lat; p.lng=ll.lng; save(); renderAll(); });
  }
}
function esc(s){ return String(s??"").replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }

function renderLists(){
  const m = curMap();
  const pl = document.getElementById("placeList");
  pl.innerHTML = m.places.length ? "" : '<li class="empty">Noch keine Orte – Werkzeug „Ort setzen“.</li>';
  for (const p of m.places){
    const li = document.createElement("li");
    if (selected && selected.type==="place" && selected.id===p.id) li.className="sel";
    li.innerHTML = `<span class="dot" style="background:${p.color}"></span>${esc(p.name)}`;
    li.onclick = ()=>{ select("place", p.id); map.panTo([p.lat,p.lng]); };
    pl.appendChild(li);
  }
  const rl = document.getElementById("routeList");
  rl.innerHTML = m.routes.length ? "" : '<li class="empty">Noch keine Wege – Werkzeug „Weg zeichnen“.</li>';
  for (const r of m.routes){
    const li = document.createElement("li");
    if (selected && selected.type==="route" && selected.id===r.id) li.className="sel";
    const est = estimate(pathKm(r.points) ?? 0, r.mode, r.terrain);
    li.innerHTML = `<span class="dot" style="background:${r.color}"></span>${esc(r.name)}<span class="meta">${fmtKm(pathKm(r.points))}</span>`;
    li.title = fmtHours(est.hours);
    li.onclick = ()=>{ select("route", r.id); map.fitBounds(L.latLngBounds(r.points), {padding:[60,60], maxZoom: map.getZoom()}); };
    rl.appendChild(li);
  }
  const ll = document.getElementById("linkList");
  ll.innerHTML = m.links.length ? "" : '<li class="empty">Noch keine Verknüpfungen – Werkzeug „Verknüpfen“.</li>';
  for (const l of m.links){
    const a = m.places.find(p=>p.id===l.from), b = m.places.find(p=>p.id===l.to);
    if (!a||!b) continue;
    const li = document.createElement("li");
    if (selected && selected.type==="link" && selected.id===l.id) li.className="sel";
    li.innerHTML = `${esc(a.name)} ↔ ${esc(b.name)}<span class="meta">${esc(l.label||"")}</span>`;
    li.onclick = ()=>select("link", l.id);
    ll.appendChild(li);
  }
  // Projekt-Orte ohne Position
  const placedRefs = new Set(m.places.map(p=>p.ref).filter(Boolean));
  const un = projectLocations.filter(l=>!placedRefs.has(l.id));
  const uw = document.getElementById("unplacedWrap");
  uw.hidden = !un.length;
  const ul = document.getElementById("unplacedList"); ul.innerHTML = "";
  for (const l of un){
    const li = document.createElement("li");
    if (pendingRef && pendingRef.id===l.id) li.className="sel";
    li.innerHTML = `<span class="dot" style="background:${l.color||"#999"}"></span>${esc(l.name)}`;
    li.onclick = ()=>{ pendingRef = (pendingRef && pendingRef.id===l.id) ? null : l; setTool("place"); renderLists(); if (pendingRef) status(`Auf die Karte klicken, um „${l.name}“ zu setzen.`); };
    ul.appendChild(li);
  }
  // Kartenauswahl + Optionen
  const sel = document.getElementById("mapSel"); sel.innerHTML = "";
  for (const mm of data.maps){ const o = document.createElement("option"); o.value=mm.id; o.textContent = `${mm.name} · ${mm.type==="real"?"echte Welt":"Fantasy"}`; if (mm.id===data.activeMap) o.selected=true; sel.appendChild(o); }
  const mo = document.getElementById("mapOpts");
  if (m.type==="real"){
    mo.innerHTML = `<select id="baseSel" style="flex:1">${Object.entries(BASES).map(([k,b])=>`<option value="${k}" ${m.base===k?"selected":""}>${b.name}</option>`).join("")}</select>
      <label style="font:12px var(--sans);display:flex;gap:4px;align-items:center;white-space:nowrap"><input type="checkbox" id="grayChk" ${data.settings.gray?"checked":""}>Graustufen</label>`;
    document.getElementById("baseSel").onchange = e=>{ m.base = e.target.value; save(); buildMap(); };
    document.getElementById("grayChk").onchange = e=>{ data.settings.gray = e.target.checked; save(); document.getElementById("mapwrap").classList.toggle("gray", e.target.checked); };
  }
  const oo = document.getElementById("overlayOpts");
  if (m.type!=="real"){ oo.innerHTML = ""; }
  else {
    let html = "", grp = null;
    for (const [id,o] of Object.entries(OVERLAYS)){
      if (o.group!==grp){ grp = o.group; html += `<div class="ovl-grp">${esc(grp)}</div>`; }
      const on = !!(m.overlays && m.overlays[id]);
      html += `<label class="ovl"><input type="checkbox" data-ovl="${id}" ${on?"checked":""}><span>${esc(o.name)}<small>${esc(o.note)}</small></span></label>`;
      if (on) html += `<div class="ovl-op"><span>Deckkraft</span><input type="range" min="0.2" max="1" step="0.05" value="${ovlOpacity(m,id)}" data-op="${id}" aria-label="Deckkraft ${esc(o.name)}"></div>`;
    }
    if (Object.entries(OVERLAYS).some(([id,o])=>o.legend && m.overlays && m.overlays[id]))
      html += `<label class="ovl"><input type="checkbox" id="legendChk" ${data.settings.legend!==false?"checked":""}><span>Legende anzeigen</span></label>`;
    oo.innerHTML = html;
    oo.querySelectorAll("input[data-ovl]").forEach(cb=>cb.onchange = e=>{
      m.overlays = Object.assign({}, m.overlays, {[cb.dataset.ovl]: e.target.checked});
      save(); applyOverlays(); renderLists();
    });
    oo.querySelectorAll("input[data-op]").forEach(r=>{
      r.oninput = e=>{ const l = overlayLayers[r.dataset.op]; l && l.setOpacity(+e.target.value); };
      r.onchange = e=>{ m.overlayOpacity = Object.assign({}, m.overlayOpacity, {[r.dataset.op]: +e.target.value}); save(); };
    });
    const lc = document.getElementById("legendChk");
    if (lc) lc.onchange = e=>{ data.settings.legend = e.target.checked; save(); renderLegend(); };
  }
  if (m.type!=="real"){
    mo.innerHTML = `<button class="btn ghost small" id="imgBtn">Bild ${m.image?"ersetzen":"laden"}</button>
      <span class="hint" style="margin:0">${m.scale?`1 Einheit = ${fmtKm(m.scale.kmPerUnit)}`:"Maßstab fehlt"}</span>`;
    document.getElementById("imgBtn").onclick = ()=>document.getElementById("fileImage").click();
  }
  mo.insertAdjacentHTML("beforeend", `<button class="btn ghost small" id="renMap" title="Karte umbenennen">✎</button><button class="btn ghost small" id="delMap" title="Karte löschen">✕</button>`);
  document.getElementById("renMap").onclick = ()=>{ select("map", m.id); };
  document.getElementById("delMap").onclick = ()=>{
    if (data.maps.length<2){ status("Die letzte Karte kann nicht gelöscht werden."); return; }
    if (!confirmInline("delMap", "Karte wirklich löschen?")) return;
    data.maps = data.maps.filter(x=>x.id!==m.id); data.activeMap = data.maps[0].id; selected=null; save(); buildMap();
  };
  document.getElementById("hoursPerDay").value = data.settings.hoursPerDay;
}
/* Zweimal klicken statt confirm()-Dialog */
const armed = {};
function confirmInline(key, msg){
  if (armed[key] && Date.now()-armed[key] < 3000){ delete armed[key]; return true; }
  armed[key] = Date.now(); status(msg + " Zum Bestätigen noch einmal klicken.", 3000); return false;
}

function modeOptions(sel){ return MODES.map(m=>`<option value="${m.id}" ${m.id===sel?"selected":""}>${m.name} (${String(m.kmh).replace(".",",")} km/h)</option>`).join(""); }
function terrOptions(sel){ return TERRAIN.map(t=>`<option value="${t.id}" ${t.id===sel?"selected":""}>${t.name}${t.f<1?` (× ${String(t.f).replace(".",",")})`:""}</option>`).join(""); }
function colorOptions(sel){ return COLORS.map(c=>`<option value="${c}" ${c===sel?"selected":""} style="background:${c};color:#fff">${c}</option>`).join(""); }

function estimateBlock(km, modeId, terrId){
  if (km==null) return `<div class="estimate">Länge unbekannt – zuerst mit „Maßstab“ festlegen, wie groß die Karte ist.</div>`;
  const e = estimate(km, modeId, terrId);
  const rows = MODES.map(m=>{ const x = estimate(km, m.id, terrId); return `<tr class="${m.id===modeId?"cur":""}"><td>${m.name}</td><td>${fmtHours(x.hours).replace(/ · .*/,"")}</td></tr>`; }).join("");
  return `<div class="estimate">Länge <b>${fmtKm(km)}</b><br>Reisezeit <b>${fmtHours(e.hours)}</b>
    ${e.kmh?`<div class="hint" style="margin-top:2px">≈ ${e.kmh.toFixed(1).replace(".",",")} km/h effektiv</div>`:""}
    ${e.warn?`<div class="warn">${esc(e.warn)}</div>`:""}
    <details style="margin-top:6px"><summary class="hint" style="cursor:pointer">Vergleich aller Fortbewegungsarten (gleiches Gelände)</summary><table class="cmp">${rows}</table></details></div>`;
}

function renderDetail(){
  const d = document.getElementById("detail");
  const m = curMap();
  if (!selected){ d.hidden = true; d.innerHTML=""; return; }
  d.hidden = false;
  if (selected.type==="place"){
    const p = m.places.find(x=>x.id===selected.id); if (!p){ selected=null; return renderDetail(); }
    const refOpts = `<option value="">– kein Projekt-Ort –</option>` + projectLocations.map(l=>`<option value="${l.id}" ${p.ref===l.id?"selected":""}>${esc(l.name)}</option>`).join("") + (p.ref && !projectLocations.find(l=>l.id===p.ref) ? `<option value="${esc(p.ref)}" selected>${esc(p.ref)}</option>`:"");
    d.innerHTML = `<h2>Ort</h2>
      <label class="f">Name</label><input type="text" id="dName" value="${esc(p.name)}">
      <label class="f">Verknüpft mit Ort im Projekt</label><select id="dRef">${refOpts}</select>
      <label class="f">Farbe</label><select id="dColor">${colorOptions(p.color)}</select>
      <label class="f">Notiz</label><textarea id="dNote">${esc(p.note||"")}</textarea>
      <div class="hint">${m.type==="real"?`${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`:`x ${Math.round(p.lng)}, y ${Math.round(p.lat)}`} · zum Verschieben ziehen</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dLink">Verknüpfen mit …</button>${p.ref && bridge && bridge.openEntity && projectLocations.find(l=>l.id===p.ref) ? `<button class="btn ghost small" id="dOpen">Im Projekt öffnen</button>`:""}<button class="btn ghost small" id="dDel">Löschen</button></div>`;
    bind("dName","input", v=>{ p.name=v; renderLayers(); renderLists(); });
    bind("dRef","change", v=>{ p.ref=v; const l = projectLocations.find(x=>x.id===v); if (l && (!p.name || p.name==="Neuer Ort")){ p.name=l.name; } renderAll(); });
    bind("dColor","change", v=>{ p.color=v; renderLayers(); renderLists(); });
    bind("dNote","input", v=>{ p.note=v; });
    document.getElementById("dLink").onclick = ()=>{ setTool("link"); draft = {kind:"link", from:p.id}; status(`Jetzt den zweiten Ort anklicken.`); };
    const dOpen = document.getElementById("dOpen"); if (dOpen) dOpen.onclick = ()=>bridge.openEntity(p.ref);
    document.getElementById("dDel").onclick = ()=>{ if (!confirmInline("dDel"+p.id,"Ort löschen?")) return; m.places = m.places.filter(x=>x!==p); m.links = m.links.filter(l=>l.from!==p.id && l.to!==p.id); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="route"){
    const r = m.routes.find(x=>x.id===selected.id); if (!r){ selected=null; return renderDetail(); }
    const km = pathKm(r.points);
    d.innerHTML = `<h2>Weg</h2>
      <label class="f">Name</label><input type="text" id="dName" value="${esc(r.name)}">
      <label class="f">Fortbewegungsmittel</label><select id="dMode">${modeOptions(r.mode)}</select>
      <label class="f">Gelände / Zugänglichkeit</label><select id="dTerr">${terrOptions(r.terrain)}</select>
      <div id="dEst">${estimateBlock(km, r.mode, r.terrain)}</div>
      <label class="f">Farbe</label><select id="dColor">${colorOptions(r.color)}</select>
      <label class="f">Notiz</label><textarea id="dNote">${esc(r.note||"")}</textarea>
      <div class="hint">${r.points.length} Punkte · Punkte ziehen zum Ändern, Rechtsklick auf Punkt entfernt ihn</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dRev">Richtung umkehren</button><button class="btn ghost small" id="dDel">Löschen</button></div>`;
    const upd = ()=>{ document.getElementById("dEst").innerHTML = estimateBlock(pathKm(r.points), r.mode, r.terrain); renderLists(); };
    bind("dName","input", v=>{ r.name=v; renderLists(); });
    bind("dMode","change", v=>{ r.mode=v; upd(); });
    bind("dTerr","change", v=>{ r.terrain=v; upd(); });
    bind("dColor","change", v=>{ r.color=v; renderLayers(); renderLists(); });
    bind("dNote","input", v=>{ r.note=v; });
    document.getElementById("dRev").onclick = ()=>{ r.points.reverse(); save(); renderAll(); };
    document.getElementById("dDel").onclick = ()=>{ if (!confirmInline("dDel"+r.id,"Weg löschen?")) return; m.routes = m.routes.filter(x=>x!==r); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="link"){
    const l = m.links.find(x=>x.id===selected.id); if (!l){ selected=null; return renderDetail(); }
    const a = m.places.find(p=>p.id===l.from), b = m.places.find(p=>p.id===l.to);
    const km = distKm([a.lat,a.lng],[b.lat,b.lng]);
    d.innerHTML = `<h2>Verknüpfung</h2>
      <div style="font-size:15px">${esc(a.name)} ↔ ${esc(b.name)}</div>
      <label class="f">Beschriftung (z. B. Beziehung, Spur, Motiv)</label><input type="text" id="dLabel" value="${esc(l.label||"")}">
      <div class="hint">Luftlinie ${fmtKm(km)}</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dToRoute">Als Weg übernehmen</button><button class="btn ghost small" id="dDel">Löschen</button></div>`;
    bind("dLabel","input", v=>{ l.label=v; renderLayers(); renderLists(); });
    document.getElementById("dToRoute").onclick = ()=>{ const r = newRoute([[a.lat,a.lng],[b.lat,b.lng]], `${a.name} → ${b.name}`); select("route", r.id); };
    document.getElementById("dDel").onclick = ()=>{ m.links = m.links.filter(x=>x!==l); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="map"){
    d.innerHTML = `<h2>Karte</h2><label class="f">Name</label><input type="text" id="dName" value="${esc(m.name)}">`;
    bind("dName","input", v=>{ m.name=v; renderLists(); });
  }
}
function bind(id, ev, fn){ const el = document.getElementById(id); el.addEventListener(ev, e=>{ fn(e.target.value); save(); }); }

function select(type, id){ selected = {type, id}; renderAll(); }

/* ---------- Werkzeuge ---------- */
const HINTS = {
  select: "Orte und Wegpunkte ziehen, anklicken zum Bearbeiten. Esc hebt die Auswahl auf.",
  place:  "Auf die Karte klicken, um einen Ort zu setzen. Gesetzte Orte lassen sich ziehen.",
  link:   "Zwei Orte nacheinander anklicken, um sie zu verknüpfen.",
  route:  "Punkte setzen; Klick auf einen Ort rastet dort ein. Doppelklick oder Enter beendet den Weg, Rücktaste nimmt den letzten Punkt zurück.",
  measure:"Pins setzen – die Länge und eine Reisezeit-Schätzung erscheinen oben rechts.",
  scale:  "Nur für Fantasy-Karten: zwei Punkte mit bekannter Entfernung anklicken.",
};
function setTool(t){
  if (t==="scale" && curMap().type!=="fantasy"){ status("Echte Karten haben ihren Maßstab schon."); return; }
  if (t!=="place") pendingRef = null;
  tool = t; draft = null; layers.draft && layers.draft.clearLayers();
  document.querySelectorAll(".tool").forEach(b=>b.classList.toggle("on", b.dataset.tool===t));
  document.getElementById("toolHint").textContent = HINTS[t];
  document.getElementById("map").style.cursor = t==="select" ? "" : "crosshair";
  if (t==="measure"){ draft = {kind:"measure", points:[], mode:"fuss", terrain:"feldweg"}; }
  if (t==="route"){ draft = {kind:"route", points:[]}; }
  if (t==="scale"){ draft = {kind:"scale", points:[]}; }
  renderMeasureBox();
  renderLayers(); renderLists();
}
function llArr(e){ return [e.latlng.lat, e.latlng.lng]; }

function onMapClick(e){
  const m = curMap();
  if (tool==="place"){
    const p = {id:uid("p"), ref:"", name:"Neuer Ort", lat:e.latlng.lat, lng:e.latlng.lng, color:COLORS[0], note:""};
    if (pendingRef){ p.ref = pendingRef.id; p.name = pendingRef.name; pendingRef = null; }
    m.places.push(p); save(); select("place", p.id);
    if (p.name==="Neuer Ort"){ const n = document.getElementById("dName"); n && (n.focus(), n.select()); }
    return;
  }
  if (tool==="select"){ selected = null; renderAll(); return; }
  if (draft && ["route","measure","scale"].includes(draft.kind)){
    addDraftPoint(llArr(e));
  }
}
function onPlaceClick(p){
  if (tool==="select" || tool==="place"){ select("place", p.id); return; }
  if (tool==="link"){
    if (!draft || draft.kind!=="link" || !draft.from){ draft = {kind:"link", from:p.id}; status(`„${p.name}“ gewählt – jetzt den zweiten Ort anklicken.`); return; }
    if (draft.from===p.id) return;
    const m = curMap();
    const exists = m.links.find(l=>(l.from===draft.from&&l.to===p.id)||(l.to===draft.from&&l.from===p.id));
    if (!exists){ const l = {id:uid("k"), from:draft.from, to:p.id, label:""}; m.links.push(l); save(); selected={type:"link", id:l.id}; }
    draft = {kind:"link"}; renderAll(); status("Verknüpft. Nächsten Ort anklicken oder Esc.");
    return;
  }
  if (draft && ["route","measure","scale"].includes(draft.kind)) addDraftPoint([p.lat,p.lng]);
}
function addDraftPoint(pt){
  draft.points.push(pt);
  if (draft.kind==="scale" && draft.points.length===2){
    const dlg = document.getElementById("dlgScale");
    document.getElementById("scaleKm").value = "";
    dlg.showModal();
    dlg.onclose = ()=>{
      if (dlg.returnValue==="ok"){
        const v = parseFloat(document.getElementById("scaleKm").value) * parseFloat(document.getElementById("scaleUnit").value);
        const [a,b] = draft.points; const units = Math.hypot(b[0]-a[0], b[1]-a[1]);
        if (v>0 && units>0){ curMap().scale = {kmPerUnit: v/units}; save(); status(`Maßstab gesetzt: ${fmtKm(v)} auf ${Math.round(units)} Bildpunkte.`); updateFantasyScale(); }
      }
      setTool("select"); renderAll();
    };
  }
  drawDraft(); renderMeasureBox();
}
let ghost = null;
function onMouseMove(e){
  if (!draft || !draft.points || !draft.points.length) return;
  const last = draft.points[draft.points.length-1];
  if (!ghost){ ghost = L.polyline([last, llArr(e)], {color:"#111", weight:1.5, dashArray:"3 5", interactive:false}).addTo(layers.draft); }
  else ghost.setLatLngs([last, llArr(e)]);
  if (draft.kind==="measure" || draft.kind==="route"){
    const live = pathKm([...draft.points, llArr(e)]);
    const el = document.getElementById("liveKm"); if (el) el.textContent = fmtKm(live);
  }
}
function drawDraft(){
  layers.draft.clearLayers(); ghost = null;
  if (!draft || !draft.points) return;
  const style = draft.kind==="route" ? {color:"#8a3b00", weight:4} : {color:"#111", weight:2.5, dashArray: draft.kind==="scale"?"2 6":null};
  if (draft.points.length>1) L.polyline(draft.points, Object.assign({interactive:false}, style)).addTo(layers.draft);
  draft.points.forEach((pt,i)=>{
    const mk = L.marker(pt, {interactive:false, icon:L.divIcon({className:"", html:'<div class="vtx"></div>', iconSize:[13,13], iconAnchor:[6.5,6.5]})}).addTo(layers.draft);
    if (draft.kind==="measure" && i>0) mk.bindTooltip(fmtKm(pathKm(draft.points.slice(0,i+1))), {permanent:true, direction:"top", offset:[0,-6], className:"lbl"});
  });
}
function renderMeasureBox(){
  const box = document.getElementById("measurebox");
  if (!draft || !["measure","route"].includes(draft.kind)){ box.style.display="none"; return; }
  box.style.display="block";
  const km = draft.points.length>1 ? pathKm(draft.points) : 0;
  if (draft.kind==="route"){
    box.innerHTML = `<div class="hint" style="margin:0">Neuer Weg · ${draft.points.length} Punkte</div>
      <div class="big" id="liveKm">${fmtKm(km)}</div>
      <div class="row" style="margin-top:8px"><button class="btn primary small" id="mbDone" ${draft.points.length<2?"disabled":""}>Fertig (Enter)</button><button class="btn ghost small" id="mbUndo">Zurück</button><button class="btn ghost small" id="mbCancel">Abbrechen</button></div>`;
    document.getElementById("mbDone").onclick = finishRoute;
  } else {
    box.innerHTML = `<div class="hint" style="margin:0">Messen · ${draft.points.length} Pins</div>
      <div class="big" id="liveKm">${fmtKm(km)}</div>
      <label class="f">Fortbewegungsmittel</label><select id="mbMode">${modeOptions(draft.mode)}</select>
      <label class="f">Gelände / Zugänglichkeit</label><select id="mbTerr">${terrOptions(draft.terrain)}</select>
      <div id="mbEst">${draft.points.length>1 ? estimateBlock(km, draft.mode, draft.terrain) : ""}</div>
      <div class="row" style="margin-top:8px"><button class="btn primary small" id="mbSave" ${draft.points.length<2?"disabled":""}>Als Weg speichern</button><button class="btn ghost small" id="mbUndo">Zurück</button><button class="btn ghost small" id="mbCancel">Neu</button></div>`;
    document.getElementById("mbMode").onchange = e=>{ draft.mode = e.target.value; renderMeasureBox(); };
    document.getElementById("mbTerr").onchange = e=>{ draft.terrain = e.target.value; renderMeasureBox(); };
    document.getElementById("mbSave").onclick = ()=>{ const r = newRoute(draft.points.slice(), "Gemessener Weg", draft.mode, draft.terrain); setTool("select"); select("route", r.id); };
  }
  L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
  document.getElementById("mbUndo").onclick = ()=>{ draft.points.pop(); drawDraft(); renderMeasureBox(); };
  document.getElementById("mbCancel").onclick = ()=>{ draft.points = []; drawDraft(); renderMeasureBox(); };
}
function newRoute(points, name, mode="fuss", terrain="feldweg"){
  const m = curMap();
  const r = {id:uid("w"), name, points, mode, terrain, color:"#8a3b00", note:""};
  m.routes.push(r); save(); return r;
}
function finishRoute(){
  if (!draft || draft.kind!=="route") return;
  const pts = draft.points.filter((p,i,a)=> i===0 || p[0]!==a[i-1][0] || p[1]!==a[i-1][1]);
  if (pts.length<2){ status("Ein Weg braucht mindestens zwei Punkte."); return; }
  const m = curMap();
  const near = pt => m.places.find(p=>Math.abs(p.lat-pt[0])<1e-9 && Math.abs(p.lng-pt[1])<1e-9);
  const a = near(pts[0]), b = near(pts[pts.length-1]);
  const r = newRoute(pts, a&&b ? `${a.name} → ${b.name}` : `Weg ${m.routes.length+1}`);
  setTool("select"); select("route", r.id);
}

function updateFantasyScale(){
  const el = document.getElementById("fantasyScale"); const m = curMap();
  if (m.type!=="fantasy"){ el.style.display="none"; return; }
  el.style.display="block";
  el.textContent = m.scale ? `Maßstab: 100 Bildpunkte = ${fmtKm(m.scale.kmPerUnit*100)}` : "Kein Maßstab – Werkzeug „Maßstab“";
}

/* ---------- Status ---------- */
let stT=null;
function status(t, ms=2800){ const s = document.getElementById("status"); s.textContent=t; s.style.display="block"; clearTimeout(stT); stT=setTimeout(()=>s.style.display="none", ms); }

/* ---------- Neue Karte / Bild ---------- */
function readImage(file){
  return new Promise((res, rej)=>{
    const fr = new FileReader();
    fr.onload = ()=>{ const img = new Image(); img.onload = ()=>res({src:fr.result, w:img.naturalWidth||1000, h:img.naturalHeight||1000, name:file.name}); img.onerror = rej; img.src = fr.result; };
    fr.onerror = rej; fr.readAsDataURL(file);
  });
}
document.getElementById("newMap").onclick = ()=>{
  const dlg = document.getElementById("dlgNew");
  document.getElementById("newName").value = "Neue Karte";
  document.getElementById("newImage").value = "";
  dlg.querySelector('input[value="real"]').checked = true;
  document.getElementById("fantasyFile").hidden = true;
  dlg.showModal();
};
document.querySelectorAll('#dlgNew input[name=kind]').forEach(r=>r.onchange = e=>{ document.getElementById("fantasyFile").hidden = e.target.value!=="fantasy"; });
document.getElementById("dlgNew").addEventListener("close", async ()=>{
  const dlg = document.getElementById("dlgNew");
  if (dlg.returnValue!=="ok") return;
  const kind = dlg.querySelector('input[name=kind]:checked').value;
  const m = {id:uid("m"), name: document.getElementById("newName").value || "Neue Karte", type:kind, places:[], links:[], routes:[]};
  if (kind==="real"){ m.base="osm"; const c = map.getCenter(); m.center = curMap().type==="real" ? [c.lat,c.lng] : [50,10]; m.zoom = curMap().type==="real" ? map.getZoom() : 6; }
  else {
    const f = document.getElementById("newImage").files[0];
    if (f){ try{ m.image = await readImage(f); }catch(e){ status("Das Bild konnte nicht gelesen werden."); } }
  }
  data.maps.push(m); data.activeMap = m.id; selected=null; save(); setTool(kind==="fantasy" && m.image ? "scale" : "select"); buildMap();
  if (kind==="fantasy" && m.image) status("Jetzt den Maßstab festlegen: zwei Punkte mit bekannter Entfernung anklicken.", 6000);
});
document.getElementById("fileImage").onchange = async e=>{
  const f = e.target.files[0]; if (!f) return;
  try{ curMap().image = await readImage(f); curMap().center=null; save(); buildMap(); status("Bild geladen. Maßstab bei Bedarf neu setzen."); }
  catch(err){ status("Das Bild konnte nicht gelesen werden."); }
  e.target.value="";
};
document.getElementById("mapSel").onchange = e=>{ data.activeMap = e.target.value; selected=null; save(); setTool("select"); buildMap(); };

/* ---------- Projekt / Import / Export ---------- */
function takeProject(pj){
  const locs = (pj.entities||[]).filter(x=>x.type==="location").map(x=>({id:x.id, name:x.name, color:x.color}));
  if (!locs.length){ status("In der Datei wurden keine Orte gefunden."); return; }
  projectLocations = locs;
  // Namen verknüpfter Orte aktualisieren
  for (const mm of data.maps) for (const p of mm.places){ const l = locs.find(x=>x.id===p.ref); if (l) p.name = p.name || l.name; }
  save(); renderAll(); status(`${locs.length} Orte aus dem Projekt übernommen.`);
}
document.getElementById("loadProject").onclick = async ()=>{
  if (bridge && bridge.loadProject){ try{ takeProject(await bridge.loadProject()); return; }catch(e){ console.warn(e); } }
  document.getElementById("fileProject").click();
};
document.getElementById("fileProject").onchange = async e=>{
  const f = e.target.files[0]; if (!f) return;
  try{ takeProject(JSON.parse(await f.text())); }catch(err){ status("projekt.json konnte nicht gelesen werden."); }
  e.target.value="";
};
document.getElementById("exportJson").onclick = ()=>{
  const blob = new Blob([JSON.stringify(data, null, 2)], {type:"application/json"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "karte.json"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
};
document.getElementById("importJson").onclick = ()=>document.getElementById("fileImport").click();
document.getElementById("fileImport").onchange = async e=>{
  const f = e.target.files[0]; if (!f) return;
  try{ data = normalize(JSON.parse(await f.text())); selected=null; save(); setTool("select"); buildMap(); status("Karte importiert."); }
  catch(err){ status("Die Datei ist keine gültige karte.json."); }
  e.target.value="";
};
document.getElementById("hoursPerDay").onchange = e=>{ const v = parseFloat(e.target.value); if (v>0){ data.settings.hoursPerDay = v; save(); renderAll(); renderMeasureBox(); } };

/* ---------- Tastatur & Leiste ---------- */
document.getElementById("tools").onclick = e=>{ const b = e.target.closest(".tool"); if (b) setTool(b.dataset.tool); };
document.getElementById("toggle").onclick = ()=>{ document.getElementById("app").classList.toggle("collapsed"); setTimeout(()=>map.invalidateSize(), 50); };
document.addEventListener("keydown", e=>{
  if (e.target.matches("input,textarea,select") || document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (k==="escape"){ if (draft && draft.points && draft.points.length){ draft.points=[]; drawDraft(); renderMeasureBox(); } else { setTool("select"); selected=null; renderAll(); } }
  else if (k==="enter" && draft && draft.kind==="route") finishRoute();
  else if (k==="backspace" && draft && draft.points && draft.points.length){ e.preventDefault(); draft.points.pop(); drawDraft(); renderMeasureBox(); }
  else if (k==="delete" && selected){ const b = document.getElementById("dDel"); b && b.click(); }
  else if (k==="f2"){ e.preventDefault(); document.getElementById("toggle").click(); }
  else { const map_ = {v:"select", o:"place", k:"link", w:"route", m:"measure", s:"scale"}; if (map_[k] && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(map_[k]); }
});

/* ---------- Start ---------- */
(async ()=>{
  try{ if (bridge && bridge.theme && bridge.theme()==="dark") document.body.classList.add("dark"); }catch(e){}
  data = await loadData();
  // Projekt-Orte aus den Startdaten ableiten, falls keine Brücke vorhanden
  if (bridge && bridge.loadProject){ try{ const pj = await bridge.loadProject(); projectLocations = (pj.entities||[]).filter(x=>x.type==="location").map(x=>({id:x.id,name:x.name,color:x.color})); }catch(e){} }

  buildMap();
  setTool("select");
  // Ladehinweis erst ausblenden, wenn die ersten Kacheln da sind (höchstens 4 s warten)
  const hideLoading = ()=>{ const l = document.getElementById("loading"); if (l) l.hidden = true; };
  if (baseLayer && baseLayer.once){ baseLayer.once("load", hideLoading); setTimeout(hideLoading, 4000); } else hideLoading();
})();
