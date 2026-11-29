// Shared 3D helpers: the renderer, drawn textures, ball skins and small utilities.
import * as THREE from '../vendor/three.min.js';
export { THREE };

export function createRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}

export function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = o.aniso ?? 4;
  if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.repeat[0], o.repeat[1]); }
  return t;
}

// Vertical gradient, first colour at the top.
export function gradientTex(stops, h = 256) {
  return canvasTex(4, h, (g, w, hh) => {
    const grd = g.createLinearGradient(0, 0, 0, hh);
    stops.forEach((c, i) => grd.addColorStop(Array.isArray(c) ? c[0] : i / (stops.length - 1), Array.isArray(c) ? c[1] : c));
    g.fillStyle = grd; g.fillRect(0, 0, w, hh);
  }, { aniso: 1 });
}

let _glow = null;
export function glowTex() {
  if (_glow) return _glow;
  _glow = canvasTex(128, 128, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.45)');
    grd.addColorStop(0.7, 'rgba(255,255,255,.1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
  }, { srgb: false });
  return _glow;
}

let _blob = null;
export function blobTex() {
  if (_blob) return _blob;
  _blob = canvasTex(64, 64, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(0,0,0,.55)'); grd.addColorStop(0.6, 'rgba(0,0,0,.25)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
  }, { srgb: false });
  return _blob;
}

const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif';

export function emojiTex(str, size = 256) {
  return canvasTex(size, size, (g, w) => {
    g.font = `${Math.round(w * 0.78)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(str, w / 2, w * 0.54);
  });
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ---- ball skins ----------------------------------------------------------
// Each skin is drawn as a 512x256 map wrapped around a sphere.
const SKIN_DRAW = {
  basket(g, w, h) {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#ff9a3c'); grd.addColorStop(0.55, '#f47a1f'); grd.addColorStop(1, '#c9550f');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(90,35,0,.16)';
    for (let i = 0; i < 2600; i++) g.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6);
    g.strokeStyle = '#2a1508'; g.lineWidth = 6; g.lineCap = 'round';
    line(g, 0, h / 2, w, h / 2);
    for (const u of [0.002, 0.5, 0.998]) line(g, u * w, 0, u * w, h);
    for (const [u0, s] of [[0.25, -1], [0.75, 1]]) {
      g.beginPath();
      for (let i = 0; i <= 40; i++) { const v = i / 40; const u = u0 + s * 0.12 * Math.cos(Math.PI * (v - 0.5)); g.lineTo(u * w, v * h); }
      g.stroke();
    }
  },
  beach(g, w, h) {
    const cols = ['#ff4d4d', '#ffffff', '#ffd23f', '#ffffff', '#2f9bff', '#ffffff'];
    cols.forEach((c, i) => { g.fillStyle = c; g.fillRect((i * w) / 6, 0, w / 6 + 1, h); });
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h * 0.09); g.fillRect(0, h * 0.91, w, h * 0.09);
  },
  marble(g, w, h) {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#3b6cff'); grd.addColorStop(0.5, '#8a5cff'); grd.addColorStop(1, '#27d3c3');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const ribbons = ['rgba(255,255,255,.85)', 'rgba(255,214,90,.9)', 'rgba(255,110,190,.85)'];
    ribbons.forEach((c, k) => {
      g.strokeStyle = c; g.lineWidth = 16 - k * 3;
      g.beginPath();
      for (let x = -10; x <= w + 10; x += 6) g.lineTo(x, h * (0.3 + 0.2 * k) + Math.sin((x / w) * Math.PI * 4 + k * 1.7) * h * 0.14);
      g.stroke();
    });
  },
  earth(g, w, h, globeCanvas) {
    if (globeCanvas) { g.drawImage(globeCanvas, 0, 0, w, h); return; }
    g.fillStyle = '#1f7fe0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#69db7c';
    for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(Math.random() * w, h * (0.2 + Math.random() * 0.6), 30 + Math.random() * 50, 18 + Math.random() * 26, Math.random() * 3, 0, 7); g.fill(); }
  },
  soccer(g, w, h) {
    g.fillStyle = '#fafafa'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16181d';
    g.fillRect(0, 0, w, h * 0.085); g.fillRect(0, h * 0.915, w, h * 0.085);
    const lat = 26.57;
    for (let k = 0; k < 5; k++) { spot(g, w, h, k * 72 - 180 + 36, lat, 17); spot(g, w, h, k * 72 - 180, -lat, 17); }
    g.strokeStyle = 'rgba(22,24,29,.5)'; g.lineWidth = 2.5;
    for (let k = 0; k < 5; k++) {
      const a = toXY(w, h, k * 72 - 180 + 36, lat), b = toXY(w, h, k * 72 - 180, -lat), c = toXY(w, h, k * 72 - 180 + 72, -lat);
      line(g, a[0], a[1], b[0], b[1]); line(g, a[0], a[1], c[0], c[1]);
    }
  },
  tennis(g, w, h) {
    g.fillStyle = '#cfe933'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.14)';
    for (let i = 0; i < 1500; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 1);
    g.strokeStyle = '#ffffff'; g.lineWidth = 11;
    g.beginPath();
    for (let x = 0; x <= w; x += 4) g.lineTo(x, h / 2 + Math.sin((x / w) * Math.PI * 4) * h * 0.27);
    g.stroke();
  },
  star(g, w, h) {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#7b4dff'); grd.addColorStop(1, '#4527c9');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd84a';
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 22; i++) {
      const lat = (rnd() - 0.5) * 140, lon = rnd() * 360 - 180;
      const [x, y] = toXY(w, h, lon, lat); const r = 9 + rnd() * 9; const st = 1 / Math.max(0.3, Math.cos((lat * Math.PI) / 180));
      g.save(); g.translate(x, y); g.scale(st, 1); starPath(g, r); g.fill(); g.restore();
    }
  },
  eight(g, w, h) {
    g.fillStyle = '#14b8a6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0e8f82'; g.fillRect(0, 0, w, h * 0.2); g.fillRect(0, h * 0.8, w, h * 0.2);
    const cols = ['#ffd23f', '#ff6b6b', '#4dabf7', '#b197fc', '#ffa94d', '#69db7c', '#f783ac', '#ffffff'];
    for (let i = 0; i < 8; i++) {
      const x = ((i + 0.5) * w) / 8, y = h / 2;
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, 25, 0, 7); g.fill();
      g.fillStyle = cols[i] === '#ffffff' ? '#16181d' : cols[i];
      g.font = `900 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x, y + 2);
    }
  },
  rainbow(g, w, h) {
    const cols = ['#ff4d4d', '#ff9f1c', '#ffd23f', '#4cd964', '#29c4ff', '#5d5fef', '#b56cff'];
    for (let i = 0; i < 14; i++) { g.fillStyle = cols[i % 7]; g.fillRect((i * w) / 14, 0, w / 14 + 1, h); }
  },
  gold(g, w, h) {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#ffe48a'); grd.addColorStop(0.5, '#f5b400'); grd.addColorStop(1, '#ffe9a3');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.2, 0, 7); g.fill(); }
  },
};

