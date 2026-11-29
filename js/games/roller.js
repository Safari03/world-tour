// Sky Roller: everything you see, hear and touch. The track, the rules and the ball's physics are in roller-sim.js.
// The ball rolls away from the player: the track runs along -z, so a spot s metres along it sits at z = -s.
import { THREE, canvasTex, glowTex, blobTex, emojiTex, roundRect, skinMaterial, disposeTree, toScreen, ease } from '../core/three-kit.js';
import { buildLights, buildScenery } from '../core/scenery.js';
import { ui, el, icon, makeHud } from '../core/ui.js';
import { fx } from '../core/fx.js';
import { audio } from '../core/audio.js';
import { flag } from '../core/tour.js';
import { clamp, lerp, makeRng } from '../core/rng.js';
import { R, RollerSim, makeLevel, guideAt, slideOff, introOf, BeatLock, COLOUR_NAMES } from './roller-sim.js';

const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, -apple-system, "Segoe UI", sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const GOLD = ['#ffd54a', '#fff3b0', '#ffffff', '#ffb020'];
const GEMS = ['#ff5d8f', '#ffd54a', '#4cd964', '#29c4ff', '#b56cff', '#ff9f1c'];
const CHEERS = ['Nice!', 'Great!', 'Super!', 'Wow!', 'Awesome!', 'Keep going!'];
const PAINT = ['#2f8cff', '#ffd21f', '#ff4fa3', '#35d07f'];      // the colours of a colour run: blue, yellow, pink, green
const ORB = 0.48;             // how big a coloured ball is, from its middle
const SEE = 215;              // how far ahead things are drawn, in metres; the haze hides the rest
const SEG = 60;               // the fixed floor is built in stretches this long
const ARCH = 3.5;             // how wide the arches over the track are, from the middle
const GAIN = 1.5;             // the ball moves this much further than the finger
const DOTS = 12;
// Where the camera sits behind the ball. Held upright the screen is tall, so it looks down from higher up.
const VIEW = { tall: { up: 6.4, back: 7.6, ahead: 7.5 }, wide: { up: 4.7, back: 7.3, ahead: 8.5 } };

const NEW = {
  gates: 'walls with gaps', lanes: 'holes in the floor', jump: 'jump pads', bridge: 'narrow bridges', movers: 'sliding blocks',
  zigzag: 'zigzag paths', bumpers: 'bouncy bumpers', ramp: 'ramps', ice: 'slippery ice', spinners: 'spinning arms',
  slide: 'sliding bridges', boost: 'speed pads', conveyor: 'moving floors', crumble: 'crumbling bridges',
  colours: 'color balls',
};

export function describe(idx, country) {
  const k = introOf(idx), goal = country && country.cap ? `Roll to ${country.cap}` : 'Roll to the finish';
  return (NEW[k] ? `New: ${NEW[k]}! ` : '') + `${goal} and win 3 stars`;
}

// blend two '#rrggbb' colours
function mix(a, b, k) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = s => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, k));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
const dark = c => { const p = parseInt(c.slice(1), 16); return ((p >> 16) & 255) + ((p >> 8) & 255) + (p & 255) < 330; };
// are two colours different enough to tell apart at a glance?
function far(a, b, d = 80) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  return Math.hypot(((pa >> 16) & 255) - ((pb >> 16) & 255), ((pa >> 8) & 255) - ((pb >> 8) & 255), (pa & 255) - (pb & 255)) > d;
}

// ---- building shapes ---------------------------------------------------------------------------
// A list of flat four-cornered faces that becomes one shape, so a whole stretch of track is drawn in one go.
class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  get empty() { return !this.i.length; }
  // corners go anticlockwise as seen from the side the face points to
  quad(a, b, c, d, n, ua = Z2, ub = Z2, uc = Z2, ud = Z2) {
    const k = this.p.length / 3;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let j = 0; j < 4; j++) this.n.push(n[0], n[1], n[2]);
    this.u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1], ud[0], ud[1]);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    return g;
  }
}
const Z2 = [0, 0];
const floorUV = (x, s) => [x / 6 + 0.5, s / 6];

// A piece of floor from s0 to s1 and x0 to x1. Its top is y0 high at the near end and y1 at the far end.
// The top goes into one list and the faces round it into another, because they are painted differently.
function slab(top, side, x0, x1, s0, s1, y0, y1, o = {}) {
  const th = o.thick ?? R.THICK, z0 = -s0, z1 = -s1, m = (y1 - y0) / (s1 - s0), nl = Math.hypot(1, m), uv = o.uv || floorUV;
  if (top) top.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [0, 1 / nl, m / nl], uv(x0, s0), uv(x1, s0), uv(x1, s1), uv(x0, s1));
  if (!side) return;
  const b0 = y0 - th, b1 = y1 - th;
  side.quad([x0, b0, z0], [x0, y0, z0], [x0, y1, z1], [x0, b1, z1], [-1, 0, 0], [0, 0], [0, 1], [1, 1], [1, 0]);
  side.quad([x1, b0, z0], [x1, b1, z1], [x1, y1, z1], [x1, y0, z0], [1, 0, 0], [0, 0], [1, 0], [1, 1], [0, 1]);
  side.quad([x0, b0, z0], [x1, b0, z0], [x1, y0, z0], [x0, y0, z0], [0, 0, 1], [0, 0], [1, 0], [1, 1], [0, 1]);
}

// a thin flat mark lying on the floor
function strip(buf, x0, x1, s0, s1, y0, y1 = y0) {
  buf.quad([x0, y0, -s0], [x1, y0, -s0], [x1, y1, -s1], [x0, y1, -s1], [0, 1, 0]);
}

// a box with soft corners, standing on the floor
function roundedBox(w, h, d, r = 0.16) {
  const bev = 0.07, hw = w / 2 - bev, hd = d / 2 - bev, rr = Math.max(0.02, Math.min(r, hw - 0.01, hd - 0.01));
  const sh = new THREE.Shape();
  sh.moveTo(-hw + rr, -hd);
  sh.lineTo(hw - rr, -hd); sh.absarc(hw - rr, -hd + rr, rr, -Math.PI / 2, 0, false);
  sh.lineTo(hw, hd - rr); sh.absarc(hw - rr, hd - rr, rr, 0, Math.PI / 2, false);
  sh.lineTo(-hw + rr, hd); sh.absarc(-hw + rr, hd - rr, rr, Math.PI / 2, Math.PI, false);
  sh.lineTo(-hw, -hd + rr); sh.absarc(-hw + rr, -hd + rr, rr, Math.PI, Math.PI * 1.5, false);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: h - bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 5 });
  geo.rotateX(-Math.PI / 2);                  // the flat shape is the footprint; its depth becomes the height
  return geo;
}

// a round shape turned on a lathe from a list of [how far out, how high] points, bottom first
const lathe = pts => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 28);

function starShape(r1, r2) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? r2 : r1, x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i) sh.lineTo(x, y); else sh.moveTo(x, y);
  }
  sh.closePath();
  return sh;
}

// ---- drawn surfaces ----------------------------------------------------------------------------
// The floor: one smooth colour, a lighter middle and soft arrows that point the way. No tiles and no grid.
function floorTex(theme) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = theme.track; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, 'rgba(0,0,24,.22)'); grd.addColorStop(0.22, 'rgba(0,0,24,0)'); grd.addColorStop(0.5, 'rgba(255,255,255,.1)');
    grd.addColorStop(0.78, 'rgba(0,0,24,0)'); grd.addColorStop(1, 'rgba(0,0,24,.22)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.17)'; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const y of [h * 0.25, h * 0.75]) { g.beginPath(); g.moveTo(w * 0.2, y + h * 0.1); g.lineTo(w * 0.5, y - h * 0.1); g.lineTo(w * 0.8, y + h * 0.1); g.stroke(); }
  }, { repeat: [1, 1], aniso: 8 });
}

function iceTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c4ecff'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (const [x, y, len] of [[36, 70, 46], [150, 44, 30], [196, 150, 52], [88, 176, 36], [30, 236, 26], [168, 236, 38]]) {
      g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + len * 0.6, y - len); g.stroke();
      g.strokeStyle = 'rgba(110,185,240,.45)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 13, y + 4); g.lineTo(x + 13 + len * 0.4, y + 4 - len * 0.66); g.stroke();
    }
  }, { repeat: [1, 1], aniso: 8 });
}

