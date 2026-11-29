// Globe Hoops: the rules, the levels and the ball physics. There is no drawing code in this file,
// so exactly the same code runs in the game and in the automated tests.
// Units are metres and seconds. The player stands at z = 0 and shoots toward negative z.
import { makeRng, clamp, lerp } from '../core/rng.js';
import { TABLE } from './hoops-table.js';

export const H = {
  G: 16,                 // gravity; a little stronger than real life so shots feel snappy
  BALL_R: 0.12,
  RIM_R: 0.24,           // multiplied by each level's rimScale
  TUBE: 0.02,
  RIM_Y: 3.05,
  START_Y: 0.95,
  TAN_E: Math.tan((48 * Math.PI) / 180), // every shot comes down into the hoop at 48 degrees
  STEP: 1 / 240,
  BOARD_HALF_W: 0.9, BOARD_LO: -0.15, BOARD_HI: 0.95, BOARD_GAP: 0.15, BOARD_T: 0.06,
  DEPTH_GAIN: 2.2,       // metres short or long for a flick that is 100% too soft or too hard
  RELOAD: 0.36,
  LIFE: 3.4,
};

// The first level (counting from 0) where each new thing appears.
export const FIRST = {
  offset: 2, slide: 4, time: 8, bob: 12, streak: 16, wind: 20, circle: 24, bar: 28, sweeper: 32, hop: 36,
  depth: 44, eight: 52, spinner: 60, drift: 68, bumper: 77, duo: 92, gust: 116,
};
const TIPS = {
  start: 'Flick the ball up to the hoop!',
  offset: 'Flick straight at the hoop!',
  slide: 'The hoop slides. Shoot where it is going!',
  time: 'Beat the clock! Shoot as fast as you like.',
  bob: 'Up and down it goes!',
  streak: 'Make them in a row!',
  wind: 'Windy! Aim a little into the wind.',
  circle: 'Round and round!',
  bar: 'Wait for the gap, then shoot!',
  sweeper: 'Shoot when the bar slides away!',
  hop: 'The hoop jumps when you score!',
  depth: 'Near and far!',
  eight: 'A figure of eight!',
  spinner: 'Shoot between the spinning arms!',
  drift: 'It floats everywhere now!',
  bumper: 'Bouncy guards! Time your shot.',
  duo: 'Two things in the way!',
  gust: 'The wind keeps changing!',
};
const MOTIONS = ['slide', 'bob', 'circle', 'hop', 'depth', 'eight', 'drift'];
const BLOCKS = ['bar', 'sweeper', 'spinner', 'bumper'];

// ---- deciding what each level contains ------------------------------------------------------
let PLAN = null;
let PLAN_N = 0;

function buildPlan(total) {
  const out = [];
  let prev = 'none';
  const introAt = new Map(Object.entries(FIRST).map(([k, v]) => [v, k]));
  for (let i = 0; i < total; i++) {
    const rng = makeRng('hoops-plan:' + i);
    const p = { kind: 'balls', metric: 'count', motion: 'none', blockers: [], wind: false, gust: false, intro: i === 0 ? 'start' : introAt.get(i) || null };
    const k = i % 6;
    if (i >= FIRST.time && k === 2) p.kind = 'time';
    if (i >= FIRST.streak && k === 4) p.metric = 'streak';

    // how the hoop moves
    const pool = [['none', i < FIRST.slide ? 1 : 0.45]];
    for (const m of MOTIONS) if (i >= FIRST[m]) pool.push([m, i - FIRST[m] < 8 ? 2 : 1]);
    const pick = list => {
      const sum = list.reduce((s, e) => s + e[1], 0);
      let r = rng.f() * sum;
      for (const e of list) { r -= e[1]; if (r <= 0) return e[0]; }
      return list[list.length - 1][0];
    };
    const choices = pool.filter(e => e[0] !== prev || pool.length === 1);
    p.motion = pick(choices);

    // things in the way
    if (i > FIRST.bar) {
      const okKind = (p.metric !== 'streak' || i >= 100) && (p.kind !== 'time' || i >= 50);
      if (okKind && rng.chance(0.34)) {
        const types = BLOCKS.filter(b => i >= FIRST[b]);
        p.blockers.push(rng.pick(types));
        if (i > FIRST.duo && rng.chance(0.3)) {
          const second = rng.pick(types.filter(b => b !== p.blockers[0]));
          if (second) p.blockers.push(second);
        }
      }
    }
    // wind
    if (i > FIRST.wind && rng.chance(0.3)) { p.wind = true; p.gust = i > FIRST.gust && rng.chance(0.5); }

    // the level where something first appears shows only that one new thing
    const intro = p.intro;
    if (intro) {
      p.blockers = []; p.wind = false; p.gust = false;
      if (MOTIONS.includes(intro)) p.motion = intro;
      else p.motion = intro === 'time' ? 'slide' : 'none';
      if (BLOCKS.includes(intro)) p.blockers = [intro];
      if (intro === 'duo') p.blockers = ['bar', 'spinner'];
      if (intro === 'wind') p.wind = true;
      if (intro === 'gust') { p.wind = true; p.gust = true; }
      if (intro === 'time') p.kind = 'time';
      if (intro === 'streak') p.metric = 'streak';
      if (intro !== 'time' && intro !== 'streak') { p.kind = 'balls'; p.metric = 'count'; }
    }
    if (i < FIRST.slide) p.motion = 'none';

    // the last stretch of the tour is a finale
    const fromEnd = total - 1 - i;
    if (total >= 60 && fromEnd < 6) {
      const finale = [
        { motion: 'drift', blockers: ['bumper'], wind: true, gust: true },
        { motion: 'eight', blockers: ['spinner'], wind: false },
        { motion: 'hop', blockers: ['bar'], wind: true },
        { motion: 'circle', blockers: ['bumper'], wind: false },
        { motion: 'depth', blockers: ['sweeper'], wind: true },
        { motion: 'slide', blockers: ['spinner'], wind: false },
      ][fromEnd];
      Object.assign(p, { kind: fromEnd === 2 ? 'time' : 'balls', metric: 'count', gust: false, intro: null }, finale);
    }
    prev = p.motion;
    out.push(p);
  }
  return out;
}

