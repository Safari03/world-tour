// Sky Roller: the track, the rules and the ball's physics, with no drawing. roller.js shows it on screen.
// A track mixes two kinds of part: obstacles to get past, and colour runs, where the ball takes a colour and
// rolls through rows of coloured balls in time with the song.
// Distances are in metres. s runs along the track (the ball rolls toward larger s), x is left-right, y is up.
import { makeRng, clamp, lerp } from '../core/rng.js';

export const R = {
  BALL: 0.5, G: 30, W: 6, STEP: 1 / 120,
  LAT_MAX: 15, LAT_K: 13, LAT_K_ICE: 5, GRIP: 26, GRIP_ICE: 3, GRIP_AIR: 9,
  ACC: 11, JUMP_VY: 11, BOOST: 1.45, BOOST_T: 1.5,
  EDGE: 0.22,            // how far past an edge the middle of the ball can go before it drops
  GEM_R: 0.95, TOKEN_R: 1.15, THICK: 0.6, CRUMBLE: 0.6, FALL: 6, KICK_MAX: 5.5,
  // colour runs
  BEAT: 60 / 116,        // seconds between rows; the Sky Roller song in audio.js keeps the same time
  LANES: [-2, 0, 2],     // where the three lanes are, left to right
  REACH: 1.1,            // a ball on its way to its own colour reaches it from this far, a little past the lane's edge
  LEAD: 4,               // beats of clear road before the first row
  // keeping time: the ball may roll this much faster or slower to meet a row on its beat, and aims to be this many
  // seconds early, so that the row's note can still be set to sound exactly on the beat
  PACE_K: 4, PACE_MAX: 0.14, AIM: 0.03,
};

// The country (counted from 0) where each new kind of track first appears.
export const FIRST = {
  gates: 1, lanes: 2, jump: 4, bridge: 7, movers: 10, zigzag: 14, bumpers: 18, ramp: 23,
  ice: 28, spinners: 34, slide: 42, boost: 50, conveyor: 60, crumble: 72,
};
const ORDER = Object.keys(FIRST);
// The country where colour runs first appear. Every later country has at least one.
export const COLOURS_FROM = 3;
export const COLOUR_NAMES = ['Blue', 'Yellow', 'Pink', 'Green'];
// the new kind of track a country brings in, if any
export const introOf = idx => (idx === 0 ? 'start' : idx === COLOURS_FROM ? 'colours' : ORDER.find(k => FIRST[k] === idx) || null);

const TIPS = {
  start: 'Slide your finger to steer the ball!',
  gates: 'Roll through the gaps!',
  lanes: 'Watch out for the holes!',
  jump: 'Jump pads fling you over the gaps!',
  bridge: 'Stay on the narrow bridge!',
  movers: 'Dodge the sliding blocks!',
  zigzag: 'Follow the zigzag path!',
  bumpers: 'Boing! Bouncy bumpers!',
  ramp: 'Ramps send you flying!',
  ice: 'Careful, ice is slippery!',
  spinners: 'Slip past the spinning arms!',
  slide: 'Ride the sliding bridge!',
  boost: 'Zoom! Roll over the speed pad!',
  conveyor: 'The moving floor pushes you sideways!',
  crumble: 'Hurry! The bridge crumbles behind you!',
  colours: 'Your ball takes a color. Roll into the same color!',
};

// how far a sliding thing has moved sideways at time t, and how fast it is moving
export const slideOff = (o, t) => (o.ax ? o.ax * Math.sin(o.ph + o.w * t) : 0);
const slideVel = (o, t) => (o.ax ? o.ax * o.w * Math.cos(o.ph + o.w * t) : 0);
const slopeOf = p => (p.y1 - p.y0) / (p.s1 - p.s0);

// ---- building a track ------------------------------------------------------------------------
class Gen {
  constructor(L, rng, idx, D) {
    this.L = L; this.rng = rng; this.idx = idx; this.D = D;
    this.s = 0; this.y = 0; this.half = L.W / 2;
    this.gx = 0;                    // where the safe line was last
    this.spots = [];                // places a star could go
    this.chunk = 0;
    this.easy = idx < 2;            // the first stars sit right on the line of gems
  }

  // Rails keep the ball on. They are everywhere in the first countries, then only where a part asks for them.
  rail(want = false) { return this.idx < 3 || want ? 3 : 0; }

  piece(o) {
    const p = Object.assign({
      s0: this.s, s1: this.s, x0: -this.half, x1: this.half, y0: this.y, y1: this.y,
      type: 'normal', rail: 0, ax: 0, w: 0, ph: 0, cv: 0, chunk: this.chunk,
    }, o);
    p.i = this.L.pieces.length;
    this.L.pieces.push(p);
    return p;
  }

  flat(len, o) { const p = this.piece(Object.assign({ s1: this.s + len }, o)); this.s += len; return p; }

  // y is the height of the floor under the gem; on >= 0 ties it to a sliding piece
  gem(s, x, y = this.y, on = -1) { this.L.gems.push({ s, x, y: y + R.BALL + 0.1, on }); }

  gems(s0, s1, fx, step = 2.4) {
    if (s1 <= s0) return;
    const n = Math.max(1, Math.round((s1 - s0) / step));
    for (let i = 0; i <= n; i++) { const s = lerp(s0, s1, i / n); this.gem(s, fx(s)); }
  }

  way(s, x) { this.L.guide.push({ s, x }); this.gx = x; }

  spot(s, x, o) { this.spots.push(Object.assign({ s, x, y: this.y + R.BALL + 0.2, on: -1, chunk: this.chunk }, o)); }

  block(s, x0, x1, o) {
    this.L.blocks.push(Object.assign({ s0: s - 0.45, s1: s + 0.45, x0, x1, y: this.y, h: 1.1, ax: 0, w: 0, ph: 0, kind: 'block' }, o));
  }

  round(s, x, o) { this.L.rounds.push(Object.assign({ s, x, y: this.y, rad: 0.6, h: 1.2, bouncy: false }, o)); }
}

const nearest = (list, x) => list.reduce((b, v) => (Math.abs(v - x) < Math.abs(b - x) ? v : b), list[0]);

