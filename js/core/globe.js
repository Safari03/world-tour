// The globe. Countries are painted onto one big map picture that wraps around a sphere.
// Collected countries get bright colours, like a pin map filling in.
import { THREE, glowTex, canvasTex, ease } from './three-kit.js';

const W = 2048, H = 1024;
const RAD = Math.PI / 180;
export const MAP_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#b197fc', '#f783ac'];

export function latLonToVec(lat, lon, r = 1, out = new THREE.Vector3()) {
  const phi = (lon + 180) * RAD, la = lat * RAD;
  return out.set(-Math.cos(phi) * Math.cos(la) * r, Math.sin(la) * r, Math.sin(phi) * Math.cos(la) * r);
}
export function vecToLatLon(v) {
  const n = v.clone().normalize();
  let lon = Math.atan2(n.z, -n.x) / RAD - 180;
  if (lon < -180) lon += 360;
  return { lat: Math.asin(n.y) / RAD, lon };
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  const x = lon * 100, y = lat * 100;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class Globe {
  constructor(world) {
    this.world = world;
    // Some outlines cross the date line (Russia, Fiji). Make their longitudes continuous so they
    // can be drawn and hit-tested without a stray line across the whole map.
    for (const c of world.countries) {
      if (c.wrap !== undefined) continue;
      c.wrap = false;
      for (const ring of c.rings) {
        let shift = 0, wrapped = false;
        for (let i = 2; i < ring.length; i += 2) {
          const d = ring[i] + shift - ring[i - 2];
          if (d > 18000) { shift -= 36000; wrapped = true; } else if (d < -18000) { shift += 36000; wrapped = true; }
          ring[i] += shift;
        }
        if (wrapped) c.wrap = true;
      }
    }
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;

    this.group = new THREE.Group();
    this.spin = new THREE.Group();
    this.spin.rotation.order = 'XYZ';
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 72, 48),
      new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.62, metalness: 0.02 }),
    );
    this.spin.add(this.mesh);
    this.group.add(this.spin);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0x62b0ff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(3.1, 3.1, 1); halo.position.z = -0.6;
    this.group.add(halo);

    this.markers = new THREE.Group();
    this.spin.add(this.markers);
    this.markerList = [];

    // flight path dots and the little plane
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 48);
    this.dots.count = 0; this.dots.frustumCulled = false;
    this.spin.add(this.dots);
    this.plane = new THREE.Sprite(new THREE.SpriteMaterial({ map: planeTex(), transparent: true, depthTest: false }));
    this.plane.scale.set(0.2, 0.2, 1); this.plane.visible = false; this.plane.renderOrder = 5;
    this.spin.add(this.plane);

    this.lat = 25; this.lon = -40;
    this.velLat = 0; this.velLon = 0;
    this.autoSpin = 0;
    this.tween = null;
    this.target = { x: 0, y: 0, s: 1 };
    this.cur = { x: 0, y: 0, s: 1 };
    this.highlight = null;
    this.pulse = 0;
    this.applyView();
  }

  // ---- painting --------------------------------------------------------
  // counts: for each stop on the route, how many games have finished it (0 = not collected yet)
  paint(counts, highlightA2 = null) {
    const g = this.g;
    this.counts = counts;
    this.highlight = highlightA2;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0f4aa8'); grd.addColorStop(0.5, '#1e7ae0'); grd.addColorStop(1, '#0f4aa8');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 2;
    for (let lon = -180; lon <= 180; lon += 30) { const x = ((lon + 180) / 360) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const y = ((90 - lat) / 180) * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

    g.lineJoin = 'round';
    for (const c of this.world.countries) {
      const got = c.play && counts && counts[c.idx] > 0;
      const hot = c.a2 && c.a2 === highlightA2;
      if (c.name === 'Antarctica') { g.fillStyle = '#f4f8ff'; g.strokeStyle = 'rgba(190,210,235,.8)'; g.lineWidth = 1.5; }
      else if (hot && !got) { g.fillStyle = '#fff3b0'; g.strokeStyle = '#ffffff'; g.lineWidth = 3; }
      else if (got) { g.fillStyle = MAP_COLORS[c.idx % MAP_COLORS.length]; g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2.4; }
      else { g.fillStyle = c.play ? '#dfe9d6' : '#cfd9c8'; g.strokeStyle = 'rgba(105,130,110,.6)'; g.lineWidth = 1.3; }
      g.beginPath();
      for (const off of c.wrap ? [0, -W, W] : [0]) {
        for (const ring of c.rings) {
          for (let i = 0; i < ring.length; i += 2) {
            const x = ((ring[i] / 100 + 180) / 360) * W + off, y = ((90 - ring[i + 1] / 100) / 180) * H;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.closePath();
        }
      }
      g.fill(); g.stroke();
    }
    this.tex.needsUpdate = true;
  }

  // Pins that show where each game goes next. list: [{ lat, lon, color, label }]
  setMarkers(list) {
    for (const m of this.markerList) { m.sprite.material.map.dispose(); m.sprite.material.dispose(); }
    this.markers.clear(); this.markerList = [];
    list.forEach((it, i) => {
      const tex = pinTex(it.color, it.label);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      // several pins on one country fan out a little so all stay visible
      const same = list.filter((o, j) => j < i && o.lat === it.lat && o.lon === it.lon).length;
      const total = list.filter(o => o.lat === it.lat && o.lon === it.lon).length;
      const off = total > 1 ? (same - (total - 1) / 2) * 5.5 : 0;
      latLonToVec(it.lat, it.lon + off / Math.max(0.35, Math.cos(it.lat * RAD)), 1.055, sprite.position);
      sprite.center.set(0.5, 0.08);
      sprite.scale.set(0.15, 0.19, 1);
      this.markers.add(sprite);
      this.markerList.push({ sprite, phase: i * 1.3 });
    });
  }

  // ---- view --------------------------------------------------------------
  applyView() {
    this.spin.rotation.x = this.lat * RAD;
    this.spin.rotation.y = -(this.lon + 90) * RAD;
  }

  setView(lat, lon) { this.lat = Math.max(-75, Math.min(75, lat)); this.lon = ((lon + 540) % 360) - 180; this.applyView(); }

  // Turn the globe so a place faces the viewer.
  lookAt(lat, lon, dur = 1.2, onDone) {
    let dLon = lon - this.lon;
    if (dLon > 180) dLon -= 360; if (dLon < -180) dLon += 360;
    this.tween = { t: 0, dur, lat0: this.lat, lon0: this.lon, dLat: Math.max(-75, Math.min(75, lat)) - this.lat, dLon, onDone };
    this.velLat = this.velLon = 0;
  }

  drag(dxPx, dyPx, pxPerRadius) {
    this.tween = null;
    const k = 57.3 / pxPerRadius;
    this.velLon = -dxPx * k; this.velLat = dyPx * k;
    this.setView(this.lat + this.velLat, this.lon + this.velLon);
  }

  // Where the globe should sit on screen: centre x, y and radius in world units.
  placeAt(x, y, s, instant) {
    this.target = { x, y, s };
    if (instant) { this.cur = { x, y, s }; this.group.position.set(x, y, 0); this.group.scale.setScalar(s); }
  }

  // ---- flight between two countries -------------------------------------
  fly(from, to, dur, onDone) {
    const a = latLonToVec(from.lat, from.lon), b = latLonToVec(to.lat, to.lon);
    const angle = a.angleTo(b);
    const n = Math.max(6, Math.min(48, Math.round(angle * 22)));
    this.flight = { t: 0, dur, a, b, angle, n, onDone };
    this.dots.count = 0;
    this.plane.visible = true;
    this.velLat = this.velLon = 0; this.tween = null;
  }

  flightPoint(k, out) {
    const { a, b, angle } = this.flight;
    if (angle < 1e-4) return out.copy(a);
    const s = Math.sin(angle);
    const wa = Math.sin((1 - k) * angle) / s, wb = Math.sin(k * angle) / s;
    return out.set(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb).normalize();
  }

  clearFlight() { this.flight = null; this.dots.count = 0; this.plane.visible = false; }

  // ---- picking -----------------------------------------------------------
  // Which country is under a ray from the camera (a tap on the globe)?
  pick(raycaster) {
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit) return null;
    const local = this.mesh.worldToLocal(hit.point.clone());
    const { lat, lon } = vecToLatLon(local);
    let best = null;
    for (const c of this.world.countries) {
      if (c.name === 'Antarctica') continue;
      for (const ring of c.rings) {
        if (pointInRing(lon, lat, ring) || (c.wrap && (pointInRing(lon + 360, lat, ring) || pointInRing(lon - 360, lat, ring)))) {
          if (!best || c.area < best.area) best = c;
        }
      }
    }
    return best ? { country: best, lat, lon } : { country: null, lat, lon };
  }

  update(dt, t) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const k = ease.inOut(f.t);
      const p = this.flightPoint(k, _a);
      const ll = vecToLatLon(p);
      this.setView(ll.lat, ll.lon);
      const lift = 1.03 + Math.sin(k * Math.PI) * Math.min(0.16, f.angle * 0.12);
      this.plane.position.copy(p).multiplyScalar(lift + 0.03);
      // heading on screen: compare with a point slightly ahead
      const q = this.flightPoint(Math.min(1, k + 0.02), _b);
      const pl = vecToLatLon(p), ql = vecToLatLon(q);
      let dLon = ql.lon - pl.lon; if (dLon > 180) dLon -= 360; if (dLon < -180) dLon += 360;
      const east = dLon * Math.cos(pl.lat * RAD), north = ql.lat - pl.lat;
      if (Math.abs(east) + Math.abs(north) > 1e-6) this.plane.material.rotation = Math.atan2(north, east) - Math.PI / 2;
      const shown = Math.floor(k * f.n);
      for (let i = this.dots.count; i < shown; i++) {
        this.flightPoint(i / f.n, _b).multiplyScalar(1.03 + Math.sin((i / f.n) * Math.PI) * Math.min(0.16, f.angle * 0.12));
        _m.makeTranslation(_b.x, _b.y, _b.z); this.dots.setMatrixAt(i, _m);
      }
      if (shown !== this.dots.count) { this.dots.count = shown; this.dots.instanceMatrix.needsUpdate = true; }
      if (f.t >= 1) { const cb = f.onDone; f.onDone = null; this.plane.visible = false; if (cb) cb(); }
    } else if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = ease.inOut(tw.t);
      this.setView(tw.lat0 + tw.dLat * k, tw.lon0 + tw.dLon * k);
      if (tw.t >= 1) { this.tween = null; if (tw.onDone) tw.onDone(); }
    } else {
      if (Math.abs(this.velLon) > 0.01 || Math.abs(this.velLat) > 0.01) {
        this.setView(this.lat + this.velLat, this.lon + this.velLon);
        const d = Math.pow(0.04, dt); this.velLon *= d; this.velLat *= d;
      } else if (this.autoSpin) {
        this.setView(this.lat + (12 - this.lat) * Math.min(1, dt * 0.4), this.lon + this.autoSpin * dt);
      }
    }
    const kk = Math.min(1, dt * 6);
    this.cur.x += (this.target.x - this.cur.x) * kk; this.cur.y += (this.target.y - this.cur.y) * kk; this.cur.s += (this.target.s - this.cur.s) * kk;
    this.group.position.set(this.cur.x, this.cur.y, 0);
    this.group.scale.setScalar(this.cur.s);
    for (const m of this.markerList) {
      const b = 1 + Math.sin(t * 3.2 + m.phase) * 0.09;
      m.sprite.scale.set(0.15 * b, 0.19 * b, 1);
    }
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4();

