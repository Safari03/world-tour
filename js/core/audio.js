// All sound is made here with the Web Audio API. There are no audio files.
// Sound effects are short synthesized tones; music is a small step sequencer.
// Note: no water-like sounds anywhere (no pouring, filling or bubbling).

const midi = n => 440 * Math.pow(2, (n - 69) / 12);
// Major pentatonic steps, used for anything that should climb pleasantly (streaks, gem pickups).
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36];

const SONGS = {
  hub: {
    bpm: 80, swing: 0,
    chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]],
    arp: [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 2, -1, 1, -1],
    bass: [0, -1, -1, -1, -1, -1, -1, -1, 0, -1, -1, -1, -1, -1, 0, -1],
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    hat: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    clap: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    pad: 1, arpGain: 0.5, drumGain: 0.45,
  },
  hoops: {
    bpm: 102, swing: 0.12,
    chords: [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 58]],
    arp: [0, -1, 2, 1, -1, 2, -1, 3, 0, -1, 2, 1, -1, 3, 2, -1],
    bass: [0, -1, -1, 0, -1, -1, 0, -1, -1, -1, 0, -1, 0, -1, -1, -1],
    kick: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    clap: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    pad: 0.6, arpGain: 0.8, drumGain: 0.9,
  },
  roller: {
    bpm: 116, swing: 0,
    chords: [[57, 60, 64, 69], [53, 57, 60, 65], [48, 52, 55, 60], [55, 59, 62, 67]],
    arp: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 2, 1],
    bass: [0, -1, 0, -1, 0, -1, 0, -1, 0, -1, 0, -1, 0, -1, 0, 0],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    clap: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    pad: 0.7, arpGain: 0.6, drumGain: 0.85,
  },
};

// How fast a song goes, in beats a minute. Sky Roller spaces its coloured balls by this.
export const tempoOf = name => SONGS[name].bpm;