// Each part of a track. A part starts and ends on a full-width floor, so any part can follow any other.
const CHUNKS = {
  // an easy stretch with a curve of gems
  run(g) {
    const len = g.rng.range(14, 20), s0 = g.s, k = g.rng.pick([1, 2]);
    const amp = g.rng.sign() * g.rng.range(0.9, g.half - 1.1);
    const f = s => amp * Math.sin(((s - s0) / len) * Math.PI * k);
    g.flat(len, { rail: g.rail(g.D < 0.25) });
    g.gems(s0 + 2, s0 + len - 2, f);
    for (let s = s0 + 2; s < s0 + len; s += 3) g.way(s, f(s));
    const sm = s0 + len * (k === 1 ? 0.5 : 0.25);
    g.spot(sm, g.easy ? f(sm) : -Math.sign(f(sm) || 1) * (g.half - 0.9));
  },

  // blocks to weave around
  slalom(g) {
    const n = Math.round(lerp(3, 5, g.D) + g.rng.range(-0.4, 0.4)), sp = lerp(8, 6.2, g.D), bw = lerp(1.6, 2.2, g.D), s0 = g.s;
    const lanes = [-2, 0, 2];
    g.flat(5 + n * sp, { rail: g.rail(g.idx < 14) });
    let open = nearest(lanes, g.gx), last = null, prevOpen = open;
    const rows = [];
    for (let i = 0; i < n; i++) {
      const sb = s0 + 5 + i * sp;
      let blocked;
      if (g.D > 0.45 && g.rng.chance(0.4)) {
        open = g.rng.pick(lanes.filter(x => Math.abs(x - open) <= 2));
        blocked = lanes.filter(x => x !== open);
      } else {
        const b = g.rng.pick(lanes.filter(x => x !== last));
        blocked = [b]; last = b;
        if (b === open) open = g.rng.pick(lanes.filter(x => x !== b && Math.abs(x - open) <= 2));
      }
      for (const x of blocked) {
        if (g.rng.chance(0.5)) g.round(sb, x, { rad: bw / 2 }); else g.block(sb, x - bw / 2, x + bw / 2);
      }
      g.gem(sb - sp / 2, (prevOpen + open) / 2); g.gem(sb, open);
      g.way(sb - 1.6, open); g.way(sb + 1.6, open);
      rows.push({ sb, open, blocked });
      prevOpen = open;
    }
    const row = g.rng.pick(rows), bx = nearest(row.blocked, row.open);
    g.spot(row.sb + 3.3, g.easy ? row.open : bx);
  },

  // walls with one gap to roll through
  gates(g) {
    const n = Math.round(lerp(2, 4, g.D) + g.rng.range(-0.4, 0.4)), sp = lerp(11, 8, g.D), gw = lerp(3.4, 2.1, g.D), s0 = g.s;
    g.flat(6 + n * sp, { rail: g.rail(g.idx < 14) });
    const lim = g.half - gw / 2 - 0.15, reach = lerp(2.6, 3.8, g.D);
    let xg = clamp(g.gx, -lim, lim);
    for (let i = 0; i < n; i++) {
      const sw = s0 + 6 + i * sp;
      let nx = xg, tries = 0;
      do { nx = g.rng.range(-lim, lim); } while (Math.abs(nx - xg) < 1.1 && tries++ < 8);
      xg = clamp(nx, xg - reach, xg + reach);
      if (xg - gw / 2 > -g.half + 0.3) g.block(sw, -g.half, xg - gw / 2, { kind: 'wall' });
      if (xg + gw / 2 < g.half - 0.3) g.block(sw, xg + gw / 2, g.half, { kind: 'wall' });
      g.gem(sw - 2.5, xg); g.gem(sw, xg); g.gem(sw + 2.5, xg);
      g.way(sw - 3.5, xg); g.way(sw + 1.5, xg);
      if (i === 0 || g.rng.chance(0.5)) {
        const side = xg > 0 ? -1 : 1;                      // the roomier side
        g.spot(sw + 3.1, g.easy ? xg : clamp(xg + side * (gw / 2 + 1.0), -g.half + 0.8, g.half - 0.8));
      }
    }
  },

  // part of the floor is missing; only a lane is left
  lanes(g) {
    const lw = lerp(3.0, 1.9, g.D);
    const sections = g.D > 0.4 && g.rng.chance(0.5) ? 2 : 1;
    g.flat(6.5, { rail: g.rail() });
    let prev = null;
    for (let k = 0; k < sections; k++) {
      const hl = lerp(6, 10, g.D) * g.rng.range(0.9, 1.1);
      const kinds = g.D > 0.25 ? ['left', 'right', 'mid', 'both'] : ['left', 'right', 'both'];
      const kind = g.rng.pick(kinds.filter(o => o !== prev));
      prev = kind;
      const a = g.s;
      const ranges = kind === 'left' ? [[-g.half, -g.half + lw]] : kind === 'right' ? [[g.half - lw, g.half]]
        : kind === 'mid' ? [[-lw / 2, lw / 2]] : [[-g.half, -g.half + lw * 0.85], [g.half - lw * 0.85, g.half]];
      for (const [x0, x1] of ranges) g.piece({ s0: a, s1: a + hl, x0, x1 });
      g.s += hl;
      const from = g.gx;
      const r0 = ranges.reduce((b, r) => (Math.abs((r[0] + r[1]) / 2 - from) < Math.abs((b[0] + b[1]) / 2 - from) ? r : b), ranges[0]);
      const c = (r0[0] + r0[1]) / 2;
      g.gems(a - 4.5, a - 0.5, s => lerp(from, c, (s - (a - 4.5)) / 4), 2);
      g.gems(a + 1.5, a + hl - 1, () => c, 2.6);
      g.way(a - 1.2, c); g.way(a + hl + 0.5, c);
      // a star hovers over the hole, just off the lane's edge
      const edge = kind === 'mid' ? r0[g.rng.int(0, 1)] : Math.abs(r0[0]) < Math.abs(r0[1]) ? r0[0] : r0[1];
      g.spot(a + hl * 0.5, g.easy ? c : edge + Math.sign(edge - c) * 0.5);
      if (k < sections - 1) g.flat(5, { rail: g.rail() });
    }
    g.flat(5, { rail: g.rail() });
  },

  // a pad that flings the ball over a gap
  jump(g) {
    const L = g.L, v = L.speed, T = (2 * R.JUMP_VY) / R.G, dist = v * T;
    const reps = g.D > 0.55 && g.rng.chance(0.45) ? 2 : 1;
    for (let k = 0; k < reps; k++) {
      const lead = 7, a = g.s;
      const pw = g.idx < 30 ? g.half * 2 : lerp(5.2, 3.2, g.D);
      const padX = clamp(g.gx * 0.5, -g.half + pw / 2, g.half - pw / 2);
      g.flat(lead, { rail: g.rail() });
      const p0 = a + lead - 2.0, p1 = a + lead - 0.25, sp = (p0 + p1) / 2;
      L.pads.push({ kind: 'jump', s0: p0, s1: p1, x0: padX - pw / 2, x1: padX + pw / 2, y: g.y, vy: R.JUMP_VY });
      g.s += dist * 0.55;
      const narrow = g.D > 0.35 && g.rng.chance(0.5);
      const lwid = narrow ? lerp(5, 3.2, g.D) : g.half * 2;
      const lx = narrow ? clamp(padX + g.rng.range(-1.3, 1.3), -g.half + lwid / 2, g.half - lwid / 2) : 0;
      const landLen = Math.max(9, sp + dist * R.BOOST + 3 - g.s);
      g.flat(landLen, narrow ? { x0: lx - lwid / 2, x1: lx + lwid / 2 } : { rail: g.rail() });
      const landX = narrow ? lx : padX;
      for (const q of [0.2, 0.36, 0.5, 0.64, 0.8]) {
        const tau = q * T;
        g.gem(sp + v * tau, lerp(padX, landX, q), g.y + R.JUMP_VY * tau - 0.5 * R.G * tau * tau);
      }
      g.gems(a + 1, p0 - 0.6, () => padX, 2.2);
      g.way(a + 1.5, padX); g.way(sp, padX); g.way(sp + dist, landX); g.way(g.s - 1, landX);
      const mid = lerp(padX, landX, 0.5), top = R.JUMP_VY * (T / 2) - 0.5 * R.G * (T / 2) ** 2;
      g.spot(sp + dist * 0.5, g.easy ? mid : clamp(mid + g.rng.sign() * 1.9, -g.half + 0.4, g.half - 0.4), { y: g.y + R.BALL + top + 0.1 });
    }
  },

  // a narrow bridge with nothing on either side
  bridge(g) {
    const bl = lerp(12, 22, g.D) * g.rng.range(0.85, 1.1), bw = lerp(2.7, 1.5, g.D);
    const bend = g.D > 0.3 && g.rng.chance(0.5);
    const xb = g.D < 0.12 ? 0 : g.rng.range(-1.5, 1.5);
    const from = g.gx;
    g.flat(5.5, { rail: g.rail() });
    const a = g.s;
    g.gems(a - 4, a - 0.6, s => lerp(from, xb, (s - (a - 4)) / 3.4), 1.7);
    if (!bend) {
      g.piece({ s0: a, s1: a + bl, x0: xb - bw / 2, x1: xb + bw / 2 });
      g.gems(a + 1.2, a + bl - 1, () => xb, 2.6);
      g.way(a - 1, xb); g.way(a + bl + 0.5, xb);
    } else {
      const dir = xb > 0 ? -1 : 1, xb2 = xb + dir * (bw - 0.15), m = a + bl / 2;
      g.piece({ s0: a, s1: m + 1.6, x0: xb - bw / 2, x1: xb + bw / 2 });
      g.piece({ s0: m - 1.6, s1: a + bl, x0: xb2 - bw / 2, x1: xb2 + bw / 2 });
      g.gems(a + 1.2, m - 1.6, () => xb, 2.6); g.gem(m, (xb + xb2) / 2); g.gems(m + 1.6, a + bl - 1, () => xb2, 2.6);
      g.way(a - 1, xb); g.way(m - 1.3, xb); g.way(m + 1.3, xb2); g.way(a + bl + 0.5, xb2);
    }
    const side = g.rng.sign();
    g.spot(a + bl * 0.28, g.easy ? xb : xb + side * (bw / 2 + 0.45));
    g.s = a + bl;
    g.flat(5.5, { rail: g.rail() });
  },

  // blocks that slide from side to side; the lanes by the two edges always stay open
  movers(g) {
    const n = Math.round(lerp(2, 4, g.D) + g.rng.range(-0.4, 0.4)), sp = lerp(10, 7.5, g.D), s0 = g.s;
    const mw = lerp(1.5, 1.9, g.D), ax = g.half - mw / 2 - 1.25, lane = (g.gx >= 0 ? 1 : -1) * (g.half - 0.6);
    g.flat(6 + n * sp, { rail: g.rail(g.idx < 40) });
    const tok = g.rng.int(0, n - 1);
    for (let i = 0; i < n; i++) {
      const sm = s0 + 6 + i * sp;
      g.block(sm, -mw / 2, mw / 2, {
        kind: 'mover', s0: sm - 0.6, s1: sm + 0.6, ax,
        w: lerp(1.0, 2.2, g.D) * g.rng.range(0.85, 1.15) * g.rng.sign(), ph: g.rng.range(0, Math.PI * 2),
      });
      for (const x of i === tok ? [-1.7, 1.7] : [-1.7, 0, 1.7]) g.gem(sm + sp / 2, x);
      g.way(sm - 2, lane); g.way(sm + 2, lane);
    }
    g.spot(s0 + 6 + sp * (tok + 0.5), 0);          // the star waits in the middle, between two blocks
  },

  // a narrow path that steps from side to side
  zigzag(g) {
    const n = Math.round(lerp(3, 5, g.D)), zl = lerp(10.5, 7.5, g.D), zw = lerp(3.2, 2.3, g.D), ov = lerp(4.6, 3.0, g.D), off = zw / 2 - 0.1;
    g.flat(5, { rail: g.rail() });
    let sign = g.gx >= 0 ? 1 : -1;
    const a0 = g.s, tok = g.rng.int(0, n - 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + i * (zl - ov), c = sign * off;
      g.piece({ s0: a, s1: a + zl, x0: c - zw / 2, x1: c + zw / 2 });
      g.way(a + ov * 0.75, c); g.way(a + zl - ov * 0.75, c);
      g.gems(a + ov * 0.8, a + zl - ov * 0.8, () => c, 2.2);
      if (i === tok) g.spot(a + zl - ov - 0.8, g.easy ? c : c + sign * (zw / 2 - 0.55));
      sign = -sign;
    }
    g.s = a0 + n * (zl - ov) + ov;
    g.flat(5, { rail: g.rail() });
  },

  // round bouncy bumpers, like a pinball table
  bumpers(g) {
    const rows = Math.round(lerp(3, 5, g.D)), sp = 5.2, s0 = g.s;
    g.flat(5.5 + rows * sp + 2, { rail: g.rail(g.D < 0.55) });
    let x = 0;
    for (let i = 0; i < rows; i++) {
      const sr = s0 + 5.5 + i * sp;
      if (i % 2 === 0) {
        for (const bx of [-1.7, 1.7]) g.round(sr, bx, { rad: 0.7, h: 0.9, bouncy: true });
        x = 0; g.gem(sr, 0);
      } else {
        g.round(sr, 0, { rad: 0.7, h: 0.9, bouncy: true });
        x = g.gx <= 0 ? -1.9 : 1.9; g.gem(sr, -1.9); g.gem(sr, 1.9);
      }
      g.way(sr - 1.2, x); g.way(sr + 1.2, x);
    }
    const r = g.rng.int(0, rows - 1), sr = s0 + 5.5 + r * sp;
    g.spot(sr + 2.2, r % 2 === 0 ? (g.easy ? 0 : g.rng.pick([-1.7, 1.7])) : 0);
  },

  // up a slope, off a ledge, or off a ramp and over a gap
  ramp(g) {
    const kinds = ['ski'];
    if (g.y <= 2.5) kinds.push('up');
    if (g.y >= 2) kinds.push('drop', 'drop');
    const kind = g.rng.pick(kinds), v = g.L.speed, x = clamp(g.gx * 0.5, -1.5, 1.5), side = g.rng.sign();
    g.flat(4.5, { rail: g.rail() });
    const a = g.s, y = g.y;
    g.way(a - 2, x);
    if (kind === 'up') {
      g.piece({ s0: a, s1: a + 8, y0: y, y1: y + 2, rail: g.rail(true) });
      for (const q of [0.15, 0.4, 0.65, 0.9]) g.gem(a + 8 * q, x, y + 2 * q);
      g.s += 8; g.y += 2;
      g.flat(7, { rail: g.rail() });
      g.spot(a + 9.6, g.easy ? x : x + side * 2, { y: g.y + R.BALL + 0.35 });
    } else if (kind === 'drop') {
      const h = g.rng.range(2, 3), tl = Math.sqrt((2 * h) / R.G);
      g.s += g.rng.range(0, 1.2) * g.D;
      for (const q of [0.35, 0.65, 0.92]) g.gem(a + v * tl * q, x, y - 0.5 * R.G * (tl * q) ** 2);
      g.spot(a + v * tl * 0.6, g.easy ? x : x + side * 2, { y: y + R.BALL - 0.5 * R.G * (tl * 0.6) ** 2 });
      g.y -= h;
      g.flat(11, { rail: g.rail() });
    } else {
      const rise = 2.1, rl = 7, vy = (rise / rl) * v;
      g.piece({ s0: a, s1: a + rl, y0: y, y1: y + rise, rail: g.rail(true) });
      for (const q of [0.3, 0.7]) g.gem(a + rl * q, x, y + rise * q);
      g.s += rl + 0.22 * v;
      const tl = (vy + Math.sqrt(vy * vy + 2 * R.G * rise)) / R.G;
      for (const q of [0.25, 0.5, 0.75]) g.gem(a + rl + v * tl * q, x, y + rise + vy * tl * q - 0.5 * R.G * (tl * q) ** 2);
      const ta = vy / R.G;
      g.spot(a + rl + v * ta, g.easy ? x : x + side * 1.8, { y: y + rise + R.BALL + vy * ta - 0.5 * R.G * ta * ta + 0.1 });
      g.flat(Math.max(12, a + rl + v * tl * R.BOOST + 4 - g.s), { rail: g.rail() });
    }
    g.way(g.s - 2, x);
  },

  // slippery ice: the ball answers slowly
  ice(g) {
    const len = g.rng.range(20, 27), s0 = g.s, narrow = g.D > 0.5 && g.rng.chance(0.5);
    const w = narrow ? 3.6 : g.half * 2;
    g.flat(len, { x0: -w / 2, x1: w / 2, type: 'ice', rail: g.rail(g.D < 0.45) });
    const amp = narrow ? 0.7 : g.rng.range(1.2, 1.9), k = g.rng.pick([1, 2]), sg = g.rng.sign();
    const f = s => sg * amp * Math.sin(((s - s0) / len) * Math.PI * k);
    g.gems(s0 + 2, s0 + len - 2, f, 2.4);
    for (let s = s0 + 1; s < s0 + len; s += 3) g.way(s, f(s));
    if (!narrow) {
      for (const q of k === 1 ? [0.5] : [0.25, 0.75]) {
        const s = s0 + len * q;
        g.round(s, clamp(f(s) - Math.sign(f(s) || 1) * 3.0, -2.2, 2.2), { rad: 0.55 });
      }
    }
    const sm = s0 + len * (k === 1 ? 0.5 : 0.75);
    g.spot(sm + 3, g.easy ? f(sm + 3) : Math.sign(f(sm) || 1) * (w / 2 - 0.8));
    g.flat(4.5, { rail: g.rail() });
  },

  // arms that turn like a turnstile; the lane beside them is always clear
  spinners(g) {
    const n = Math.max(1, Math.round(lerp(1, 3, g.D) + g.rng.range(-0.3, 0.3))), sp = 9.5, s0 = g.s;
    const railed = g.rail(g.D < 0.6) > 0;
    const hl = railed ? lerp(1.5, 1.7, Math.min(1, g.D / 0.6)) : lerp(1.85, 2.15, (g.D - 0.6) / 0.4);
    const dir = g.gx >= 0 ? 1 : -1;                // on the safe side the arms move the same way as the ball
    const lane = dir * (hl + 0.22 + R.BALL + 0.1);
    g.flat(13 + (n - 1) * sp, { rail: railed ? 3 : 0 });
    for (let i = 0; i < n; i++) {
      const sc = s0 + 6.5 + i * sp;
      g.L.spinners.push({
        s: sc, x: 0, y: g.y, hl, r: 0.22, h: 0.75,
        w: dir * lerp(1.2, 2.1, g.D) * g.rng.range(0.9, 1.1), ph: g.rng.range(0, Math.PI * 2),
      });
      g.gem(sc, -lane); g.gem(sc, lane); g.gem(sc + sp / 2, 0);
      g.way(sc - 2.5, lane); g.way(sc + 2.5, lane);
    }
    g.spot(s0 + 6.5 + (n - 1) * sp + 4.2, 0);
  },

  // a piece of floor that slides from side to side across a gap
  slide(g) {
    const reps = g.D > 0.5 && g.rng.chance(0.5) ? 2 : 1;
    g.flat(6, { rail: g.rail() });
    for (let k = 0; k < reps; k++) {
      const len = lerp(7, 9.5, g.D), sw = lerp(3.6, 2.9, g.D), a = g.s;
      const p = g.flat(len, {
        x0: -sw / 2, x1: sw / 2, type: 'slide', ax: g.half - sw / 2,
        w: lerp(0.8, 1.4, g.D) * g.rng.sign(), ph: g.rng.range(0, Math.PI * 2),
      });
      for (const q of [0.25, 0.5, 0.75]) g.gem(a + len * q, 0, g.y, p.i);
      g.L.guide.push({ s: a - 0.8, x: 0, on: p.i }, { s: a + len + 0.3, x: 0, on: p.i });
      if (k === 0) g.spot(a + len * 0.5, g.easy ? 0 : g.rng.sign() * (sw / 2 - 0.45), { on: p.i });
      if (k < reps - 1) g.flat(3.5, { rail: g.rail() });
    }
    g.flat(6, { rail: g.rail() });
    g.way(g.s - 3, 0);
  },

  // a speed pad, a fast straight and a long jump
  boost(g) {
    const L = g.L, v = L.speed, T = (2 * R.JUMP_VY) / R.G, s0 = g.s, x = clamp(g.gx * 0.5, -1.2, 1.2);
    g.flat(21, { rail: g.rail(g.D < 0.5) });
    L.pads.push({ kind: 'boost', s0: s0 + 2.5, s1: s0 + 5, x0: x - 1.6, x1: x + 1.6, y: g.y });
    g.gems(s0 + 6.5, s0 + 17.5, () => x, 2.2);
    L.pads.push({ kind: 'jump', s0: s0 + 19, s1: s0 + 20.75, x0: -g.half, x1: g.half, y: g.y, vy: R.JUMP_VY });
    const sp = s0 + 19.9, far = v * R.BOOST * T;
    g.s += v * T * 0.6;
    for (const q of [0.2, 0.36, 0.5, 0.64, 0.8]) {
      const tau = q * T;
      g.gem(sp + v * R.BOOST * tau, x, g.y + R.JUMP_VY * tau - 0.5 * R.G * tau * tau);
    }
    g.way(s0 + 1, x); g.way(sp, x);
    g.spot(sp + far * 0.5, g.easy ? x : x + g.rng.sign() * 1.6, { y: g.y + R.BALL + R.JUMP_VY * (T / 2) - 0.5 * R.G * (T / 2) ** 2 + 0.1 });
    g.flat(Math.max(10, sp + far + 5 - g.s), { rail: g.rail() });
    g.way(g.s - 2, x);
  },

  // a moving floor that carries the ball sideways
  conveyor(g) {
    const n = g.rng.int(2, 3), bl = 7;
    let dir = g.rng.sign();
    g.flat(4, { rail: g.rail() });
    const tok = g.rng.int(0, n - 1);
    for (let i = 0; i < n; i++) {
      const cv = dir * lerp(2.4, 4.6, g.D), a = g.s;
      // there is always a rail on the side the floor comes from
      g.flat(bl, { type: 'conveyor', cv, rail: g.rail() || (g.D < 0.4 ? 3 : dir > 0 ? 1 : 2) });
      g.gems(a + 1, a + bl - 1, () => 0, 2.5);
      g.way(a + bl / 2, 0);
      if (g.D > 0.5 && g.rng.chance(0.6)) g.round(a + bl / 2, -dir * 1.6, { rad: 0.55 });
      if (i === tok) g.spot(a + bl / 2, g.easy ? 0 : dir * (g.half - 0.9));
      dir = -dir;
    }
    g.flat(4, { rail: g.rail() });
    g.way(g.s - 2, 0);
  },

  // a bridge whose pieces drop away just after the ball touches them
  crumble(g) {
    const n = Math.round(lerp(4, 7, g.D)), tl = 3.3, cw = lerp(3.8, 2.7, g.D);
    g.flat(5, { rail: g.rail() });
    let c = clamp(g.gx, -1, 1);
    const tok = n >> 1;
    for (let i = 0; i < n; i++) {
      c = clamp(c + g.rng.range(-0.6, 0.6) * (0.5 + g.D), -g.half + cw / 2, g.half - cw / 2);
      g.piece({ s0: g.s, s1: g.s + tl, x0: c - cw / 2, x1: c + cw / 2, type: 'crumble' });
      g.gem(g.s + tl / 2, c); g.way(g.s + tl / 2, c);
      if (i === tok) g.spot(g.s + tl / 2, g.easy ? c : c + g.rng.sign() * (cw / 2 - 0.4));
      g.s += tl;
    }
    g.flat(5, { rail: g.rail() });
  },
};

