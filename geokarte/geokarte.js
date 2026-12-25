"use strict";
/* ==========================================================================
   Federlicht – Kartenmodul
   Daten: karte.json im Projektordner (Format siehe defaultData()).
   Einbindung in Federlicht: window.federlichtKarte = { load(): Promise<obj|null>,
     save(obj): Promise, loadProject(): Promise<projekt.json-Objekt> } bereitstellen.
   Ohne diese Brücke speichert das Modul im Browser (localStorage) und bietet
   Export/Import als JSON an.
   ========================================================================== */

/* ---------- Sprache ----------
   Die deutschen Texte sind die Schlüssel; lang/<sprache>.js liefert die Übersetzung (geladen von bridge.js).
   Platzhalter {a}, {b} … werden erst nach dem Übersetzen gefüllt. */
const TR = window.KARTE_TEXTE || {};
const T = (s, v) => { const x = TR[s] ?? s; return v ? x.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m) : x; };
const num = (s) => String(s).replace(".", document.documentElement.lang === "en" ? "." : ",");
// Feste Beschriftungen in index.html
(function(){
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())){ const k = n.nodeValue.trim(); if (k && TR[k]) n.nodeValue = n.nodeValue.replace(k, () => TR[k]); }
  for (const e of document.querySelectorAll("[title],[aria-label]")) for (const a of ["title","aria-label"]) if (e.hasAttribute(a)) e.setAttribute(a, T(e.getAttribute(a)));
  document.title = "Federlicht – " + T("Kartenmodul");
})();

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
for (const x of [...MODES, ...TERRAIN]) x.name = T(x.name);
/* Neues Fortbewegungsmittel: passt das Gelände gar nicht dazu (Schiff auf Feldweg), das übliche dafür nehmen */
function fitTerrain(modeId, terrId){
  const mode = MODES.find(m=>m.id===modeId), terr = TERRAIN.find(t=>t.id===terrId);
  if (!mode || (terr && compat(mode, terr).f>0)) return terrId;
  const next = {water:"wasser", rail:"schiene", motor:"strasse", wheel:"strasse"}[mode.kind] || "feldweg";
  status(T("Gelände angepasst: {a}", {a:TERRAIN.find(t=>t.id===next).name}), 4000);
  return next;
}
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
  if (c.warn) c.warn = T(c.warn);
  if (!c.f) return {hours:null, warn:c.warn, mode, terr};
  const v = mode.kmh * c.f;
  return {hours: km / v, kmh:v, warn:c.warn, mode, terr};
}
function fmtHours(h){
  if (h==null) return T("nicht möglich");
  if (h < 1/60) return T("unter 1 Min.");
  const tot = Math.round(h*60);
  const H = Math.floor(tot/60), M = tot%60;
  let s = H ? `${H} ${T("Std.")}${M?` ${M} ${T("Min.")}`:""}` : `${M} ${T("Min.")}`;
  const hpd = data.settings.hoursPerDay || 8;
  if (h > hpd) {
    const d = h / hpd;
    s += " · ≈ " + T("{a} Reisetage", {a: d<10 ? num(d.toFixed(1)) : Math.round(d)});
  }
  return s;
}
function fmtKm(km){
  if (km==null || isNaN(km)) return "–";
  if (km < 1) return `${Math.round(km*1000)} m`;
  return `${num(km.toFixed(km < 10 ? 2 : 1))} km`;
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
    maps: [{ id: "m-start", name: T("Karte"), type: "real", base: "osm", center: [50.5, 9.5], zoom: 6, places: [], links: [], routes: [] }]
  };
}

let data = null;
let projectLocations = []; // aus projekt.json
let projectLinks = {};     // Orts-id -> Verknüpfungen aus der Figurenvorlage (Herkunft, Ereignisse)
function takeLinks(pj){
  projectLinks = {};
  const ents = pj.entities||[]; const nm = id => (ents.find(e=>e.id===id)||{}).name || "?";
  const add = (id, s) => { if (!id) return; (projectLinks[id] = projectLinks[id] || []).push(s); };
  for (const e of ents) if (e.type==="character" && e.profile && e.profile.origin) add(e.profile.origin, T("Herkunft von {a}", {a:e.name}));
  for (const ev of ((pj.cast||{}).events||[])) add(ev.locationId, `${ev.when ? ev.when+": " : ""}${ev.title}${(ev.people||[]).length ? " ("+ev.people.map(nm).join(", ")+")" : ""}`);
}
const bridge = window.federlichtKarte || null;