// The tune the coloured balls play in Sky Roller: eight bars over the song's four chords, twice round.
// A bar holds eight notes, two to a beat. A ball on the beat plays the first of its pair and a ball between beats the second.
export const TUNE = [
  69, 71, 72, 74, 76, 74, 72, 71,
  69, 72, 72, 74, 77, 74, 72, 69,
  67, 69, 72, 74, 76, 77, 79, 76,
  79, 77, 74, 72, 71, 72, 74, 79,
  76, 79, 81, 83, 79, 77, 76, 74,
  77, 79, 81, 84, 79, 81, 77, 76,
  76, 77, 79, 81, 84, 81, 79, 76,
  74, 76, 79, 81, 83, 84, 86, 83,
];

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.sfxOn = true;
    this.musicOn = true;
    this.calm = false;
    this.voiceOn = false;
    this.song = null;
    this.wantSong = null;
    this.step = 0;
    this.nextTime = 0;
    this.heat = 0;
    this.timer = null;
    this.rollNode = null;
    this.lastPlayed = {};
    this.shift = 0;          // how far a colour run has moved the bar line, in steps
    this.runFrom = -1;       // the steps between which a colour run plays
    this.runTo = -1;
    this.padBar = -1;
    this.held = null;        // while a game is paused: how far ahead the next step was
    this.lag = null;
  }

  // Must be called from a touch or click the first time; iPad only allows sound after a gesture.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older iPadOS */ }
      const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = ctx.createGain(); this.master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
      this.master.connect(comp); comp.connect(ctx.destination);
      this.sfx = ctx.createGain(); this.sfx.gain.value = this.sfxOn ? 1 : 0; this.sfx.connect(this.master);
      this.music = ctx.createGain(); this.music.gain.value = this.musicOn ? 0.3 : 0; this.music.connect(this.master);
      const len = ctx.sampleRate * 2;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.tick(), 25);
      if (this.wantSong) this.playSong(this.wantSong);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return true;
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }

  setSfx(on) { this.sfxOn = on; if (this.sfx) this.sfx.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03); if (!on) this.roll(0); }
  setMusic(on) { this.musicOn = on; if (this.music) this.music.gain.setTargetAtTime(on ? 0.3 : 0, this.ctx.currentTime, 0.1); }
  duck(amount) { if (this.music && this.musicOn) this.music.gain.setTargetAtTime(0.3 * amount, this.ctx.currentTime, 0.15); }

  // ---- building blocks -------------------------------------------------
  osc(type, freq, t0, dur, gain, o = {}) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t0 + (o.toTime || dur));
    if (o.detune) osc.detune.value = o.detune;
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + a);
    if (o.hold) g.gain.setValueAtTime(gain, t0 + a + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    let out = g;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; g.connect(f); out = f; }
    out.connect(o.bus || this.sfx);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
    return osc;
  }

  nz(t0, dur, gain, o = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1000, t0); f.Q.value = o.q ?? 0.8;
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || this.sfx);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  }

  bell(freq, t0, gain = 0.3, dur = 0.6, bus) {
    this.osc('sine', freq, t0, dur, gain, { bus });
    this.osc('sine', freq * 2, t0, dur * 0.5, gain * 0.3, { bus });
    this.osc('sine', freq * 3.01, t0, dur * 0.25, gain * 0.12, { bus });
  }

  // ---- sound effects ---------------------------------------------------
  play(name, a, b) {
    if (!this.ctx || !this.sfxOn || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // do not let the same effect stack up many times within a few milliseconds
    const last = this.lastPlayed[name] || 0;
    if (t - last < 0.025) return;
    this.lastPlayed[name] = t;
    const fn = this.fx[name];
    if (fn) fn.call(this, t, a, b);
  }

  fx = {
    ui(t) { this.osc('sine', 620, t, 0.09, 0.16, { to: 930 }); },
    back(t) { this.osc('sine', 560, t, 0.1, 0.14, { to: 380 }); },
    open(t) { this.osc('triangle', 392, t, 0.12, 0.12); this.osc('triangle', 587, t + 0.06, 0.16, 0.12); },
    tick(t, n) { this.osc('sine', 900 + (n || 0) * 40, t, 0.04, 0.1); },
    thump(t, power = 1) { this.osc('sine', 78, t, 0.2, 0.55 * power, { to: 36 }); this.nz(t, 0.05, 0.12 * power, { type: 'lowpass', freq: 300 }); },

    flick(t, power = 1) { this.nz(t, 0.2, 0.16 + 0.1 * power, { freq: 500, to: 2600, q: 0.9 }); },
    rim(t, v = 1) {
      const g = Math.min(0.32, 0.1 + 0.05 * v);
      this.osc('triangle', 740, t, 0.22, g, { to: 720 });
      this.osc('sine', 1108, t, 0.16, g * 0.6);
      this.osc('sine', 1990, t, 0.08, g * 0.3);
      this.nz(t, 0.03, g * 0.5, { type: 'highpass', freq: 3000 });
    },
    board(t, v = 1) { const g = Math.min(0.5, 0.15 + 0.06 * v); this.osc('sine', 150, t, 0.14, g, { to: 70 }); this.nz(t, 0.05, g * 0.5, { type: 'lowpass', freq: 500 }); },
    floor(t, v = 1) { const g = Math.min(0.4, 0.08 + 0.04 * v); this.osc('sine', 120, t, 0.13, g, { to: 55 }); this.nz(t, 0.04, g * 0.4, { type: 'lowpass', freq: 380 }); },
    swish(t) { this.nz(t, 0.2, 0.3, { type: 'highpass', freq: 2600, q: 0.5, attack: 0.012 }); this.nz(t + 0.03, 0.16, 0.14, { freq: 1500, to: 700, q: 1.2 }); },
    score(t, streak = 0) {
      const n = PENTA[Math.min(streak, PENTA.length - 1)];
      this.bell(midi(72 + n), t, 0.3, 0.7);
      this.osc('triangle', midi(60 + n), t, 0.25, 0.12);
      this.osc('sine', 90, t, 0.16, 0.3, { to: 45 });
    },
    perfect(t) { [0, 4, 7].forEach((s, i) => this.bell(midi(91 + s), t + i * 0.05, 0.1, 0.3)); },
    fire(t) { [0, 4, 7, 12].forEach((s, i) => this.osc('sawtooth', midi(60 + s), t + i * 0.06, 0.2, 0.08, { lp: 2400 })); this.nz(t, 0.5, 0.12, { freq: 400, to: 3500, q: 1.5 }); },
    star(t, n = 0) { const base = [79, 83, 88][Math.min(2, n)]; this.bell(midi(base), t, 0.3, 0.9); this.bell(midi(base + 12), t + 0.07, 0.12, 0.5); this.nz(t, 0.25, 0.05, { type: 'highpass', freq: 6000 }); },
    win(t) {
      const notes = this.calm ? [72, 76, 79] : [72, 76, 79, 84];
      notes.forEach((m, i) => this.bell(midi(m), t + i * 0.11, 0.24, 0.5));
      const t2 = t + notes.length * 0.11;
      [60, 64, 67, 72].forEach(m => { this.osc('triangle', midi(m), t2, this.calm ? 0.7 : 1.1, 0.1, { attack: 0.02 }); });
      this.bell(midi(84), t2, 0.2, 1.0);
    },
    tryAgain(t) { this.osc('sine', midi(76), t, 0.3, 0.2); this.osc('sine', midi(72), t + 0.18, 0.45, 0.2); },
    call(t) { this.bell(midi(79), t, 0.22, 0.3); this.bell(midi(84), t + 0.12, 0.22, 0.45); },
    // the other side scores: two soft low notes, quieter than anything the player does
    rival(t) { this.osc('triangle', 220, t, 0.12, 0.07, { lp: 900 }); this.osc('triangle', 165, t + 0.1, 0.16, 0.07, { lp: 900 }); },

    gem(t, n = 0) { const f = midi(84 + PENTA[Math.min(n, 12)]); this.osc('sine', f, t, 0.22, 0.2); this.osc('triangle', f * 2, t, 0.1, 0.06); },
    token(t, n = 0) { [0, 4, 7, 12].forEach((s, i) => this.bell(midi(79 + s + n * 2), t + i * 0.055, 0.2, 0.45)); },
    jump(t) { this.osc('triangle', 260, t, 0.26, 0.24, { to: 880, toTime: 0.2 }); },
    boost(t) { this.nz(t, 0.4, 0.2, { freq: 350, to: 3200, q: 1.4 }); this.osc('sawtooth', 180, t, 0.35, 0.07, { to: 540, lp: 1800 }); },
    bump(t, v = 1) { const g = Math.min(0.4, 0.14 + 0.05 * v); this.osc('square', 210, t, 0.11, g * 0.5, { to: 120, lp: 1400 }); this.osc('sine', 330, t, 0.09, g, { to: 160 }); },
    boing(t) { this.osc('sine', 300, t, 0.3, 0.26, { to: 150, toTime: 0.08 }); this.osc('sine', 450, t + 0.05, 0.22, 0.16, { to: 720 }); },
    fall(t) { this.osc('sine', 720, t, 0.55, 0.16, { to: 170 }); },
    respawn(t) { this.osc('sine', 300, t, 0.16, 0.2, { to: 640 }); this.osc('triangle', 640, t + 0.1, 0.18, 0.12, { to: 900 }); },
    checkpoint(t) { this.bell(midi(79), t, 0.24, 0.4); this.bell(midi(86), t + 0.1, 0.24, 0.6); },
    crumble(t) { this.nz(t, 0.3, 0.14, { type: 'lowpass', freq: 500, to: 160 }); },
    // a colour gate: two bells for the new colour, or a falling pair when the ball gets its own look back
    paint(t, c = 0) {
      if (c < 0) { this.bell(midi(84), t, 0.16, 0.3); this.bell(midi(79), t + 0.09, 0.16, 0.45); return; }
      const m = [72, 76, 79, 81][c & 3];
      this.bell(midi(m), t, 0.2, 0.35); this.bell(midi(m + 7), t + 0.07, 0.2, 0.5);
      this.nz(t, 0.16, 0.05, { type: 'highpass', freq: 5200, attack: 0.03 });
    },
    // the wrong colour: a soft low knock, never a buzzer
    bonk(t) { this.osc('sine', 196, t, 0.16, 0.2, { to: 110 }); this.osc('triangle', 147, t, 0.1, 0.07, { lp: 600 }); },

    sw(t) { this.osc('square', 500, t, 0.04, 0.08, { lp: 2000 }); this.bell(midi(88), t + 0.03, 0.18, 0.35); },
    goal(t) { [0, 7, 12, 16].forEach((s, i) => this.bell(midi(72 + s), t + i * 0.07, 0.22, 0.6)); },

    stamp(t) { this.osc('sine', 130, t, 0.16, 0.5, { to: 55 }); this.nz(t, 0.06, 0.2, { freq: 1800, q: 0.7 }); },
    fly(t) { this.nz(t, 1.5, 0.1, { freq: 280, to: 1100, q: 1.1, attack: 0.35 }); this.osc('sine', 196, t, 1.4, 0.05, { to: 330, attack: 0.3 }); },
    bye(t) { [79, 76, 72].forEach((m, i) => this.bell(midi(m), t + i * 0.22, 0.2, 0.9)); },
  };

  // A soft rolling rumble that follows the ball's speed (0..1). Low and dry on purpose.
  roll(speed) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.rollNode) {
      if (speed <= 0.01 || !this.sfxOn) return;
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160; f.Q.value = 0.4;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.sfx); src.start();
      this.rollNode = { src, f, g };
    }
    const s = this.sfxOn ? Math.max(0, Math.min(1, speed)) : 0;
    const t = this.ctx.currentTime;
    this.rollNode.g.gain.setTargetAtTime(0.11 * s, t, 0.08);
    this.rollNode.f.frequency.setTargetAtTime(110 + 260 * s, t, 0.1);
  }

  // ---- music -------------------------------------------------------------
  playSong(name) {
    this.wantSong = name;
    if (!this.ctx) return;
    if (this.song === SONGS[name]) return;
    this.song = SONGS[name] || null;
    this.step = 0;
    this.heat = 0;
    this.shift = 0; this.runFrom = this.runTo = -1; this.padBar = -1; this.held = null;
    this.nextTime = this.ctx.currentTime + 0.12;
  }
  stopSong() { this.wantSong = null; this.song = null; }
  setHeat(h) { this.heat = h; }

  // A paused game holds its song where it is, so the ball and the beat are still together afterwards.
  hold(on) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on) { if (this.held === null) this.held = this.nextTime - ctx.currentTime; }
    else if (this.held !== null) { this.nextTime = ctx.currentTime + Math.max(0.03, this.held); this.held = null; }
  }

  // The audio clock, read smoothly: some browsers only move currentTime forward in small jumps.
  clock() {
    const now = performance.now() / 1000, d = this.ctx.currentTime - now;
    if (this.lag === null || Math.abs(d - this.lag) > 0.06) this.lag = d;
    else this.lag += (d - this.lag) * 0.1;
    return now + this.lag;
  }

  // The song's next beat: its number, and how many seconds away it is. Null while no song is running.
  // Only right for a song without swing.
  beatInfo() {
    const ctx = this.ctx, s = this.song;
    if (!ctx || !s || ctx.state !== 'running' || this.held !== null) return null;
    const stepDur = 60 / s.bpm / 4, pos = this.step + (this.clock() - this.nextTime) / stepDur;
    const index = Math.floor(pos / 4) + 1;
    return { index, until: (index * 4 - pos) * stepDur };
  }

  // A colour run begins on the song's beat number `beat0` and lasts `beats` beats. From its first beat the four
  // chords start again, and the song leaves its own melody out: the balls play the tune.
  startRun(beat0, beats) {
    const s = this.song;
    if (!s) return;
    const cycle = 16 * s.chords.length, from = beat0 * 4;
    this.shift = ((-from % cycle) + cycle) % cycle;
    this.runFrom = from; this.runTo = from + beats * 4;
  }
  endRun() { this.runFrom = this.runTo = -1; }

  // One note of the tune, played by a ball of the right colour. It waits the few hundredths of a second to the
  // song's nearest half-beat, so the tune stays in time however the picture frames fall.
  orbNote(k, streak = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxOn || ctx.state !== 'running') return;
    let t = ctx.currentTime;
    const s = this.song;
    if (s && this.held === null) {
      const stepDur = 60 / s.bpm / 4, pos = this.step + (t - this.nextTime) / stepDur;
      const d = (Math.round(pos / 2) * 2 - pos) * stepDur;
      if (d > 0 && d < 0.09) t += d;
    }
    const f = midi(TUNE[((k % TUNE.length) + TUNE.length) % TUNE.length]);
    this.bell(f, t, 0.3, 0.55);
    this.osc('triangle', f / 2, t, 0.22, 0.12);
    this.nz(t, 0.03, 0.08, { type: 'highpass', freq: 5000 });      // a dry little click, so each note has a clear start
    if (streak >= 4 && !this.calm) this.osc('sine', f * 2, t, 0.2, 0.05);
  }

  tick() {
    const ctx = this.ctx, s = this.song;
    if (!ctx || !s || ctx.state !== 'running' || this.held !== null) return;
    // a stalled page picks the song up again from now, in step with the game, which stalled too
    if (this.nextTime < ctx.currentTime - 0.02) this.nextTime = ctx.currentTime + 0.03;
    const stepDur = 60 / s.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.14) {
      if (this.musicOn) this.playStep(s, this.step, this.nextTime, stepDur);
      this.step++;
      const swing = (this.step % 2 === 1) ? s.swing * stepDur : -s.swing * stepDur;
      this.nextTime += stepDur + swing;
    }
  }

  playStep(s, step, t, stepDur) {
    const bus = this.music;
    const at = step + this.shift;
    const i = at % 16;
    const bar = Math.floor(at / 16);
    const chord = s.chords[bar % s.chords.length];
    const dg = s.drumGain;
    const inRun = step >= this.runFrom && step < this.runTo;
    const lead = this.runFrom - step;                    // steps until a colour run begins
    // a new bar starts its chord; a bar the song lands in part-way (a colour run has moved the bar line) gets the rest of it
    if (s.pad && bar !== this.padBar && i < 8) {
      this.padBar = bar;
      const len = stepDur * (16 - i);
      for (const m of chord) {
        this.osc('sawtooth', midi(m), t, len * 1.05, 0.035 * s.pad, { attack: 0.35, hold: len * 0.5, lp: 900, detune: -7, bus });
        this.osc('sawtooth', midi(m), t, len * 1.05, 0.03 * s.pad, { attack: 0.4, hold: len * 0.5, lp: 800, detune: 8, bus });
      }
    }
    const a = s.arp[i];
    if (a >= 0 && !inRun) {
      // every fourth bar the melody lifts an octave for a little variety
      const lift = (bar % 4 === 3 && i >= 8) ? 12 : 0;
      const f = midi(chord[a % chord.length] + 12 + lift);
      this.osc('triangle', f, t, 0.3, 0.16 * s.arpGain, { lp: 3200, bus });
      this.osc('sine', f * 2, t, 0.14, 0.04 * s.arpGain, { bus });
    }
    if (this.heat > 0.5 && i % 2 === 1) {
      const f = midi(chord[(i >> 1) % chord.length] + 24);
      this.osc('sine', f, t, 0.12, 0.07, { bus });
    }
    if (s.bass[i] >= 0) {
      const f = midi(chord[0] - 24);
      this.osc('sine', f, t, 0.34, 0.4, { bus });
      this.osc('triangle', f * 2, t, 0.22, 0.1, { lp: 700, bus });
    }
    if (s.kick[i]) this.osc('sine', 150, t, 0.16, 0.7 * dg, { to: 42, bus });
    if (s.hat[i] || (inRun && i % 2 === 0)) this.nz(t, 0.04, 0.09 * dg, { type: 'highpass', freq: 7500, bus });
    // the two beats before a colour run: four soft drum notes that climb, in place of the clap
    if (lead > 0 && lead <= 8 && lead % 2 === 0) {
      const f = [150, 180, 215, 260][4 - lead / 2];
      this.osc('sine', f, t, 0.14, (this.calm ? 0.2 : 0.32) * dg, { to: f * 0.6, bus });
    }
    if (s.clap[i] && !(lead > 0 && lead <= 24)) { this.nz(t, 0.11, 0.2 * dg, { freq: 1700, q: 1.1, bus }); }
  }

  // ---- optional spoken country names (off unless a grown-up turns it on) ----
  speak(text) {
    if (!this.voiceOn || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.9; u.pitch = 1.05; u.volume = 0.9; u.lang = 'en-US';
      speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }
}

export const audio = new AudioEngine();