function plan(total) {
  if (!PLAN || PLAN_N !== total) { PLAN = buildPlan(total); PLAN_N = total; }
  return PLAN;
}

const flightTime = (x, y, z) => Math.sqrt(Math.max(0.2, (2 * (Math.hypot(x, z) * H.TAN_E + (y - H.START_Y))) / H.G));
// how far the hoop may travel sideways and still stay on an upright iPad screen
const xCap = d => clamp(0.4176 * (d + 2.8) - 1.15, 0.8, 2.4);

// ---- building one level -------------------------------------------------------------------------
export function makeLevel(idx, total = 165, fails = 0, table = TABLE) {
  const P = plan(total)[idx];
  const rng = makeRng('hoops:' + idx);
  const t = total > 1 ? idx / (total - 1) : 0;
  const wave = (idx % 6) / 5;                                  // each group of six levels climbs a little, then eases
  const D = clamp(Math.pow(t, 0.9) * 0.93 + 0.07 * wave * (0.4 + 0.6 * t), 0, 1);
  const Dm = P.intro ? D * 0.8 : D;                            // new things arrive gently
  const vary = () => rng.range(0.88, 1.1);

  const L = {
    idx, kind: P.kind, metric: P.metric, intro: P.intro, tip: P.intro ? TIPS[P.intro] : null,
    difficulty: D,
    balls: P.metric === 'streak' ? (idx < 80 ? 12 : 14) : idx < 40 ? 10 : 12,
    time: Math.round(lerp(30, 36, D)),
    dist: 0, rimScale: 1, hx0: 0, hy0: 0,
    motion: { type: P.motion, ax: 0, ay: 0, az: 0, w: 1, w2: 1, w3: 1, ph: rng.range(0, Math.PI * 2), spots: null },
    wind: 0, gust: P.gust,
    blockers: [],
    assist: null,
    guide: idx < 5 || fails >= 2,
    goals: null,
  };

  // distance and rim size
  let d = 4.2 + 4.0 * Math.pow(D, 0.85) + rng.range(-0.45, 0.45) * Math.min(1, D * 3);
  if (P.metric === 'streak') d *= 0.93;
  if (idx < 4) d = [4.2, 4.5, 4.6, 5.0][idx];
  L.dist = clamp(d, 4.0, 8.6);
  L.rimScale = lerp(1.25, 1.0, Math.pow(D, 0.9)) * (1 + 0.03 * Math.min(3, fails));
  const cap = xCap(L.dist);

  // where the hoop sits and how it moves
  const m = L.motion;
  const vmax = lerp(0.6, 1.35, Dm) * vary();                    // fastest the hoop ever travels, metres per second
  if (P.motion === 'none') {
    if (idx >= FIRST.offset) L.hx0 = idx === 2 ? 0.9 : idx === 3 ? -1.1 : rng.sign() * rng.range(0.3, Math.min(cap, 1.7));
    L.hy0 = idx < 4 ? 0 : rng.range(-0.25, 0.5) * Math.min(1, D * 2);
  } else {
    L.hy0 = rng.range(-0.1, 0.3) * Math.min(1, D * 2);
  }
  switch (P.motion) {
    case 'slide': m.ax = Math.min(cap, lerp(0.9, 2.2, Dm) * vary()); m.w = vmax / m.ax; break;
    case 'bob': m.ay = lerp(0.35, 0.85, Dm) * vary(); m.w = lerp(0.5, 1.3, Dm) / m.ay; L.hx0 = rng.sign() * rng.range(0, Math.min(cap, 1.2)) * Math.min(1, D * 3); break;
    case 'circle': m.ax = Math.min(cap, lerp(0.7, 1.5, Dm) * vary()); m.ay = m.ax * 0.55; m.w = vmax / m.ax; L.hy0 += 0.25; break;
    case 'eight': m.ax = Math.min(cap, lerp(0.9, 1.9, Dm) * vary()); m.ay = lerp(0.3, 0.6, Dm); m.w = (vmax * 0.9) / m.ax; L.hy0 += 0.2; break;
    case 'depth': m.az = Math.min(L.dist - 3.6, lerp(0.6, 1.4, Dm) * vary()); m.w = lerp(0.5, 1.2, Dm) / Math.max(0.3, m.az); L.hx0 = rng.sign() * rng.range(0, Math.min(cap, 1.0)); break;
    case 'drift':
      m.ax = Math.min(cap, lerp(0.8, 1.6, Dm) * vary()); m.ay = lerp(0.25, 0.5, Dm); m.az = Math.min(L.dist - 3.8, lerp(0.4, 0.9, Dm));
      m.w = (vmax * 0.85) / m.ax; m.w2 = m.w * 1.31; m.w3 = m.w * 0.63; L.hy0 += 0.2;
      break;
    case 'hop': {
      const n = 5;
      m.spots = [];
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        m.spots.push([side * rng.range(0.25, 1) * Math.min(cap, lerp(1.1, 2.1, Dm)), rng.range(-0.25, 0.6) * (0.4 + 0.6 * Dm), rng.range(-0.8, 0.8) * Dm]);
      }
      m.spots[0] = [0, 0, 0];
      break;
    }
  }

  // wind pushes the ball sideways while it flies
  if (P.wind) L.wind = rng.sign() * lerp(0.35, 0.8, Dm) * vary();

  // how much the game quietly helps
  const f3 = Math.min(3, fails);
  L.assist = {
    aim: lerp(0.62, 0.2, D) + 0.12 * f3,        // share of a near-miss that is corrected
    cap: lerp(0.75, 0.5, D) + 0.1 * f3,                       // how near (metres) counts as a near-miss
    leadX: clamp(1.1 - 0.5 * D + 0.15 * f3, 0.65, 1),          // share of the sideways leading done for the player
    leadYZ: clamp(1.05 - 0.15 * D + 0.1 * f3, 0.9, 1),
    wind: clamp(lerp(0.6, 0.25, D) + 0.15 * f3, 0, 0.9),
    db: idx < 3 ? 9 : lerp(0.55, 0.22, D) + 0.06 * f3, // flick-speed band that counts as perfect
  };

  // things in the way, placed along the path the ball normally takes
  const restY = H.RIM_Y + L.hy0;
  const T0 = flightTime(L.hx0, restY, -L.dist);
  const vy0 = (restY - H.START_Y + 0.5 * H.G * T0 * T0) / T0;
  const onPath = f => ({ x: L.hx0 * f, y: H.START_Y + vy0 * f * T0 - 0.5 * H.G * f * f * T0 * T0, z: -L.dist * f });
  const reach = Math.abs(L.hx0) + m.ax;                        // how far sideways shots can go
  P.blockers.forEach((type, n) => {
    const f = n === 0 ? rng.range(0.5, 0.62) : rng.range(0.3, 0.4);
    const p = onPath(f);
    const ph = rng.range(0, Math.PI * 2);
    const sp = lerp(1.3, 2.4, Dm) * vary();
    if (type === 'bar') L.blockers.push({ type, r: 0.13, e: 0.45, hl: Math.max(0.8, reach * f + 0.45), cx: p.x, cy: p.y, cz: p.z, ax: 0, ay: 0.62, w: sp, ph });
    else if (type === 'sweeper') L.blockers.push({ type, r: 0.11, e: 0.45, hl: 0.55, cx: p.x, cy: p.y, cz: p.z, ax: 1.6 + reach * f, ay: 0, w: sp * 0.8, ph });
    else if (type === 'spinner') L.blockers.push({ type, r: 0.085, e: 0.45, hl: 1.0, cx: p.x + rng.sign() * 0.12, cy: p.y - 0.55, cz: p.z, w: sp * 0.75 * rng.sign(), ph });
    else if (type === 'bumper') {
      const count = D > 0.75 ? 2 : 1;
      const w = lerp(1.2, 2.2, Dm) * rng.sign();
      // a bouncy guard circles the hoop like the hand of a clock, just in front of it; it is in the way at the top
      for (let k = 0; k < count; k++) L.blockers.push({ type, r: 0.2, e: 0.85, rad: 0.72, dy: -0.1, dz: 0.6, w, ph: ph + k * Math.PI });
    }
  });

  // star goals
  const g = table && table[idx];
  if (g && g.length === 3) L.goals = g.slice();
  else if (P.metric === 'streak') L.goals = [2, 3, 5];
  else if (P.kind === 'time') L.goals = [4, 7, 10];
  else L.goals = [Math.round(L.balls * 0.3), Math.round(L.balls * 0.5), Math.round(L.balls * 0.7)];
  if (fails > 2) {
    const floor = Math.max(1, Math.ceil(L.goals[0] * 0.6));
    L.goals[0] = Math.max(floor, L.goals[0] - (fails - 2));
  }
  return L;
}

