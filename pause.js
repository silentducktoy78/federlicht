// Federlicht – Pausenscreen: die Feder, aus der Nullen aufsteigen und wieder verschwinden.
// Maus oder Finger ziehen Wellen durch das Bild wie durch eine Wasserfläche.
// Das Bild rechnet WebGL; ohne WebGL bleibt die Feder als ruhendes Bild stehen.
import { t, locale } from './i18n.js';
import { state } from './store.js';
import { h, icon } from './ui.js';
import { cornerMenu, openCorner, closeCorner, legalLinks } from './contact.js';
import { pauseSession, resumeSession } from './session.js';

let root = null, water = null, tick = 0, since = 0, back = null, frozen = [];
export const pauseOpen = () => !!root;

// demo: Beispielprojekt, dort öffnet sich das Kaffee-Fenster nicht von selbst
export function openPause({ save, demo }) {
  if (root) return;
  since = Date.now(); pauseSession();
  back = keepPlace();
  const img = h('img', { src: 'img/feder-binaer.webp', width: 1774, height: 887, alt: '' });
  const time = h('div', { class: 'pz-time' });
  const still = h('input', { type: 'checkbox' });
  still.checked = state.settings.pauseStill ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const go = h('button', { onclick: closePause }, t('backToWriting'));
  root = h('div', { id: 'pause', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('pauseT') }, canvas,
    h('div', { class: 'pz-in' }, img,
      h('div', { class: 'pz-text' }, h('h2', { html: icon('coffee') }, h('span', {}, t('pauseT'))), time, go)),
    h('footer', { class: 'pz-foot' }, ...legalLinks(), h('label', { class: 'pz-still' }, still, t('pauseStill')), ...cornerMenu()));
  // Die App dahinter ruht: kein Tippen, kein Tabben
  frozen = [...document.body.children].filter(el => !['authbar', 'toast'].includes(el.id) && !el.inert);
  frozen.forEach(el => { el.inert = true; });
  document.body.append(root);
  if (!demo && !state.settings.coffeeShown) { state.settings.coffeeShown = true; save(); openCorner(); } // nur bei der ersten Pause
  root.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pz-panel, .pz-corner')) closeCorner(); });

  const showTime = () => {
    const min = Math.floor((Date.now() - since) / 60000);
    const at = new Date(since).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    time.textContent = t(min < 1 ? 'pauseSince' : 'pauseFor').replace('{t}', at).replace('{n}', min);
  };
  showTime(); tick = setInterval(showTime, 5000);
  window.addEventListener('keydown', onKey, true);

  const mine = root;
  img.decode().then(() => {
    if (root !== mine) return;                                   // schon wieder geschlossen
    water = startWater(root, canvas, img, still.checked);
  }).catch(() => { /* Bild fehlt: Pause geht auch ohne */ });
  still.addEventListener('change', () => { state.settings.pauseStill = still.checked; save(); if (water) water.still(still.checked); });
  go.focus({ preventScroll: true });
}

export function closePause() {
  if (!root) return;
  clearInterval(tick); window.removeEventListener('keydown', onKey, true);
  if (water) water.stop();
  root.remove(); root = water = null;
  frozen.forEach(el => { el.inert = false; }); frozen = [];
  resumeSession();
  back();
}

// Tasten gehören während der Pause nicht der App (F3, F5, Strg+K …)
function onKey(e) {
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); if (!closeCorner()) closePause(); }
  else if (['F2', 'F3', 'F5'].includes(e.key)) e.preventDefault();
}

// Schreibstelle merken und nach der Pause dorthin zurück
function keepPlace() {
  const el = document.activeElement, sel = getSelection();
  const r = sel.rangeCount && el && el.isContentEditable ? sel.getRangeAt(0).cloneRange() : null;
  return () => {
    if (!el || el === document.body || !el.isConnected) return;
    el.focus({ preventScroll: true });
    if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  };
}

// ---------- Wasserfläche ----------
const CELL = 6;                 // Kantenlänge einer Wasserzelle in CSS-Pixeln
const SHIFT = 26;               // größte Verschiebung des Bildes in CSS-Pixeln
const ZEROS = 22;

