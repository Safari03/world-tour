// Globe Hoops: where the camera looks. Pure maths with no drawing, so the tests can check that
// every level fits on the screen in both directions the iPad can be held.
import { H, hoopBounds } from './hoops-sim.js';

export const CAM_Y = 1.55, CAM_Z = 2.8;    // the player's eyes; hoops-sim.js sizes the hoop's travel for this spot
const LAND_Y = 1.15, LAND_Z = 3.1;         // held sideways the screen is short, so the eyes sit lower and a little further back

// the top of the ball's flight to a hoop at (x, y, z), as an angle above eye level
function apex(elev, x, y, z) {
  const D = Math.hypot(x, z), hgt = y - H.START_Y;
  const T = Math.sqrt(Math.max(0.2, (2 * (D * H.TAN_E + hgt)) / H.G));
  const vy = (hgt + 0.5 * H.G * T * T) / T, ta = vy / H.G;
  return elev(H.START_Y + vy * ta - 0.5 * H.G * ta * ta + H.BALL_R + 0.1, z * Math.min(1, ta / T));
}

// What has to stay in view for each thing in the way: its highest point and how far sideways it reaches.
export function blockerReach(b) {
  if (b.type === 'bar') return { top: b.cy + b.ay + b.r, side: (Math.abs(b.cx) + b.hl) * 0.9, y: b.cy, z: b.cz };
  if (b.type === 'sweeper') return { top: b.cy + b.r, side: (Math.abs(b.cx) + b.ax + b.hl) * 0.8, y: b.cy, z: b.cz };
  if (b.type === 'spinner') return { top: b.cy + b.hl * 0.85, side: (Math.abs(b.cx) + b.hl) * 0.85, y: b.cy, z: b.cz };
  return null;                               // bumpers stay beside the hoop, which is always in view
}

// The narrowest view that shows the waiting ball, the hoop's whole travel, the top of the ball's
// flight and everything in the way, clear of the display at the top of the screen.
// Returns { fov (degrees, top to bottom), pitch (radians, looking up), fits }.
export function frameFor(L, w, h, B = hoopBounds(L), eye = null) {
  const aspect = w / h, portrait = h >= w;
  const ey = eye ? eye[0] : portrait ? CAM_Y : LAND_Y, ez = eye ? eye[1] : portrait ? CAM_Z : LAND_Z;
  const elev = (y, z) => Math.atan2(y - ey, ez - z);   // how far above eye level a point is, as an angle
  const mt = portrait ? 0.13 : 0.17;         // room for the display at the top
  const mk = portrait ? 0.105 : 0.15;        // things in the way may reach a little higher, up to the star bar
  const mb = portrait ? 0.11 : 0.12;         // room under the ball, clear of the iPad's bottom edge
  const thBall = elev(H.START_Y - H.BALL_R - 0.05, 0);
  const thTop = elev(B.y1 + H.BOARD_HI + 0.1, B.z1);
  const ax = Math.max(Math.abs(B.x0), Math.abs(B.x1));
  const thApex = Math.max(apex(elev, ax, B.y1, B.z0), apex(elev, ax, B.y1, B.z1), apex(elev, 0, B.y1, B.z1));
  const wide = [[B.x0 - 1.05, B.y0, B.z1], [B.x1 + 1.05, B.y0, B.z1]];
  let thBlock = -9;
  for (const b of L.blockers) {
    const r = blockerReach(b);
    if (!r) continue;
    thBlock = Math.max(thBlock, elev(r.top, r.z));
    wide.push([r.side, r.y, r.z]);
  }
  let fov = 84, pitch = 0, fits = false;
  for (let f = 44; f <= 84 && !fits; f += 0.5) {
    const tf = Math.tan((f * Math.PI) / 360);
    const hi = thBall + Math.atan((1 - 2 * mb) * tf);
    const lo = Math.max(thTop - Math.atan((1 - 2 * mt) * tf), thApex - Math.atan(0.97 * tf), thBlock - Math.atan((1 - 2 * mk) * tf));
    fov = f; pitch = (lo + hi) / 2;
    if (lo > hi) continue;
    const p = hi - 0.35 * (hi - lo), lim = tf * aspect * 0.94;
    let ok = true;
    for (const q of wide) {
      const depth = (q[1] - ey) * Math.sin(p) + (ez - q[2]) * Math.cos(p);
      if (Math.abs(q[0]) > depth * lim) { ok = false; break; }
    }
    if (ok) { pitch = p; fits = true; }
  }
  return { fov, pitch, fits, y: ey, z: ez };
}

// Where a point lands on a screen of w by h pixels for a view from frameFor. Used by the tests.
export function project(view, x, y, z, w, h) {
  const tf = Math.tan((view.fov * Math.PI) / 360), s = Math.sin(view.pitch), c = Math.cos(view.pitch);
  const dy = y - view.y, dz = view.z - z;
  const depth = dy * s + dz * c, up = dy * c - dz * s;
  return { x: w / 2 + (x / (depth * tf * (w / h))) * (w / 2), y: h / 2 - (up / (depth * tf)) * (h / 2), depth };
}