// ---- colour runs -------------------------------------------------------------------------------
// A gate paints the ball. Then rows of coloured balls cross the three lanes, one row to a beat of the song.
// Rolling through the ball's own colour pops it and plays the next note of the tune. Another colour only
// bonks, and nobody can fall here: the whole run has rails.

// The beat of one bar, from calm to busy. 1 is a row on the beat; 2 is a row with an echo half a beat later,
// in the same lane.
const MASKS = [
  [[1, 0, 1, 0]],
  [[1, 0, 1, 0], [1, 0, 1, 1], [1, 1, 1, 0]],
  [[1, 1, 1, 0], [1, 0, 1, 1], [1, 1, 1, 1]],
  [[1, 1, 1, 1], [1, 1, 1, 0], [2, 0, 1, 1], [1, 1, 2, 0]],
  [[1, 1, 1, 1], [2, 0, 1, 1], [1, 1, 2, 0], [2, 0, 2, 0]],
];
const tierOf = D => (D < 0.12 ? 0 : D < 0.3 ? 1 : D < 0.55 ? 2 : D < 0.8 ? 3 : 4);

// The lane of the ball's own colour in each row. One beat is enough to reach the next lane; the far lane only
// comes after a longer gap, or late in the trip. No lane gets more than `cap` rows. Returns null when it gets stuck.
function laneLine(rng, rows, D, cap, firstLane) {
  const out = [], n = [0, 0, 0];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], prev = i ? out[i - 1] : -1;
    if (r.echo) { out.push(prev); n[prev]++; continue; }
    const room = rows[i + 1] && rows[i + 1].echo ? 2 : 1;
    const gap = i ? r.slot - rows[i - 1].slot : 9;
    const twice = i > 1 && out[i - 2] === prev;              // never three in a row in one lane
    const w = [0, 1, 2].map(k => {
      if (n[k] + room > cap) return 0;
      if (i === 0) return firstLane < 0 || k === firstLane ? 1 : 0;
      const d = Math.abs(k - prev);
      if (d === 0) return twice ? 0 : 1;
      if (d === 1) return 3;
      return gap > 1 ? (D > 0.3 ? 2 : 0.5) : D > 0.7 ? 0.6 : 0;
    });
    const sum = w[0] + w[1] + w[2];
    if (!sum) return null;
    let x = rng.f() * sum, k = -1;
    for (let j = 0; j < 3; j++) { if (!w[j]) continue; k = j; x -= w[j]; if (x < 0) break; }
    out.push(k); n[k]++;
  }
  return out;
}