// ---- where everything is at a moment in time -------------------------------------------------
const easeIO = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

function hoopPos(L, hop, t, o) {
  const m = L.motion;
  let x = L.hx0, y = H.RIM_Y + L.hy0, z = -L.dist;
  const p = m.ph + t * m.w;
  switch (m.type) {
    case 'slide': x += m.ax * Math.sin(p); break;
    case 'bob': y += m.ay * Math.sin(p); break;
    case 'circle': x += m.ax * Math.cos(p); y += m.ay * Math.sin(p); break;
    case 'eight': x += m.ax * Math.sin(p); y += m.ay * Math.sin(2 * p); break;
    case 'depth': z += m.az * Math.sin(p); break;
    case 'drift': x += m.ax * Math.sin(p); y += m.ay * Math.sin(m.ph * 2 + t * m.w2); z += m.az * Math.sin(m.ph * 3 + t * m.w3); break;
    case 'hop': {
      const a = m.spots[hop.from], b = m.spots[hop.to];
      const k = easeIO(clamp((t - hop.t0) / 0.45, 0, 1));
      x += lerp(a[0], b[0], k); y += lerp(a[1], b[1], k) + Math.sin(k * Math.PI) * 0.35; z += lerp(a[2], b[2], k);
      break;
    }
  }
  o.x = x; o.y = y; o.z = z;
  return o;
}