function pinTex(color, label) {
  return canvasTex(128, 160, (g, w, h) => {
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(w / 2, h - 8, 20, 6, 0, 0, 7); g.fill();
    g.fillStyle = color; g.strokeStyle = '#ffffff'; g.lineWidth = 7; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(w / 2, h - 10); g.bezierCurveTo(w * 0.1, h * 0.55, w * 0.06, h * 0.08, w / 2, h * 0.06);
    g.bezierCurveTo(w * 0.94, h * 0.08, w * 0.9, h * 0.55, w / 2, h - 10); g.closePath(); g.stroke(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(w / 2, h * 0.36, 30, 0, 7); g.fill();
    g.fillStyle = color; g.font = '900 40px ui-rounded, "SF Pro Rounded", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, w / 2, h * 0.37);
  });
}

let _plane = null;
function planeTex() {
  if (_plane) return _plane;
  _plane = canvasTex(128, 128, (g, w) => {
    g.translate(w / 2, w / 2);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#1b2a6b'; g.lineWidth = 6; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(0, -52); g.lineTo(9, -22); g.lineTo(52, 8); g.lineTo(52, 20); g.lineTo(9, 8); g.lineTo(6, 34);
    g.lineTo(22, 46); g.lineTo(22, 54); g.lineTo(0, 48); g.lineTo(-22, 54); g.lineTo(-22, 46); g.lineTo(-6, 34);
    g.lineTo(-9, 8); g.lineTo(-52, 20); g.lineTo(-52, 8); g.lineTo(-9, -22); g.closePath();
    g.stroke(); g.fill();
  });
  return _plane;
}
