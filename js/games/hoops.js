// Globe Hoops: everything you see, hear and touch. The rules and the ball physics are in hoops-sim.js.
import { THREE, canvasTex, glowTex, blobTex, skinMaterial, skinIcon, disposeTree, toScreen, ease } from '../core/three-kit.js';
import { buildLights, buildScenery } from '../core/scenery.js';
import { APP } from '../config.js';
import { ui, el, makeHud } from '../core/ui.js';
import { fx } from '../core/fx.js';
import { audio } from '../core/audio.js';
import { store } from '../core/store.js';
import { flag } from '../core/tour.js';
import { clamp, lerp } from '../core/rng.js';
import { H, makeLevel, HoopsSim, hoopBounds, rivalScore } from './hoops-sim.js';
import { CAM_Y, CAM_Z, frameFor } from './hoops-view.js';

const TOTAL = 165;
const MAX_ANG = (55 * Math.PI) / 180;      // the furthest a flick can point away from straight up
const DOTS = 16;
const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, -apple-system, "Segoe UI", sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const GOLD = ['#ffd54a', '#fff3b0', '#ffffff', '#ffb020'];

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// blend two '#rrggbb' colours
function mix(a, b, k) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = s => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, k));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

export function describe(idx, country, fails = 0) {
  const L = makeLevel(idx, TOTAL, fails);
  const n = L.goals[0];
  const how = L.metric === 'streak' ? `make ${n} in a row`
    : L.kind === 'time' ? `score ${plural(n, 'basket')} in ${L.time} seconds`
      : `score ${plural(n, 'basket')} with ${L.balls} balls`;
  return `Beat the home team: ${how}`;
}

// ---- the court -------------------------------------------------------------------------------
// One smooth painted floor with court lines. No planks, tiles or grids.
function buildCourt(theme, L, B, country) {
  const group = new THREE.Group();
  const xc = (B.x0 + B.x1) / 2, zh = -L.dist;
  const zb = B.z0 - 1.5;                         // the line behind the hoop
  const zft = Math.min(-0.6, zb + 5.3);          // the top of the painted key
  const tex = canvasTex(896, 1152, (g, w, h) => {
    const S = 64, X = x => (x + 7) * S, Z = z => (z + 13.5) * S;
    g.fillStyle = mix(theme.floor, '#000000', 0.4);
    g.fillRect(0, 0, w, h);
    const x0 = -5.6, x1 = 5.6, z1 = 4.5;
    const cw = (x1 - x0) * S, ch = (z1 - zb) * S;
    const paint = g.createLinearGradient(0, Z(zb), 0, Z(z1));
    paint.addColorStop(0, theme.floor2); paint.addColorStop(1, theme.floor);
    g.fillStyle = paint; g.fillRect(X(x0), Z(zb), cw, ch);
    g.save();
    g.beginPath(); g.rect(X(x0), Z(zb), cw, ch); g.clip();
    // the painted key under the hoop, with a rounded top
    const key = g.createLinearGradient(0, Z(zb), 0, Z(zft + 1.8));
    key.addColorStop(0, mix(theme.key, '#ffffff', 0.14)); key.addColorStop(1, mix(theme.key, '#000000', 0.1));
    g.fillStyle = key;
    g.fillRect(X(xc - 1.8), Z(zb), 3.6 * S, (zft - zb) * S);
    g.beginPath(); g.arc(X(xc), Z(zft), 1.8 * S, 0, Math.PI); g.fill();
    // a soft shine in front of the hoop
    const sh = g.createRadialGradient(X(xc), Z(zh + 2.2), 8, X(xc), Z(zh + 2.2), 5.5 * S);
    sh.addColorStop(0, 'rgba(255,255,255,.2)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sh; g.fillRect(X(x0), Z(zb), cw, ch);
    // court lines
    g.strokeStyle = theme.line; g.lineWidth = 5; g.lineCap = 'round';
    g.strokeRect(X(xc - 1.8), Z(zb), 3.6 * S, (zft - zb) * S);
    g.beginPath(); g.arc(X(xc), Z(zft), 1.8 * S, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(X(xc), Z(zh), 1.25 * S, 0, Math.PI); g.stroke();
    g.beginPath(); g.arc(X(xc), Z(zh), 6.2 * S, 0, Math.PI); g.stroke();
    for (const sx of [-1, 1]) {
      g.beginPath(); g.moveTo(X(xc + sx * 6.2), Z(zh)); g.lineTo(X(xc + sx * 6.2), Z(zb)); g.stroke();
      for (const dz of [1.3, 2.3, 3.3, 4.3]) {
        if (zb + dz > zft - 0.3) continue;
        g.beginPath(); g.moveTo(X(xc + sx * 1.8), Z(zb + dz)); g.lineTo(X(xc + sx * 2.06), Z(zb + dz)); g.stroke();
      }
    }
    g.restore();
    g.lineWidth = 6; g.strokeRect(X(x0), Z(zb), cw, ch);
    // a light speckle so the paint does not look flat
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.035)';
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  }, { aniso: 8 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 18), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -4.5); floor.receiveShadow = true;
  group.add(floor);

  // a low wall behind the court with the country's name on it
  const banner = canvasTex(1536, 256, (g, w, h) => {
    g.fillStyle = theme.wall; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(0, 0, w, 16);
    g.fillStyle = mix(theme.wall, '#000000', 0.28); g.fillRect(0, h - 30, w, 30);
    const name = country.name.toUpperCase();
    let size = 124;
    const maxW = w - 440;
    g.font = `900 ${size}px ${FONT}`;
    let tw = g.measureText(name).width;
    if (tw > maxW) { size = Math.floor((size * maxW) / tw); g.font = `900 ${size}px ${FONT}`; tw = g.measureText(name).width; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = mix(theme.wall, '#000000', 0.74);
    g.fillText(name, w / 2, h / 2 - 2);
    g.font = `112px ${EMOJI}`;
    g.fillText(flag(country.a2), w / 2 - tw / 2 - 120, h / 2 + 4);
    g.fillText(flag(country.a2), w / 2 + tw / 2 + 120, h / 2 + 4);
  }, { repeat: [7, 1], aniso: 8 });
  const plain = new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 0.7 });
  const front = new THREE.MeshStandardMaterial({ map: banner, roughness: 0.7 });
  // wide enough that its ends are never seen, and it takes no shadows so the name always reads clearly
  const wall = new THREE.Mesh(new THREE.BoxGeometry(42, 1, 0.3), [plain, plain, plain, plain, front, plain]);
  wall.position.set(0, 0.5, zb - 1.4);
  group.add(wall);
  return { group, banner };
}