// The hoop and the moving things in the way, at one moment. Speeds come from the change since the last step.
class Rig {
  constructor(L) {
    this.L = L;
    this.t = 0;
    this.hop = { from: 0, to: 0, t0: -9 };
    this.hoop = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    this.caps = L.blockers.map(b => ({ kind: b.type, r: b.r, e: b.e, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, vax: 0, vay: 0, vaz: 0, vbx: 0, vby: 0, vbz: 0, ang: 0 }));
    this.place();
  }

  copy(o) {
    this.t = o.t;
    this.hop.from = o.hop.from; this.hop.to = o.hop.to; this.hop.t0 = o.hop.t0;
    Object.assign(this.hoop, o.hoop);
    for (let i = 0; i < this.caps.length; i++) Object.assign(this.caps[i], o.caps[i]);
    return this;
  }

  place() {
    const L = this.L, h = this.hoop, t = this.t;
    hoopPos(L, this.hop, t, h);
    for (let i = 0; i < this.caps.length; i++) {
      const b = L.blockers[i], c = this.caps[i];
      const p = b.ph + t * b.w;
      if (b.type === 'bar' || b.type === 'sweeper') {
        const cx = b.cx + b.ax * Math.sin(p), cy = b.cy + b.ay * Math.sin(p);
        c.ax = cx - b.hl; c.bx = cx + b.hl; c.ay = c.by = cy; c.az = c.bz = b.cz;
      } else if (b.type === 'spinner') {
        const ux = Math.cos(p) * b.hl, uy = Math.sin(p) * b.hl;
        c.ax = b.cx - ux; c.ay = b.cy - uy; c.bx = b.cx + ux; c.by = b.cy + uy; c.az = c.bz = b.cz; c.ang = p;
      } else {
        c.ax = c.bx = h.x + Math.sin(p) * b.rad; c.ay = c.by = h.y + b.dy + Math.cos(p) * b.rad; c.az = c.bz = h.z + b.dz;
      }
    }
  }

  advance(dt) {
    const h = this.hoop;
    const px = h.x, py = h.y, pz = h.z;
    const cs = this.caps;
    for (const c of cs) { c.vax = c.ax; c.vay = c.ay; c.vaz = c.az; c.vbx = c.bx; c.vby = c.by; c.vbz = c.bz; }
    this.t += dt;
    this.place();
    h.vx = (h.x - px) / dt; h.vy = (h.y - py) / dt; h.vz = (h.z - pz) / dt;
    for (const c of cs) {
      c.vax = (c.ax - c.vax) / dt; c.vay = (c.ay - c.vay) / dt; c.vaz = (c.az - c.vaz) / dt;
      c.vbx = (c.bx - c.vbx) / dt; c.vby = (c.by - c.vby) / dt; c.vbz = (c.bz - c.vbz) / dt;
    }
  }
}