const VERT = `
attribute vec2 a; uniform vec2 size; uniform vec4 box; varying vec2 p;
void main() { p = box.xy + a * box.zw; vec2 c = p / size * 2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.); }`;
const HEAD = `
precision highp float;
varying vec2 p; uniform vec2 size; uniform sampler2D waves; uniform sampler2D pic; uniform vec3 ink;
vec2 shift() { vec4 w = texture2D(waves, p / size); return (vec2(w.r, w.a) * 255. - 128.) / 127.; }`;
// Papier und Feder; die Spitze wiegt sich langsam, starke Wellen verwischen den Strich
const FEATHER = HEAD + `
uniform vec4 at; uniform vec3 paper; uniform float time;
float draw(vec2 q) {
  vec2 u = (q - at.xy) / at.zw;
  u.y += sin(time * .5 - u.x * 2.4) * .014 * u.x * u.x;
  vec2 i = step(vec2(0.), u) * step(u, vec2(1.));
  return texture2D(pic, u).a * i.x * i.y;
}
void main() {
  vec2 d = shift(); vec2 q = p + d * ${SHIFT}.; vec2 b = d * 7.; vec2 n = vec2(-b.y, b.x) * .5;
  float a = draw(q) * .28 + (draw(q + b) + draw(q - b) + draw(q + n) + draw(q - n)) * .18;
  gl_FragColor = vec4(mix(paper, ink, a) + (d.x + d.y) * .055, 1.);
}`;
const ZERO = HEAD + `
uniform vec4 at; uniform float alpha; uniform float kind;
float draw(vec2 q) {
  vec2 u = (q - at.xy) / at.zw; vec2 i = step(vec2(0.), u) * step(u, vec2(1.));
  return texture2D(pic, vec2((u.x + kind) / 4., u.y)).a * i.x * i.y;
}
void main() {
  vec2 d = shift(); vec2 q = p + d * ${SHIFT}.; vec2 b = d * 7.;
  float a = (draw(q) + draw(q + b) + draw(q - b)) / 3. * alpha;
  gl_FragColor = vec4(ink * a, a);
}`;

// Vier von Hand wirkende Nullen, angeraut wie die Ziffern in der Zeichnung
function drawZeros() {
  const c = h('canvas', { width: 256, height: 128 }), x = c.getContext('2d');
  for (let k = 0; k < 4; k++) {
    const cx = k * 64 + 32;
    x.globalCompositeOperation = 'source-over'; x.lineWidth = 11 + (k % 2) * 2;
    x.beginPath(); x.roundRect(cx - 21, 14, 42, 100, 21); x.stroke();
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 70; i++) { x.beginPath(); x.arc(cx + (rnd(i, k) - .5) * 60, rnd(k + 9, i) * 128, .6 + rnd(i, k + 5) * 1.5, 0, 7); x.fill(); }
  }
  return c;
}
const rnd = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7 + 7.3) * 43758.5453; return s - Math.floor(s); };