async function loadData(){
  if (bridge && bridge.load){
    // Im Projekt nie auf den browserweiten Zwischenspeicher zurückfallen: der könnte Orte aus einem anderen Projekt enthalten
    try{ const d = await bridge.load(); return d ? normalize(d) : defaultData(); }
    catch(e){ console.warn(e); loadFailed = true; return defaultData(); }
  }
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
let saveTimer = null, loadFailed = false;
function save(){
  if (loadFailed){ setSaveHint(T("geokarten.json konnte nicht gelesen werden – Änderungen werden nicht gespeichert, damit nichts überschrieben wird. Bitte neu laden.")); return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async ()=>{
    saveTimer = null;
    const json = JSON.parse(JSON.stringify(data));
    if (bridge && bridge.save){
      try{ await bridge.save(json); setSaveHint(T("Gespeichert in geokarten.json im Projektordner")); return; }catch(e){ console.warn(e); }
    }
    try{ localStorage.setItem(STORE_KEY, JSON.stringify(json)); setSaveHint(T("Im Browser gespeichert · für die Ablage: Export")); }
    catch(e){ setSaveHint(T("Speichern im Browser nicht möglich (Kartenbild zu groß?) – bitte Export nutzen.")); }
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

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';
const ESRI = (svc) => `https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`;
/* Grundkarten (Katalog). Nur frei nutzbare Dienste, jeweils mit Quellenangabe. */
const BASES = {
  osm:  {name:"OpenStreetMap", note:"Standardkarte, weltweit.", url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr:OSM_ATTR, max:19},
  topo: {name:"OpenTopoMap (Gelände)", note:"Topografisch mit Höhenlinien und Schummerung.", url:"https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attr:'Kartendaten &copy; OpenStreetMap-Mitwirkende, SRTM · Darstellung &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)', max:17},
  osmde: {name:"OpenStreetMap Deutschland", note:"Deutscher Kartenstil, Beschriftung bevorzugt deutsch.", url:"https://tile.openstreetmap.de/{z}/{x}/{y}.png", attr:OSM_ATTR, max:19},
  cyclosm: {name:"CyclOSM (Rad und Wege)", note:"Fahrradwege, Wege und Gelände hervorgehoben.", url:"https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png", attr:OSM_ATTR + ' · Stil <a href="https://www.cyclosm.org">CyclOSM</a>', max:20},
  hot: {name:"Humanitarian (OSM France)", note:"Klarer Stil mit betonten Gebäuden und Wegen.", url:"https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", attr:OSM_ATTR + ' · Stil HOT, OSM France', max:19},
  positron: {name:"Hell und schlicht (CARTO)", note:"Sehr zurückhaltend, gut als Hintergrund für eigene Orte.", url:"https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", attr:OSM_ATTR + ' · &copy; <a href="https://carto.com/attributions">CARTO</a>', max:20},
  basemapde: {name:"basemap.de (amtlich, Deutschland)", note:"Amtliche Webkarte der Vermessungsverwaltungen, nur Deutschland.", url:"https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png", attr:'&copy; GeoBasis-DE / <a href="https://basemap.de">BKG</a> (CC BY 4.0)', max:18},
  esri_img: {name:"Satellitenbild (Esri)", note:"Luft- und Satellitenbilder, weltweit.", url:ESRI("World_Imagery"), attr:'Bilder &copy; Esri, Maxar, Earthstar Geographics u. a.', max:19},
  esri_topo: {name:"Esri Topografie", note:"Topografische Weltkarte mit Relief.", url:ESRI("World_Topo_Map"), attr:'&copy; Esri und Mitwirkende', max:19},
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
const WMT = (k) => `https://tile.waymarkedtrails.org/${k}/{z}/{x}/{y}.png`;
const WMT_ATTR = OSM_ATTR + ' · <a href="https://waymarkedtrails.org">Waymarked Trails</a> (CC BY-SA)';
Object.assign(OVERLAYS, {
  hillshade: { kind:"xyz", name:"Gelände-Schummerung", group:"Gelände", note:"Reliefschatten weltweit, wirkt über jeder Grundkarte.", url:ESRI("Elevation/World_Hillshade"), attr:'Relief &copy; Esri', opacity:0.45, z:230, blend:"multiply", max:19 },
  hiking: { kind:"xyz", name:"Wanderwege", group:"Wege", note:"Markierte Wanderrouten.", url:WMT("hiking"), attr:WMT_ATTR, opacity:0.9, z:260, max:18 },
  cycling: { kind:"xyz", name:"Radrouten", group:"Wege", note:"Ausgeschilderte Radwege und -routen.", url:WMT("cycling"), attr:WMT_ATTR, opacity:0.9, z:261, max:18 },
  mtb: { kind:"xyz", name:"Mountainbike", group:"Wege", note:"MTB-Routen.", url:WMT("mtb"), attr:WMT_ATTR, opacity:0.9, z:262, max:18 },
  riding: { kind:"xyz", name:"Reitwege", group:"Wege", note:"Reitrouten.", url:WMT("riding"), attr:WMT_ATTR, opacity:0.9, z:263, max:18 },
  rail: { kind:"xyz", name:"Bahnstrecken (OpenRailwayMap)", group:"Verkehr", note:"Eisenbahn, Straßenbahn, auch stillgelegte Strecken.", url:"https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png", attr:'<a href="https://www.openrailwaymap.org">OpenRailwayMap</a> (CC BY-SA) · ' + OSM_ATTR, opacity:0.85, z:264, max:19 },
  seamarks: { kind:"xyz", name:"Seezeichen (OpenSeaMap)", group:"Verkehr", note:"Leuchtfeuer, Tonnen, Häfen.", url:"https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png", attr:'<a href="https://www.openseamap.org">OpenSeaMap</a> (CC BY-SA)', opacity:1, z:265, max:18 },
  labels: { kind:"xyz", name:"Orte und Grenzen (Beschriftung)", group:"Beschriftung", note:"Ortsnamen und Grenzen, praktisch über dem Satellitenbild.", url:ESRI("Reference/World_Boundaries_and_Places"), attr:'&copy; Esri', opacity:1, z:270, max:19 },
});
for (const b of Object.values(BASES)) for (const k of ["name","note"]) b[k] = T(b[k]);
for (const o of Object.values(OVERLAYS)){ for (const k of ["name","note","group"]) o[k] = T(o[k]); for (const l of o.legend||[]) l[1] = T(l[1]); }
for (const o of [...Object.values(BASES), ...Object.values(OVERLAYS)]) o.attr = o.attr.replaceAll("-Mitwirkende", T("-Mitwirkende")).replace("Kartendaten", T("Kartendaten")).replace("Darstellung", T("Darstellung"));
for (const o of Object.values(OVERLAYS)) if (!o.layers && o.legend) o.layers = o.legend.map(l=>l[0]).join(",");

/* ---------- Katalog: was im Menü erscheint, eigene Karten ---------- */
const DEFAULT_BASES = ["osm","topo","esri_img"];
const SAAR_OVERLAYS = ["hist_tranchot","hist_generalstab","hist_urmtb","bergbau_sl"];
function catalog(){
  if (!data.catalog){
    const on = new Set(); for (const mm of data.maps) for (const [k,v] of Object.entries(mm.overlays||{})) if (v) on.add(k);
    data.catalog = { bases: [...DEFAULT_BASES], overlays: [...new Set([...SAAR_OVERLAYS, ...on])], custom: [] };
  }
  data.catalog.bases = data.catalog.bases || [...DEFAULT_BASES];
  data.catalog.overlays = data.catalog.overlays || [];
  data.catalog.custom = data.catalog.custom || [];
  return data.catalog;
}
// Alle Ebenen: eingebaute und eigene (eigene haben die id "c-…")
function allOverlays(){
  const res = Object.assign({}, OVERLAYS);
  catalog().custom.forEach((c, i)=>{
    res[c.id] = { kind:c.kind, name:c.name, group:T("Eigene Karten"), note: T(c.kind==="image" ? "Eigenes Bild" : c.kind==="wms" ? "WMS-Dienst" : "Kachel-Adresse"),
      url:c.url, layers:c.layers||"", version:"1.3.0", transparent:true, attr:esc(c.attr||""), opacity:c.opacity ?? 0.8, z:280+i, max:19, image:c.image, bounds:c.bounds, custom:true };
  });
  return res;
}
const legendUrl = (o, layer) => `${o.url}?request=GetLegendGraphic&version=1.3.0&format=image/png&layer=${encodeURIComponent(layer)}`;

let overlayLayers = {};
let legendCtl = null;
function ovlOpacity(m, id){ const v = m.overlayOpacity && m.overlayOpacity[id]; const o = allOverlays()[id]; return v!=null ? v : (o ? o.opacity : 1); }
let alignCtl = null; // Eckpunkte zum Ausrichten eines eigenen Bildes
function applyOverlays(){
  const m = curMap();
  for (const l of Object.values(overlayLayers)) map.removeLayer(l);
  overlayLayers = {};
  if (alignCtl){ alignCtl.clearLayers(); }
  if (m.type === "real"){
    for (const [id, o] of Object.entries(allOverlays())){
      if (!(m.overlays && m.overlays[id])) continue;
      const pane = "ovl-" + o.z;
      if (!map.getPane(pane)){ map.createPane(pane); map.getPane(pane).style.zIndex = o.z; if (o.blend) map.getPane(pane).style.mixBlendMode = o.blend; } // über der Grundkarte, nicht ausgegraut
      if (o.kind === "xyz"){
        overlayLayers[id] = L.tileLayer(o.url, { attribution:o.attr, opacity:ovlOpacity(m,id), maxZoom:(BASES[m.base]||BASES.osm).max, maxNativeZoom:o.max||19, pane }).addTo(map);
        continue;
      }
      if (o.kind === "image"){
        if (!o.image || !o.bounds) continue;
        overlayLayers[id] = L.imageOverlay(o.image.src, o.bounds, { opacity:ovlOpacity(m,id), pane, attribution:o.attr||"" }).addTo(map);
        if (aligning === id) showAlign(id);
        continue;
      }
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
  const active = m.type==="real" ? Object.entries(allOverlays()).filter(([id,o])=>o.legend && m.overlays && m.overlays[id]) : [];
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
    ? `<div class="lg-head"><b>${T("Legende")}</b><button class="lg-x" title="${T("Legende ausblenden")}">✕</button></div>` +
      active.map(([id,o])=>`<div class="lg-grp">${esc(o.name)}</div>` +
        o.legend.map(([layer,label])=>`<div class="lg-row"><img src="${legendUrl(o,layer)}" alt="" loading="lazy">${esc(label)}</div>`).join("")).join("")
    : `<button class="lg-open" title="${T("Legende einblenden")}">${T("Legende")}</button>`;
  box.querySelector("button").onclick = ()=>{ data.settings.legend = !open; save(); renderLegend(); renderLists(); };
}

/* Eigenes Bild ausrichten: zwei ziehbare Ecken (Südwest, Nordost) */
let aligning = null;
function showAlign(id){
  const c = catalog().custom.find(x=>x.id===id); const lay = overlayLayers[id];
  if (!c || !lay) return;
  if (!alignCtl || !alignCtl._map) alignCtl = L.layerGroup().addTo(map);
  alignCtl.clearLayers();
  const icon = L.divIcon({className:"align-h", iconSize:[16,16], iconAnchor:[8,8]});
  const sw = L.marker(c.bounds[0], {draggable:true, icon, zIndexOffset:1000}).addTo(alignCtl);
  const ne = L.marker(c.bounds[1], {draggable:true, icon, zIndexOffset:1000}).addTo(alignCtl);
  const upd = ()=>{ const a = sw.getLatLng(), b = ne.getLatLng(); c.bounds = [[Math.min(a.lat,b.lat), Math.min(a.lng,b.lng)], [Math.max(a.lat,b.lat), Math.max(a.lng,b.lng)]]; lay.setBounds(c.bounds); };
  sw.on("drag", upd); ne.on("drag", upd);
  sw.on("dragend", save); ne.on("dragend", save);
}

/* Katalog-Fenster: Grundkarten und Ebenen fürs Menü auswählen, eigene Karten hinzufügen */
function catalogDialog(){
  let dlg = document.getElementById("dlgCatalog");
  if (!dlg){ dlg = document.createElement("dialog"); dlg.id = "dlgCatalog"; document.body.appendChild(dlg); }
  return dlg;
}
function openCatalog(){
  const dlg = catalogDialog(); renderCatalog(); if (!dlg.open) dlg.showModal();
}
function renderCatalog(){
  const dlg = catalogDialog(), cat = catalog(), m = curMap();
  const row = (kind, id, o, on) => `<label class="ovl"><input type="checkbox" data-${kind}="${esc(id)}" ${on?"checked":""}><span>${esc(o.name)}<small>${esc(o.note||"")}</small></span>${o.custom?`<button type="button" class="btn ghost small" data-del="${esc(id)}" title="${T("Eigene Karte entfernen")}">✕</button>`:""}</label>`;
  let html = `<h3>${T("Kartenkatalog")}</h3><p class="hint" style="margin-top:-6px">${T("Was hier angehakt ist, erscheint im Kartenmenü. Die Auswahl gilt für dieses Projekt.")}</p><div class="cat-cols"><div>`;
  html += `<div class="ovl-grp">${T("Grundkarten")}</div>` + Object.entries(BASES).map(([id,b])=>row("base", id, b, cat.bases.includes(id))).join("");
  html += `</div><div>`;
  let grp = null;
  for (const [id,o] of Object.entries(allOverlays())){
    if (o.group!==grp){ grp = o.group; html += `<div class="ovl-grp">${esc(grp)}</div>`; }
    html += row("cov", id, o, cat.overlays.includes(id));
  }
  html += `</div></div>
    <div class="ovl-grp">${T("Eigene Karte hinzufügen")}</div>
    <div class="cat-add">
      <select id="catKind"><option value="xyz">${T("Kachel-Adresse")} (…/{z}/{x}/{y}.png)</option><option value="wms">${T("WMS-Dienst")}</option><option value="image">${T("Bild hochladen")}</option></select>
      <input type="text" id="catName" placeholder="${T("Name, z. B. Stadtplan 1890")}">
      <input type="text" id="catUrl" placeholder="https://…/{z}/{x}/{y}.png">
      <input type="text" id="catLayers" placeholder="${T("WMS-Ebenen (layers), z. B. 0")}" hidden>
      <input type="file" id="catFile" accept="image/*" hidden>
      <input type="text" id="catAttr" placeholder="${T("Quellenangabe (Urheber, Lizenz)")}">
      <button type="button" class="btn" id="catAdd">${T("Hinzufügen")}</button>
    </div>
    <p class="hint">${T("Bitte nur Karten verwenden, deren Nutzung erlaubt ist, und die Quelle angeben. Ein Bild wird über den aktuellen Kartenausschnitt gelegt; danach mit „Ausrichten“ an die richtige Stelle ziehen.")}</p>
    <div class="foot"><button type="button" class="btn primary" id="catClose">${T("Fertig")}</button></div>`;
  dlg.innerHTML = html;
  const kind = dlg.querySelector("#catKind");
  kind.onchange = ()=>{ const k = kind.value; dlg.querySelector("#catUrl").hidden = k==="image"; dlg.querySelector("#catLayers").hidden = k!=="wms"; dlg.querySelector("#catFile").hidden = k!=="image";
    dlg.querySelector("#catUrl").placeholder = k==="wms" ? "https://…/wms (" + T("Adresse des Dienstes") + ")" : "https://…/{z}/{x}/{y}.png"; };
  dlg.querySelectorAll("input[data-base]").forEach(cb=>cb.onchange = ()=>{ const id = cb.dataset.base; cat.bases = cb.checked ? [...new Set([...cat.bases, id])] : cat.bases.filter(x=>x!==id); if (!cat.bases.length) cat.bases = ["osm"]; save(); renderLists(); });
  dlg.querySelectorAll("input[data-cov]").forEach(cb=>cb.onchange = ()=>{ const id = cb.dataset.cov; cat.overlays = cb.checked ? [...new Set([...cat.overlays, id])] : cat.overlays.filter(x=>x!==id);
    if (!cb.checked) for (const mm of data.maps) if (mm.overlays && mm.overlays[id]) mm.overlays = Object.assign({}, mm.overlays, {[id]:false});
    save(); applyOverlays(); renderLists(); });
  dlg.querySelectorAll("button[data-del]").forEach(b=>b.onclick = (e)=>{ e.preventDefault(); const id = b.dataset.del;
    if (!confirmInline("del"+id, T("Eigene Karte entfernen?"))) return;
    cat.custom = cat.custom.filter(x=>x.id!==id); cat.overlays = cat.overlays.filter(x=>x!==id);
    for (const mm of data.maps) if (mm.overlays) delete mm.overlays[id];
    if (aligning===id) aligning = null;
    save(); applyOverlays(); renderLists(); renderCatalog(); });
  dlg.querySelector("#catClose").onclick = ()=>dlg.close();
  dlg.querySelector("#catAdd").onclick = async ()=>{
    const k = kind.value, name = dlg.querySelector("#catName").value.trim(), url = dlg.querySelector("#catUrl").value.trim(), attr = dlg.querySelector("#catAttr").value.trim();
    const c = { id: uid("c"), kind: k, name: name || T("Eigene Karte"), attr, opacity: 0.8 };
    if (k==="image"){
      const f = dlg.querySelector("#catFile").files[0]; if (!f){ status(T("Bitte eine Bilddatei wählen.")); return; }
      try{ c.image = await readImage(f); }catch(e){ status(T("Das Bild konnte nicht gelesen werden.")); return; }
      if (!name) c.name = f.name.replace(/\.[^.]+$/, "");
      // in den aktuellen Ausschnitt legen, Seitenverhältnis des Bildes beibehalten
      const b = map.getBounds(), ctr = b.getCenter(), pc = map.project(ctr), sz = map.getSize();
      const w = sz.x * 0.6, hh = w * c.image.h / c.image.w, hgt = Math.min(hh, sz.y * 0.7), wid = hgt * c.image.w / c.image.h;
      const sw = map.unproject([pc.x - wid/2, pc.y + hgt/2]), ne = map.unproject([pc.x + wid/2, pc.y - hgt/2]);
      c.bounds = [[sw.lat, sw.lng], [ne.lat, ne.lng]];
    } else {
      if (!/^https:\/\//i.test(url)){ status(T("Bitte eine https-Adresse angeben.")); return; }
      if (k==="xyz" && !/\{z\}/.test(url)){ status(T("Die Kachel-Adresse braucht {z}, {x} und {y}.")); return; }
      c.url = url; if (k==="wms") c.layers = dlg.querySelector("#catLayers").value.trim();
      if (k==="wms" && !c.layers){ status(T("Bitte die WMS-Ebenen (layers) angeben.")); return; }
    }
    cat.custom.push(c); cat.overlays.push(c.id);
    if (m.type==="real"){ m.overlays = Object.assign({}, m.overlays, {[c.id]: true}); if (k==="image") aligning = c.id; }
    save(); applyOverlays(); renderLists(); renderCatalog();
    status(k==="image" ? T("Bild liegt auf der Karte. Mit den runden Ecken ausrichten.") : T("„{a}“ ist im Menü und eingeschaltet.", {a:c.name}), 5000);
    if (k==="image") dlg.close();
  };
}

function buildMap(){
  if (map){ map.remove(); map = null; legendCtl = null; alignCtl = null; }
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
      status(T("Diese Fantasy-Karte hat noch kein Bild – „Bild laden“ in der Seitenleiste."), 5000);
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
  return L.divIcon({className:"pin"+(sel?" sel":""), html:`<div class="p" style="background:${col(p.color,"#111")}"></div>`, iconSize:[22,22], iconAnchor:[6,20]});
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
    if (l.label) line.bindTooltip(esc(l.label), {permanent:true, direction:"center", className:"lbl"});
    line.on("click", e=>{ L.DomEvent.stop(e); if (tool==="select") select("link", l.id); });
  }
  for (const r of m.routes){
    const isSel = selected && selected.type==="route" && selected.id===r.id;
    const line = L.polyline(r.points, {color:r.color||"#8a3b00", weight:isSel?6:4, opacity:.9}).addTo(layers.routes);
    const km = pathKm(r.points);
    line.bindTooltip(`${esc(r.name)} · ${fmtKm(km)}`, {sticky:true, className:"lbl"});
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
    mk.bindTooltip(esc(p.name), {permanent:true, direction:"right", offset:[8,-10], className:"lbl"});
    mk.on("click", e=>{ L.DomEvent.stop(e); onPlaceClick(p); });
    mk.on("dragend", e=>{ const ll = e.target.getLatLng(); p.lat=ll.lat; p.lng=ll.lng; save(); renderAll(); });
  }
}
// Namen und Farben können aus fremden, geteilten Dateien stammen: vor dem Einsetzen in HTML immer esc() bzw. col()
function col(c, d="#999"){ return /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(c||"") ? c : d; }
function esc(s){ return String(s??"").replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }

function renderLists(){
  const m = curMap();
  const pl = document.getElementById("placeList");
  pl.innerHTML = m.places.length ? "" : `<li class="empty">${T("Noch keine Orte – Werkzeug „Ort setzen“.")}</li>`;
  for (const p of m.places){
    const li = document.createElement("li");
    if (selected && selected.type==="place" && selected.id===p.id) li.className="sel";
    li.innerHTML = `<span class="dot" style="background:${col(p.color)}"></span>${esc(p.name)}`;
    li.onclick = ()=>{ select("place", p.id); map.panTo([p.lat,p.lng]); };
    pl.appendChild(li);
  }
  const rl = document.getElementById("routeList");
  rl.innerHTML = m.routes.length ? "" : `<li class="empty">${T("Noch keine Wege – Werkzeug „Weg zeichnen“.")}</li>`;
  for (const r of m.routes){
    const li = document.createElement("li");
    if (selected && selected.type==="route" && selected.id===r.id) li.className="sel";
    const est = estimate(pathKm(r.points) ?? 0, r.mode, r.terrain);
    li.innerHTML = `<span class="dot" style="background:${col(r.color)}"></span>${esc(r.name)}<span class="meta">${fmtKm(pathKm(r.points))}</span>`;
    li.title = fmtHours(est.hours);
    li.onclick = ()=>{ select("route", r.id); map.fitBounds(L.latLngBounds(r.points), {padding:[60,60], maxZoom: map.getZoom()}); };
    rl.appendChild(li);
  }
  const ll = document.getElementById("linkList");
  ll.innerHTML = m.links.length ? "" : `<li class="empty">${T("Noch keine Verknüpfungen – Werkzeug „Verknüpfen“.")}</li>`;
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
    li.innerHTML = `<span class="dot" style="background:${col(l.color)}"></span>${esc(l.name)}`;
    li.onclick = ()=>{ pendingRef = (pendingRef && pendingRef.id===l.id) ? null : l; setTool("place"); renderLists(); if (pendingRef) status(T("Auf die Karte klicken, um „{a}“ zu setzen.", {a:l.name})); };
    ul.appendChild(li);
  }
  // Kartenauswahl + Optionen
  const sel = document.getElementById("mapSel"); sel.innerHTML = "";
  for (const mm of data.maps){ const o = document.createElement("option"); o.value=mm.id; o.textContent = `${mm.name} · ${T(mm.type==="real"?"echte Welt":"Fantasy")}`; if (mm.id===data.activeMap) o.selected=true; sel.appendChild(o); }
  const mo = document.getElementById("mapOpts");
  if (m.type==="real"){
    const shownBases = Object.entries(BASES).filter(([k])=>catalog().bases.includes(k) || k===m.base);
    mo.innerHTML = `<select id="baseSel" style="flex:1">${shownBases.map(([k,b])=>`<option value="${k}" ${m.base===k?"selected":""}>${b.name}</option>`).join("")}</select>
      <label style="font:12px var(--sans);display:flex;gap:4px;align-items:center;white-space:nowrap"><input type="checkbox" id="grayChk" ${data.settings.gray?"checked":""}>${T("Graustufen")}</label>`;
    document.getElementById("baseSel").onchange = e=>{ m.base = e.target.value; save(); buildMap(); };
    document.getElementById("grayChk").onchange = e=>{ data.settings.gray = e.target.checked; save(); document.getElementById("mapwrap").classList.toggle("gray", e.target.checked); };
  }
  const oo = document.getElementById("overlayOpts");
  if (m.type!=="real"){ oo.innerHTML = ""; }
  else {
    let html = "", grp = null;
    const ALL = allOverlays(), picked = new Set(catalog().overlays);
    const shown = Object.entries(ALL).filter(([id])=>picked.has(id) || (m.overlays && m.overlays[id]));
    for (const [id,o] of shown){
      if (o.group!==grp){ grp = o.group; html += `<div class="ovl-grp">${esc(grp)}</div>`; }
      const on = !!(m.overlays && m.overlays[id]);
      html += `<label class="ovl"><input type="checkbox" data-ovl="${esc(id)}" ${on?"checked":""}><span>${esc(o.name)}<small>${esc(o.note)}</small></span></label>`;
      if (on) html += `<div class="ovl-op"><span>${T("Deckkraft")}</span><input type="range" min="0.2" max="1" step="0.05" value="${esc(ovlOpacity(m,id))}" data-op="${esc(id)}" aria-label="${T("Deckkraft")} ${esc(o.name)}"></div>`;
      if (on && o.kind==="image") html += `<div class="ovl-op"><button class="btn ghost small" data-align="${esc(id)}">${T(aligning===id?"Ausrichten beenden":"Ausrichten")}</button></div>`;
    }
    html += `<button class="btn ghost small" id="catBtn" style="margin-top:8px">${T("Kartenkatalog …")}</button>`;
    if (Object.entries(ALL).some(([id,o])=>o.legend && m.overlays && m.overlays[id]))
      html += `<label class="ovl"><input type="checkbox" id="legendChk" ${data.settings.legend!==false?"checked":""}><span>${T("Legende anzeigen")}</span></label>`;
    oo.innerHTML = html;
    oo.querySelectorAll("input[data-ovl]").forEach(cb=>cb.onchange = e=>{
      m.overlays = Object.assign({}, m.overlays, {[cb.dataset.ovl]: e.target.checked});
      save(); applyOverlays(); renderLists();
    });
    oo.querySelectorAll("input[data-op]").forEach(r=>{
      r.oninput = e=>{ const l = overlayLayers[r.dataset.op]; l && l.setOpacity(+e.target.value); };
      r.onchange = e=>{ m.overlayOpacity = Object.assign({}, m.overlayOpacity, {[r.dataset.op]: +e.target.value}); save(); };
    });
    oo.querySelectorAll("button[data-align]").forEach(b=>b.onclick = ()=>{ aligning = aligning===b.dataset.align ? null : b.dataset.align; applyOverlays(); renderLists(); if (aligning) status(T("Die beiden runden Ecken ziehen, bis das Bild passt."), 5000); });
    document.getElementById("catBtn").onclick = openCatalog;
    const lc = document.getElementById("legendChk");
    if (lc) lc.onchange = e=>{ data.settings.legend = e.target.checked; save(); renderLegend(); };
  }
  if (m.type!=="real"){
    mo.innerHTML = `<button class="btn ghost small" id="imgBtn">${T(m.image?"Bild ersetzen":"Bild laden")}</button>
      <span class="hint" style="margin:0">${m.scale?T("1 Einheit = {a}", {a:fmtKm(m.scale.kmPerUnit)}):T("Maßstab fehlt")}</span>`;
    document.getElementById("imgBtn").onclick = ()=>document.getElementById("fileImage").click();
  }
  mo.insertAdjacentHTML("beforeend", `<button class="btn ghost small" id="renMap" title="${T("Karte umbenennen")}">✎</button><button class="btn ghost small" id="delMap" title="${T("Karte löschen")}">✕</button>`);
  document.getElementById("renMap").onclick = ()=>{ select("map", m.id); };
  document.getElementById("delMap").onclick = ()=>{
    if (data.maps.length<2){ status(T("Die letzte Karte kann nicht gelöscht werden.")); return; }
    if (!confirmInline("delMap", T("Karte wirklich löschen?"))) return;
    data.maps = data.maps.filter(x=>x.id!==m.id); data.activeMap = data.maps[0].id; selected=null; save(); buildMap();
  };
  document.getElementById("hoursPerDay").value = data.settings.hoursPerDay;
}
/* Zweimal klicken statt confirm()-Dialog */
const armed = {};
function confirmInline(key, msg){
  if (armed[key] && Date.now()-armed[key] < 3000){ delete armed[key]; return true; }
  armed[key] = Date.now(); status(msg + " " + T("Zum Bestätigen noch einmal klicken."), 3000); return false;
}

function modeOptions(sel){ return MODES.map(m=>`<option value="${m.id}" ${m.id===sel?"selected":""}>${m.name} (${num(m.kmh)} km/h)</option>`).join(""); }
function terrOptions(sel){ return TERRAIN.map(t=>`<option value="${t.id}" ${t.id===sel?"selected":""}>${t.name}${t.f<1?` (× ${num(t.f)})`:""}</option>`).join(""); }
function colorOptions(sel){ return COLORS.map(c=>`<option value="${c}" ${c===sel?"selected":""} style="background:${c};color:#fff">${c}</option>`).join(""); }

function estimateBlock(km, modeId, terrId){
  if (km==null) return `<div class="estimate">${T("Länge unbekannt – zuerst mit „Maßstab“ festlegen, wie groß die Karte ist.")}</div>`;
  const e = estimate(km, modeId, terrId);
  const rows = MODES.map(m=>{ const x = estimate(km, m.id, terrId); return `<tr class="${m.id===modeId?"cur":""}"><td>${m.name}</td><td>${fmtHours(x.hours).replace(/ · .*/,"")}</td></tr>`; }).join("");
  return `<div class="estimate">${T("Länge")} <b>${fmtKm(km)}</b><br>${T("Reisezeit")} <b>${fmtHours(e.hours)}</b>
    ${e.kmh?`<div class="hint" style="margin-top:2px">≈ ${num(e.kmh.toFixed(1))} km/h ${T("effektiv")}</div>`:""}
    ${e.warn?`<div class="warn">${esc(e.warn)}</div>`:""}
    <details style="margin-top:6px"><summary class="hint" style="cursor:pointer">${T("Vergleich aller Fortbewegungsarten (gleiches Gelände)")}</summary><table class="cmp">${rows}</table></details></div>`;
}

function renderDetail(){
  const d = document.getElementById("detail");
  const m = curMap();
  if (!selected){ d.hidden = true; d.innerHTML=""; return; }
  d.hidden = false;
  if (selected.type==="place"){
    const p = m.places.find(x=>x.id===selected.id); if (!p){ selected=null; return renderDetail(); }
    const refOpts = `<option value="">${T("– kein Projekt-Ort –")}</option>` + projectLocations.map(l=>`<option value="${esc(l.id)}" ${p.ref===l.id?"selected":""}>${esc(l.name)}</option>`).join("") + (p.ref && !projectLocations.find(l=>l.id===p.ref) ? `<option value="${esc(p.ref)}" selected>${esc(p.ref)}</option>`:"");
    d.innerHTML = `<h2>${T("Ort")}</h2>
      <label class="f">${T("Name")}</label><input type="text" id="dName" value="${esc(p.name)}">
      <label class="f">${T("Verknüpft mit Ort im Projekt")}</label><select id="dRef">${refOpts}</select>
      <label class="f">${T("Farbe")}</label><select id="dColor">${colorOptions(p.color)}</select>
      <label class="f">${T("Notiz")}</label><textarea id="dNote">${esc(p.note||"")}</textarea>
      ${p.ref && projectLinks[p.ref] ? `<label class="f">${T("Figuren und Ereignisse hier")}</label><ul class="hint" style="margin:2px 0 6px;padding-left:18px">${projectLinks[p.ref].map(x=>`<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      <div class="hint">${m.type==="real"?`${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`:`x ${Math.round(p.lng)}, y ${Math.round(p.lat)}`} · ${T("zum Verschieben ziehen")}</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dLink">${T("Verknüpfen mit …")}</button>${p.ref && bridge && bridge.openEntity && projectLocations.find(l=>l.id===p.ref) ? `<button class="btn ghost small" id="dOpen">${T("Im Projekt öffnen")}</button>`:""}<button class="btn ghost small" id="dDel">${T("Löschen")}</button></div>`;
    bind("dName","input", v=>{ p.name=v; renderLayers(); renderLists(); });
    bind("dRef","change", v=>{ p.ref=v; const l = projectLocations.find(x=>x.id===v); if (l && (!p.name || p.name===T("Neuer Ort"))){ p.name=l.name; } renderAll(); });
    bind("dColor","change", v=>{ p.color=v; renderLayers(); renderLists(); });
    bind("dNote","input", v=>{ p.note=v; });
    document.getElementById("dLink").onclick = ()=>{ setTool("link"); draft = {kind:"link", from:p.id}; status(T("Jetzt den zweiten Ort anklicken.")); };
    const dOpen = document.getElementById("dOpen"); if (dOpen) dOpen.onclick = ()=>bridge.openEntity(p.ref);
    document.getElementById("dDel").onclick = ()=>{ if (!confirmInline("dDel"+p.id, T("Ort löschen?"))) return; m.places = m.places.filter(x=>x!==p); m.links = m.links.filter(l=>l.from!==p.id && l.to!==p.id); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="route"){
    const r = m.routes.find(x=>x.id===selected.id); if (!r){ selected=null; return renderDetail(); }
    const km = pathKm(r.points);
    d.innerHTML = `<h2>${T("Weg")}</h2>
      <label class="f">${T("Name")}</label><input type="text" id="dName" value="${esc(r.name)}">
      <label class="f">${T("Fortbewegungsmittel")}</label><select id="dMode">${modeOptions(r.mode)}</select>
      <label class="f">${T("Gelände / Zugänglichkeit")}</label><select id="dTerr">${terrOptions(r.terrain)}</select>
      <div id="dEst">${estimateBlock(km, r.mode, r.terrain)}</div>
      <label class="f">${T("Farbe")}</label><select id="dColor">${colorOptions(r.color)}</select>
      <label class="f">${T("Notiz")}</label><textarea id="dNote">${esc(r.note||"")}</textarea>
      <div class="hint">${T("{a} Punkte · Punkte ziehen zum Ändern, Rechtsklick auf Punkt entfernt ihn", {a:r.points.length})}</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dRev">${T("Richtung umkehren")}</button><button class="btn ghost small" id="dDel">${T("Löschen")}</button></div>`;
    const upd = ()=>{ document.getElementById("dEst").innerHTML = estimateBlock(pathKm(r.points), r.mode, r.terrain); renderLists(); };
    bind("dName","input", v=>{ r.name=v; renderLists(); });
    bind("dMode","change", v=>{ r.mode=v; r.terrain = fitTerrain(v, r.terrain); document.getElementById("dTerr").value = r.terrain; upd(); });
    bind("dTerr","change", v=>{ r.terrain=v; upd(); });
    bind("dColor","change", v=>{ r.color=v; renderLayers(); renderLists(); });
    bind("dNote","input", v=>{ r.note=v; });
    document.getElementById("dRev").onclick = ()=>{ r.points.reverse(); save(); renderAll(); };
    document.getElementById("dDel").onclick = ()=>{ if (!confirmInline("dDel"+r.id, T("Weg löschen?"))) return; m.routes = m.routes.filter(x=>x!==r); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="link"){
    const l = m.links.find(x=>x.id===selected.id); if (!l){ selected=null; return renderDetail(); }
    const a = m.places.find(p=>p.id===l.from), b = m.places.find(p=>p.id===l.to);
    const km = distKm([a.lat,a.lng],[b.lat,b.lng]);
    d.innerHTML = `<h2>${T("Verknüpfung")}</h2>
      <div style="font-size:15px">${esc(a.name)} ↔ ${esc(b.name)}</div>
      <label class="f">${T("Beschriftung (z. B. Beziehung, Spur, Motiv)")}</label><input type="text" id="dLabel" value="${esc(l.label||"")}">
      <div class="hint">${T("Luftlinie")} ${fmtKm(km)}</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost small" id="dToRoute">${T("Als Weg übernehmen")}</button><button class="btn ghost small" id="dDel">${T("Löschen")}</button></div>`;
    bind("dLabel","input", v=>{ l.label=v; renderLayers(); renderLists(); });
    document.getElementById("dToRoute").onclick = ()=>{ const r = newRoute([[a.lat,a.lng],[b.lat,b.lng]], `${a.name} → ${b.name}`); select("route", r.id); };
    document.getElementById("dDel").onclick = ()=>{ if (!confirmInline("dDel"+l.id, T("Verknüpfung löschen?"))) return; m.links = m.links.filter(x=>x!==l); selected=null; save(); renderAll(); };
  }
  else if (selected.type==="map"){
    d.innerHTML = `<h2>${T("Karte")}</h2><label class="f">${T("Name")}</label><input type="text" id="dName" value="${esc(m.name)}">`;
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
  if (t==="scale" && curMap().type!=="fantasy"){ status(T("Echte Karten haben ihren Maßstab schon.")); return; }
  if (t!=="place") pendingRef = null;
  tool = t; draft = null; layers.draft && layers.draft.clearLayers();
  document.querySelectorAll(".tool").forEach(b=>b.classList.toggle("on", b.dataset.tool===t));
  document.getElementById("toolHint").textContent = T(HINTS[t]);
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
    const p = {id:uid("p"), ref:"", name:T("Neuer Ort"), lat:e.latlng.lat, lng:e.latlng.lng, color:COLORS[0], note:""};
    if (pendingRef){ p.ref = pendingRef.id; p.name = pendingRef.name; pendingRef = null; }
    m.places.push(p); save(); select("place", p.id);
    if (p.name===T("Neuer Ort")){ const n = document.getElementById("dName"); n && (n.focus(), n.select()); }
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
    if (!draft || draft.kind!=="link" || !draft.from){ draft = {kind:"link", from:p.id}; status(T("„{a}“ gewählt – jetzt den zweiten Ort anklicken.", {a:p.name})); return; }
    if (draft.from===p.id) return;
    const m = curMap();
    const exists = m.links.find(l=>(l.from===draft.from&&l.to===p.id)||(l.to===draft.from&&l.from===p.id));
    if (!exists){ const l = {id:uid("k"), from:draft.from, to:p.id, label:""}; m.links.push(l); save(); selected={type:"link", id:l.id}; }
    draft = {kind:"link"}; renderAll(); status(T("Verknüpft. Nächsten Ort anklicken oder Esc."));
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
        if (v>0 && units>0){ curMap().scale = {kmPerUnit: v/units}; save(); status(T("Maßstab gesetzt: {a} auf {b} Bildpunkte.", {a:fmtKm(v), b:Math.round(units)})); updateFantasyScale(); }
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
    box.innerHTML = `<div class="hint" style="margin:0">${T("Neuer Weg · {a} Punkte", {a:draft.points.length})}</div>
      <div class="big" id="liveKm">${fmtKm(km)}</div>
      <div class="row" style="margin-top:8px"><button class="btn primary small" id="mbDone" ${draft.points.length<2?"disabled":""}>${T("Fertig (Enter)")}</button><button class="btn ghost small" id="mbUndo">${T("Zurück")}</button><button class="btn ghost small" id="mbCancel">${T("Abbrechen")}</button></div>`;
    document.getElementById("mbDone").onclick = finishRoute;
  } else {
    box.innerHTML = `<div class="hint" style="margin:0">${T("Messen · {a} Pins", {a:draft.points.length})}</div>
      <div class="big" id="liveKm">${fmtKm(km)}</div>
      <label class="f">${T("Fortbewegungsmittel")}</label><select id="mbMode">${modeOptions(draft.mode)}</select>
      <label class="f">${T("Gelände / Zugänglichkeit")}</label><select id="mbTerr">${terrOptions(draft.terrain)}</select>
      <div id="mbEst">${draft.points.length>1 ? estimateBlock(km, draft.mode, draft.terrain) : ""}</div>
      <div class="row" style="margin-top:8px"><button class="btn primary small" id="mbSave" ${draft.points.length<2?"disabled":""}>${T("Als Weg speichern")}</button><button class="btn ghost small" id="mbUndo">${T("Zurück")}</button><button class="btn ghost small" id="mbCancel">${T("Neu")}</button></div>`;
    document.getElementById("mbMode").onchange = e=>{ draft.mode = e.target.value; draft.terrain = fitTerrain(draft.mode, draft.terrain); renderMeasureBox(); };
    document.getElementById("mbTerr").onchange = e=>{ draft.terrain = e.target.value; renderMeasureBox(); };
    document.getElementById("mbSave").onclick = ()=>{ const r = newRoute(draft.points.slice(), T("Gemessener Weg"), draft.mode, draft.terrain); setTool("select"); select("route", r.id); };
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
  if (pts.length<2){ status(T("Ein Weg braucht mindestens zwei Punkte.")); return; }
  const m = curMap();
  const near = pt => m.places.find(p=>Math.abs(p.lat-pt[0])<1e-9 && Math.abs(p.lng-pt[1])<1e-9);
  const a = near(pts[0]), b = near(pts[pts.length-1]);
  const r = newRoute(pts, a&&b ? `${a.name} → ${b.name}` : `${T("Weg")} ${m.routes.length+1}`);
  setTool("select"); select("route", r.id);
}

function updateFantasyScale(){
  const el = document.getElementById("fantasyScale"); const m = curMap();
  if (m.type!=="fantasy"){ el.style.display="none"; return; }
  el.style.display="block";
  el.textContent = m.scale ? T("Maßstab: 100 Bildpunkte = {a}", {a:fmtKm(m.scale.kmPerUnit*100)}) : T("Kein Maßstab – Werkzeug „Maßstab“");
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
  document.getElementById("newName").value = T("Neue Karte");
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
  const m = {id:uid("m"), name: document.getElementById("newName").value || T("Neue Karte"), type:kind, places:[], links:[], routes:[]};
  if (kind==="real"){ m.base="osm"; const c = map.getCenter(); m.center = curMap().type==="real" ? [c.lat,c.lng] : [50,10]; m.zoom = curMap().type==="real" ? map.getZoom() : 6; }
  else {
    const f = document.getElementById("newImage").files[0];
    if (f){ try{ m.image = await readImage(f); }catch(e){ status(T("Das Bild konnte nicht gelesen werden.")); } }
  }
  data.maps.push(m); data.activeMap = m.id; selected=null; save(); setTool(kind==="fantasy" && m.image ? "scale" : "select"); buildMap();
  if (kind==="fantasy" && m.image) status(T("Jetzt den Maßstab festlegen: zwei Punkte mit bekannter Entfernung anklicken."), 6000);
});
document.getElementById("fileImage").onchange = async e=>{
  const f = e.target.files[0]; if (!f) return;
  try{ curMap().image = await readImage(f); curMap().center=null; save(); buildMap(); status(T("Bild geladen. Maßstab bei Bedarf neu setzen.")); }
  catch(err){ status(T("Das Bild konnte nicht gelesen werden.")); }
  e.target.value="";
};
document.getElementById("mapSel").onchange = e=>{ data.activeMap = e.target.value; selected=null; save(); setTool("select"); buildMap(); };

/* ---------- Projekt / Import / Export ---------- */
function takeProject(pj){
  const locs = (pj.entities||[]).filter(x=>x.type==="location").map(x=>({id:x.id, name:x.name, color:x.color}));
  if (!locs.length){ status(T("In der Datei wurden keine Orte gefunden.")); return; }
  projectLocations = locs; takeLinks(pj);
  // Namen verknüpfter Orte aktualisieren
  for (const mm of data.maps) for (const p of mm.places){ const l = locs.find(x=>x.id===p.ref); if (l) p.name = p.name || l.name; }
  save(); renderAll(); status(T("{a} Orte aus dem Projekt übernommen.", {a:locs.length}));
}
document.getElementById("loadProject").onclick = async ()=>{
  if (bridge && bridge.loadProject){ try{ takeProject(await bridge.loadProject()); return; }catch(e){ console.warn(e); } }
  document.getElementById("fileProject").click();
};
document.getElementById("fileProject").onchange = async e=>{
  const f = e.target.files[0]; if (!f) return;
  try{ takeProject(JSON.parse(await f.text())); }catch(err){ status(T("projekt.json konnte nicht gelesen werden.")); }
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
  try{ data = normalize(JSON.parse(await f.text())); selected=null; save(); setTool("select"); buildMap(); status(T("Karte importiert.")); }
  catch(err){ status(T("Die Datei ist keine gültige karte.json.")); }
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
  if (bridge && bridge.loadProject){ try{ const pj = await bridge.loadProject(); projectLocations = (pj.entities||[]).filter(x=>x.type==="location").map(x=>({id:x.id,name:x.name,color:x.color})); takeLinks(pj); }catch(e){} }

  buildMap();
  setTool("select");
  // Ladehinweis erst ausblenden, wenn die ersten Kacheln da sind (höchstens 4 s warten)
  const hideLoading = ()=>{ const l = document.getElementById("loading"); if (l) l.hidden = true; };
  if (baseLayer && baseLayer.once){ baseLayer.once("load", hideLoading); setTimeout(hideLoading, 4000); } else hideLoading();
})();