// ---- collisions -------------------------------------------------------------------------------------
// Each returns the speed of the hit (0 when nothing was touched).
function hitCapsule(b, c) {
  const abx = c.bx - c.ax, aby = c.by - c.ay, abz = c.bz - c.az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let s = 0;
  if (len2 > 1e-9) s = clamp(((b.x - c.ax) * abx + (b.y - c.ay) * aby + (b.z - c.az) * abz) / len2, 0, 1);
  const qx = c.ax + abx * s, qy = c.ay + aby * s, qz = c.az + abz * s;
  let nx = b.x - qx, ny = b.y - qy, nz = b.z - qz;
  const d2 = nx * nx + ny * ny + nz * nz;
  const R = H.BALL_R + c.r;
  if (d2 >= R * R || d2 < 1e-12) return 0;
  const d = Math.sqrt(d2);
  nx /= d; ny /= d; nz /= d;
  b.x = qx + nx * R; b.y = qy + ny * R; b.z = qz + nz * R;
  const cvx = c.vax + (c.vbx - c.vax) * s, cvy = c.vay + (c.vby - c.vay) * s, cvz = c.vaz + (c.vbz - c.vaz) * s;
  const vn = (b.vx - cvx) * nx + (b.vy - cvy) * ny + (b.vz - cvz) * nz;
  if (vn >= 0) return 0;
  const j = -(1 + c.e) * vn;
  b.vx += j * nx; b.vy += j * ny; b.vz += j * nz;
  return -vn;
}

function hitRim(b, h, R) {
  const dx = b.x - h.x, dz = b.z - h.z;
  const dh = Math.hypot(dx, dz);
  if (dh < 1e-6) return 0;
  const qx = h.x + (dx / dh) * R, qz = h.z + (dz / dh) * R;   // nearest point on the rim circle
  let nx = b.x - qx, ny = b.y - h.y, nz = b.z - qz;
  const d2 = nx * nx + ny * ny + nz * nz;
  const RR = H.BALL_R + H.TUBE;
  if (d2 >= RR * RR || d2 < 1e-12) return 0;
  const d = Math.sqrt(d2);
  nx /= d; ny /= d; nz /= d;
  b.x = qx + nx * RR; b.y = h.y + ny * RR; b.z = qz + nz * RR;
  let rx = b.vx - h.vx, ry = b.vy - h.vy, rz = b.vz - h.vz;
  const vn = rx * nx + ry * ny + rz * nz;
  if (vn >= 0) return 0;
  // bounce, and lose a little of the sliding speed so the ball settles
  rx -= vn * nx; ry -= vn * ny; rz -= vn * nz;
  rx *= 0.97; ry *= 0.97; rz *= 0.97;
  const out = -0.52 * vn;
  b.vx = h.vx + rx + out * nx; b.vy = h.vy + ry + out * ny; b.vz = h.vz + rz + out * nz;
  return -vn;
}

function hitBoard(b, h, R) {
  const cz = h.z - R - H.BOARD_GAP - H.BOARD_T / 2;
  const qx = clamp(b.x, h.x - H.BOARD_HALF_W, h.x + H.BOARD_HALF_W);
  const qy = clamp(b.y, h.y + H.BOARD_LO, h.y + H.BOARD_HI);
  const qz = clamp(b.z, cz - H.BOARD_T / 2, cz + H.BOARD_T / 2);
  let nx = b.x - qx, ny = b.y - qy, nz = b.z - qz;
  const d2 = nx * nx + ny * ny + nz * nz;
  if (d2 >= H.BALL_R * H.BALL_R) return 0;
  if (d2 < 1e-10) { nx = 0; ny = 0; nz = 1; } else { const d = Math.sqrt(d2); nx /= d; ny /= d; nz /= d; }
  b.x = qx + nx * H.BALL_R; b.y = qy + ny * H.BALL_R; b.z = qz + nz * H.BALL_R;
  const vn = (b.vx - h.vx) * nx + (b.vy - h.vy) * ny + (b.vz - h.vz) * nz;
  if (vn >= 0) return 0;
  const j = -1.6 * vn;
  b.vx += j * nx; b.vy += j * ny; b.vz += j * nz;
  return -vn;
}

// ---- the game ----------------------------------------------------------------------------------------
export class HoopsSim {
  constructor(L, seed = 1) {
    this.L = L;
    this.R = H.RIM_R * L.rimScale;
    this.rig = new Rig(L);
    this.ghost = new Rig(L);         // used to look ahead without disturbing the real one
    this.rng = makeRng(seed);
    this.t = 0;
    this.acc = 0;
    this.balls = [];
    this.count = 0; this.streak = 0; this.best = 0; this.swishes = 0; this.shots = 0;
    this.done = 0;                                    // balls that have finished, scored or missed
    this.left = L.balls;
    this.time = L.time;
    this.started = false;
    this.reload = 0;
    this.stars = 0;
    this.over = false;
    this.wind = L.wind;
    this.events = [];
    this._f = { x: 0, y: 0, z: 0 };
    this._s = { vx: 0, vy: 0, vz: 0, T: 0, lat: 0, depth: 0, tx: 0, ty: 0, tz: 0 };
    this._order = L.motion.spots ? L.motion.spots.map((_, i) => i) : null;
  }