function colours(g) {
  const L = g.L, rng = g.rng, D = g.D, step = L.speed * R.BEAT, intro = g.idx === COLOURS_FROM;
  const bars = Math.round(lerp(3, 6, D));
  const inPlay = [0, 1, 2, 3].slice(0, D < 0.1 ? 2 : D < 0.4 ? 3 : 4);
  const changes = Math.min(bars - 1, D < 0.08 ? 0 : D < 0.3 ? 1 : D < 0.6 ? 2 : 3);
  const fresh = new Set(rng.shuffle([...Array(bars).keys()].slice(1)).slice(0, changes));   // the bars that begin with a new colour
  const masks = MASKS[tierOf(D)];
  const s0 = g.s, first = s0 + R.LEAD * step, ri = L.runs.length, gx = g.gx;

  // the rows, beat by beat
  let c = rng.pick(inPlay);
  const gates = [{ slot: -2, c }], rows = [];
  for (let b = 0; b < bars; b++) {
    if (fresh.has(b)) { c = rng.pick(inPlay.filter(o => o !== c)); gates.push({ slot: b * 4 - 1, c }); }
    const mask = rng.pick(masks).slice();
    if (fresh.has(b + 1)) mask[3] = 0;                       // the beat before a new colour stays clear for its gate
    for (let q = 0; q < 4; q++) {
      if (!mask[q]) continue;
      rows.push({ slot: b * 4 + q, echo: false, c });
      if (mask[q] === 2) rows.push({ slot: b * 4 + q + 0.5, echo: true, c });
    }
  }

  // The star takes most of the rows, and more of them later in the trip. No single lane holds that many of
  // the ball's own colour, so the star always takes some steering.
  const N = rows.length, lane0 = intro ? 1 : -1;
  let need = N - Math.max(1, Math.round(N * lerp(0.45, 0.12, D)));
  let line = null;
  for (let k = 0; k < 40 && !line; k++) line = laneLine(rng, rows, D, need - 1, lane0);
  if (!line) {
    line = laneLine(rng, rows, D, N, lane0);
    need = Math.min(N, Math.max(need, 1 + Math.max(...[0, 1, 2].map(k => line.filter(o => o === k).length))));
  }

  g.flat((R.LEAD + bars * 4) * step, { rail: 3, type: 'music' });

  // the way in: a few gems, the first gate, then gems that lead to the first ball
  const gateS = first - 2 * step, x0 = R.LANES[line[0]];
  g.gems(s0 + 1.5, gateS - 1.5, () => gx, 2.4);
  g.way(gateS, gx);
  for (const q of [-1.5, -1, -0.5]) {
    const s = first + q * step;
    g.gem(s, lerp(gx, x0, (s - gateS) / (first - 0.4 - gateS)));
  }

  const r0 = L.rows.length;
  rows.forEach((r, i) => {
    const s = first + r.slot * step, lane = line[i];
    const row = { i: r0 + i, run: ri, s, slot: r.slot, echo: r.echo, lane, c: r.c, orbs: [-1, -1, -1] };
    // how many balls stand in the row: one while the idea is new, then two, then all three lanes
    let full = 3;
    if (r.echo || (intro && i < 2)) full = 1;
    else if (D < 0.07) full = 2;
    else if (D < 0.2 && !rng.chance((D - 0.07) / 0.13)) full = 2;
    const others = rng.shuffle(inPlay.filter(o => o !== r.c));
    const spare = rng.shuffle([0, 1, 2].filter(k => k !== lane)).slice(0, full - 1);
    for (const k of [lane, ...spare]) {
      row.orbs[k] = L.orbs.length;
      L.orbs.push({
        i: L.orbs.length, s, x: R.LANES[k], y: g.y + R.BALL + 0.15,
        c: k === lane ? r.c : others[spare.indexOf(k) % others.length], row: row.i, run: ri, lane: k,
      });
    }
    L.rows.push(row);
    g.way(s - 0.4, R.LANES[lane]); g.way(s + 2.6, R.LANES[lane]);
  });

  const lastS = L.rows[L.rows.length - 1].s, out = lastS + 0.75 * step;
  for (const q of gates) L.cgates.push({ i: L.cgates.length, run: ri, s: first + q.slot * step, c: q.c, end: false });
  L.cgates.push({ i: L.cgates.length, run: ri, s: out, c: -1, end: true });       // the last gate gives the ball its own look back
  L.runs.push({
    i: ri, s0, lock: s0 - 5, first, step, bars, slots: bars * 4, r0, rows: N, need, last: lastS, out,
    tune: (ri * 4) % 8, star: -1,
  });
}