// ---- the hoop --------------------------------------------------------------------------------
function buildHoop(theme, R, L, country, moving) {
  const group = new THREE.Group();
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ff5a1f', emissive: '#ff3a00', emissiveIntensity: 0.3, roughness: 0.35, metalness: 0.35 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.026, 10, 48), rimMat);
  rim.rotation.x = Math.PI / 2; rim.castShadow = true;
  group.add(rim);

  const bw = H.BOARD_HALF_W * 2, bh = H.BOARD_HI - H.BOARD_LO, P = 320;
  const face = canvasTex(Math.round(bw * P), Math.round(bh * P), (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#e6ecff');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = theme.accent2; g.lineWidth = 22; g.strokeRect(11, 11, w - 22, h - 22);
    // the square to aim at, with the country's flag inside
    const sw = 0.66 * P, sh = 0.48 * P, sx = (w - sw) / 2, sy = (H.BOARD_HI - 0.52) * P;
    g.lineWidth = 12; g.strokeRect(sx, sy, sw, sh);
    g.font = `${Math.round(sh * 0.78)}px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(flag(country.a2), w / 2, sy + sh * 0.54);
  }, { aniso: 8 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4f6ff', roughness: 0.5 });
  const back = new THREE.MeshStandardMaterial({ color: theme.board, roughness: 0.6 });
  const front = new THREE.MeshStandardMaterial({ map: face, roughness: 0.35, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.3 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, H.BOARD_T), [white, white, white, white, front, back]);
  board.position.set(0, (H.BOARD_LO + H.BOARD_HI) / 2, -R - H.BOARD_GAP - H.BOARD_T / 2);
  board.castShadow = true;
  group.add(board);

  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, H.BOARD_GAP + 0.04), rimMat);
  neck.position.set(0, -0.012, -R - H.BOARD_GAP / 2);
  group.add(neck);

  // the net: a see-through cone with a diamond pattern
  const netTex = canvasTex(256, 128, (g, w, h) => {
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.lineCap = 'round';
    const n = 10, c = w / n;
    for (let i = -2; i <= n; i++) {
      g.beginPath(); g.moveTo(i * c, 0); g.lineTo((i + 2) * c, h); g.stroke();
      g.beginPath(); g.moveTo((i + 2) * c, 0); g.lineTo(i * c, h); g.stroke();
    }
  });
  const net = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.98, R * 0.6, 0.42, 24, 4, true),
    new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  net.position.y = -0.21;
  const netPivot = new THREE.Group();
  netPivot.add(net);
  group.add(netPivot);

  if (!moving) {
    // a hoop that stays put stands on a pole
    const y0 = H.RIM_Y + L.hy0;
    const steel = new THREE.MeshStandardMaterial({ color: mix(theme.board, '#0a0f2a', 0.55), roughness: 0.5, metalness: 0.3 });
    const soft = new THREE.MeshStandardMaterial({ color: theme.accent2, roughness: 0.65 });
    const zc = -R - H.BOARD_GAP - H.BOARD_T - 0.4;
    const top = 0.5, hgt = y0 + top;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, hgt, 16), steel);
    pole.position.set(0, top - hgt / 2, zc); pole.castShadow = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.44), steel);
    arm.position.set(0, 0.36, zc + 0.2);
    // a soft pad around the bottom of the pole, like the ones in a school gym
    const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 1.25, 6, 16), soft);
    pad.position.set(0, -y0 + 0.9, zc); pad.castShadow = true;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.18, 24), soft);
    base.position.set(0, -y0 + 0.09, zc);
    group.add(pole, arm, pad, base);
  } else {
    // a hoop that moves floats, with a soft glow behind it
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: theme.accent, transparent: true, opacity: 0.5, depthWrite: false }));
    glow.scale.set(3.6, 2.8, 1); glow.position.set(0, 0.4, -R - 0.6);
    group.add(glow);
  }
  return { group, rimMat, netPivot };
}

// candy stripes for the things in the way
function stripeTex(c1, c2, len) {
  return canvasTex(64, 64, g => {
    g.fillStyle = c1; g.fillRect(0, 0, 64, 64);
    g.fillStyle = c2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(32, 0); g.lineTo(0, 32); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.lineTo(0, 64); g.closePath(); g.fill();
  }, { repeat: [2, Math.max(2, Math.round(len * 5))] });
}

// ---- one level -------------------------------------------------------------------------------
export function create(app, ctx) {
  const L = makeLevel(ctx.index, ctx.total || TOTAL, ctx.fails);
  const sim = new HoopsSim(L, 'hoops-run:' + ctx.index + ':' + Math.random());
  const theme = ctx.theme, country = ctx.country;
  const B = hoopBounds(L);
  const [t1, , t3] = L.goals;
  const streakMode = L.metric === 'streak', timed = L.kind === 'time', moving = L.motion.type !== 'none';

  // ---- the world
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(theme.fog, 40, 220);
  const scenery = buildScenery(theme, { seed: 'hoops:' + ctx.index, far: 70 });
  scene.add(scenery.group);
  const lights = buildLights(scene, theme, { shadowSize: 9, shadowFar: 48 });
  const midZ = -L.dist / 2 - 1;
  lights.sun.position.set(5, 13, midZ + 7);
  lights.sun.target.position.set(0, 0, midZ);
  lights.sun.castShadow = app.quality.shadows;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
  camera.position.set(0, CAM_Y, CAM_Z);

  const court = buildCourt(theme, L, B, country);
  scene.add(court.group);
  const hoop = buildHoop(theme, sim.R, L, country, moving);
  scene.add(hoop.group);
  let marker = null;                                  // a ring on the floor under a hoop that moves
  if (moving) {
    marker = new THREE.Mesh(new THREE.RingGeometry(sim.R * 0.75, sim.R * 1.05, 40),
      new THREE.MeshBasicMaterial({ color: theme.line, transparent: true, opacity: 0.5, depthWrite: false }));
    marker.rotation.x = -Math.PI / 2; marker.position.y = 0.015;
    scene.add(marker);
  }

  // things in the way
  const blockMeshes = L.blockers.map(b => {
    let m;
    if (b.type === 'bumper') {
      m = new THREE.Mesh(new THREE.SphereGeometry(b.r, 24, 16), new THREE.MeshStandardMaterial({ color: theme.accent2, emissive: theme.accent2, emissiveIntensity: 0.35, roughness: 0.25 }));
      const band = new THREE.Mesh(new THREE.TorusGeometry(b.r * 1.02, 0.028, 8, 28), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }));
      band.rotation.x = Math.PI / 2;
      m.add(band);
    } else {
      const c1 = b.type === 'bar' ? theme.accent2 : b.type === 'sweeper' ? '#29c4ff' : '#b56cff';
      m = new THREE.Mesh(new THREE.CapsuleGeometry(b.r, 2 * b.hl, 6, 14), new THREE.MeshStandardMaterial({ map: stripeTex(c1, '#ffffff', b.hl), roughness: 0.4 }));
      if (b.type === 'spinner') m.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), new THREE.MeshStandardMaterial({ color: '#ffd54a', roughness: 0.3, metalness: 0.4 })));
    }
    m.castShadow = true;
    m.userData.pulse = 0;
    scene.add(m);
    return m;
  });

  // a faint ring shows the track a bouncy guard runs on, so its path is easy to read
  const guard = L.blockers.find(b => b.type === 'bumper');
  if (guard) {
    const track = new THREE.Mesh(new THREE.TorusGeometry(guard.rad, 0.014, 6, 72),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false }));
    track.position.set(0, guard.dy, guard.dz);
    hoop.group.add(track);
  }

  // balls
  const ballGeo = new THREE.SphereGeometry(H.BALL_R, 28, 18);
  const ballMat = skinMaterial(ctx.skin, ctx.globeCanvas);
  const blobGeo = new THREE.PlaneGeometry(0.6, 0.6);
  const live = new Map();                             // ball id -> its mesh
  const spare = [];
  function takeBall() {
    let m = spare.pop();
    if (!m) {
      m = new THREE.Mesh(ballGeo, ballMat); m.castShadow = true;
      const blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false }));
      blob.rotation.x = -Math.PI / 2; blob.visible = false;
      m.userData.blob = blob;
      scene.add(m, blob);
    }
    m.visible = true;
    return m;
  }
  const ready = new THREE.Mesh(ballGeo, ballMat);     // the ball waiting to be flicked
  ready.position.set(0, H.START_Y, 0); ready.rotation.set(0, -Math.PI / 2, 0); ready.visible = false;
  scene.add(ready);
  let readyPop = 0;

  // dots that show where the ball will go
  const dots = [];
  for (let i = 0; i < DOTS; i++) {
    const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: '#ffffff', transparent: true, depthWrite: false }));
    d.scale.set(0.15, 0.15, 1); d.visible = false;
    scene.add(d); dots.push(d);
  }
  const sol = {};

  // wind streaks
  const streaks = [];
  if (L.wind) {
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false }));
      s.scale.set(1.4, 0.05, 1);
      s.position.set(lerp(-5.5, 5.5, Math.random()), lerp(0.9, 4.8, Math.random()), lerp(-L.dist - 1, -1.2, Math.random()));
      scene.add(s); streaks.push(s);
    }
  }

  // ---- the display at the top: a scoreboard, this player against the home team of the country
  const hud = makeHud({
    flag: flag(country.a2), title: country.name, sub: `Level ${ctx.index + 1}`, label: streakMode ? 'best in a row' : 'baskets', onPause: app.pause,
    versus: { me: skinIcon(ctx.skin, 64, ctx.globeCanvas), them: el('span', { class: 'flag', text: flag(country.a2) }) },
  });
  hud.marks(L.goals.map(v => v / t3), L.goals);
  hud.count(0, false); hud.bar(0);
  let rival = sim.rival, rivalDue = 0;                // the home team's score on the board, and when its next one shows
  hud.rival(rival, false);
  ui.setHud(hud.root);
  const clockText = s => `⏱️ ${s}`;
  const windText = w => {
    const n = Math.abs(w) < 0.45 ? 1 : Math.abs(w) < 0.65 ? 2 : 3;
    return w > 0 ? 'Wind ' + '►'.repeat(n) : '◄'.repeat(n) + ' Wind';
  };
  let leftTxt = null, resChip, lastSecs = -1, lastLeft = -1;
  if (timed) resChip = hud.chip('res', clockText(L.time));
  else {
    const ic = skinIcon(ctx.skin, 64, ctx.globeCanvas);
    ic.style.cssText = 'width:1.45rem;height:1.45rem;display:block';
    leftTxt = el('span', { text: '× ' + sim.left });
    resChip = hud.chip('res', el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '.35rem' } }, ic, leftTxt));
  }
  if (L.wind) hud.chip('wind', windText(sim.wind));

  // a short tip at the bottom, and a moving dot that shows how to flick
  let tip = el('div', { class: 'tip', text: L.tip || describe(ctx.index, country, ctx.fails) + '!' });
  ui.layerHud.appendChild(tip);
  const hideTip = () => { if (!tip) return; const n = tip; tip = null; n.classList.add('out'); setTimeout(() => n.remove(), 450); };
  const hint = el('div', { class: 'swipe-hint' });
  ui.layerHud.appendChild(hint);
  const showHint = on => hint.classList.toggle('on', on);
  if (ctx.index === 0) showHint(true);

  // ---- state
  let S = Math.min(app.w, app.h) || 800;              // the short side of the screen, in CSS pixels
  let now = 0, frame = 0, idle = 0;
  let g = null;                                       // the swipe in progress
  let queued = null;                                  // a flick made a moment before the next ball was ready
  let taps = 0, ended = false, endAt = 0;
  let netW = 0, netV = 0, netLean = 0, rimGlow = 0;
  let onFire = false, lastHintShot = -9;
  let call = null;                                    // the one cheer to show this frame

  const say = (text, cls, pri, ms = 850) => { if (!call || pri > call.pri) call = { text, cls, pri, ms }; };

  // ---- framing: the ball, the hoop's whole travel, the top of the ball's flight and the things in the way
  function frameCamera(w, h) {
    const v = frameFor(L, w, h, B);
    camera.fov = v.fov; camera.aspect = w / h;
    camera.position.set(0, v.y, v.z);
    camera.rotation.set(v.pitch, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  // ---- flicking
  // The direction of the swipe is the aim: it points at a spot on the hoop's line, as seen on the screen.
  function aimFor(ang) {
    const h = sim.rig.hoop;
    const b = toScreen(camera, 0, H.START_Y, 0, app.w, app.h);
    const r0 = toScreen(camera, 0, h.y + 0.2, h.z, app.w, app.h);
    const r1 = toScreen(camera, 1, h.y + 0.2, h.z, app.w, app.h);
    return (Math.tan(ang) * (b.y - r0.y)) / Math.max(1, r1.x - r0.x);
  }
  const angleTo = (x, y) => clamp(Math.atan2(x - g.x0, g.y0 - y), -MAX_ANG, MAX_ANG);

  function fire() {
    g.fired = true;
    const dx = g.top.x - g.x0, dy = g.y0 - g.top.y;
    const len = Math.hypot(dx, dy);
    let s = (len / Math.max(16, g.top.t - g.t0)) * 0.9;           // average speed of the whole swipe
    for (const q of g.pts) {                                      // speed over the last tenth of a second
      if (q.t < g.top.t - 100) continue;
      if (q.t < g.top.t - 12) s = Math.max(s, Math.hypot(g.top.x - q.x, g.top.y - q.y) / (g.top.t - q.t));
      break;
    }
    queued = { ang: angleTo(g.top.x, g.top.y), s: (s * 800) / S, len, at: now };
    tryShoot();
  }

  function tryShoot() {
    if (!queued) return;
    if (!sim.ready) { if (now - queued.at > 0.32 || sim.over || sim.outOfShots) queued = null; return; }
    const q = queued; queued = null;
    const h = sim.rig.hoop;
    const far = Math.pow(Math.hypot(h.x, h.z) / 6, 0.35);         // a far hoop wants a slightly faster flick
    let e = q.s / (store.data.flick * far) - 1;                   // faster or slower than this player's usual flick
    e = Math.max(e, -(1 - clamp(q.len / (0.22 * S), 0, 1)));      // a long swipe is never too soft
    if (!sim.shoot(aimFor(q.ang), e)) return;
    // learn the player's usual flick speed from real flicks; slow careful drags do not count
    const sample = q.s / far, cur = store.data.flick;
    if (sample > cur * 0.6) {
      const a = (store.data.flickN || 0) < 5 ? 0.25 : 0.05;
      store.data.flick = clamp(cur + (clamp(sample, cur * 0.5, cur * 2) - cur) * a, 1.3, 3.2);
      store.data.flickN = (store.data.flickN || 0) + 1;
    }
    audio.play('flick', clamp(q.s / 2.5, 0.3, 1.5));
    ready.visible = false; ready.position.set(0, H.START_Y, 0);
    taps = 0; idle = 0;
    showHint(false); hideTip();
  }

  function onPointer(type, e) {
    if (ended) return;
    const t = performance.now();
    if (type === 'down') {
      const p = { x: e.clientX, y: e.clientY, t };
      g = { x0: p.x, y0: p.y, t0: t, pts: [p], top: p, cur: p, fired: false };
      return;
    }
    if (!g) return;
    if (type === 'cancel') { g = null; return; }
    const p = { x: e.clientX, y: e.clientY, t };
    g.cur = p;
    if (!g.fired) {
      if (p.y > g.y0 + 2) { g.x0 = p.x; g.y0 = p.y; g.t0 = t; g.pts.length = 0; g.top = p; }   // pulling down restarts the swipe from the lowest point
      g.pts.push(p);
      if (g.pts.length > 48) g.pts.shift();
      if (p.y < g.top.y) g.top = p;
    }
    if (type === 'move') {
      if (g.fired) return;
      // a long, fast swipe lets go of the ball before the finger lifts
      const up = g.y0 - g.top.y;
      if (up > 0.34 * S && (up / Math.max(16, g.top.t - g.t0)) * (800 / S) > 0.6) fire();
    } else if (type === 'up') {
      if (!g.fired) {
        if (g.y0 - g.top.y >= 0.05 * S) fire();
        else if (++taps >= 2 && sim.ready) showHint(true);
      }
      g = null;
    }
  }

  // ---- things that happen in the game
  const at = e => toScreen(camera, e.x, e.y, e.z, app.w, app.h);

  // The big number is what the stars count: baskets, or the best run in an in-a-row level.
  let shown = 0;
  function refreshHud(pop) {
    const v = sim.value;
    hud.count(v, pop && v !== shown);
    shown = v;
    hud.chip('streak', sim.streak >= (streakMode ? 1 : 2) ? `${sim.streak} in a row` : '').classList.toggle('hot', sim.streak >= 3);
    hud.lead(v > rival);
    hud.bar(v / t3);
  }

  // The home team scores as the match goes by: with each ball that finishes, or with the clock. Its number
  // changes a moment later, so it never lands on top of the player's own basket. When the third star ends a
  // match early, the home team's last points go up the same way, before the result card.
  function syncRival() {
    const r = sim.rival;
    if (r > rival && !rivalDue) rivalDue = now + 0.6;
    if (!rivalDue || now < rivalDue) return;
    rivalDue = 0; rival = r;
    hud.rival(rival); hud.lead(sim.value > rival);
    audio.play('rival');
  }

  function onScore(e) {
    const p = at(e);
    if (e.swish) audio.play('swish');
    audio.play('score', e.streak);
    netV += 5.5; rimGlow = 1;
    fx.burst(p.x, p.y, {
      count: e.perfect || e.streak >= 3 ? 30 : 18, speed: 380, life: 0.75,
      colors: e.swish ? GOLD : [theme.accent, theme.accent2, '#ffffff'], shape: e.swish ? 'star' : 'dot',
    });
    fx.ring(p.x, p.y, e.swish ? '#ffd54a' : '#ffffff', 100);
    fx.text(p.x, p.y - 36 * fx.scale, String(streakMode ? e.streak : e.count), { size: 66, color: '#ffffff' });
    fx.feel(audio, 0.7 + Math.min(0.5, e.streak * 0.07));
    if (e.streak >= 3 && !onFire) { onFire = true; audio.setHeat(1); }
    // one short cheer: the most special one that applies
    if (e.streak === 3) { say('On fire!', 'fire low', 3); audio.play('fire'); }
    else if (e.streak === 5) say('Amazing!', 'fire low', 3);
    else if (e.streak === 8) say('Unstoppable!', 'fire low', 3);
    else if (e.streak > 8 && e.streak % 4 === 0) say(`${e.streak} in a row!`, 'fire low', 3);
    else if (e.perfect) { say('Perfect!', 'gold low', 2); audio.play('perfect'); }
    else if (!fx.calm && (e.swish || e.bank)) fx.text(p.x, p.y - 130 * fx.scale, e.swish ? 'Swish!' : 'Bank shot!', { size: 40, color: '#fff3b0', rise: 50, life: 0.7 });
    refreshHud(true);
  }

  function onStar(n) {
    hud.lit(n);
    audio.play('star', n - 1);
    const m = hud.root.querySelectorAll('.mark')[n - 1];
    if (m) {
      const r = m.getBoundingClientRect();
      fx.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 16, colors: GOLD, shape: 'star', speed: 300, life: 0.7 });
    }
    say(n === 1 ? '1 star!' : `${n} stars!`, 'gold low', 4, 900);
  }

  function onMiss(e) {
    if (onFire) { onFire = false; audio.setHeat(0); }
    refreshHud(false);
    if ((e.why === 'short' || e.why === 'long') && sim.shots - lastHintShot >= 3) {
      lastHintShot = sim.shots;
      say(e.why === 'short' ? 'Flick a little harder!' : 'Flick a little softer!', 'small low', 1, 1100);
    }
  }

  function onEvent(e) {
    switch (e.type) {
      case 'wind': hud.chip('wind', windText(e.wind)); break;
      case 'rim': audio.play('rim', e.v); netV += Math.min(2.5, e.v * 0.35); break;
      case 'board': audio.play('board', e.v); break;
      case 'floor': audio.play('floor', e.v); break;
      case 'block': {
        if (e.kind === 'bumper') audio.play('boing'); else audio.play('bump', e.v);
        let best = null, bd = 1e9;
        sim.rig.caps.forEach((c, i) => {
          const d = Math.hypot((c.ax + c.bx) / 2 - e.x, (c.ay + c.by) / 2 - e.y, (c.az + c.bz) / 2 - e.z);
          if (c.kind === e.kind && d < bd) { bd = d; best = blockMeshes[i]; }
        });
        if (best) best.userData.pulse = 1;
        break;
      }
      case 'score': onScore(e); break;
      case 'star': onStar(e.n); break;
      case 'hop': audio.play('jump'); break;
      case 'miss': onMiss(e); break;
      case 'timeup': say('Time!', 'low', 5, 900); audio.play('call'); break;
      case 'end': endAt = now + (sim.stars >= 3 ? 1.25 : 0.9); break;
    }
  }

  function finish() {
    ended = true;
    g = null; queued = null;
    showHint(false); hideTip();
    const r = sim.result();
    const me = APP.player || 'You';
    const them = rivalScore(L, 1);                     // every match ends with the home team on its last score
    // the scoreboard shows that score by now; this keeps the board and the card the same if the waits above change
    if (rival !== them) { rival = them; hud.rival(rival, false); hud.lead(r.value > rival); }
    const swishes = plural(r.swishes, 'swish', 'swishes'), baskets = plural(r.count, 'basket');
    const res = {
      stars: r.stars,
      score: r.value * 100 + r.swishes * 25,
      lines: streakMode
        ? [`${me} ${r.best} in a row · Home team ${them}`, `${baskets} · ${swishes}`]
        : [`${me} ${r.count} · Home team ${them}`, `${swishes} · best streak ${r.best}`],
      stats: { baskets: r.count, swishes: r.swishes, shots: r.shots, bestStreak: r.best },
    };
    if (!r.stars) {
      res.title = r.value >= t1 - 1 ? 'So close!' : 'Try again!';
      res.hint = streakMode ? `The home team made ${them} in a row. Make ${t1} in a row to win. You can do it!`
        : timed ? `The home team scored ${them}. Score ${plural(t1, 'basket')} in time to win. You can do it!`
          : `The home team scored ${them}. Score ${plural(t1, 'basket')} to win. You can do it!`;
    }
    ctx.onEnd(res);
  }

  // ---- drawing each frame
  function syncHoop(dt) {
    const h = sim.rig.hoop;
    hoop.group.position.set(h.x, h.y, h.z);
    // the net bounces when a ball drops through, and trails a little behind a moving hoop
    netV += (-180 * netW - 9 * netV) * dt; netW = clamp(netW + netV * dt, -0.6, 0.9);
    netLean += (clamp(-h.vx * 0.09, -0.35, 0.35) - netLean) * Math.min(1, dt * 6);
    hoop.netPivot.scale.set(1 - netW * 0.3, 1 + netW * 0.55, 1 - netW * 0.3);
    hoop.netPivot.rotation.z = netLean;
    rimGlow = Math.max(0, rimGlow - dt * 2.2);
    hoop.rimMat.emissiveIntensity = 0.3 + rimGlow * 1.6;
    if (marker) { marker.position.x = h.x; marker.position.z = h.z; }
  }

  function syncBlockers(dt) {
    const caps = sim.rig.caps;
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i], m = blockMeshes[i];
      m.position.set((c.ax + c.bx) / 2, (c.ay + c.by) / 2, (c.az + c.bz) / 2);
      const p = m.userData.pulse = Math.max(0, m.userData.pulse - dt * 4);
      if (c.kind === 'bumper') m.scale.setScalar(1 + p * 0.35);
      else { m.rotation.z = Math.atan2(c.by - c.ay, c.bx - c.ax) - Math.PI / 2; m.scale.set(1 + p * 0.35, 1, 1 + p * 0.35); }
    }
  }

  function syncBalls(dt) {
    const soft = !app.quality.shadows;                // soft round shadows stand in when real ones are switched off
    for (const m of live.values()) m.userData.seen = false;
    for (const b of sim.balls) {
      if (b.dead) continue;
      let m = live.get(b.id);
      if (!m) {
        m = takeBall(); live.set(b.id, m);
        m.rotation.copy(ready.rotation); m.scale.setScalar(1); m.userData.spin = 9;
      }
      m.userData.seen = true;
      m.position.set(b.x, b.y, b.z);
      const want = b.touched ? clamp((b.vz / H.BALL_R) * 0.6, -22, 22) : 9;      // backspin in the air, then it rolls
      m.userData.spin += (want - m.userData.spin) * Math.min(1, dt * 8);
      m.rotation.x += m.userData.spin * dt;
      if (b.fading) m.scale.setScalar(Math.max(0.02, m.scale.x - dt * 2.4));
      const blob = m.userData.blob;
      blob.visible = soft;
      if (soft) {
        const k = clamp(1 - b.y / 5, 0.12, 1);
        blob.position.set(b.x, 0.02, b.z);
        blob.scale.setScalar((1.6 - k * 0.6) * m.scale.x);
        blob.material.opacity = k * m.scale.x;
      }
      if (onFire && !b.resolved && !ended && (frame & 1)) {
        const p = toScreen(camera, b.x, b.y, b.z, app.w, app.h);
        fx.trail(p.x, p.y, '#ffb020', 16);
      }
    }
    for (const [id, m] of live) {
      if (m.userData.seen) continue;
      m.visible = false; m.userData.blob.visible = false;
      spare.push(m); live.delete(id);
    }
  }

  function syncReady(dt) {
    const show = !sim.over && !sim.outOfShots && sim.reload < 0.14;
    if (!show) { ready.visible = false; return; }
    if (!ready.visible) { ready.visible = true; readyPop = 0; ready.rotation.set(0, -Math.PI / 2, 0); ready.position.set(0, H.START_Y, 0); }
    readyPop = Math.min(1, readyPop + dt * 7);
    // the ball leans a little with the finger
    let lx = 0, ly = 0;
    if (g && !g.fired) {
      lx = clamp((g.cur.x - g.x0) / S, -0.3, 0.3) * 0.2;
      ly = clamp((g.y0 - g.cur.y) / S, 0, 0.3) * 0.18;
    }
    const k = Math.min(1, dt * 18);
    ready.position.x += (lx - ready.position.x) * k;
    ready.position.y += (H.START_Y + ly + Math.sin(now * 2.4) * 0.012 - ready.position.y) * k;
    ready.rotation.x = -ly * 1.5;
    ready.scale.setScalar(Math.max(0.01, ease.outBack(readyPop)));
  }

  function syncGuide() {
    let aim = null, n = 0, strong = true;
    if (sim.ready && !ended) {
      if (g && !g.fired && g.y0 - g.cur.y > S * 0.03) { aim = aimFor(angleTo(g.cur.x, g.cur.y)); n = L.guide ? DOTS : 5; }
      else if (L.guide && !g) { aim = sim.idealAim(); n = DOTS; strong = false; }
    }
    if (aim == null) { for (const d of dots) d.visible = false; return; }
    sim.solve(aim, 0, sol);
    const ph = (now * 1.1) % 1, w = sim.wind;
    for (let i = 0; i < DOTS; i++) {
      const d = dots[i];
      if (i >= n) { d.visible = false; continue; }
      const tt = ((i + ph) / DOTS) * sol.T;
      d.visible = true;
      d.position.set(sol.vx * tt + 0.5 * w * tt * tt, H.START_Y + sol.vy * tt - 0.5 * H.G * tt * tt, sol.vz * tt);
      d.material.opacity = (strong ? 0.9 : 0.55) * Math.min(1, (i + ph) / 1.5) * Math.min(1, (n - i - ph) / 2.5);
    }
  }

  function syncWind(dt) {
    if (!streaks.length) return;
    const v = Math.sign(sim.wind) * (2.5 + Math.abs(sim.wind) * 5);
    for (const s of streaks) {
      s.position.x += v * dt;
      if (s.position.x > 5.5) s.position.x -= 11; else if (s.position.x < -5.5) s.position.x += 11;
      s.material.opacity = 0.34 * clamp(1.15 - Math.abs(s.position.x) / 5.5, 0, 1);
    }
  }

  function syncHud() {
    if (timed) {
      const secs = Math.ceil(sim.time - 1e-6);
      if (secs === lastSecs) return;
      lastSecs = secs;
      hud.chip('res', clockText(secs));
      const hurry = sim.started && secs <= 5 && secs > 0;
      resChip.classList.toggle('pulse', hurry);
      if (hurry && !ended) audio.play('tick', 5 - secs);
    } else if (sim.left !== lastLeft) {
      lastLeft = sim.left;
      leftTxt.textContent = '× ' + sim.left;
    }
  }

  function update(dt, t) {
    now += dt; frame++;
    scenery.update(dt, t);
    if (queued && !ended) tryShoot();
    sim.step(dt);
    if (!ended) {
      call = null;
      for (const e of sim.events) onEvent(e);
      if (call) ui.callout(call.text, call.cls, call.ms);
      syncHud(); syncRival();
      // nothing flicked for a while: show how
      idle += dt;
      if (idle > 7 && sim.ready && !g && !hint.classList.contains('on')) showHint(true);
      if (tip && !L.tip && now > 4.5) hideTip();
    }
    sim.events.length = 0;
    syncHoop(dt); syncBlockers(dt); syncBalls(dt); syncReady(dt); syncGuide(); syncWind(dt);
    if (endAt && now >= endAt && !ended) finish();
  }

  function resize(w, h) {
    S = Math.min(w, h) || 800;
    frameCamera(w, h);
    court.banner.offset.x = h >= w ? 0 : 0.5;         // held sideways the ball sits in front of the wall, so the name moves out from behind it
    const b = toScreen(camera, 0, H.START_Y, 0, w, h);
    hint.style.left = b.x + 'px'; hint.style.top = b.y + 'px';
  }

  function dispose() {
    if (tip) tip.remove();
    hint.remove();
    store.save();                                     // keeps the learned flick speed
    disposeTree(scene);
  }

  return {
    scene, camera, update, resize, dispose, onPointer,
    setPaused(on) { if (on) { g = null; queued = null; } },
    sim,                                              // for the automated tests
  };
}