  get value() { return this.L.metric === 'streak' ? this.best : this.count; }
  get outOfShots() { return this.L.kind === 'time' ? this.time <= 0 : this.left <= 0; }
  // How much of the match is over, from 0 to 1: the balls that have finished, or the clock. A match that has
  // ended is all over, also when the third star ended it before the last ball or the last second.
  get used() {
    if (this.over) return 1;
    return this.L.kind === 'time' ? 1 - this.time / this.L.time : this.done / this.L.balls;
  }
  // The home team's score at this moment. Every match ends with the home team on its last score.
  get rival() { return rivalScore(this.L, this.used); }
  get ready() { return !this.over && this.reload <= 0 && !this.outOfShots; }

  future(dt, o) { return hoopPos(this.L, this.rig.hop, this.rig.t + dt, o); }

  // Where the hoop will be when a ball shot now gets there, and how far the wind will carry the ball.
  lead(o = {}) {
    const A = this.L.assist, h = this.rig.hoop, f = this._f;
    let T = flightTime(h.x, h.y, h.z);
    this.future(T, f);
    T = flightTime(lerp(h.x, f.x, A.leadX), lerp(h.y, f.y, A.leadYZ), lerp(h.z, f.z, A.leadYZ));
    this.future(T, f);
    o.T = T; o.fx = f.x; o.fy = f.y; o.fz = f.z; o.drift = 0.5 * this.wind * T * T;
    return o;
  }

  // The aim that would drop the ball in the middle of the hoop. Used by the practice player in tests.
  idealAim() {
    const A = this.L.assist, h = this.rig.hoop, l = this.lead();
    return h.x + (1 - A.leadX) * (l.fx - h.x) - (1 - A.wind) * l.drift;
  }

  // Turn an aim and a flick strength into a launch speed.
  //   aimX: the spot on the hoop's line the swipe points at (metres left or right of centre)
  //   power: flick speed compared with the player's usual flick (0 = the same, +0.2 = 20% faster)
  solve(aimX, power, o = this._s) {
    const A = this.L.assist, h = this.rig.hoop, l = this.lead();
    // the game does part of the leading; the player's own aim supplies the rest
    let tx = aimX + A.leadX * (l.fx - h.x) - A.wind * l.drift;
    const ty = h.y + A.leadYZ * (l.fy - h.y);
    const tz = h.z + A.leadYZ * (l.fz - h.z);
    // near-misses are pulled toward the spot that goes in
    const want = l.fx - l.drift;
    const err = tx - want, a = Math.abs(err);
    const pull = a <= A.cap ? A.aim : a < A.cap * 1.6 ? A.aim * (1 - (a - A.cap) / (A.cap * 0.6)) : 0;
    tx = want + err * (1 - pull);
    // inside the comfortable band the depth is perfect; outside it the ball lands short or long
    const over = Math.abs(power) <= A.db ? 0 : power - Math.sign(power) * A.db;
    const depth = clamp(over, -0.9, 0.9) * H.DEPTH_GAIN;
    const d0 = Math.hypot(tx, tz) || 1;
    const gx = tx + (tx / d0) * depth, gz = tz + (tz / d0) * depth;
    const D = Math.hypot(gx, gz), hgt = ty - H.START_Y;
    const T = Math.sqrt(Math.max(0.2, (2 * (D * H.TAN_E + hgt)) / H.G));
    o.vx = gx / T; o.vy = (hgt + 0.5 * H.G * T * T) / T; o.vz = gz / T; o.T = T;
    o.lat = tx - want; o.depth = depth; o.tx = gx; o.ty = ty; o.tz = gz;
    return o;
  }

  shoot(aimX, power) {
    if (!this.ready) return null;
    const s = this.solve(aimX, power);
    const b = {
      x: 0, y: H.START_Y, z: 0, vx: s.vx, vy: s.vy, vz: s.vz, py: H.START_Y,
      age: 0, touched: false, board: false, blocked: false, scored: false, resolved: false, dead: false,
      crossed: false, bounces: 0, lat: s.lat, depth: s.depth, T: s.T, id: this.shots, wind: this.wind,
    };
    this.balls.push(b);
    this.shots++;
    this.started = true;
    this.reload = H.RELOAD;
    if (this.L.kind !== 'time') this.left--;
    this.events.push({ type: 'shot', ball: b });
    if (this.L.gust) {
      this.wind = this.rng.sign() * Math.abs(this.L.wind) * this.rng.range(0.45, 1.1);
      this.events.push({ type: 'wind', wind: this.wind });
    }
    return b;
  }

  step(dt) {
    this.acc += dt;
    let n = 0;
    while (this.acc >= H.STEP && n++ < 40) { this.sub(H.STEP); this.acc -= H.STEP; }
    if (n >= 40) this.acc = 0;
    // forget balls that have finished
    if (this.balls.length && this.balls[0].dead) this.balls = this.balls.filter(b => !b.dead);
  }