// a safe place to catch your breath; falling brings the ball back to the last one passed
function rest(g) {
  const a = g.s;
  g.flat(9, { rail: 3 });
  g.L.checkpoints.push({ s: a + 4.5, x: 0, y: g.y });
  g.gems(a + 2.5, a + 6.5, () => 0, 2);
  g.way(a + 4.5, 0);
}

// Level number idx (0 = the first country) of total.
export function makeLevel(idx, total = 165) {
  const rng = makeRng('sky-roller:' + idx);
  const t = total > 1 ? idx / (total - 1) : 0;
  const wave = (idx % 6) / 5;                                  // each group of six levels climbs a little, then eases
  const D = clamp(Math.pow(t, 0.9) * 0.93 + 0.07 * wave * (0.4 + 0.6 * t), 0, 1);
  const intro = introOf(idx);
  const L = {
    idx, difficulty: D, intro, tip: intro ? TIPS[intro] : null,
    speed: lerp(8.5, 12, Math.pow(D, 0.8)), W: R.W,
    pieces: [], blocks: [], rounds: [], spinners: [], pads: [], gems: [], tokens: [], checkpoints: [], guide: [], chunks: [],
    runs: [], rows: [], orbs: [], cgates: [], stars: [],       // colour runs, their rows, balls and gates; the level's three stars
    finish: 0, length: 0, minY: 0, maxY: 0,
  };
  const g = new Gen(L, rng, idx, intro ? D * 0.8 : D);          // new things arrive gently

  // the start
  g.flat(12, { rail: 3 });
  L.checkpoints.push({ s: 3, x: 0, y: 0 });
  g.gems(7, 11, () => 0, 2);
  g.way(3, 0);

  const known = ['run', 'slalom', ...ORDER.filter(k => FIRST[k] <= idx)];
  const count = idx === 0 ? 3 : Math.round(lerp(3, 12, Math.pow(t, 0.8)));
  // Colour runs sit between the obstacle parts: one a track, and two once the tracks are long.
  // A safe place comes before and after each, so a later fall never sends the ball back through one.
  const nRuns = idx < COLOURS_FROM ? 0 : count >= 7 ? 2 : 1;
  const parts = Math.max(2, count - nRuns);
  const runAt = intro === 'colours' ? [0] : nRuns === 2 ? [Math.round(parts / 3), Math.round((2 * parts) / 3)]
    : nRuns === 1 ? [Math.ceil(parts / 2)] : [];
  let last = null, since = 0, rested = true, nth = 0;          // the start is a safe place too
  for (let i = 0; i < parts; i++) {
    if (runAt.includes(i)) {
      if (!rested) rest(g);
      g.chunk = ++nth;
      const a = g.s;
      colours(g);
      L.chunks.push({ type: 'colours', s0: a, s1: g.s });
      rest(g); rested = true; since = 0;
    }
    let type;
    if (idx === 0) type = ['run', 'slalom', 'run'][i];
    else if (intro && CHUNKS[intro] && (i === 0 || i === Math.min(2, parts - 1))) type = intro;   // the new thing comes first, then once more
    else {
      // newer kinds of track turn up a little more often than old ones
      const pool = known.filter(k => k !== last);
      const weights = pool.map(k => 1 + 1.2 * (known.indexOf(k) / Math.max(1, known.length - 1)) - (k === 'run' ? 0.5 : 0));
      let r = rng.f() * weights.reduce((a, b) => a + b, 0);
      type = pool[pool.length - 1];
      for (let j = 0; j < pool.length; j++) { r -= weights[j]; if (r <= 0) { type = pool[j]; break; } }
    }
    g.chunk = ++nth;
    const a = g.s;
    CHUNKS[type](g);
    L.chunks.push({ type, s0: a, s1: g.s });
    last = type; since += g.s - a; rested = false;
    if (i < parts - 1 && since > 30) { rest(g); since = 0; rested = true; }
  }

  // the finish
  const a = g.s;
  g.flat(22, { rail: 3 });
  L.finish = a + 8; L.length = g.s; L.finishY = g.y;
  g.gems(a + 2, a + 6, () => 0, 2);
  g.way(a + 8, 0);

  // Three stars a track. Each colour run holds one; the rest are gold stars to catch, spread along the track.
  const spots = g.spots.slice().sort((p, q) => p.s - q.s);
  const lo = spots.length ? spots[0].s : 0, hi = spots.length ? spots[spots.length - 1].s : 1;
  const used = new Set(), nTok = 3 - L.runs.length;
  for (let k = 0; k < nTok; k++) {
    const a0 = lerp(lo, hi, k / nTok) - 0.01, a1 = lerp(lo, hi, (k + 1) / nTok) + 0.01;
    let pool = spots.filter(p => !used.has(p) && p.s >= a0 && p.s <= a1);
    if (!pool.length) pool = spots.filter(p => !used.has(p));
    if (!pool.length) break;
    pool = pool.filter(p => [...used].every(u => Math.abs(u.s - p.s) > 10)).concat(pool).slice(0, Math.max(1, pool.length));
    const p = rng.pick(pool);
    used.add(p);
  }
  L.tokens = [...used].sort((p, q) => p.s - q.s).map(p => ({ s: p.s, x: p.x, y: p.y, on: p.on, star: -1 }));
  // the stars in the order the ball meets them
  L.stars = [
    ...L.tokens.map((q, i) => ({ kind: 'token', i, s: q.s })),
    ...L.runs.map(q => ({ kind: 'colours', i: q.i, s: q.last })),
  ].sort((p, q) => p.s - q.s);
  L.stars.forEach((q, k) => { (q.kind === 'token' ? L.tokens[q.i] : L.runs[q.i]).star = k; });

  L.guide.sort((p, q) => p.s - q.s);
  L.minY = Math.min(...L.pieces.map(p => Math.min(p.y0, p.y1)));
  L.maxY = Math.max(...L.pieces.map(p => Math.max(p.y0, p.y1)));
  index(L);
  return L;
}

// Everything is filed by how far along the track it is, so the game only looks at what is near the ball.
function index(L) {
  const B = 5, n = Math.ceil((L.length + 30) / B) + 2;
  const mk = () => Array.from({ length: n }, () => []);
  const put = (grid, a, b, item) => {
    for (let k = Math.max(0, Math.floor(a / B)); k <= Math.min(n - 1, Math.floor(b / B)); k++) grid[k].push(item);
  };
  const G = L.grid = { B, n, pieces: mk(), blocks: mk(), rounds: mk(), spinners: mk(), pads: mk(), gems: mk(), tokens: mk() };
  L.pieces.forEach(p => put(G.pieces, p.s0 - 1, p.s1 + 1, p));
  L.blocks.forEach(b => put(G.blocks, b.s0 - 1.2, b.s1 + 1.2, b));
  L.rounds.forEach(q => put(G.rounds, q.s - q.rad - 1.2, q.s + q.rad + 1.2, q));
  L.spinners.forEach(q => put(G.spinners, q.s - q.hl - 1.2, q.s + q.hl + 1.2, q));
  L.pads.forEach(p => put(G.pads, p.s0 - 0.5, p.s1 + 0.5, p));
  L.gems.forEach((q, i) => { q.i = i; put(G.gems, q.s - 1.3, q.s + 1.3, q); });
  L.tokens.forEach((q, i) => { q.i = i; put(G.tokens, q.s - 1.6, q.s + 1.6, q); });
}