// The floor of a colour run: dark and plain, so the coloured balls stand out. No lines, no tiles and no grid.
function musicTex(theme) {
  return canvasTex(64, 8, (g, w, h) => {
    g.fillStyle = mix(theme.track, '#0a1030', 0.72); g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, 'rgba(0,0,24,.3)'); grd.addColorStop(0.5, 'rgba(255,255,255,.1)'); grd.addColorStop(1, 'rgba(0,0,24,.3)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { repeat: [1, 1], aniso: 8 });
}

// The player's ball while it carries a colour: that colour all over, with a lighter band so its roll can be seen.
function paintTex(color) {
  return canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.fillStyle = mix(color, '#ffffff', 0.6); g.fillRect(0, h * 0.4, w, h * 0.2);
    for (const x of [w * 0.25, w * 0.75]) { g.beginPath(); g.arc(x, h * 0.5, h * 0.21, 0, Math.PI * 2); g.fill(); }
  }, { aniso: 4 });
}

// the moving floor: arrows that point the way it pushes
function beltTex(theme) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = mix(theme.trackSide, '#0a1030', 0.5); g.fillRect(0, 0, w, h);
    g.strokeStyle = theme.edge; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(w * 0.3, h * 0.2); g.lineTo(w * 0.68, h * 0.5); g.lineTo(w * 0.3, h * 0.8); g.stroke();
  }, { repeat: [1, 1], aniso: 8 });
}

// the sliding floor: white, with an arrow that points both ways
function sliderTex(theme) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#f6f8ff'; g.fillRect(0, 0, w, h);
    g.strokeStyle = theme.track; g.lineWidth = 15; g.lineCap = 'round'; g.lineJoin = 'round';
    const y = h / 2;
    g.beginPath(); g.moveTo(w * 0.24, y); g.lineTo(w * 0.76, y); g.stroke();
    g.beginPath(); g.moveTo(w * 0.36, y - h * 0.13); g.lineTo(w * 0.22, y); g.lineTo(w * 0.36, y + h * 0.13); g.stroke();
    g.beginPath(); g.moveTo(w * 0.64, y - h * 0.13); g.lineTo(w * 0.78, y); g.lineTo(w * 0.64, y + h * 0.13); g.stroke();
  }, { repeat: [1, 1], aniso: 8 });
}

function crumbleTex(color) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.strokeStyle = mix(color, '#3a1c50', 0.55); g.lineWidth = 7; roundRect(g, 13, 13, w - 26, h - 26, 16); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.3)'; roundRect(g, 27, 27, w - 54, h - 54, 10); g.fill();
  }, { aniso: 8 });
}

function padTex(jump) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = jump ? '#ffe14a' : '#3fe9ff'; g.fillRect(0, 0, w, h);
    g.strokeStyle = jump ? '#ff7a1a' : '#ffffff'; g.lineWidth = 15; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const y of jump ? [h * 0.5] : [h * 0.28, h * 0.74]) { g.beginPath(); g.moveTo(w * 0.22, y + h * 0.13); g.lineTo(w * 0.5, y - h * 0.13); g.lineTo(w * 0.78, y + h * 0.13); g.stroke(); }
  }, { repeat: [1, 1], aniso: 8 });
}

function sideTex(theme) {
  return canvasTex(8, 64, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, mix(theme.trackSide, '#ffffff', 0.3)); grd.addColorStop(0.18, theme.trackSide); grd.addColorStop(1, mix(theme.trackSide, '#000018', 0.55));
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { aniso: 1 });
}

// rings of colour for round things, listed from the top down
function bandTex(colors) {
  return canvasTex(8, colors.length * 16, g => colors.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 16, 8, 16); }), { aniso: 1 });
}

function beamTex() {
  return canvasTex(4, 64, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(255,255,255,.85)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  }, { aniso: 1 });
}

// a sign with a flag and a name on it
function bannerTex(flagStr, text, bg, fg) {
  return canvasTex(1024, 240, (g, w, h) => {
    g.fillStyle = bg; roundRect(g, 5, 5, w - 10, h - 10, 60); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 9; roundRect(g, 10, 10, w - 20, h - 20, 55); g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'left';
    const fs = 150, gap = 34;
    g.font = `${fs}px ${EMOJI}`;
    const fw = flagStr ? g.measureText(flagStr).width + gap : 0;
    const room = w - 110 - fw;
    let size = 122;
    g.font = `900 ${size}px ${FONT}`;
    let tw = g.measureText(text).width;
    if (tw > room) { size = Math.floor((size * room) / tw); g.font = `900 ${size}px ${FONT}`; tw = g.measureText(text).width; }
    const x0 = (w - fw - tw) / 2;
    if (flagStr) { g.font = `${fs}px ${EMOJI}`; g.fillText(flagStr, x0, h * 0.55); }
    g.font = `900 ${size}px ${FONT}`; g.fillStyle = fg; g.fillText(text, x0 + fw, h * 0.53);
  }, { aniso: 8 });
}