  sub(h) {
    this.t += h;
    this.rig.advance(h);
    if (this.reload > 0) this.reload -= h;
    if (this.started && this.L.kind === 'time' && this.time > 0 && !this.over) {
      this.time -= h;
      if (this.time <= 0) { this.time = 0; this.events.push({ type: 'timeup' }); }
    }
    let live = 0;
    for (const b of this.balls) {
      if (b.dead) continue;
      this.moveBall(b, this.rig, h, true);
      if (!b.resolved) live++;
    }
    if (!this.over) {
      if (this.stars >= 3) this.finish();
      else if (this.outOfShots && live === 0) this.finish();
    }
  }

  finish() {
    this.over = true;
    this.events.push({ type: 'end', stars: this.stars });
  }

  // One small step for one ball. With real = false nothing in the game changes (used to look ahead).
  moveBall(b, rig, h, real) {
    const hoop = rig.hoop, R = this.R;
    const prevRel = b.y - (hoop.y - hoop.vy * h);
    b.age += h;
    b.vy -= H.G * h;
    b.vx += b.wind * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;

    // things in the way
    for (const c of rig.caps) {
      const v = hitCapsule(b, c);
      if (v > 0) { b.blocked = true; b.touched = true; if (real && v > 0.6) this.events.push({ type: 'block', kind: c.kind, v, x: b.x, y: b.y, z: b.z }); }
    }
    // rim and backboard
    const vr = hitRim(b, hoop, R);
    if (vr > 0) { b.touched = true; if (real && vr > 0.5) this.events.push({ type: 'rim', v: vr, x: b.x, y: b.y, z: b.z }); }
    const vb = hitBoard(b, hoop, R);
    if (vb > 0) { b.touched = true; b.board = true; b.vz += 0.12; if (real && vb > 0.5) this.events.push({ type: 'board', v: vb, x: b.x, y: b.y, z: b.z }); }

    // through the hoop?
    const rel = b.y - hoop.y;
    if (prevRel > 0 && rel <= 0) {
      const dh = Math.hypot(b.x - hoop.x, b.z - hoop.z);
      if (!b.crossed) { b.crossed = true; b.cx = b.x - hoop.x; b.cz = b.z - hoop.z; }
      if (!b.resolved && dh < R - 0.01) {
        b.scored = true; b.resolved = true;
        // the net slows the ball and carries it with the hoop
        b.vx = hoop.vx + (b.vx - hoop.vx) * 0.3; b.vz = hoop.vz + (b.vz - hoop.vz) * 0.3; b.vy *= 0.6;
        if (real) this.onScore(b, dh);
      }
    } else if (prevRel < 0 && rel >= 0 && Math.hypot(b.x - hoop.x, b.z - hoop.z) < R) {
      // a ball cannot come up through the net
      b.y = hoop.y - 0.002; b.vy = hoop.vy - Math.abs(b.vy - hoop.vy) * 0.4;
    }

    // a miss is settled once the ball has dropped well below the rim
    if (!b.resolved && ((rel < -0.4 && b.vy < 0) || b.age > H.LIFE)) {
      b.resolved = true;
      if (real) this.onMiss(b);
    }

    // floor
    if (b.y < H.BALL_R) {
      b.y = H.BALL_R;
      if (b.vy < 0) {
        const v = -b.vy;
        b.vy = v * 0.6; b.vx *= 0.85; b.vz *= 0.85; b.bounces++;
        if (real && v > 1.2) this.events.push({ type: 'floor', v, x: b.x, y: b.y, z: b.z });
        if (b.bounces >= 2) b.fading = true;
      }
    }
    if (b.age > H.LIFE + 0.6 || (b.fading && b.age > 2.2 && b.resolved)) b.dead = true;
  }

  onScore(b, dh) {
    this.done++;
    this.count++; this.streak++;
    if (this.streak > this.best) this.best = this.streak;
    const swish = !b.touched;
    if (swish) this.swishes++;
    const h = this.rig.hoop;
    this.events.push({ type: 'score', count: this.count, streak: this.streak, swish, perfect: swish && dh < 0.045, bank: b.board, x: h.x, y: h.y, z: h.z });
    const g = this.L.goals, v = this.value;
    while (this.stars < 3 && v >= g[this.stars]) { this.stars++; this.events.push({ type: 'star', n: this.stars }); }
    if (this.L.motion.type === 'hop' && this.stars < 3) {
      const hop = this.rig.hop, n = this.L.motion.spots.length;
      hop.from = hop.to; hop.to = (hop.to + 1 + this.rng.int(0, n - 2)) % n; hop.t0 = this.rig.t + 0.25;
      this.events.push({ type: 'hop' });
    }
  }

  onMiss(b) {
    this.done++;
    this.streak = 0;
    // say why, when the cause is clear: the flick was too soft or too hard
    let why = b.blocked ? 'blocked' : 'aim';
    if (!b.blocked && Math.abs(b.depth) > 0.14 && Math.abs(b.depth) > Math.abs(b.lat) * 1.2) why = b.depth < 0 ? 'short' : 'long';
    this.events.push({ type: 'miss', why, lat: b.lat, depth: b.depth, x: b.x, y: b.y, z: b.z });
  }