// the safe line through the track: where to be, left to right, at distance s
export function guideAt(L, s, t = 0) {
  const g = L.guide;
  if (!g.length) return 0;
  const at = q => q.x + (q.on >= 0 ? slideOff(L.pieces[q.on], t) : 0);     // a point on a sliding floor moves with it
  if (s <= g[0].s) return at(g[0]);
  let lo = 0, hi = g.length - 1;
  if (s >= g[hi].s) return at(g[hi]);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g[m].s <= s) lo = m; else hi = m; }
  const a = g[lo], b = g[hi];
  return b.s === a.s ? at(b) : lerp(at(a), at(b), (s - a.s) / (b.s - a.s));
}

// ---- playing -----------------------------------------------------------------------------------
export class RollerSim {
  constructor(L) {
    this.L = L;
    this.gems = new Uint8Array(L.gems.length);
    this.toks = new Uint8Array(L.tokens.length);
    this.touch = new Float32Array(L.pieces.length);     // when a crumbling piece was first touched (0 = not yet)
    this.events = []; this.quiet = false;
    this.t = 0; this.acc = 0; this.clock = 0;          // clock counts only while the ball is on its way
    this.gemCount = 0; this.tokenCount = 0; this.falls = 0; this.bumps = 0;
    this.fallsHere = 0; this.help = 1;                  // after falls the ball rolls a little slower until the next rest
    // colour runs: the ball's colour (-1 = its own look), the next gate and row ahead, and what happened to each ball
    this.color = -1; this.gateAt = 0; this.rowAt = 0;
    this.orbs = new Uint8Array(L.orbs.length);          // 1 = popped, 2 = bonked
    this.runGot = new Uint8Array(L.runs.length);        // rows matched in each run
    this.match = 0; this.bonks = 0; this.cstars = 0; this.streak = 0;
    this.pace = 1;                                      // set from outside to keep a colour run in time with the song
    this.cp = 0;
    this.started = false; this.finished = false; this.over = false; this.endT = 0;
    this._top = 0; this.lastPad = null;
    this.place(L.checkpoints[0], 0);
  }

  place(c, drop) {
    this.x = this.tx = c.x; this.s = c.s; this.y = c.y + R.BALL + drop;
    this.vx = 0; this.vy = 0; this.v = 0; this.kx = 0; this.ks = 0;
    this.ground = drop === 0; this.piece = null; this.slope = 0; this.surf = 'normal'; this.lastTop = c.y;
    this.air = 0; this.dead = 0; this.hold = 0; this.boostT = 0; this.stuckN = 0; this.stuckT = -9;
  }

  emit(e) { if (!this.quiet) this.events.push(e); }

  start() { if (!this.started) { this.started = true; this.emit({ type: 'go' }); } }

  // move the spot the ball steers toward, in metres
  steer(dx) { this.tx = clamp(this.tx + dx, this.x - 4.5, this.x + 4.5); }

  // a copy to try things out on; it makes no sounds and changes nothing in the real game
  fork() {
    const c = Object.create(RollerSim.prototype);
    Object.assign(c, this);
    c.gems = this.gems.slice(); c.toks = this.toks.slice(); c.touch = this.touch.slice();
    c.orbs = this.orbs.slice(); c.runGot = this.runGot.slice();
    c.events = []; c.quiet = true;
    return c;
  }

  step(dt) {
    this.acc += dt;
    let n = 0;
    while (this.acc >= R.STEP && n++ < 16) { this.tick(R.STEP); this.acc -= R.STEP; }
    if (this.acc > R.STEP) this.acc = 0;
  }

  tick(h) {
    const L = this.L;
    this.t += h;
    if (this.over || !this.started) return;
    if (!this.finished) this.clock += h;
    if (this.finished) { this.endT -= h; if (this.endT <= 0) { this.over = true; this.emit({ type: 'end' }); return; } }
    if (this.dead > 0) { this.dead -= h; if (this.dead <= 0) this.respawn(); return; }

    // rolling forward
    if (this.hold > 0) this.hold -= h;
    if (this.boostT > 0) this.boostT -= h;
    const vt = this.finished || this.hold > 0 ? 0 : L.speed * this.help * this.pace * (this.boostT > 0 ? R.BOOST : 1);
    if (this.ground || this.finished) this.v += clamp(vt - this.v, -R.ACC * 1.3 * h, R.ACC * h);   // no grip in the air

    // steering toward the finger
    const ice = this.ground && this.surf === 'ice';
    const grip = !this.ground ? R.GRIP_AIR : ice ? R.GRIP_ICE : R.GRIP;
    const want = clamp((this.tx - this.x) * (ice ? R.LAT_K_ICE : R.LAT_K), -R.LAT_MAX, R.LAT_MAX);
    this.vx += (want - this.vx) * Math.min(1, grip * h);
    // a sliding or moving floor carries the ball with it
    const p = this.piece;
    const carry = this.ground && p ? (p.ax ? slideVel(p, this.t) : p.cv) : 0;
    this.x += (this.vx + this.kx + carry) * h;
    this.tx += (carry + this.kx * 0.6) * h;
    this.s += (this.v + this.ks) * h;
    const fade = Math.exp(-3.2 * h);
    this.kx *= fade; this.ks *= fade;

    this.hitThings();
    this.settle(h);
    if (this.dead > 0) return;
    this.touchThings();
  }

  // Bounce off something. (nx, ns) points from the thing to the ball; (ox, os) is how fast the thing moves.
  bounce(nx, ns, ox, os, e, kick, kind, b) {
    const lat = this.vx + this.kx, fwd = this.v + this.ks;
    const vn = (lat - ox) * nx + (fwd - os) * ns;
    if (vn >= 0 && !kick) return;
    const j = (vn < 0 ? -(1 + e) * vn : 0) + kick;
    if (this.vx * nx < 0) this.vx = 0;                        // stop steering into it
    if ((this.tx - this.x) * nx < 0) this.tx = this.x;
    this.kx = clamp(lat + j * nx - this.vx, -R.KICK_MAX, R.KICK_MAX);
    this.v = Math.max(-8, fwd + j * ns); this.ks = 0;
    const hard = -vn;
    if (hard > 1.2) this.emit({ type: 'bump', kind, v: hard, x: this.x, y: this.y, s: this.s, who: b });
    if (hard > 2) this.bumps++;
    // stuck behind something: after a second bump the ball heads for the safe line
    if (ns < -0.5 && kind !== 'spinner' && kind !== 'edge') {
      this.stuckN = this.t - this.stuckT < 2.2 ? this.stuckN + 1 : 1;
      this.stuckT = this.t;
      if (this.stuckN >= 2) {
        this.tx = guideAt(this.L, this.s + 1.2, this.t);
        this.stuckN = 0;
        this.emit({ type: 'nudge' });
      }
    }
  }

