// 2D effects drawn on a canvas above the 3D view: sparkles, confetti, rings, floating numbers.
// Also owns screen shake and the "feel" helper that stands in for vibration.

const TAU = Math.PI * 2;

class Fx {
  constructor() {
    this.parts = [];
    this.calm = false;
    this.shakeAmt = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.flashA = 0;
    this.flashColor = '#ffffff';
    this.w = 1; this.h = 1; this.dpr = 1;
  }

  init(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = Math.min(dpr, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
  }

  clear() { this.parts.length = 0; this.flashA = 0; this.shakeAmt = 0; }

  get scale() { return Math.min(this.w, this.h) / 800; }

  push(p) {
    if (this.parts.length > (this.calm ? 140 : 420)) this.parts.shift();
    this.parts.push(p);
  }

  // A burst of sparkles from a point.
  burst(x, y, o = {}) {
    const n = Math.round((o.count ?? 18) * (this.calm ? 0.4 : 1));
    const colors = o.colors || ['#fff', '#ffd54a', '#ff8a1f'];
    const sp = (o.speed ?? 420) * this.scale;
    for (let i = 0; i < n; i++) {
      const a = (o.angle ?? 0) + (o.spread ?? TAU) * (Math.random() - 0.5) + (o.spread ? 0 : Math.random() * TAU);
      const v = sp * (0.35 + Math.random() * 0.65);
      this.push({
        kind: o.shape || 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        g: (o.gravity ?? 700) * this.scale, drag: o.drag ?? 2.2,
        life: 0, max: (o.life ?? 0.7) * (0.6 + Math.random() * 0.6),
        size: (o.size ?? 9) * this.scale * (0.6 + Math.random() * 0.8),
        color: colors[(Math.random() * colors.length) | 0], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 10,
      });
    }
  }

  // Confetti falling from the top of the screen. Kept short and gentle.
  confetti(count = 70, colors) {
    const n = Math.round(count * (this.calm ? 0.3 : 1));
    const cs = colors || ['#ff5d5d', '#ffd54a', '#4cd964', '#29c4ff', '#b56cff', '#ff8a1f', '#ffffff'];
    for (let i = 0; i < n; i++) {
      this.push({
        kind: 'rect', x: Math.random() * this.w, y: -20 - Math.random() * this.h * 0.35,
        vx: (Math.random() - 0.5) * 120 * this.scale, vy: (140 + Math.random() * 220) * this.scale,
        g: 130 * this.scale, drag: 0.6, life: 0, max: 2.2 + Math.random() * 1.2,
        size: (9 + Math.random() * 9) * this.scale, color: cs[(Math.random() * cs.length) | 0],
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 9, wob: Math.random() * TAU,
      });
    }
  }

  ring(x, y, color = '#fff', size = 90, life = 0.5) {
    this.push({ kind: 'ring', x, y, vx: 0, vy: 0, g: 0, drag: 0, life: 0, max: life, size: size * this.scale, color, rot: 0, vr: 0 });
  }

  // Floating text, used for the running count ("7") and short cheers.
  text(x, y, str, o = {}) {
    this.push({
      kind: 'text', x, y, vx: 0, vy: -(o.rise ?? 90) * this.scale, g: 0, drag: 1.5, life: 0, max: o.life ?? 0.9,
      size: (o.size ?? 54) * this.scale, color: o.color || '#fff', stroke: o.stroke || 'rgba(10,16,48,.85)', str: String(str), rot: 0, vr: 0,
    });
  }

  // Words still floating fade away now, so a new line never lands on top of an old one.
  hush() { for (const p of this.parts) if (p.kind === 'text') p.max = Math.min(p.max, p.life + 0.12); }

  trail(x, y, color, size = 14) {
    if (this.calm && Math.random() < 0.6) return;
    this.push({
      kind: 'glow', x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, g: -60 * this.scale, drag: 1,
      life: 0, max: 0.35 + Math.random() * 0.2, size: size * this.scale * (0.7 + Math.random() * 0.6), color, rot: 0, vr: 0,
    });
  }

  flash(color = '#ffffff', alpha = 0.25) {
    if (this.calm) return;
    this.flashColor = color; this.flashA = alpha;
  }

  shake(amount = 6) {
    if (this.calm) amount *= 0.25;
    this.shakeAmt = Math.max(this.shakeAmt, amount * this.scale);
  }

  // Stand-in for a vibration: iPads have no vibration motor, so this is a low thump plus a small shake.
  // On devices that do support vibration (Android) it also vibrates.
  feel(audio, strength = 1) {
    audio.play('thump', strength);
    this.shake(5 * strength);
    try { if (navigator.vibrate) navigator.vibrate(Math.round(18 * strength)); } catch { /* not supported */ }
  }

  update(dt) {
    const g = this.g;
    if (!g) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);

    if (this.shakeAmt > 0.2) {
      this.shakeX = (Math.random() * 2 - 1) * this.shakeAmt;
      this.shakeY = (Math.random() * 2 - 1) * this.shakeAmt;
      this.shakeAmt *= Math.pow(0.0015, dt);
    } else { this.shakeAmt = 0; this.shakeX = 0; this.shakeY = 0; }

    if (this.flashA > 0.004) {
      g.globalAlpha = this.flashA; g.fillStyle = this.flashColor; g.fillRect(0, 0, this.w, this.h);
      this.flashA *= Math.pow(0.002, dt);
    }

    const ps = this.parts;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life += dt;
      if (p.life >= p.max) continue;
      ps[w++] = p;
      const k = p.life / p.max;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp; p.vy = p.vy * damp + p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      g.globalAlpha = 1;
      switch (p.kind) {
        case 'dot': {
          g.globalAlpha = 1 - k * k; g.fillStyle = p.color;
          g.beginPath(); g.arc(p.x, p.y, p.size * (1 - k * 0.5) * 0.5, 0, TAU); g.fill();
          break;
        }
        case 'glow': {
          const r = p.size * (1 - k * 0.6);
          g.globalAlpha = (1 - k) * 0.7; g.fillStyle = p.color;
          g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.fill();
          break;
        }
        case 'star': {
          g.globalAlpha = 1 - k * k; g.fillStyle = p.color;
          star(g, p.x, p.y, p.size * (1 - k * 0.3), p.rot);
          break;
        }
        case 'rect': {
          g.globalAlpha = k > 0.8 ? (1 - k) * 5 : 1; g.fillStyle = p.color;
          const sx = Math.cos(p.life * 6 + p.wob);
          g.save(); g.translate(p.x + Math.sin(p.life * 3 + p.wob) * 18 * this.scale, p.y); g.rotate(p.rot); g.scale(sx, 1);
          g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); g.restore();
          break;
        }
        case 'ring': {
          g.globalAlpha = (1 - k) * 0.9; g.strokeStyle = p.color; g.lineWidth = Math.max(1, 8 * this.scale * (1 - k));
          g.beginPath(); g.arc(p.x, p.y, p.size * (0.25 + 0.75 * easeOut(k)), 0, TAU); g.stroke();
          break;
        }
        case 'text': {
          const pop = k < 0.18 ? easeOutBack(k / 0.18) : 1;
          g.globalAlpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
          g.font = `800 ${Math.round(p.size * pop)}px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif`;
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineWidth = Math.max(3, p.size * 0.16); g.strokeStyle = p.stroke; g.lineJoin = 'round';
          const half = g.measureText(p.str).width / 2 + g.lineWidth + 4;          // words never run off the side
          const x = Math.max(half, Math.min(p.x, this.w - half));
          g.strokeText(p.str, x, p.y); g.fillStyle = p.color; g.fillText(p.str, x, p.y);
          break;
        }
      }
    }
    ps.length = w;
    g.globalAlpha = 1;
  }
}

function star(g, x, y, r, rot) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}
const easeOut = t => 1 - (1 - t) * (1 - t);
const easeOutBack = t => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

export const fx = new Fx();