function startWater(host, canvas, img, isStill) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = (frag) => {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
    gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    const u = {};
    for (let i = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(pr, i).name; u[n] = gl.getUniformLocation(pr, n); }
    return { pr, u };
  };
  const feather = program(FEATHER), zero = program(ZERO);
  if (!feather || !zero) return null;
  const texture = () => {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return x;
  };
  const upload = (tex, src) => { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
  const waveTex = texture(), featherTex = texture(), zeroTex = texture();
  upload(zeroTex, drawZeros());   // Maße sind Zweierpotenzen, daher sind Verkleinerungsstufen möglich
  gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const light = document.body.classList.contains('light');
  const paper = light ? [239, 236, 229] : [28, 28, 26], ink = light ? [21, 23, 24] : [218, 215, 205];
  const col = (loc, c) => gl.uniform3f(loc, c[0] / 255, c[1] / 255, c[2] / 255);

  let W = 0, H = 0, box = null, gw = 0, gh = 0, now, old, bytes, moving = false;
  function resize() {
    W = host.clientWidth; H = host.clientHeight; if (!W || !H) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); gl.viewport(0, 0, canvas.width, canvas.height);
    const r = img.getBoundingClientRect(), o = host.getBoundingClientRect();
    box = [r.left - o.left, r.top - o.top, r.width, r.height];
    // Feder in Anzeigegröße: verkleinert der Browser sauberer als die Grafikkarte
    const c = h('canvas', { width: Math.max(1, Math.round(r.width * dpr)), height: Math.max(1, Math.round(r.height * dpr)) }), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height); upload(featherTex, c);
    gw = Math.ceil(W / CELL); gh = Math.ceil(H / CELL);
    now = new Float32Array(gw * gh); old = new Float32Array(gw * gh); bytes = new Uint8Array(gw * gh * 2); moving = false;
    sendWaves();
  }
  // Wellengleichung auf einem groben Raster; am Rand laufen die Wellen aus
  function step() {
    let top = 0;
    for (let y = 1; y < gh - 1; y++) {
      const edgeY = Math.min(y, gh - 1 - y);
      for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
        const edge = Math.min(x, gw - 1 - x, edgeY), v = now[i];
        const n = (v + (v - old[i]) * .985 + .22 * (now[i - 1] + now[i + 1] + now[i - gw] + now[i + gw] - 4 * v)) * (edge < 6 ? .86 + edge * .022 : .994);
        old[i] = n; if (n > top) top = n; else if (-n > top) top = -n;
      }
    }
    [now, old] = [old, now];
    if (top < .004) { now.fill(0); old.fill(0); moving = false; }
  }
  function sendWaves() {
    const q = (v) => 128 + Math.max(-127, Math.min(127, Math.round(v * 127)));
    bytes.fill(128);
    if (moving) for (let y = 1; y < gh - 1; y++) for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) { bytes[i * 2] = q(now[i + 1] - now[i - 1]); bytes[i * 2 + 1] = q(now[i + gw] - now[i - gw]); }
    gl.bindTexture(gl.TEXTURE_2D, waveTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, gw, gh, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, bytes);
  }
  // Tropfen an einer Stelle; vorige und jetzige Höhe zugleich, damit er weich anläuft
  function drop(px, py, force) {
    const cx = px / CELL, cy = py / CELL, R = 7;
    for (let y = Math.max(1, Math.floor(cy - R)); y <= Math.min(gh - 2, cy + R); y++) for (let x = Math.max(1, Math.floor(cx - R)); x <= Math.min(gw - 2, cx + R); x++) {
      const f = force * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 7), i = y * gw + x;
      now[i] = Math.max(-2.5, Math.min(2.5, now[i] - f)); old[i] = Math.max(-2.5, Math.min(2.5, old[i] - f));
    }
    moving = true;
  }

  function draw(time) {
    gl.disable(gl.BLEND);
    const use = ({ pr, u }, tex) => {
      gl.useProgram(pr); gl.uniform2f(u.size, W, H); gl.uniform1i(u.waves, 0); gl.uniform1i(u.pic, 1); col(u.ink, ink);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, waveTex);
      return u;
    };
    let u = use(feather, featherTex);
    gl.uniform4f(u.box, 0, 0, W, H); gl.uniform4f(u.at, ...box); col(u.paper, paper); gl.uniform1f(u.time, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND); u = use(zero, zeroTex);
    for (let i = 0; i < ZEROS; i++) {
      // Jede Null lebt einige Sekunden, steigt langsam auf und erscheint danach woanders neu
      const life = 6 + rnd(i, 1) * 6, at = time / life + rnd(i, 2), n = Math.floor(at), a = at - n;
      const along = ((i * 7 + n * 5) % ZEROS + rnd(i, n + 11)) / ZEROS, side = (rnd(i, n + 23) - .5) * .4, big = .015 + rnd(i, n + 37) ** 2 * .017;
      const x = .5 + along * .46 + a * .035, y = .47 - along * .38 + side - a * .05;
      const zh = big * box[2] * 1.15, zw = zh / 2, zx = box[0] + x * box[2] - zw / 2, zy = box[1] + y * box[3] - zh / 2, m = SHIFT + 8;
      gl.uniform4f(u.at, zx, zy, zw, zh); gl.uniform4f(u.box, zx - m, zy - m, zw + 2 * m, zh + 2 * m);
      gl.uniform1f(u.alpha, Math.sin(Math.PI * a) ** 1.5 * .85); gl.uniform1f(u.kind, i % 4);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  let raf = 0, last = 0, clock = 60, rest = 0, dead = false;
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.1, last ? (ts - last) / 1000 : 0); last = ts; clock += dt;
    if (moving) { rest += dt; for (let n = 0; rest >= 1 / 60 && n < 4; n++) { rest -= 1 / 60; step(); } if (rest > .1) rest = 0; sendWaves(); }
    draw(clock);
  }
  function setStill(v) {
    isStill = v; cancelAnimationFrame(raf); raf = 0; last = 0; if (dead) return;
    if (v) { now.fill(0); old.fill(0); moving = false; sendWaves(); draw(clock); } // glatte Fläche statt eingefrorener Welle
    else raf = requestAnimationFrame(frame);
  }

  let px = 0, py = 0, has = false;
  const point = (e) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onMove = (e) => {
    if (isStill || dead) return;
    const [x, y] = point(e);
    if (has) {
      const way = Math.hypot(x - px, y - py), n = Math.min(40, Math.ceil(way / 10));
      for (let i = 1; i <= n; i++) drop(px + (x - px) * i / n, py + (y - py) * i / n, Math.min(.55, .1 + way * .014));
    }
    px = x; py = y; has = true;
  };
  const onDown = (e) => { if (isStill || dead || e.target.closest('button, label, a, .pz-panel')) return; [px, py] = point(e); has = true; drop(px, py, 1.3); };
  const onOut = () => { has = false; };
  host.addEventListener('pointermove', onMove); host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointerleave', onOut); host.addEventListener('pointercancel', onOut);
  // Grafikkarte weg (z. B. Tablet war im Ruhezustand): ruhendes Bild zeigen
  canvas.addEventListener('webglcontextlost', () => { dead = true; cancelAnimationFrame(raf); host.classList.remove('live'); });

  resize();
  const ro = new ResizeObserver(() => { if (dead) return; resize(); if (isStill) draw(clock); });
  ro.observe(host); ro.observe(img);
  draw(clock); host.classList.add('live'); setStill(isStill);
  return {
    still: setStill,
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
}