  hitThings() {
    const G = this.L.grid, k = clamp(Math.floor(this.s / G.B), 0, G.n - 1), r = R.BALL, bottom = this.y - r;
    for (const b of G.blocks[k]) {
      if (bottom > b.y + b.h - 0.15 || this.y + r < b.y) continue;
      const off = slideOff(b, this.t), x0 = b.x0 + off, x1 = b.x1 + off;
      const px = clamp(this.x, x0, x1), ps = clamp(this.s, b.s0, b.s1);
      const dx = this.x - px, ds = this.s - ps, d2 = dx * dx + ds * ds;
      if (d2 >= r * r) continue;
      let nx, ns, pen;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); nx = dx / d; ns = ds / d; pen = r - d; }
      else {
        // the middle of the ball is inside: leave by the nearest face
        const l = this.x - x0, rr = x1 - this.x, f = this.s - b.s0, bk = b.s1 - this.s, m = Math.min(l, rr, f, bk);
        nx = m === l ? -1 : m === rr ? 1 : 0; ns = nx ? 0 : m === f ? -1 : 1; pen = m + r;
      }
      this.x += nx * pen; this.s += ns * pen;
      this.bounce(nx, ns, slideVel(b, this.t), 0, 0.25, 0, b.kind === 'mover' ? 'mover' : 'block', b);
    }
    for (const q of G.rounds[k]) {
      if (bottom > q.y + q.h - 0.15 || this.y + r < q.y) continue;
      const dx = this.x - q.x, ds = this.s - q.s, R2 = q.rad + r, d2 = dx * dx + ds * ds;
      if (d2 >= R2 * R2) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 0, ns = d > 1e-4 ? ds / d : -1;
      this.x += nx * (R2 - d); this.s += ns * (R2 - d);
      this.bounce(nx, ns, 0, 0, q.bouncy ? 0.3 : 0.2, q.bouncy ? 2 : 0, q.bouncy ? 'bumper' : 'post', q);
    }
    for (const q of G.spinners[k]) {
      if (bottom > q.y + q.h + 0.1 || this.y + r < q.y) continue;
      const th = q.ph + q.w * this.t, ux = Math.cos(th) * q.hl, us = Math.sin(th) * q.hl;
      const rx = this.x - q.x, rs = this.s - q.s;
      const tt = clamp((rx * ux + rs * us) / (q.hl * q.hl), -1, 1);
      const px = ux * tt, ps = us * tt;
      const dx = rx - px, ds = rs - ps, R2 = q.r + r, d2 = dx * dx + ds * ds;
      if (d2 >= R2 * R2) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 0, ns = d > 1e-4 ? ds / d : -1;
      this.x += nx * (R2 - d); this.s += ns * (R2 - d);
      this.bounce(nx, ns, -q.w * ps, q.w * px, 0.35, 0, 'spinner', q);
    }
  }

  // The highest floor under (x, s) that the ball could be standing on. Leaves its height in this._top.
  groundAt(x, s, bottom) {
    const G = this.L.grid, k = clamp(Math.floor(s / G.B), 0, G.n - 1);
    let best = null, top = -1e9;
    for (const p of G.pieces[k]) {
      if (s < p.s0 || s > p.s1) continue;
      const off = slideOff(p, this.t);
      if (x < p.x0 + off - R.EDGE || x > p.x1 + off + R.EDGE) continue;
      if (p.type === 'crumble' && this.touch[p.i] && this.t - this.touch[p.i] > R.CRUMBLE) continue;
      const yt = p.y0 === p.y1 ? p.y0 : lerp(p.y0, p.y1, (s - p.s0) / (p.s1 - p.s0));
      if (yt > bottom + 0.35 || yt <= top) continue;
      top = yt; best = p;
    }
    this._top = top;
    return best;
  }

  // the height of the floor under a point, or null where there is none (for drawing; changes nothing)
  floorAt(x, s, below = 1e9) {
    const keep = this._top, p = this.groundAt(x, s, below), y = p ? this._top : null;
    this._top = keep;
    return y;
  }

  stand(p) {
    const r = R.BALL;
    this.y = this._top + r; this.lastTop = this._top;
    this.slope = slopeOf(p); this.vy = this.slope * this.v;
    if (p !== this.piece) {
      this.piece = p; this.surf = p.type;
      if (p.type === 'crumble' && !this.touch[p.i]) { this.touch[p.i] = this.t; this.emit({ type: 'crumble', i: p.i }); }
    }
    if (p.rail) {
      const off = slideOff(p, this.t), lo = p.x0 + off + 0.45, hi = p.x1 + off - 0.45;
      if ((p.rail & 1) && this.x < lo) {
        this.x = Math.min(lo, this.x + 0.12); if (this.vx < 0) this.vx = 0;
        if (this.kx < 0) this.kx = -this.kx * 0.3;
        if (this.tx < lo - 0.3) this.tx = lo - 0.3;
      }
      if ((p.rail & 2) && this.x > hi) {
        this.x = Math.max(hi, this.x - 0.12); if (this.vx > 0) this.vx = 0;
        if (this.kx > 0) this.kx = -this.kx * 0.3;
        if (this.tx > hi + 0.3) this.tx = hi + 0.3;
      }
    }
  }

  settle(h) {
    const r = R.BALL;
    if (this.ground) {
      const p = this.groundAt(this.x, this.s, this.y - r);
      // the top of a ramp, or the end of the floor, sends the ball into the air
      if (p && this._top >= this.y - r - 0.3 && !(this.slope - slopeOf(p) > 0.08 && this.v > 3)) this.stand(p);
      else { this.ground = false; this.piece = null; this.vy = this.slope * Math.max(0, this.v); this.air = 0; }
      return;
    }
    const y0 = this.y;
    this.vy -= R.G * h; this.y += this.vy * h; this.air += h;
    const p = this.groundAt(this.x, this.s, y0 - r);
    if (p && this.y - r <= this._top && this.vy <= 0.5 + slopeOf(p) * this.v) {
      const hit = -this.vy;
      this.ground = true; this.piece = null;
      this.stand(p);
      if (hit > 2.5) this.emit({ type: 'land', v: hit, x: this.x, y: this.y, s: this.s });
      return;
    }
    // the front edge of a floor that is higher than the ball stops it
    const G = this.L.grid, k = clamp(Math.floor(this.s / G.B), 0, G.n - 1);
    for (const q of G.pieces[k]) {
      if (this.s < q.s0 || this.s > q.s0 + 1.2) continue;
      const off = slideOff(q, this.t);
      if (this.x < q.x0 + off - R.EDGE || this.x > q.x1 + off + R.EDGE) continue;
      if (q.type === 'crumble' && this.touch[q.i] && this.t - this.touch[q.i] > R.CRUMBLE) continue;
      if (q.y0 > this.y - r + 0.35 && this.y + r > q.y0 - R.THICK) {
        this.s = q.s0 - r * 0.7;
        if (this.v > 0) { this.emit({ type: 'bump', kind: 'edge', v: this.v, x: this.x, y: this.y, s: this.s }); this.v = -1.5; }
        break;
      }
    }
    if (this.y < this.lastTop - R.FALL) this.die();
  }

  die() {
    this.dead = 0.5; this.falls++; this.fallsHere++;
    this.help = Math.max(0.72, 1 - 0.07 * this.fallsHere);
    this.emit({ type: 'fall', x: this.x, y: this.y, s: this.s });
  }

  respawn() {
    const c = this.L.checkpoints[this.cp];
    this.place(c, 1.5);
    this.hold = 0.45;
    this.touch.fill(0);                                  // crumbled pieces come back
    this.emit({ type: 'respawn' });
  }

  touchThings() {
    const L = this.L, G = L.grid, k = clamp(Math.floor(this.s / G.B), 0, G.n - 1);
    if (this.ground) {
      for (const p of G.pads[k]) {
        if (this.s < p.s0 || this.s > p.s1 || this.x < p.x0 - 0.2 || this.x > p.x1 + 0.2 || Math.abs(p.y - (this.y - R.BALL)) > 0.4) continue;
        if (p.kind === 'jump') {
          this.ground = false; this.piece = null; this.vy = p.vy; this.air = 0; this.slope = 0;
          this.v = Math.max(this.v, L.speed * 0.97);                   // a pad always throws the ball the whole way
          this.emit({ type: 'jump', pad: p });
          break;
        } else if (this.lastPad !== p) {
          this.lastPad = p; this.boostT = R.BOOST_T;
          this.emit({ type: 'boost', pad: p });
        }
      }
    }
    for (const q of G.gems[k]) {
      if (this.gems[q.i]) continue;
      const dx = this.x - q.x - (q.on >= 0 ? slideOff(L.pieces[q.on], this.t) : 0), ds = this.s - q.s;
      if (dx * dx + ds * ds < R.GEM_R * R.GEM_R && Math.abs(this.y - q.y) < 1.4) {
        this.gems[q.i] = 1; this.gemCount++;
        this.emit({ type: 'gem', i: q.i, n: this.gemCount });
      }
    }
    for (const q of G.tokens[k]) {
      if (this.toks[q.i]) continue;
      const dx = this.x - q.x - (q.on >= 0 ? slideOff(L.pieces[q.on], this.t) : 0), ds = this.s - q.s;
      if (dx * dx + ds * ds < R.TOKEN_R * R.TOKEN_R && Math.abs(this.y - q.y) < 1.6) {
        this.toks[q.i] = 1; this.tokenCount++;
        this.emit({ type: 'token', i: q.i, k: this.tokenCount + this.cstars, star: q.star });
      }
    }
    // colour gates and rows: the ball only ever meets them going forward, so they are taken in order
    while (this.gateAt < L.cgates.length && this.s >= L.cgates[this.gateAt].s) {
      const q = L.cgates[this.gateAt++];
      this.color = q.c;
      this.emit({ type: 'colour', c: q.c, i: q.i, run: q.run, end: q.end });
    }
    while (this.rowAt < L.rows.length && this.s >= L.rows[this.rowAt].s) this.cross(L.rows[this.rowAt++]);
    // A safe place and the finish count only for a ball that is on the road. A ball that drops past one beside
    // the road comes back at the safe place before it. Otherwise a fall in the last metres before a colour run
    // would bring the ball back standing still inside the run's lead-in, and its rows would miss the beat.
    const next = L.checkpoints[this.cp + 1];
    if (next && this.s >= next.s && this.ground) {
      this.cp++; this.fallsHere = 0; this.help = 1;
      this.emit({ type: 'checkpoint', i: this.cp });
    }
    if (!this.finished && this.s >= L.finish && this.ground) {
      this.finished = true; this.endT = 1.25;
      this.boostT = 0; this.v = Math.min(this.v, L.speed);      // a speed pad never carries the ball past the last gate
      this.emit({ type: 'finish' });
    }
  }

  // The ball rolls over a row of coloured balls. Its own colour pops, another colour bonks, an empty lane is a miss.
  cross(row) {
    const L = this.L, run = L.runs[row.run];
    let lane = clamp(Math.round(this.x / R.LANES[2]), -1, 1) + 1;
    // a near miss counts while the ball is on its way there; a ball that sits still between two lanes gets one lane only
    const d = R.LANES[row.lane] - this.x;
    if (this.color === row.c && Math.abs(d) <= R.REACH && d * this.vx > 0.4 * Math.abs(d)) lane = row.lane;
    const oi = row.orbs[lane];
    if (oi < 0) { this.streak = 0; this.emit({ type: 'gap', row: row.i, run: row.run }); return; }
    if (L.orbs[oi].c !== this.color) {
      this.orbs[oi] = 2; this.bonks++; this.streak = 0;
      this.emit({ type: 'orb', ok: false, i: oi, row: row.i, run: row.run });
      return;
    }
    this.orbs[oi] = 1; this.match++; this.streak++;
    const n = ++this.runGot[row.run];
    this.emit({ type: 'orb', ok: true, i: oi, row: row.i, run: row.run, n, need: run.need, streak: this.streak });
    if (n === run.need) {
      this.cstars++;
      this.emit({ type: 'cstar', run: row.run, k: this.tokenCount + this.cstars, star: run.star });
    }
  }

  result() {
    return {
      stars: Math.max(1, this.tokenCount + this.cstars), gems: this.gemCount, gemsTotal: this.L.gems.length,
      tokens: this.tokenCount, cstars: this.cstars, orbs: this.match, rows: this.L.rows.length, bonks: this.bonks,
      falls: this.falls, time: this.clock,
    };
  }
}