function line(g, x0, y0, x1, y1) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
function toXY(w, h, lon, lat) { return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h]; }
function spot(g, w, h, lon, lat, r) {
  const [x, y] = toXY(w, h, lon, lat); const st = 1 / Math.cos((lat * Math.PI) / 180);
  for (const dx of [-w, 0, w]) { g.beginPath(); g.ellipse(x + dx, y, r * st, r, 0, 0, 7); g.fill(); }
}
function starPath(g, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.45 : r; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  g.closePath();
}

const SKIN_MAT = {
  basket: { roughness: 0.62, metalness: 0 }, beach: { roughness: 0.3, metalness: 0 }, marble: { roughness: 0.12, metalness: 0.1 },
  earth: { roughness: 0.5, metalness: 0 }, soccer: { roughness: 0.4, metalness: 0 }, tennis: { roughness: 0.9, metalness: 0 },
  star: { roughness: 0.3, metalness: 0.1 }, eight: { roughness: 0.25, metalness: 0 }, rainbow: { roughness: 0.3, metalness: 0 },
  gold: { roughness: 0.22, metalness: 0.85 },
};

export function skinTexture(id, globeCanvas) {
  const draw = SKIN_DRAW[id] || SKIN_DRAW.basket;
  return canvasTex(512, 256, (g, w, h) => draw(g, w, h, globeCanvas), { aniso: 8 });
}

export function skinMaterial(id, globeCanvas) {
  return new THREE.MeshStandardMaterial({ map: skinTexture(id, globeCanvas), ...(SKIN_MAT[id] || SKIN_MAT.basket) });
}

// A small picture of a ball skin for menus (a plain 2D canvas, not WebGL).
export function skinIcon(id, size = 96, globeCanvas) {
  const src = document.createElement('canvas'); src.width = 512; src.height = 256;
  (SKIN_DRAW[id] || SKIN_DRAW.basket)(src.getContext('2d'), 512, 256, globeCanvas);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const r = size / 2;
  g.save(); g.beginPath(); g.arc(r, r, r - 1, 0, 7); g.clip();
  // show the middle part of the map so it reads like the front of the ball
  g.drawImage(src, 128, 16, 224, 224, 0, 0, size, size);
  const sh = g.createRadialGradient(r * 0.7, r * 0.6, r * 0.1, r, r, r);
  sh.addColorStop(0, 'rgba(255,255,255,.35)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,30,.4)');
  g.fillStyle = sh; g.fillRect(0, 0, size, size); g.restore();
  return c;
}

export function disposeTree(obj) {
  obj.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      for (const k of ['map', 'alphaMap', 'emissiveMap']) if (m[k] && m[k] !== _glow && m[k] !== _blob) m[k].dispose();
      m.dispose();
    }
  });
}

export const ease = {
  out: t => 1 - (1 - t) * (1 - t),
  inOut: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outBack: t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  outCubic: t => 1 - Math.pow(1 - t, 3),
};

// World position -> pixel position on screen (for 2D effects placed over 3D things).
const _v = new THREE.Vector3();
export function toScreen(camera, x, y, z, w, h) {
  _v.set(x, y, z).project(camera);
  return { x: (_v.x * 0.5 + 0.5) * w, y: (-_v.y * 0.5 + 0.5) * h, behind: _v.z > 1 };
}