// ---- the game ----------------------------------------------------------------------------------
export function create(app, ctx) {
  const { theme, country } = ctx;
  const L = makeLevel(ctx.index, ctx.total);
  const sim = new RollerSim(L);
  const rng = makeRng('roller-view:' + ctx.index);
  const half = L.W / 2;
  const at = (x, y, s) => toScreen(camera, x, y, -s, app.w, app.h);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(theme.fog, 60, SEE);
  const scenery = buildScenery(theme, { seed: 'roller:' + ctx.index, far: 95, groundY: L.minY - 13 });
  scene.add(scenery.group);
  const SHADOW = 28, MAP = 2048;
  const lights = buildLights(scene, theme, { shadowSize: SHADOW, mapSize: MAP, shadowFar: 130 });
  const sun = lights.sun;
  sun.castShadow = app.quality.shadows;
  sun.shadow.normalBias = 0.05;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.4, 900);

  // The sun's shadow follows the ball. It moves in whole dots of the shadow picture, so shadows never shimmer.
  const lz = new THREE.Vector3(6, 14, 8).normalize();
  const lx = new THREE.Vector3(0, 1, 0).cross(lz).normalize(), ly = lz.clone().cross(lx);
  const dot = (2 * SHADOW) / MAP, sunAt = new THREE.Vector3();
  function placeSun(s) {
    sunAt.set(0, 0, -s - 16);
    const a = sunAt.dot(lx), b = sunAt.dot(ly);
    sunAt.addScaledVector(lx, Math.round(a / dot) * dot - a).addScaledVector(ly, Math.round(b / dot) * dot - b);
    sun.target.position.copy(sunAt);
    sun.position.copy(sunAt).addScaledVector(lz, 55);
  }

  // ---- paints
  const tJump = padTex(true), tBoost = padTex(false);
  // things to watch out for get a colour that stands out from this continent's floor
  const pop = far(theme.accent2, theme.track) ? theme.accent2 : '#2fe0cf';
  const biscuit = far('#ffb35c', theme.track) ? '#ffb35c' : '#cdbcff';
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const mats = {
    floor: new THREE.MeshStandardMaterial({ map: floorTex(theme), roughness: 0.6 }),
    ice: new THREE.MeshStandardMaterial({ map: iceTex(), roughness: 0.12, metalness: 0.05, emissive: '#6fc8ff', emissiveIntensity: 0.2 }),
    belt: new THREE.MeshStandardMaterial({ map: beltTex(theme), roughness: 0.7 }),
    music: new THREE.MeshStandardMaterial({ map: musicTex(theme), roughness: 0.5, emissive: '#000000', emissiveIntensity: 0 }),
    slider: new THREE.MeshStandardMaterial({ map: sliderTex(theme), roughness: 0.5 }),
    crumble: new THREE.MeshStandardMaterial({ map: crumbleTex(biscuit), roughness: 0.7 }),
    crumbleSide: new THREE.MeshStandardMaterial({ color: mix(biscuit, '#3a1c50', 0.4), roughness: 0.85 }),
    side: new THREE.MeshStandardMaterial({ map: sideTex(theme), roughness: 0.85 }),
    kerb: new THREE.MeshStandardMaterial({ color: theme.edge, emissive: theme.edge, emissiveIntensity: 0.3, roughness: 0.5 }),
    edge: new THREE.MeshBasicMaterial({ color: theme.edge, ...offset }),
    gold: new THREE.MeshBasicMaterial({ color: '#ffd54a', ...offset }),
    slot: new THREE.MeshBasicMaterial({ color: '#0a1030', transparent: true, opacity: 0.3, depthWrite: false, ...offset }),
    wall: new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 0.55 }),
    mover: new THREE.MeshStandardMaterial({ color: pop, emissive: pop, emissiveIntensity: 0.3, roughness: 0.4 }),
    post: new THREE.MeshStandardMaterial({
      map: bandTex([mix(theme.wall, '#ffffff', 0.45), theme.wall, theme.wall, theme.wall, pop, theme.wall, mix(theme.wall, '#101030', 0.3)]), roughness: 0.55,
    }),
    bumper: new THREE.MeshStandardMaterial({
      map: bandTex(['#ffffff', pop, pop, '#ffffff', mix(pop, '#101030', 0.35), '#e9ecff']),
      emissive: pop, emissiveIntensity: 0.18, roughness: 0.35,
    }),
    arm: new THREE.MeshStandardMaterial({ map: bandTex([pop, '#ffffff', pop, '#ffffff', pop, '#ffffff', pop, '#ffffff', pop]), roughness: 0.4 }),
    jump: new THREE.MeshStandardMaterial({ map: tJump, emissive: '#ffffff', emissiveMap: tJump, emissiveIntensity: 0.5, roughness: 0.5 }),
    boost: new THREE.MeshStandardMaterial({ map: tBoost, emissive: '#ffffff', emissiveMap: tBoost, emissiveIntensity: 0.5, roughness: 0.5 }),
    jumpRim: new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.6 }),
    boostRim: new THREE.MeshStandardMaterial({ color: '#1aa6d9', roughness: 0.6 }),
    gem: new THREE.MeshBasicMaterial({ vertexColors: true }),
    star: new THREE.MeshStandardMaterial({ color: '#ffd54a', emissive: '#ffa200', emissiveIntensity: 0.55, metalness: 0.45, roughness: 0.3 }),
    beam: new THREE.MeshBasicMaterial({ map: beamTex(), color: '#ffd54a', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    glow: new THREE.SpriteMaterial({ map: glowTex(), color: '#ffd54a', transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    cloud: null,
  };
  {
    const c = dark(theme.sky[1]) ? mix('#ffffff', theme.sky[1], 0.4) : '#ffffff';
    mats.cloud = new THREE.MeshStandardMaterial({ color: c, roughness: 1, emissive: c, emissiveIntensity: 0.3 });
  }

  // ---- the fixed floor, built in stretches
  const yAt = (p, s) => (p.y0 === p.y1 ? p.y0 : lerp(p.y0, p.y1, (s - p.s0) / (p.s1 - p.s0)));
  // is there fixed floor here, at about this height? (floors that slide or crumble do not count)
  const solidAt = (x, s, y, skip) => {
    const G = L.grid, k = clamp(Math.floor(s / G.B), 0, G.n - 1);
    for (const p of G.pieces[k]) {
      if (p === skip || p.type === 'slide' || p.type === 'crumble' || s < p.s0 || s > p.s1 || x < p.x0 || x > p.x1) continue;
      if (Math.abs(yAt(p, s) - y) < 0.12) return true;
    }
    return false;
  };
  const segs = new Map();
  const segOf = s => {
    const k = Math.floor(Math.max(0, s) / SEG);
    let b = segs.get(k);
    if (!b) segs.set(k, b = { k, floor: new Buf(), ice: new Buf(), belt: new Buf(), music: new Buf(), side: new Buf(), kerb: new Buf(), edge: new Buf(), slot: new Buf() });
    return b;
  };
  const LIFT = 0.014, LINE = 0.13;

  // Bright lines wherever the floor ends, so every edge and every hole is easy to see. A raised kerb means safe.
  function outline(b, p, s0) {
    for (const side of [-1, 1]) {
      const xe = side < 0 ? p.x0 : p.x1;
      if (p.rail & (side < 0 ? 1 : 2)) {
        const xa = side < 0 ? p.x0 - 0.25 : p.x1;
        slab(b.kerb, b.kerb, xa, xa + 0.25, s0, p.s1, p.y0 + 0.3, p.y1 + 0.3, { thick: R.THICK + 0.3 });
        continue;
      }
      const n = Math.max(1, Math.ceil((p.s1 - s0) / 0.5));
      let run = null;
      for (let i = 0; i <= n; i++) {
        const sa = lerp(s0, p.s1, i / n), sm = lerp(s0, p.s1, (i + 0.5) / n);
        const open = i < n && !solidAt(xe + side * 0.15, sm, yAt(p, sm), p);
        if (open && run === null) run = sa;
        if (!open && run !== null) {
          strip(b.edge, side < 0 ? xe : xe - LINE, side < 0 ? xe + LINE : xe, run, sa, yAt(p, run) + LIFT, yAt(p, sa) + LIFT);
          run = null;
        }
      }
    }
    for (const end of [0, 1]) {
      const se = end ? p.s1 : s0, y = end ? p.y1 : p.y0;
      const n = Math.max(1, Math.ceil((p.x1 - p.x0) / 0.5));
      let run = null;
      for (let i = 0; i <= n; i++) {
        const xa = lerp(p.x0, p.x1, i / n), xm = lerp(p.x0, p.x1, (i + 0.5) / n);
        const open = i < n && !solidAt(xm, se + (end ? 0.15 : -0.15), y, p);
        if (open && run === null) run = xa;
        if (!open && run !== null) { strip(b.edge, run, xa, end ? se - LINE : se, end ? se : se + LINE, y + LIFT); run = null; }
      }
    }
  }

  // a bright line all the way round a floor that stands alone
  function ring(buf, x0, x1, s0, s1, y) {
    strip(buf, x0, x0 + LINE, s0, s1, y); strip(buf, x1 - LINE, x1, s0, s1, y);
    strip(buf, x0, x1, s0, s0 + LINE, y); strip(buf, x0, x1, s1 - LINE, s1, y);
  }

  for (const p of L.pieces) {
    if (p.type === 'slide' || p.type === 'crumble') continue;
    const from = p.i === 0 ? -9 : p.s0;                                // the start reaches back under the camera
    // the arrows on a moving floor point the way it pushes
    const uv = p.type !== 'conveyor' ? floorUV : p.cv > 0 ? (x, s) => [x / 2, s / 2] : (x, s) => [-x / 2, s / 2];
    // The floor of a colour run is very long. It is cut where the stretches meet, so each part is only drawn while it is near.
    const cuts = [from];
    if (p.s1 - from > SEG && p.y0 === p.y1) for (let k = Math.floor(Math.max(0, from) / SEG) + 1; k * SEG < p.s1 - 1; k++) cuts.push(k * SEG);
    cuts.push(p.s1);
    for (let j = 0; j + 1 < cuts.length; j++) {
      const q = cuts.length === 2 ? p : { ...p, s0: cuts[j], s1: cuts[j + 1] };
      const b = segOf(q.s0), s0 = j ? q.s0 : from;
      const top = p.type === 'ice' ? b.ice : p.type === 'conveyor' ? b.belt : p.type === 'music' ? b.music : b.floor;
      slab(top, b.side, q.x0, q.x1, s0, q.s1, q.y0, q.y1, { uv });
      outline(b, q, s0);
    }
  }
  for (const c of L.checkpoints) strip(segOf(c.s).edge, -half, half, c.s - 0.13, c.s + 0.13, c.y + LIFT);

  const things = [];            // everything fixed along the track, so only what is near gets drawn: { o, a, b }
  const put = (o, a, b) => { scene.add(o); things.push({ o, a, b }); return o; };
  const mesh = (geo, mat, cast = false, receive = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive; return m; };

  // ---- blocks, walls and the blocks that slide
  const boxes = new Map();
  const boxGeo = (w, h, d) => {
    const k = `${w.toFixed(2)}|${h.toFixed(2)}|${d.toFixed(2)}`;
    if (!boxes.has(k)) boxes.set(k, roundedBox(w, h, d));
    return boxes.get(k);
  };
  const movers = [];
  for (const b of L.blocks) {
    const w = b.x1 - b.x0, d = b.s1 - b.s0, cx = (b.x0 + b.x1) / 2, cs = (b.s0 + b.s1) / 2;
    const m = mesh(boxGeo(w, b.h, d), b.kind === 'mover' ? mats.mover : mats.wall, true);
    m.position.set(cx, b.y, -cs);
    put(m, b.s0, b.s1);
    if (b.kind === 'mover') {
      movers.push({ m, b, x: cx });
      strip(segOf(cs).slot, cx - b.ax - w / 2, cx + b.ax + w / 2, cs - 0.1, cs + 0.1, b.y + LIFT);    // the groove it slides along
    }
  }

  // ---- posts and bouncy bumpers
  const rounds = new Map(), bumpers = new Map();
  for (const q of L.rounds) {
    const k = `${q.bouncy ? 'b' : 'p'}${q.rad.toFixed(2)}|${q.h.toFixed(2)}`, r = q.rad, h = q.h;
    if (!rounds.has(k)) {
      rounds.set(k, q.bouncy
        ? lathe([[r * 0.55, 0], [r * 0.55, h * 0.34], [r, h * 0.46], [r, h * 0.74], [r * 0.9, h * 0.9], [r * 0.55, h], [0, h]])
        : lathe([[r * 0.96, 0], [r, 0.06], [r, h * 0.45], [r, h * 0.62], [r, h - 0.16], [r * 0.93, h - 0.05], [r * 0.7, h], [0, h]]));
    }
    const m = mesh(rounds.get(k), q.bouncy ? mats.bumper : mats.post, true);
    m.position.set(q.x, q.y, -q.s);
    put(m, q.s - r, q.s + r);
    if (q.bouncy) bumpers.set(q, { m, k: 0 });
  }

  // ---- spinning arms
  const spins = [];
  const hubGeo = new THREE.CylinderGeometry(0.34, 0.42, 0.95, 20), knobGeo = new THREE.SphereGeometry(0.3, 16, 12);
  const arms = new Map();
  for (const q of L.spinners) {
    const g = new THREE.Group();
    g.position.set(q.x, q.y, -q.s);
    const k = q.hl.toFixed(2);
    if (!arms.has(k)) arms.set(k, new THREE.CapsuleGeometry(q.r, q.hl * 2 - q.r * 2, 6, 14));
    const arm = mesh(arms.get(k), mats.arm, true);
    arm.rotation.z = Math.PI / 2; arm.position.y = 0.45;
    const pivot = new THREE.Group();
    pivot.add(arm);
    const hub = mesh(hubGeo, mats.wall, true); hub.position.y = 0.475;
    const knob = mesh(knobGeo, mats.kerb); knob.position.y = 1.0;
    g.add(hub, pivot, knob);
    put(g, q.s - q.hl, q.s + q.hl);
    spins.push({ q, pivot });
  }

  // ---- floors that slide across a gap
  const sliders = [];
  for (const p of L.pieces) {
    if (p.type !== 'slide') continue;
    const top = new Buf(), side = new Buf(), edge = new Buf();
    const w = p.x1 - p.x0, len = p.s1 - p.s0, n = Math.max(1, Math.round(len / w));
    slab(top, side, p.x0, p.x1, p.s0, p.s1, p.y0, p.y1, { uv: (x, s) => [(x - p.x0) / w, ((s - p.s0) / len) * n] });
    ring(edge, p.x0, p.x1, p.s0, p.s1, p.y0 + LIFT);
    const g = new THREE.Group();
    g.add(mesh(top.geo(), mats.slider, false, true), mesh(side.geo(), mats.side), mesh(edge.geo(), mats.edge));
    put(g, p.s0, p.s1);
    sliders.push({ p, g });
    // the two rails it rides on
    const b = segOf(p.s0);
    for (const f of [0.3, 0.7]) {
      const sr = lerp(p.s0, p.s1, f);
      slab(b.side, b.side, -half, half, sr - 0.09, sr + 0.09, p.y0 - 0.4, p.y0 - 0.4, { thick: 0.14, uv: () => [0, 0.95] });
    }
  }

  // ---- bridge pieces that drop away after the ball touches them
  const crumbles = [];
  for (const p of L.pieces) {
    if (p.type !== 'crumble') continue;
    const top = new Buf(), side = new Buf();
    const w = p.x1 - p.x0, len = p.s1 - p.s0, cx = (p.x0 + p.x1) / 2, cs = (p.s0 + p.s1) / 2;
    slab(top, side, -w / 2 + 0.04, w / 2 - 0.04, -len / 2 + 0.04, len / 2 - 0.04, 0, 0, { thick: 0.5, uv: (x, s) => [x / w + 0.5, s / len + 0.5] });
    const g = new THREE.Group();
    g.add(mesh(top.geo(), mats.crumble, false, true), mesh(side.geo(), mats.crumbleSide));
    g.position.set(cx, p.y0, -cs);
    scene.add(g);
    crumbles.push({ p, g, x: cx, y: p.y0, z: -cs, tilt: rng.sign() * rng.range(0.5, 1.2), state: 0 });
  }

  // ---- jump pads and speed pads
  const pads = new Map();
  for (const p of L.pads) {
    const jump = p.kind === 'jump', w = p.x1 - p.x0, len = p.s1 - p.s0, nx = Math.max(1, Math.round(w / 1.5));
    const top = new Buf(), rim = new Buf();
    slab(top, rim, -w / 2, w / 2, -len / 2, len / 2, 0.08, 0.08, { thick: 0.08, uv: (x, s) => [(x / w + 0.5) * nx, s / len + 0.5] });
    const g = new THREE.Group();
    g.add(mesh(top.geo(), jump ? mats.jump : mats.boost, false, true), mesh(rim.geo(), jump ? mats.jumpRim : mats.boostRim));
    g.position.set((p.x0 + p.x1) / 2, p.y, -(p.s0 + p.s1) / 2);
    put(g, p.s0, p.s1);
    pads.set(p, { g, k: 0, jump });
  }

  // now every stretch of fixed floor is complete
  for (const b of segs.values()) {
    const g = new THREE.Group();
    const add = (buf, mat, receive) => { if (!buf.empty) g.add(mesh(buf.geo(), mat, false, receive)); };
    add(b.floor, mats.floor, true); add(b.ice, mats.ice, true); add(b.belt, mats.belt, true); add(b.music, mats.music, true);
    add(b.side, mats.side, false); add(b.kerb, mats.kerb, true); add(b.edge, mats.edge, false); add(b.slot, mats.slot, false);
    put(g, b.k * SEG - 12, (b.k + 1) * SEG + 32);
  }

  // ---- gems: one colour after another, like a rainbow
  const NG = L.gems.length;
  const gemGeo = new THREE.OctahedronGeometry(1, 0);
  {
    // each face is a little lighter or darker, so the gems look cut even though no light falls on them
    const nrm = gemGeo.attributes.normal, col = new Float32Array(nrm.count * 3);
    for (let i = 0; i < nrm.count; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = clamp(0.74 + 0.3 * nrm.getY(i) + 0.2 * nrm.getX(i), 0.45, 1.2);
    gemGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const gemMesh = new THREE.InstancedMesh(gemGeo, mats.gem, Math.max(1, NG));
  gemMesh.frustumCulled = false;
  gemMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  gemMesh.count = NG;
  {
    const c = new THREE.Color(), arr = gemMesh.instanceMatrix.array;
    arr.fill(0);
    for (let i = 0; i < NG; i++) { gemMesh.setColorAt(i, c.set(GEMS[i % GEMS.length])); arr[i * 16 + 15] = 1; }
  }
  scene.add(gemMesh);
  const gemPop = new Float32Array(NG);          // when each gem was picked up (0 = still waiting)
  const offOf = (q, t) => (q.on >= 0 ? slideOff(L.pieces[q.on], t) : 0);

  // ---- the three stars
  const starGeo = new THREE.ExtrudeGeometry(starShape(0.62, 0.29), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
  starGeo.translate(0, 0, -0.06);
  const beamGeo = new THREE.CylinderGeometry(0.25, 0.5, 5, 14, 1, true);
  const toks = L.tokens.map(q => {
    const g = new THREE.Group();
    const star = mesh(starGeo, mats.star);
    const glow = new THREE.Sprite(mats.glow.clone());
    glow.scale.set(2.8, 2.8, 1);
    const beam = mesh(beamGeo, mats.beam);
    beam.position.y = 2.3;
    g.add(beam, glow, star);
    g.position.set(q.x, q.y, -q.s);
    scene.add(g);
    return { q, g, star, glow, beam, gone: 0 };
  });

  // ---- arches: one at the start, one at every rest stop, one at the end
  const archGeo = new THREE.TorusGeometry(ARCH, 0.14, 10, 36, Math.PI), bigArchGeo = new THREE.TorusGeometry(ARCH, 0.21, 10, 36, Math.PI);
  const footGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.85, 14), signGeo = new THREE.PlaneGeometry(5.2, 1.22);
  const arches = [];
  function arch(s, y, color, big) {
    const g = new THREE.Group();
    g.position.set(0, y, -s);
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3, roughness: 0.4, transparent: true });
    const hoop = mesh(big ? bigArchGeo : archGeo, mat, true);
    hoop.position.y = -0.1;
    g.add(hoop);
    for (const sx of [-1, 1]) { const f = mesh(footGeo, mats.wall); f.position.set(sx * ARCH, -0.25, 0); g.add(f); }
    put(g, s - 1, s + 1);
    arches.push({ s, mat, hoop });
    return mat;
  }
  const signs = [];
  function sign(s, y, flagStr, text, bg, fg, keep = false) {
    const m = mesh(signGeo, new THREE.MeshBasicMaterial({ map: bannerTex(flagStr, text, bg, fg), transparent: true }));
    m.position.set(0, y + ARCH + 0.52, -s);
    put(m, s - 1, s + 1);
    signs.push({ m, s, keep });
  }
  const fl = flag(country.a2), navy = 'rgba(10,16,48,.88)';
  arch(6.5, 0, '#ffffff', true);
  sign(6.5, 0, fl, country.name, navy, '#ffffff');
  const cpMats = L.checkpoints.map((c, i) => (i ? arch(c.s, c.y, '#e3e8ff', false) : null));
  // the end: a gold line on the floor, then the gate to the capital and the country's flag
  const endS = L.finish + 9, endY = L.finishY;
  {
    const b = new Buf();
    strip(b, -half, half, L.finish - 0.55, L.finish + 0.55, endY + LIFT);
    put(mesh(b.geo(), mats.gold), L.finish - 1, L.finish + 1);
  }
  arch(endS, endY, '#ffd54a', true);
  sign(endS, endY, fl, country.cap || 'Finish', '#ffd54a', '#3a2a00', true);
  const prize = new THREE.Group();
  {
    const stand = mesh(new THREE.CylinderGeometry(1.25, 1.45, 0.3, 28), mats.star, true, true);
    stand.position.y = 0.15;
    // the flag stands just behind the gate and low enough to be seen whole through it
    const f = mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: emojiTex(fl, 256), transparent: true, alphaTest: 0.08 }));
    f.position.y = 1.5;
    const halo = new THREE.Sprite(mats.glow.clone());
    halo.scale.set(5.6, 5.6, 1); halo.position.set(0, 1.5, -0.3); halo.material.opacity = 0.4;
    prize.add(stand, halo, f);
    prize.position.set(0, endY, -(L.finish + 10.7));
    prize.userData.flag = f;
    put(prize, L.finish + 9, L.finish + 13);
  }

  // ---- colour runs: gates that paint the ball, and rows of coloured balls that land on the beat of the song
  const NO = L.orbs.length;
  const runY = L.runs.map(q => L.orbs[L.rows[q.r0].orbs.find(o => o >= 0)].y - R.BALL - 0.15);          // the floor of each run
  const veilGeo = new THREE.CircleGeometry(ARCH - 0.14, 32, 0, Math.PI);
  const bandMats = new Map();
  for (const q of L.cgates) {
    // the gate at the end of a run is white: there the ball gets its own look back
    const y = runY[q.run], color = q.end ? '#ffffff' : PAINT[q.c];
    arch(q.s, y, color, false);
    // a see-through curtain hangs in the gate, and a band of the same colour lies across the floor
    const a = arches[arches.length - 1];
    a.veil = mesh(veilGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    a.veil.position.y = -0.1;
    a.dim = q.end ? 0.06 : 0.11;           // faint, so the balls behind it keep their own colours
    a.hoop.parent.add(a.veil);
    if (!bandMats.has(color)) bandMats.set(color, new THREE.MeshBasicMaterial({ color, ...offset }));
    const b = new Buf();
    strip(b, -half, half, q.s - 0.3, q.s + 0.3, y + LIFT);
    put(mesh(b.geo(), bandMats.get(color)), q.s - 1, q.s + 1);
  }
  // The balls of one colour are drawn together. Each colour glows by itself, so it looks the same under every sky.
  const orbSlot = new Int32Array(NO), orbPop = new Float32Array(NO);       // each ball's place among its colour; when it was hit
  const orbGeo = new THREE.SphereGeometry(ORB, 22, 16);
  const orbMeshes = PAINT.map((color, c) => {
    let n = 0;
    for (const q of L.orbs) if (q.c === c) orbSlot[q.i] = n++;
    if (!n) return null;
    const m = new THREE.InstancedMesh(orbGeo, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.28 }), n);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const arr = m.instanceMatrix.array;
    arr.fill(0);
    for (let i = 0; i < n; i++) arr[i * 16 + 15] = 1;
    scene.add(m);
    return m;
  });
  // a pool of light on the floor under every coloured ball
  const discGeo = new THREE.PlaneGeometry(2.3, 2.3);
  discGeo.rotateX(-Math.PI / 2);
  const discMesh = new THREE.InstancedMesh(discGeo, new THREE.MeshBasicMaterial({
    map: glowTex(), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }), Math.max(1, NO));
  discMesh.frustumCulled = false;
  discMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  discMesh.count = NO;
  {
    const c = new THREE.Color(), arr = discMesh.instanceMatrix.array;
    arr.fill(0);
    for (const q of L.orbs) { discMesh.setColorAt(q.i, c.set(PAINT[q.c])); arr[q.i * 16 + 15] = 1; }
  }
  scene.add(discMesh);

  // ---- clouds beside the track; they drift past, so the speed can be felt
  const CLOUDS = 14, PUFFS = 4;
  const cloudMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mats.cloud, CLOUDS * PUFFS);
  cloudMesh.frustumCulled = false;
  scene.add(cloudMesh);
  const clouds = [], brush = new THREE.Object3D();
  function setCloud(c, s, base) {
    c.s = s;
    const k = rng.range(1.1, 2.3), x = rng.sign() * (8 + 4.2 * k + rng.range(0, 20)), y = base - rng.range(1.8, 10);
    for (let i = 0; i < PUFFS; i++) {
      const a = k * rng.range(0.8, 1.25);
      brush.position.set(x + (i - 1.5) * 1.5 * k, y + rng.range(-0.3, 0.45) * k, -s + rng.range(-0.7, 0.7) * k);
      brush.scale.set(a * 1.3, a * 0.72, a);
      brush.updateMatrix();
      cloudMesh.setMatrixAt(c.i * PUFFS + i, brush.matrix);
    }
    cloudMesh.instanceMatrix.needsUpdate = true;
  }
  for (let i = 0; i < CLOUDS; i++) { const c = { i, s: 0 }; clouds.push(c); setCloud(c, -8 + ((i + rng.f()) / CLOUDS) * (SEE + 20), 0); }

  // ---- the ball, its soft shadow and the dots that show a safe way
  const ball = mesh(new THREE.SphereGeometry(R.BALL, 36, 24), skinMaterial(ctx.skin, ctx.globeCanvas), true);
  scene.add(ball);
  const blob = mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  scene.add(blob);
  const dotMat = new THREE.SpriteMaterial({ map: glowTex(), color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const dots = [];
  for (let i = 0; i < DOTS; i++) { const d = new THREE.Sprite(dotMat); d.visible = false; scene.add(d); dots.push(d); }
  let guideOn = false;
  // while the ball carries a colour it wears that colour, with a glow round it
  const skinMat = ball.material;
  const paintMats = PAINT.map(color => {
    const t = paintTex(color);
    return new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.32, roughness: 0.3 });
  });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.visible = false;
  scene.add(halo);

  // ---- the strip at the top of the screen
  const hud = makeHud({ flag: fl, title: country.name, sub: `Level ${ctx.index + 1}`, label: `of ${NG} gems`, onPause: app.pause });
  hud.marks(L.stars.map(q => clamp(q.s / L.finish, 0.03, 0.97)));
  hud.count(0, false); hud.bar(0);
  ui.setHud(hud.root);

  let tip = null, tipT = 0;
  function dropTip() { if (!tip) return; const n = tip; tip = null; n.classList.add('out'); setTimeout(() => n.remove(), 450); }
  function showTip(text, secs) {
    if (tip) { tip.remove(); tip = null; }                 // a new tip takes the place of the old one at once
    tip = el('div', { class: 'tip', text }); ui.layerHud.appendChild(tip); tipT = secs;
  }
  const hello = L.tip || (ctx.index < 12 ? 'Win all 3 stars!' : null);
  if (hello) showTip(hello, 5);
  // a dot that slides from side to side shows how to steer, in the first countries only
  let hint = ctx.index < 2 ? el('div', { class: 'slide-hint on', style: { left: '50%', top: '80%' } }) : null;
  if (hint) ui.layerHud.appendChild(hint);
  const dropHint = () => { if (hint) { hint.remove(); hint = null; } };

  // ---- playing
  let ended = false, drag = null, mPerPx = 0.01, baseFov = 60;
  let combo = 0, lastGem = -9, barShown = -1, cheer = 0;
  const vis = { x: sim.x, y: sim.y, s: sim.s }, prev = { x: sim.x, s: sim.s };
  let tv = 0, camX = 0, camY = sim.lastTop, camS = sim.s, introK = 1, finK = 0, boostK = 0, warp = null;
  let fall = null, fallT = 0, popK = 0, belt = 0;
  const spin = new THREE.Quaternion(), axis = new THREE.Vector3();
  const lock = new BeatLock(L);          // keeps the ball in time with the song inside a colour run
  let paintC = -1;                       // the colour the ball carries, or -1

  function begin() {
    if (sim.started || ended) return;
    sim.start();
    dropHint();
  }

  // The chip under the bar: the ball's colour and how many balls of it are matched. It turns gold when the run's star is won.
  function showRun(run) {
    const n = sim.runGot[run.i], won = n >= run.need;
    const mark = won ? icon('star') : el('span', { class: 'cdot', style: { background: PAINT[Math.max(0, paintC)] } });
    hud.chip('run', el('span', { class: 'crun' }, mark, won ? String(n) : `${n} / ${run.need}`)).classList.toggle('gold', won);
  }
  const hideRun = () => hud.chip('run', '').classList.remove('gold');

  function starFx(i) {
    const m = hud.root.querySelectorAll('.mark')[i];
    if (!m) return;
    const r = m.getBoundingClientRect();
    fx.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 14, colors: GOLD, speed: 300, life: 0.6, size: 9, shape: 'star' });
  }

  function onEvent(e) {
    switch (e.type) {
      case 'go':
        audio.play('flick', 0.6);
        ui.callout('Go!', 'small', 650);
        break;
      case 'gem': {
        gemPop[e.i] = Math.max(sim.t, 0.001);
        combo = sim.t - lastGem < 1.3 ? combo + 1 : 0; lastGem = sim.t;
        audio.play('gem', combo);
        const q = L.gems[e.i], p = at(q.x + offOf(q, sim.t), q.y, q.s);
        fx.burst(p.x, p.y, { count: 6, colors: [GEMS[e.i % GEMS.length], '#ffffff'], speed: 230, gravity: 300, life: 0.4, size: 9, shape: 'star' });
        hud.count(e.n);
        if (e.n === NG) ui.callout('Every gem!', 'gold small', 900);
        else if (e.n % 10 === 0) fx.text(p.x, p.y - 30 * fx.scale, e.n, { size: 46, color: '#ffffff' });
        break;
      }
      case 'token': {
        const k = toks[e.i], p = at(k.g.position.x, k.g.position.y, k.q.s);
        k.gone = 0.0001;
        audio.play('token', e.k - 1);
        fx.ring(p.x, p.y, '#ffd54a', 170, 0.55);
        fx.burst(p.x, p.y, { count: 22, colors: GOLD, speed: 480, life: 0.8, size: 13, shape: 'star' });
        hud.mark(e.star, true); starFx(e.star);
        ui.callout(e.k === 3 ? 'All 3 stars!' : e.k === 2 ? '2 stars!' : '1 star!', 'gold small', 900);
        fx.feel(audio, 0.55);
        break;
      }
      case 'colour': {
        const p = at(sim.x, sim.y, sim.s);
        audio.play('paint', e.c);
        popK = 1;
        if (e.end) {
          // the last gate of a run: the ball gets its own look back, and the song gets its melody back
          audio.endRun();
          paintC = -1;
          ball.material = skinMat;
          hideRun();
          fx.ring(p.x, p.y, '#ffffff', 140, 0.45);
          break;
        }
        paintC = e.c;
        ball.material = paintMats[e.c];
        halo.material.color.set(PAINT[e.c]);
        mats.music.emissive.set(PAINT[e.c]);
        fx.ring(p.x, p.y, PAINT[e.c], 160, 0.5);
        fx.burst(p.x, p.y, { count: 12, colors: [PAINT[e.c], '#ffffff'], speed: 340, life: 0.5, size: 10 });
        ui.callout(COLOUR_NAMES[e.c] + '!', 'small', 750).style.color = PAINT[e.c];
        showRun(L.runs[e.run]);
        // in the first countries with colour runs, the first gate of a run says what to do
        if (ctx.index <= 8 && (e.i === 0 || L.cgates[e.i - 1].run !== e.run)) showTip(`Roll into the ${COLOUR_NAMES[e.c].toLowerCase()} balls!`, 3.5);
        break;
      }
      case 'orb': {
        const q = L.orbs[e.i], p = at(q.x, q.y, q.s);
        orbPop[e.i] = Math.max(sim.t, 0.001);
        if (!e.ok) {
          // another colour: a soft bonk, and that ball shrinks away. Nothing is lost.
          audio.play('bonk');
          fx.shake(2);
          fx.burst(p.x, p.y, { count: 5, colors: ['#ffffff', PAINT[q.c]], speed: 170, life: 0.3, size: 6 });
          break;
        }
        // The right colour: the ball plays the next note of the tune and shows the count. There is no thump here,
        // because a thump on every note would blur the tune.
        const run = L.runs[e.run];
        audio.orbNote(run.tune * 8 + L.rows[e.row].slot * 2, e.streak);
        fx.burst(p.x, p.y, { count: 9, colors: [PAINT[q.c], '#ffffff'], speed: 300, gravity: 300, life: 0.45, size: 10, shape: 'star' });
        fx.text(p.x, p.y - 34 * fx.scale, e.n, { size: 46, color: PAINT[q.c], life: 0.6 });
        popK = Math.max(popK, 0.5);
        showRun(run);
        break;
      }
      case 'cstar': {
        // enough balls of a run are matched: that is one of the three stars
        const p = at(sim.x, sim.y, sim.s);
        audio.play('token', e.k - 1);
        fx.ring(p.x, p.y, '#ffd54a', 170, 0.55);
        fx.burst(p.x, p.y, { count: 22, colors: GOLD, speed: 480, life: 0.8, size: 13, shape: 'star' });
        hud.mark(e.star, true); starFx(e.star);
        ui.callout(e.k === 3 ? 'All 3 stars!' : e.k === 2 ? '2 stars!' : '1 star!', 'gold small', 900);
        fx.feel(audio, 0.55);
        break;
      }
      case 'jump': {
        const pd = pads.get(e.pad), p = at(sim.x, sim.y - R.BALL, sim.s);
        if (pd) pd.k = 1;
        audio.play('jump');
        fx.ring(p.x, p.y, '#ffe14a', 120, 0.4);
        break;
      }
      case 'boost': {
        const pd = pads.get(e.pad);
        if (pd) pd.k = 1;
        audio.play('boost');
        fx.flash('#3fe9ff', 0.14);
        ui.callout('Zoom!', 'small', 600);
        break;
      }
      case 'bump': {
        const p = at(e.x, e.y, e.s);
        if (e.kind === 'bumper') {
          const b = bumpers.get(e.who);
          if (b) b.k = 1;
          audio.play('boing');
          fx.ring(p.x, p.y, '#ffffff', 110, 0.35);
          fx.shake(3);
        } else {
          audio.play('bump', e.v * 0.4);
          fx.shake(clamp(e.v * 0.5, 2, 7));
          fx.burst(p.x, p.y, { count: 6, colors: ['#ffffff', theme.edge], speed: 240, life: 0.35, size: 7 });
        }
        break;
      }
      case 'land': {
        const p = at(e.x, e.y - R.BALL, e.s);
        fx.feel(audio, clamp(e.v / 16, 0.2, 0.7));
        fx.burst(p.x, p.y, { count: 8, colors: ['#ffffff', theme.edge], speed: 200, gravity: 200, life: 0.35, size: 7, angle: -Math.PI / 2, spread: Math.PI });
        break;
      }
      case 'crumble':
        audio.play('crumble');
        break;
      case 'fall':
        fall = { x: sim.x, y: sim.y, s: sim.s, vx: sim.vx + sim.kx, vy: sim.vy, v: Math.max(0, sim.v) };
        fallT = 0;
        audio.play('fall');
        break;
      case 'respawn':
        audio.play('respawn');
        warp = { from: camS, k: 0 };
        popK = 1; fall = null;
        prev.x = sim.x; prev.s = sim.s;
        if (sim.fallsHere >= 2 && !guideOn) { guideOn = true; showTip('Follow the glowing dots!', 4); }
        break;
      case 'checkpoint': {
        const m = cpMats[e.i];
        if (m) { m.color.set('#3ddc84'); m.emissive.set('#3ddc84'); m.emissiveIntensity = 0.55; }
        audio.play('checkpoint');
        ui.callout(CHEERS[cheer++ % CHEERS.length], 'small', 700);
        guideOn = false;
        for (const d of dots) d.visible = false;
        break;
      }
      case 'finish':
        audio.play('goal');
        fx.confetti(80);
        fx.feel(audio, 0.8);
        ui.callout('You made it!', 'gold low', 1000);
        dropTip();
        break;
      case 'end':
        finish();
        break;
    }
  }

  function finish() {
    ended = true; drag = null;
    dropTip(); dropHint();
    const r = sim.result(), secs = Math.max(1, Math.round(r.time));
    ctx.onEnd({
      stars: r.stars,
      score: r.gems * 10 + (r.tokens + r.cstars) * 100 + r.orbs * 5,
      lines: [
        r.gems === r.gemsTotal ? `All ${r.gemsTotal} gems!` : `${r.gems} of ${r.gemsTotal} gems`,
        r.rows ? (r.orbs === r.rows ? 'Every color matched!' : `${r.orbs} of ${r.rows} colors matched`) : null,
        r.falls === 0 ? `No falls · ${secs} seconds` : `${secs} seconds`,
      ].filter(Boolean),
      stats: { gems: r.gems, falls: r.falls, colours: r.orbs },
    });
  }

  // ---- drawing each frame
  function sync(dt) {
    const live = sim.started && !sim.over && sim.dead <= 0;
    const a = live ? sim.acc : 0;                     // the rules move in small fixed steps; this is the bit left over
    tv = sim.t + a;
    if (sim.dead > 0 && fall) {
      // the ball has dropped off the track: let it keep falling until it comes back
      fallT += dt;
      vis.x = fall.x + fall.vx * fallT; vis.s = fall.s + fall.v * fallT; vis.y = fall.y + fall.vy * fallT - 0.5 * R.G * fallT * fallT;
    } else {
      vis.x = sim.x + (sim.vx + sim.kx) * a; vis.s = sim.s + (sim.v + sim.ks) * a;
      vis.y = sim.y + (sim.ground ? sim.slope * sim.v : sim.vy) * a;
    }

    // the ball turns the way it rolls
    const dx = vis.x - prev.x, ds = vis.s - prev.s, moved = Math.hypot(dx, ds);
    if (moved > 1e-5 && moved < 2) {
      axis.set(-ds / moved, 0, -dx / moved);
      ball.quaternion.premultiply(spin.setFromAxisAngle(axis, moved / R.BALL));
    }
    prev.x = vis.x; prev.s = vis.s;
    popK = Math.max(0, popK - dt * 4);
    ball.position.set(vis.x, vis.y, -vis.s);
    ball.scale.setScalar(sim.dead > 0 ? 1 - 0.85 * Math.min(1, fallT / 0.5) : 1 + 0.3 * Math.sin(popK * Math.PI));

    const foot = vis.y - R.BALL, fy = sim.dead > 0 ? null : sim.floorAt(vis.x, vis.s, foot);
    blob.visible = fy !== null;
    if (blob.visible) {
      const f2 = sim.floorAt(vis.x, vis.s + 0.3, foot + 0.3), tilt = f2 !== null && Math.abs(f2 - fy) < 0.4 ? (f2 - fy) / 0.3 : 0;
      const k = clamp(1 - (foot - fy) / 5, 0.25, 1);
      blob.position.set(vis.x, fy + 0.03, -vis.s);
      blob.rotation.x = -Math.PI / 2 + Math.atan(tilt);
      blob.scale.setScalar(1.55 * (0.6 + 0.4 * k));
      blob.material.opacity = 0.8 * k;
    }

    // ---- the camera
    if (sim.started) introK = Math.max(0, introK - dt / 0.9);
    if (sim.finished) finK = Math.min(1, finK + dt / 1.1);
    boostK += ((sim.boostT > 0 && !sim.finished ? 1 : 0) - boostK) * (1 - Math.exp(-5 * dt));
    const tall = app.h >= app.w, view = tall ? VIEW.tall : VIEW.wide;
    const reach = tall ? clamp(0.66 / camera.aspect, 1, 1.5) : 1;          // a very narrow screen needs the camera further away
    const ik = ease.inOut(introK), fk = ease.inOut(finK);
    camX += (0.5 * vis.x - camX) * (1 - Math.exp(-7 * dt));
    camY += (sim.lastTop - camY) * (1 - Math.exp(-3.5 * dt));
    if (warp) {
      // after a fall the camera glides back to the rest stop
      warp.k += dt / 0.45;
      camS = lerp(warp.from, vis.s, ease.inOut(Math.min(1, warp.k)));
      if (warp.k >= 1) warp = null;
    } else camS = vis.s;
    const up = (view.up + 1.4 * ik + 0.9 * fk) * reach, back = (view.back + 4 * ik + 1.5 * fk) * reach;
    camera.position.set(camX, camY + up, -camS + back);
    camera.lookAt(camX, camY + 0.8, -camS - view.ahead);
    const fov = baseFov + 6 * boostK;
    if (Math.abs(fov - camera.fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
    placeSun(camS);
    scenery.group.position.z = camera.position.z + Math.min(18, 0.04 * Math.max(0, camS));     // the far land draws slowly nearer

    // ---- only what is near is drawn
    const lo = camS - 16, hi = camS + SEE;
    for (const th of things) th.o.visible = th.b > lo && th.a < hi;
    // The camera flies over the arches and their signs. Each one fades away as the ball rolls through,
    // so it never hides what is coming. The ball stops before the last gate, so that one stays.
    for (const a of arches) {
      const k = clamp((a.s - vis.s + 2.3) / 2, 0, 1);
      a.mat.opacity = k; a.hoop.visible = k > 0.01;
      if (a.veil) { a.veil.material.opacity = a.dim * k; a.veil.visible = k > 0.01; }
    }
    for (const sg of signs) {
      if (sg.keep) continue;
      const k = clamp((camera.position.z + sg.s - 8) / 6, 0, 1);
      sg.m.material.opacity = k; sg.m.visible = k > 0.01 && sg.m.visible;
    }

    // ---- things that move
    for (const mv of movers) mv.m.position.x = mv.x + slideOff(mv.b, tv);
    for (const sl of sliders) sl.g.position.x = slideOff(sl.p, tv);
    for (const sp of spins) sp.pivot.rotation.y = sp.q.ph + sp.q.w * tv;
    for (const b of bumpers.values()) { if (b.k > 0.001) { b.k *= Math.exp(-9 * dt); b.m.scale.setScalar(1 + 0.28 * b.k); } }
    for (const p of pads.values()) {
      if (p.k <= 0.001) continue;
      p.k *= Math.exp(-(p.jump ? 9 : 6) * dt);
      if (p.jump) p.g.scale.y = 1 + 5 * p.k; else p.g.scale.set(1 + 0.08 * p.k, 1 + 2 * p.k, 1 + 0.08 * p.k);
    }
    for (const c of crumbles) {
      const t0 = sim.touch[c.p.i], near = c.p.s1 > lo && c.p.s0 < hi;
      if (!t0) {
        if (c.state) { c.state = 0; c.g.position.set(c.x, c.y, c.z); c.g.rotation.set(0, 0, 0); }
        c.g.visible = near;
        continue;
      }
      const age = sim.t - t0;
      if (age < R.CRUMBLE) {
        // it trembles first, to say: hurry!
        c.state = 1;
        c.g.position.set(c.x + (Math.random() - 0.5) * 0.07, c.y + (Math.random() - 0.5) * 0.05, c.z);
        c.g.visible = near;
      } else {
        const f = age - R.CRUMBLE;
        c.state = 2;
        c.g.position.set(c.x, c.y - 11 * f * f, c.z);
        c.g.rotation.set(f * 0.7, 0, c.tilt * f);
        c.g.visible = near && f < 1.3;
      }
    }

    // ---- gems
    const arr = gemMesh.instanceMatrix.array;
    for (let i = 0; i < NG; i++) {
      const q = L.gems[i], o = i * 16;
      let k = q.s > lo && q.s < hi ? 1 : 0, lift = 0;
      if (k && sim.gems[i]) { const age = sim.t - gemPop[i]; k = age < 0.16 ? 1 + age * 6 : 0; lift = age * 5; }
      if (!k) { if (arr[o + 5] !== 0) { arr.fill(0, o, o + 15); } continue; }
      const ang = tv * 2.2 + i * 0.7, c = Math.cos(ang) * 0.27 * k, sn = Math.sin(ang) * 0.27 * k;
      arr[o] = c; arr[o + 2] = -sn; arr[o + 5] = 0.37 * k; arr[o + 8] = sn; arr[o + 10] = c;
      arr[o + 12] = q.x + offOf(q, tv); arr[o + 13] = q.y + Math.sin(tv * 3 + i) * 0.07 + lift; arr[o + 14] = -q.s;
    }
    gemMesh.instanceMatrix.needsUpdate = true;

    // ---- colour runs: every coloured ball swells on the beat; the right one is taken in, a wrong one shrinks away
    if (NO) {
      const grid = audio.beatInfo();
      const pulse = Math.exp(-7 * (grid ? R.BEAT - grid.until : tv % R.BEAT)), amp = fx.calm ? 0.04 : 0.13;
      const hop = fx.calm ? 0 : 0.1 * pulse, near = camS + 85, dArr = discMesh.instanceMatrix.array;
      for (let i = 0; i < NO; i++) {
        const q = L.orbs[i], arr = orbMeshes[q.c].instanceMatrix.array, o = orbSlot[i] * 16, d = i * 16;
        // a ball that was passed without a touch sinks away behind the player, so it never covers the player's ball
        const left = clamp(1 - (vis.s - 0.5 - q.s) / 1.6, 0, 1);
        let k = q.s > lo && q.s < hi ? (1 + amp * pulse) * left : 0, glow = k ? clamp((near - q.s) / 20, 0, 1) * left : 0, dx = 0, dy = hop;
        if (k && sim.orbs[i]) {
          // The right ball is taken in at once, so it never hides the player's ball. A wrong one shakes and shrinks away.
          const age = sim.t - orbPop[i];
          glow = 0;
          if (sim.orbs[i] === 1) { k = age < 0.12 ? 1 - age / 0.12 : 0; dy = age * 6; }
          else { k = age < 0.24 ? 1 - age / 0.24 : 0; dx = Math.sin(age * 55) * 0.14; }
        }
        if (k) {
          arr[o] = arr[o + 5] = arr[o + 10] = k;
          arr[o + 12] = q.x + dx; arr[o + 13] = q.y + dy; arr[o + 14] = -q.s;
        } else if (arr[o] !== 0) arr.fill(0, o, o + 15);
        if (glow) {
          dArr[d] = dArr[d + 5] = dArr[d + 10] = glow * (1 + amp * pulse);
          dArr[d + 12] = q.x; dArr[d + 13] = q.y - R.BALL - 0.12; dArr[d + 14] = -q.s;
        } else if (dArr[d] !== 0) dArr.fill(0, d, d + 15);
      }
      for (const m of orbMeshes) if (m) m.instanceMatrix.needsUpdate = true;
      discMesh.instanceMatrix.needsUpdate = true;
      // the painted ball glows, and the floor of the run takes a little of its colour
      halo.visible = paintC >= 0 && sim.dead <= 0;
      if (halo.visible) { halo.position.copy(ball.position); halo.scale.setScalar(2.7 * (1 + 0.6 * amp * pulse)); }
      mats.music.emissiveIntensity = paintC < 0 ? 0 : fx.calm ? 0.12 : 0.1 + 0.12 * pulse;
    }

    // ---- stars
    for (const k of toks) {
      const q = k.q;
      if (k.gone) {
        if (!k.g.visible) continue;
        k.gone += dt;
        const u = k.gone / 0.35;
        if (u >= 1) { k.g.visible = false; continue; }
        k.star.scale.setScalar(1 + u * 1.3); k.star.rotation.y += dt * 14;
        k.g.position.y = q.y + u * 1.6;
        k.glow.material.opacity = 0.75 * (1 - u); k.beam.visible = false;
        continue;
      }
      k.g.visible = q.s > lo && q.s < hi;
      if (!k.g.visible) continue;
      k.g.position.set(q.x + offOf(q, tv), q.y + Math.sin(tv * 2.4 + q.i) * 0.1, -q.s);
      k.star.rotation.y = tv * 2.6;
      k.glow.scale.setScalar(2.8 + Math.sin(tv * 5 + q.i) * 0.25);
    }

    // ---- dots along a safe way, after two falls in the same stretch
    if (guideOn) {
      const next = L.checkpoints[sim.cp + 1], stop = next ? next.s : L.finish;
      const first = Math.ceil((vis.s + 2.5) / 2.4) * 2.4;
      for (let i = 0; i < DOTS; i++) {
        const d = dots[i], s = first + i * 2.4, x = guideAt(L, s, tv), y = s < stop ? sim.floorAt(x, s) : null;
        d.visible = y !== null;
        if (!d.visible) continue;
        const size = 0.6 + 0.2 * Math.sin(tv * 6 - s * 0.8);
        d.position.set(x, y + 0.35, -s);
        d.scale.set(size, size, 1);
      }
    }

    // ---- moving patterns, clouds and the flag at the end
    belt += dt;
    mats.belt.map.offset.x = -((belt * 1.7) % 1);
    tJump.offset.y = -((belt * 0.9) % 1);
    tBoost.offset.y = -((belt * 2.4) % 1);
    for (const c of clouds) if (c.s < camS - 26) setCloud(c, camS + SEE - 12 + rng.range(0, 30), camY);
    prize.userData.flag.rotation.z = Math.sin(tv * 1.7) * 0.05;
    prize.userData.flag.scale.setScalar(1 + 0.04 * Math.sin(tv * 3.1) + 0.08 * fk);

    // ---- the bar at the top, and the rumble of the ball
    const pc = Math.round(clamp(vis.s / L.finish, 0, 1) * 500);
    if (pc !== barShown) { barShown = pc; hud.bar(pc / 500); }
    audio.roll(live && sim.ground ? clamp(Math.hypot(sim.v, sim.vx) / 14, 0, 1) : 0);
    if (live && sim.boostT > 0 && sim.ground) {
      const p = at(vis.x, vis.y - 0.2, vis.s);
      fx.burst(p.x + (Math.random() - 0.5) * 30 * fx.scale, p.y, { count: 1, colors: ['#3fe9ff', '#ffffff'], speed: 620, gravity: 0, drag: 1, life: 0.3, size: 9, angle: Math.PI / 2, spread: 0.7 });
    }
  }

  function resize(w, h) {
    camera.aspect = w / h;
    baseFov = clamp((2 * Math.atan(0.44 / camera.aspect) * 180) / Math.PI, 50, 64);
    camera.fov = baseFov + 6 * boostK;
    camera.updateProjectionMatrix();
    // a finger's slide moves the ball the same way on the screen, and a little further
    const tall = h >= w, view = tall ? VIEW.tall : VIEW.wide, reach = tall ? clamp(0.66 / camera.aspect, 1, 1.5) : 1;
    const dist = Math.hypot(view.back, view.up - R.BALL) * reach;
    mPerPx = (2 * dist * Math.tan((baseFov * Math.PI) / 360) * camera.aspect) / w;
  }

  sync(0);
  camera.updateMatrixWorld(true);

  return {
    scene, camera, sim,
    update(dt, t) {
      scenery.update(dt, t);
      if (!ended) {
        const k = app.keys;
        const dir = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
        if (dir || k.has(' ') || k.has('Enter')) begin();
        if (dir) sim.steer(dir * 9 * dt);
      }
      // Inside a colour run the ball gives way to the song: it rolls a little faster or slower, to reach each row on its beat.
      if (sim.started && !sim.over && !sim.finished && sim.dead <= 0) {
        sim.pace = lock.pace(sim, audio.beatInfo());
        if (lock.fresh) { audio.startRun(lock.fresh.beat0, lock.fresh.run.slots); lock.fresh = null; }
      } else { sim.pace = 1; lock.beat0 = null; }
      sim.step(dt);
      if (!ended) for (const e of sim.events) onEvent(e);
      sim.events.length = 0;
      if (tip && sim.started) { tipT -= dt; if (tipT <= 0) dropTip(); }
      sync(dt);
    },
    resize,
    onPointer(type, e) {
      if (ended) return;
      if (type === 'down') { begin(); drag = e.clientX; }
      else if (type === 'move') { if (drag !== null) { sim.steer((e.clientX - drag) * mPerPx * GAIN); drag = e.clientX; } }
      else drag = null;
    },
    setPaused(on) { if (on) { drag = null; audio.roll(0); } },
    dispose() {
      if (tip) tip.remove();
      dropHint();
      audio.roll(0); audio.endRun();
      // the ball wears one look at a time, so the looks it is not wearing are cleared away by hand
      ball.material = skinMat;
      for (const m of paintMats) { m.map.dispose(); m.dispose(); }
      disposeTree(scene);
    },
  };
}