  // Would this shot go in if taken right now? Looks ahead on a copy; changes nothing.
  testShot(aimX, power) {
    const s = this.solve(aimX, power, {});
    const b = { x: 0, y: H.START_Y, z: 0, vx: s.vx, vy: s.vy, vz: s.vz, age: 0, touched: false, board: false, blocked: false, scored: false, resolved: false, dead: false, crossed: false, bounces: 0, lat: 0, depth: 0, wind: this.wind };
    const g = this.ghost.copy(this.rig);
    const h = H.STEP * 2;
    for (let i = 0; i < 700 && !b.resolved; i++) { g.advance(h); this.moveBall(b, g, h, false); }
    return b.scored;
  }

  result() {
    return { stars: this.stars, value: this.value, count: this.count, shots: this.shots, swishes: this.swishes, best: this.best };
  }
}

// Every level is a match against the home team of its country. The home team's last score is always one short
// of the first star's goal, so beating the home team and winning the first star are the same thing.
// used: how much of the match is over, from 0 to 1. The home team finishes scoring a little before the end, so
// the last shots are taken knowing the score to beat. In an in-a-row level its best run stands from the start.
const RIVAL_DONE = 0.8;
export function rivalScore(L, used = 1) {
  const last = Math.max(0, L.goals[0] - 1);
  if (L.metric === 'streak') return last;
  return Math.min(last, Math.floor(last * clamp(used / RIVAL_DONE, 0, 1) + 1e-9));
}

// How far the hoop travels, for framing the camera: { x0, x1, y0, y1, z0, z1 } of the rim centre.
export function hoopBounds(L) {
  const o = { x: 0, y: 0, z: 0 };
  const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
  const eat = () => { b.x0 = Math.min(b.x0, o.x); b.x1 = Math.max(b.x1, o.x); b.y0 = Math.min(b.y0, o.y); b.y1 = Math.max(b.y1, o.y); b.z0 = Math.min(b.z0, o.z); b.z1 = Math.max(b.z1, o.z); };
  const m = L.motion;
  if (m.type === 'hop') {
    for (let i = 0; i < m.spots.length; i++) { hoopPos(L, { from: i, to: i, t0: -9 }, 0, o); eat(); o.y += 0.35; eat(); }
  } else {
    const span = m.type === 'none' ? 0 : m.type === 'drift' ? 120 : (Math.PI * 2) / Math.max(0.05, m.w);
    const n = m.type === 'none' ? 1 : m.type === 'drift' ? 900 : 120;
    for (let i = 0; i < n; i++) { hoopPos(L, null, (i / n) * span, o); eat(); }
  }
  return b;
}

// ---- a practice player, used to set the star goals and to test that every level can be passed ----
export const BOTS = {
  strong: { dir: 0.03, speed: 0.12, lead: 0.2, windErr: 0.22, cadence: 0.85, jitter: 0.05 },
  weak: { dir: 0.06, speed: 0.22, lead: 0.4, windErr: 0.45, cadence: 1.3, jitter: 0.12 },
  perfect: { dir: 0, speed: 0, lead: 0, windErr: 0, cadence: 0.8, jitter: 0 },
};

// each: called with the game after every step, for a test that wants to watch the match go by
export function botPlay(L, skill, seed = 1, each = null) {
  const sim = new HoopsSim(L, seed);
  const rng = makeRng('bot:' + seed);
  const A = L.assist;
  const kd = 2.1 + L.dist / 3;                    // metres at the hoop per radian of swipe direction
  const dt = 1 / 60;
  let wait = 0.5, tries = 0, guard = 0, delay = -1;
  while (!sim.over && guard++ < 120000) {
    sim.step(dt);
    sim.events.length = 0;
    if (each) each(sim);
    wait -= dt;
    if (delay >= 0) {
      delay -= dt;
      if (delay <= 0 && sim.ready) {
        const l = sim.lead(), h = sim.rig.hoop;
        const noise = rng.gauss() * skill.dir * kd
          + rng.gauss() * skill.lead * Math.abs((1 - A.leadX) * (l.fx - h.x))
          + rng.gauss() * skill.windErr * Math.abs((1 - A.wind) * l.drift);
        sim.shoot(sim.idealAim() + noise, rng.gauss() * skill.speed);
        wait = skill.cadence * (0.85 + 0.3 * rng.f());
        delay = -1; tries = 0;
      }
      continue;
    }
    if (wait > 0 || !sim.ready) continue;
    if (L.motion.type === 'hop' && sim.balls.some(b => !b.resolved)) continue;
    // with something in the way, wait for a moment when a clean shot gets through
    if (L.blockers.length && tries < 45 && !sim.testShot(sim.idealAim(), 0)) { wait = 0.07; tries++; continue; }
    delay = Math.abs(rng.gauss()) * skill.jitter;   // people never let go at exactly the right instant
  }
  return sim.result();
}