// ---- keeping time with the song ------------------------------------------------------------------
// The song never waits for the ball. Inside a colour run the ball rolls a little faster or slower instead,
// so that it reaches each row on its beat.

// how fast to roll (1 = the track's own speed) to reach slotS in `until` seconds
export const paceFor = (L, s, slotS, until) =>
  clamp(1 + ((slotS - s) / L.speed - until) * R.PACE_K, 1 - R.PACE_MAX, 1 + R.PACE_MAX);

// How many beats after the song's next beat the ball should reach slotS; `next` is how many seconds away that
// beat is. It leans toward the later beat: slowing the ball a little is gentler than hurrying it.
// It is always the beat nearest to the ball, so the ball is never more than six tenths of a beat away from it. When a
// run picks its beat again with a row close ahead (the sound was cut and has come back), the answer can be zero, or
// minus one for the beat that has just gone by.
export const beatsTo = (L, s, slotS, next) => Math.round(((slotS - s) / L.speed - next) / R.BEAT + 0.1);

// How many seconds later than a ball that rolls at the track's own speed this ball reaches `to`, a spot ahead of it.
// After falls the ball rolls slower until the next safe place, and then it takes a moment to pick its speed up again.
// A ball that is still fast from a speed pad is ahead instead, and the answer is below zero.
export function behind(L, sim, to) {
  const V = L.speed, v = clamp(sim.v, 0.2 * V, 2 * V), next = L.checkpoints[sim.cp + 1];
  const d = sim.help < 1 ? Math.max(0, Math.min(next ? next.s : to, to) - sim.s) : 0;   // the way to go at the slower speed
  const dv = V - v;
  return Math.max(0, sim.hold) + d * (1 / v - 1 / V) + (dv * Math.abs(dv)) / (2 * R.ACC * (dv > 0 ? 1 : 1.3) * V);
}

export class BeatLock {
  constructor(L) { this.L = L; this.i = 0; this.beat0 = null; this.fresh = null; }

  // Call once a frame, before the ball moves. `grid` is the song's next beat, { index, until }, with `until` in
  // seconds, or null when no song is keeping time. Returns the pace for the ball. When a run has just locked on,
  // `fresh` holds { run, beat0 }: the beat of the song that the run's first row falls on.
  pace(sim, grid) {
    const L = this.L;
    while (this.i < L.runs.length && sim.s > L.runs[this.i].last) { this.i++; this.beat0 = null; }
    const run = L.runs[this.i];
    if (!run || sim.s < run.lock || !grid) { this.beat0 = null; return 1; }
    const k = Math.max(0, Math.ceil((sim.s - run.first) / run.step - 1e-6)), slotS = run.first + k * run.step;
    if (this.beat0 === null) {
      // Only a ball on the road picks a beat. One in the air may be dropping beside the road, on its way back to the
      // safe place before the run, and a pick would start the run's music for a run that the ball is not in yet.
      if (!sim.ground) return 1;
      // The beat is picked for the ball as it really rolls. One that comes in slowed after falls gets a later beat;
      // picked for the track's own speed, that ball would have to hurry all the way and could reach the row late.
      this.beat0 = grid.index + beatsTo(L, sim.s, slotS, grid.until - behind(L, sim, slotS)) - k;
      this.fresh = { run, beat0: this.beat0 };
    }
    // the ball aims a moment early, so the note for a row can be set to sound exactly on the beat
    return paceFor(L, sim.s, slotS, grid.until + (this.beat0 + k - grid.index) * R.BEAT - R.AIM);
  }
}

// ---- a practice player, used to test that every track can be finished and every star reached ----
// Every few moments it tries several ways to steer on a copy of the game: head somewhere for a moment,
// then follow the safe line. It looks a second or so ahead and keeps the way that turns out best.
export function botRun(L, o = {}) {
  const { stars = true, maxTime = 400, every = 3, look = 78, holds = [14, 34] } = o;
  const sim = new RollerSim(L);
  sim.quiet = true;
  sim.start();
  const h = 1 / 60, half = L.W / 2;
  const moves = [-3.4, -2.3, -1.4, -0.7, 0, 0.7, 1.4, 2.3, 3.4];
  let n = 0;
  while (!sim.over && sim.t < maxTime) {
    if (n++ % every === 0 && sim.dead <= 0) {
      const tok = stars ? L.tokens.find((q, i) => !sim.toks[i] && q.s > sim.s - 0.5 && q.s < sim.s + 14) : null;
      const tokOff = c => (tok.on >= 0 ? slideOff(L.pieces[tok.on], c.t) : 0);
      const list = moves.map(d => clamp(sim.x + d, -half - 0.2, half + 0.2));
      if (tok) list.push(tok.x + tokOff(sim));
      const row = L.rows[sim.rowAt];
      if (row && row.s < sim.s + 14) list.push(R.LANES[row.lane]);
      list.push(guideAt(L, sim.s + 2.5, sim.t));
      let best = sim.tx, top = -1e9;
      for (const tx of list) for (const hold of holds) {
        const c = sim.fork();
        c.tx = tx;
        let alive = 0;
        for (let i = 0; i < look && c.falls === sim.falls; i++) {
          if (i >= hold) c.tx = guideAt(L, c.s + 2.5, c.t);
          c.tick(h); alive++;
        }
        for (let i = 0; i < 90 && !c.ground && c.falls === sim.falls; i++) { c.tx = guideAt(L, c.s + 2.5, c.t); c.tick(h); }   // let a jump finish
        let score = c.falls > sim.falls ? -1000 + alive : 0;
        score += (c.gemCount - sim.gemCount) * 2 + (c.tokenCount - sim.tokenCount) * 80 - (c.bumps - sim.bumps) * 10 + (c.s - sim.s) * 0.5;
        score += (c.match - sim.match) * 60 - (c.bonks - sim.bonks) * 30;
        score -= Math.abs(c.x - guideAt(L, c.s, c.t)) * 0.8 + Math.abs(tx - sim.tx) * 0.05;
        if (tok && !c.toks[tok.i] && c.s < tok.s) score -= Math.abs(c.x - tok.x - tokOff(c)) * 1.5;
        if (score > top) { top = score; best = tx; }
      }
      sim.tx = best;
    }
    sim.tick(h);
  }
  return {
    finished: sim.finished, time: sim.t, falls: sim.falls, gems: sim.gemCount, gemsTotal: L.gems.length,
    tokens: sim.tokenCount, toks: Array.from(sim.toks), bumps: sim.bumps, s: sim.s, x: sim.x,
    cstars: sim.cstars, match: sim.match, bonks: sim.bonks, rows: L.rows.length, got: Array.from(sim.runGot),
    stars: sim.tokenCount + sim.cstars,
  };
}
