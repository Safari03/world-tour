// Sky, lights and far-away scenery for each continent's look. Shared by the games.
import { THREE, gradientTex, glowTex, canvasTex } from './three-kit.js';
import { makeRng, clamp } from './rng.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...o });

export function buildLights(scene, theme, o = {}) {
  const hemi = new THREE.HemisphereLight(new THREE.Color(theme.ambient), new THREE.Color(theme.ground), o.hemi ?? 1.5);
  const sun = new THREE.DirectionalLight(new THREE.Color(theme.light), o.sun ?? 2.6);
  sun.position.set(...(o.dir || [6, 14, 8]));
  sun.castShadow = true;
  const s = o.shadowSize || 12;
  sun.shadow.mapSize.set(o.mapSize || 1024, o.mapSize || 1024);
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: o.shadowFar || 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);
  return { hemi, sun };
}

export function buildScenery(theme, o = {}) {
  const group = new THREE.Group();
  const rng = makeRng('scene:' + theme.id + ':' + (o.seed || 0));
  const anim = [];
  const far = o.far ?? 95;
  const groundY = o.groundY ?? 0;

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(420, 24, 16),
    new THREE.MeshBasicMaterial({ map: gradientTex([[0, theme.sky[0]], [0.3, theme.sky[1]], [0.44, theme.sky[2]], [0.5, theme.sky[3]], [1, theme.sky[3]]]), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -10;
  group.add(sky);

  if (o.ground !== false) {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(430, 40), new THREE.MeshStandardMaterial({ color: theme.ground, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = groundY - 0.02; ground.receiveShadow = false;
    group.add(ground);
  }

  const place = (obj, x, z, y = groundY) => { obj.position.set(x, y, z); group.add(obj); return obj; };
  const band = (n, zNear, zFar, fn) => {
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - 0.5) * (o.spread ?? 190) + rng.range(-5, 5);
      const z = -rng.range(zNear, zFar);
      fn(x, z, i);
    }
  };
  const orb = (color, x, y, z, size, opacity = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    s.scale.set(size, size, 1); s.position.set(x, y, z); group.add(s); return s;
  };
  const cloud = (x, y, z, s) => {
    const c = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25, fog: false });
    const geo = cloudGeo();
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(geo, m);
      p.position.set((i - 1.5) * 2.1 * s, rng.range(-0.3, 0.5) * s, rng.range(-0.6, 0.6) * s);
      const k = s * rng.range(1.4, 2.4);
      p.scale.set(k * 1.3, k * 0.75, k);
      c.add(p);
    }
    c.position.set(x, y, z); group.add(c);
    const speed = rng.range(0.25, 0.7), x0 = x;
    anim.push((dt, t) => { c.position.x = x0 + Math.sin(t * 0.05 * speed + x0) * 14; });
    return c;
  };
  const clouds = (n, yLo, yHi) => { for (let i = 0; i < n; i++) cloud(rng.range(-110, 110), groundY + rng.range(yLo, yHi), -rng.range(far * 0.7, far * 1.5), rng.range(1.2, 2.6)); };

  switch (theme.prop) {
    case 'city': {
      const win = canvasTex(256, 512, (g, w, h) => {
        g.fillStyle = '#10143a'; g.fillRect(0, 0, w, h);
        for (let y = 0; y < 10; y++) for (let x = 0; x < 4; x++) {
          if (Math.random() < 0.42) { g.fillStyle = Math.random() < 0.75 ? '#ffd98a' : '#8fe3ff'; g.fillRect(20 + x * 60, 16 + y * 51, 34, 28); }
        }
      }, { repeat: [1, 1] });
      // taller towers repeat the window pattern, so windows stay the same size on every tower
      const mats = [1, 2, 3].map(n => {
        const t = n === 1 ? win : win.clone();
        t.repeat.set(1, n); t.needsUpdate = true;
        return new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.85, roughness: 0.8 });
      });
      const geo = new THREE.BoxGeometry(1, 1, 1);
      band(26, far * 0.8, far * 1.35, (x, z) => {
        const hgt = rng.range(14, 52), w = rng.range(6, 11);
        const b = new THREE.Mesh(geo, mats[clamp(Math.round(hgt / 18), 1, 3) - 1]); b.scale.set(w, hgt, w); place(b, x, z, groundY + hgt / 2);
      });
      orb('#fff3c4', -48, groundY + 62, -far * 1.6, 34, 0.95);
      for (let i = 0; i < 60; i++) orb('#ffffff', rng.range(-200, 200), groundY + rng.range(50, 190), -rng.range(far * 1.6, far * 2.2), rng.range(1.2, 3), 0.9);
      break;
    }
    case 'forest': {
      const hill = new THREE.SphereGeometry(1, 14, 10);
      band(9, far * 0.9, far * 1.4, x => { const s = rng.range(22, 40); const h = new THREE.Mesh(hill, mat('#1c8a5a', { flatShading: false })); h.scale.set(s * 1.6, s * 0.55, s); place(h, x, -far * rng.range(1.0, 1.5), groundY - 2); });
      const trunk = new THREE.CylinderGeometry(0.5, 0.7, 1, 6), crown = new THREE.IcosahedronGeometry(1, 1);
      const mt = mat('#6b4423'), greens = ['#2bb673', '#1f9d63', '#58c27d', '#3fbf8a'].map(c => mat(c));
      band(22, far * 0.62, far * 0.95, (x, z) => {
        const s = rng.range(4, 8);
        const t = new THREE.Mesh(trunk, mt); t.scale.set(s * 0.25, s * 1.2, s * 0.25); place(t, x, z, groundY + s * 0.6);
        const c = new THREE.Mesh(crown, rng.pick(greens)); c.scale.set(s, s * 0.95, s); place(c, x, z, groundY + s * 1.6);
      });
      orb('#fff6c9', 44, groundY + 58, -far * 1.7, 40, 0.9);
      clouds(5, 34, 60);
      break;
    }
    case 'savanna': {
      const mesa = new THREE.CylinderGeometry(0.8, 1, 1, 7);
      band(6, far * 1.1, far * 1.5, x => { const s = rng.range(16, 30); const m = new THREE.Mesh(mesa, mat('#b8743a')); m.scale.set(s * 1.5, s * 0.5, s); place(m, x, -far * rng.range(1.15, 1.5), groundY + s * 0.25); });
      const trunk = new THREE.CylinderGeometry(0.4, 0.6, 1, 6), crown = new THREE.SphereGeometry(1, 10, 6);
      const mt = mat('#5a3a1e'), mc = mat('#6f8f2f', { flatShading: false }), mc2 = mat('#869f3a', { flatShading: false });
      band(13, far * 0.6, far * 1.0, (x, z) => {
        const s = rng.range(5, 9);
        const t = new THREE.Mesh(trunk, mt); t.scale.set(s * 0.14, s, s * 0.14); place(t, x, z, groundY + s * 0.5);
        const c = new THREE.Mesh(crown, rng.chance(0.5) ? mc : mc2); c.scale.set(s * 1.15, s * 0.26, s * 1.15); place(c, x, z, groundY + s * 1.05);
      });
      orb('#fff0a8', 30, groundY + 30, -far * 1.8, 70, 1);
      clouds(3, 40, 60);
      break;
    }
    case 'alps': {
      const cone = new THREE.ConeGeometry(1, 1, 6);
      const rock = mat('#5d7fb3'), rock2 = mat('#7393c4'), snow = mat('#ffffff');
      band(11, far * 0.95, far * 1.5, (x, z) => {
        const s = rng.range(26, 48), hgt = s * rng.range(0.9, 1.3);
        const m = new THREE.Mesh(cone, rng.chance(0.5) ? rock : rock2); m.scale.set(s, hgt, s); m.rotation.y = rng.range(0, 3); place(m, x, z, groundY + hgt / 2);
        const cap = new THREE.Mesh(cone, snow); cap.scale.set(s * 0.36, hgt * 0.36, s * 0.36); cap.rotation.y = m.rotation.y; place(cap, x, z, groundY + hgt * 0.825);
      });
      const pine = mat('#1f7a4d'), pine2 = mat('#2b9160');
      band(20, far * 0.58, far * 0.9, (x, z) => {
        const s = rng.range(3.5, 6.5);
        for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(cone, k % 2 ? pine : pine2); c.scale.set(s * (1 - k * 0.24), s * 1.1, s * (1 - k * 0.24)); place(c, x, z, groundY + s * (0.6 + k * 0.65)); }
      });
      orb('#ffffff', -40, groundY + 70, -far * 1.8, 46, 0.9);
      clouds(7, 30, 62);
      break;
    }
    case 'lantern': {
      const box = new THREE.BoxGeometry(1, 1, 1), roof = new THREE.ConeGeometry(1, 1, 4);
      const wallM = mat('#7a1f3d'), roofM = mat('#2b1238'), trimM = mat('#ffd166', { emissive: '#ffb347', emissiveIntensity: 0.5 });
      band(7, far * 0.8, far * 1.2, (x, z) => {
        const s = rng.range(5, 8), tiers = rng.int(3, 5);
        for (let k = 0; k < tiers; k++) {
          const w = s * (1 - k * 0.15), y = groundY + k * s * 0.95;
          const b = new THREE.Mesh(box, wallM); b.scale.set(w, s * 0.6, w); place(b, x, z, y + s * 0.3);
          const r = new THREE.Mesh(roof, roofM); r.scale.set(w * 1.15, s * 0.4, w * 1.15); r.rotation.y = Math.PI / 4; place(r, x, z, y + s * 0.8);
          const t = new THREE.Mesh(box, trimM); t.scale.set(w * 1.02, s * 0.06, w * 1.02); place(t, x, z, y + s * 0.6);
        }
      });
      const trunk = new THREE.CylinderGeometry(0.4, 0.6, 1, 6), crown = new THREE.IcosahedronGeometry(1, 1);
      const pinks = ['#ff9ebb', '#ffb7d0', '#ff8fb1'].map(c => mat(c));
      band(14, far * 0.58, far * 0.8, (x, z) => {
        const s = rng.range(3, 5.5);
        const t = new THREE.Mesh(trunk, mat('#4a2b3a')); t.scale.set(s * 0.2, s, s * 0.2); place(t, x, z, groundY + s * 0.5);
        const c = new THREE.Mesh(crown, rng.pick(pinks)); c.scale.set(s, s * 0.8, s); place(c, x, z, groundY + s * 1.3);
      });
      for (let i = 0; i < 26; i++) {
        const l = orb(rng.chance(0.5) ? '#ffb347' : '#ff7a59', rng.range(-90, 90), groundY + rng.range(8, 60), -rng.range(far * 0.5, far * 1.3), rng.range(2.5, 5), 0.95);
        const y0 = l.position.y, ph = rng.range(0, 6), sp = rng.range(0.3, 0.7);
        anim.push((dt, t) => { l.position.y = y0 + Math.sin(t * sp + ph) * 2.2; });
      }
      orb('#fff0d0', 46, groundY + 66, -far * 1.8, 30, 0.9);
      break;
    }
    case 'coast': {
      const isle = new THREE.SphereGeometry(1, 14, 8);
      const sand = mat('#ffe7a8', { flatShading: false }), green = mat('#3fbf7f', { flatShading: false });
      const trunk = new THREE.CylinderGeometry(0.3, 0.5, 1, 6), leaf = new THREE.ConeGeometry(1, 1, 5);
      const tm = mat('#8a5a2b'), lm = mat('#2faa5f');
      band(7, far * 0.75, far * 1.35, (x, z) => {
        const s = rng.range(10, 20);
        const a = new THREE.Mesh(isle, sand); a.scale.set(s * 1.5, s * 0.16, s); place(a, x, z, groundY);
        const b = new THREE.Mesh(isle, green); b.scale.set(s * 1.05, s * 0.3, s * 0.7); place(b, x, z, groundY + s * 0.05);
        for (let k = 0; k < 3; k++) {
          const px = x + rng.range(-s * 0.6, s * 0.6), hgt = rng.range(6, 10);
          const t = new THREE.Mesh(trunk, tm); t.scale.set(1, hgt, 1); t.rotation.z = rng.range(-0.18, 0.18); place(t, px, z + 1, groundY + s * 0.2 + hgt / 2);
          for (let j = 0; j < 5; j++) {
            const l = new THREE.Mesh(leaf, lm); l.scale.set(0.9, 4.2, 0.35);
            l.position.set(px, groundY + s * 0.2 + hgt, z + 1); l.rotation.set(0, (j / 5) * Math.PI * 2, 1.9); l.translateY(-1.9);
            group.add(l);
          }
        }
      });
      orb('#ffffff', -36, groundY + 72, -far * 1.8, 50, 0.95);
      clouds(8, 30, 64);
      break;
    }
  }

  return { group, sky, update(dt, t) { for (const a of anim) a(dt, t); } };
}

let _cloudGeo = null;
function cloudGeo() { return _cloudGeo || (_cloudGeo = new THREE.SphereGeometry(1, 10, 8)); }
