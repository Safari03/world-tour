// Starts the app, owns the one 3D canvas and the frame loop, and moves between the globe and the games.
import { createRenderer } from './core/three-kit.js';
import { ui, el, icon } from './core/ui.js';
import { store } from './core/store.js';
import { audio } from './core/audio.js';
import { fx } from './core/fx.js';
import { loadWorld, themeFor, flag } from './core/tour.js';
import { APP, GAMES } from './config.js';
import { createHub } from './hub.js';
import * as hoops from './games/hoops.js';
import * as roller from './games/roller.js';

const MODS = { hoops, roller };
const $ = id => document.getElementById(id);
const PR_STEPS = [2, 1.5, 1.25, 1];

const app = {
  w: 1, h: 1,
  world: null, hub: null, renderer: null,
  game: null, gameId: null, gameIdx: -1,
  paused: false, ended: false,
  quality: { step: 0, shadows: true },
  keys: new Set(),
  time: 0,
  store,
};
window.__arcade = app; // lets the automated tests look inside; harmless otherwise

// ---- settings ---------------------------------------------------------------------
app.applySettings = () => {
  const s = store.settings;
  audio.setSfx(s.sfx); audio.setMusic(s.music);
  audio.calm = !!s.calm; audio.voiceOn = !!s.voice;
  fx.calm = !!s.calm;
};

// ---- moving between screens ----------------------------------------------------------
const gameOf = id => GAMES.find(g => g.id === id);

function endGame() {
  if (app.game) {
    try { app.game.dispose(); } catch (e) { console.error(e); }
    app.game = null;
  }
  app.paused = false; app.ended = false;
  fx.clear(); audio.roll(0); audio.setHeat(0); audio.duck(1); audio.hold(false); audio.endRun();
  ui.setHud(null); ui.clearCallouts(); ui.closeModal(true);
  resetPerf();
}

app.describe = (gameId, idx) => MODS[gameId].describe(idx, app.world.route[idx], store.fails(gameId, idx));

// No level starts once the wind-down has used up its levels, in whichever tab of the game they were played.
// The spare copy answers a moment after it is asked, so it is asked when the flight to a country begins and has
// answered by the time the level itself is about to start.
function mayPlay() {
  store.look();
  if (!store.shut) return true;
  app.home();
  return false;
}

// Fly to the country first, then start its level.
app.play = (gameId, idx) => {
  if (!mayPlay()) return;
  endGame();
  app.hub.travel(gameId, idx, () => app.startLevel(gameId, idx));
};

app.startLevel = (gameId, idx) => {
  if (!mayPlay()) return;
  endGame();
  ui.setScreen(null);
  const country = app.world.route[idx];
  app.gameId = gameId; app.gameIdx = idx;
  app.game = MODS[gameId].create(app, {
    gameId, index: idx, country, theme: themeFor(country), total: app.world.route.length,
    fails: store.fails(gameId, idx),
    skin: app.hub.skinFor(gameId),
    globeCanvas: app.hub.globe.canvas,
    onEnd: res => finishLevel(gameId, idx, res),
  });
  app.game.resize(app.w, app.h);
  audio.playSong(gameId);
  resetPerf();
};

function finishLevel(gameId, idx, res) {
  if (app.ended) return;
  app.ended = true;
  audio.roll(0); audio.setHeat(0);
  // Whatever happens while the result is written down, the level still ends with its card and a way home.
  let rec;
  try {
    store.sync();                                        // another tab may have saved since this level started
    const st = res.stats || {};
    for (const k of Object.keys(st)) { if (k === 'bestStreak') store.max(k, st[k]); else store.add(k, st[k]); }
    if (res.stars > 0) {
      rec = store.record(gameId, idx, res.stars, res.score || 0);
      store.useLevel();                                  // wind-down: each finished level uses up one of the allowed ones
    } else {
      rec = { firstClear: false, improved: false, before: store.stars(gameId, idx) };
      store.fail(gameId, idx);
    }
    store.save();
  } catch (e) {
    console.error(e);
    rec = { firstClear: false, improved: false, before: 3, unsaved: true };
  }
  try { app.hub.showResult(gameId, idx, res, rec); } catch (e) { console.error(e); app.home(); }
}

app.home = focus => {
  endGame();
  app.hub.showHome(focus);
};

app.pause = () => {
  if (!app.game || app.paused || app.ended) return;
  app.paused = true;
  if (app.game.setPaused) app.game.setPaused(true);
  audio.roll(0); audio.duck(0.35); audio.hold(true);            // the song waits where it is, so it is still in time afterwards
  const g = gameOf(app.gameId), idx = app.gameIdx, c = app.world.route[idx];
  ui.openModal(el('div', { class: 'sheet small pause', style: { '--c1': g.color, '--c2': g.color2 } },
    el('div', { class: 'cinfo' },
      el('div', { class: 'cflag', text: flag(c.a2) }),
      el('h2', { text: 'Paused' }),
      el('p', { class: 'cmeta' }, el('b', { text: `${g.name} · Level ${idx + 1} · ${c.name}` })),
    ),
    el('div', { class: 'pbtns' },
      ui.button({ class: 'btn big primary', id: 'btn-resume', onTap: app.resume }, icon('play'), 'Keep playing'),
      ui.button({ class: 'btn', id: 'btn-restart', onTap: () => app.startLevel(app.gameId, idx) }, icon('replay'), 'Start level again'),
      ui.button({ class: 'btn ghost', id: 'btn-quit', sound: 'back', onTap: () => app.home(c) }, icon('home'), 'Home'),
    ),
  ));
};

app.resume = () => {
  if (!app.paused) return;
  ui.closeModal();
  app.paused = false;
  if (app.game && app.game.setPaused) app.game.setPaused(false);
  audio.duck(1); audio.hold(false);
  last = performance.now();
};

// ---- size ---------------------------------------------------------------------------------
function resize() {
  const w = Math.max(1, Math.round(window.innerWidth)), h = Math.max(1, Math.round(window.innerHeight));
  app.w = w; app.h = h;
  const dpr = window.devicePixelRatio || 1;
  app.renderer.setPixelRatio(Math.min(dpr, PR_STEPS[app.quality.step]));
  app.renderer.setSize(w, h, false);
  fx.resize(w, h, dpr);
  if (app.hub) app.hub.resize(w, h);
  if (app.game) app.game.resize(w, h);
}

// ---- keeping it smooth: lower the detail a step if the device cannot keep up -----------------
let perfT = 0, perfN = 0, perfSlow = 0, perfHold = 0;
function resetPerf() { perfT = 0; perfN = 0; perfSlow = 0; perfHold = 1.5; }
function watchPerf(raw) {
  if (perfHold > 0) { perfHold -= raw; return; }
  perfT += raw; perfN++;
  if (perfN < 50) return;
  const avg = perfT / perfN; perfT = 0; perfN = 0;
  if (avg > 1 / 43) perfSlow++; else perfSlow = Math.max(0, perfSlow - 1);
  if (perfSlow < 3) return;
  perfSlow = 0;
  const q = app.quality;
  if (q.step < PR_STEPS.length - 1) { q.step++; resize(); }
  else if (q.shadows) {
    q.shadows = false;
    const sc = (app.game || app.hub).scene;
    sc.traverse(o => { if (o.isLight && o.castShadow) o.castShadow = false; });
  }
}

// ---- frame loop -------------------------------------------------------------------------------
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (document.hidden || app.ctxLost) return;
  const dt = Math.min(0.05, raw);
  const cur = app.game || app.hub;
  if (!app.paused) {
    app.time += dt;
    cur.update(dt, app.time);
    watchPerf(raw);
  }
  fx.update(dt);
  const cam = cur.camera;
  if (fx.shakeX || fx.shakeY) { cam.setViewOffset(app.w, app.h, fx.shakeX, fx.shakeY, app.w, app.h); app.shook = cam; }
  else if (app.shook) { app.shook.clearViewOffset(); app.shook = null; }
  app.renderer.render(cur.scene, cam);
}

// ---- touch ------------------------------------------------------------------------------------
function setupInput() {
  const touch = $('touch');
  let active = null;
  const send = (type, e) => {
    const cur = app.game || app.hub;
    if (cur && cur.onPointer && !app.paused) cur.onPointer(type, e);
  };
  touch.addEventListener('pointerdown', e => {
    // the newest finger wins, so a resting hand never blocks play
    if (active !== null && active !== e.pointerId) send('cancel', e);
    active = e.pointerId;
    try { touch.setPointerCapture(e.pointerId); } catch { /* fine */ }
    send('down', e);
  });
  touch.addEventListener('pointermove', e => { if (e.pointerId === active) send('move', e); });
  const up = type => e => { if (e.pointerId !== active) return; active = null; send(type, e); };
  touch.addEventListener('pointerup', up('up'));
  touch.addEventListener('pointercancel', up('cancel'));

  // sound may only start after a real tap
  const unlock = () => { audio.unlock(); };
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { passive: true });

  // stop the page itself from zooming, scrolling or showing menus
  const inScroll = t => t && t.closest && t.closest('.scroll');
  document.addEventListener('touchmove', e => { if (!inScroll(e.target)) e.preventDefault(); }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  document.addEventListener('selectstart', e => e.preventDefault());
  document.addEventListener('dragstart', e => e.preventDefault());

  window.addEventListener('keydown', e => {
    app.keys.add(e.key);
    if (e.key === 'Escape' || e.key === 'p') { if (app.paused) app.resume(); else app.pause(); }
  });
  window.addEventListener('keyup', e => app.keys.delete(e.key));
  window.addEventListener('blur', () => app.keys.clear());
}

function setupLifecycle() {
  const later = () => { resize(); setTimeout(resize, 120); setTimeout(resize, 450); };
  window.addEventListener('resize', later);
  window.addEventListener('orientationchange', later);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', later);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { store.save(); app.pause(); audio.suspend(); }
    else { store.look(); audio.resume(); last = performance.now(); }
  });
  window.addEventListener('pagehide', () => store.save());
  // this copy of the game is being looked at again: another one may have saved meanwhile
  window.addEventListener('focus', () => store.look());
  window.addEventListener('pageshow', () => store.look());
  // another tab of the game saved something: take it in at once
  window.addEventListener('storage', e => { if (e.key === null || e.key === APP.saveKey) store.sync(); });
  // while the device is refusing saves, keep trying quietly, and keep in step with any other open tab through the
  // spare copy
  setInterval(() => { if (store.keeping !== 'device' && !document.hidden) store.retry(); }, 4000);
  const canvas = $('gl');
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); app.ctxLost = true; });
  canvas.addEventListener('webglcontextrestored', () => { store.save(); location.reload(); });
}

// ---- saved progress that changes behind the game's back ------------------------------------------
// Another tab of the game, or the spare copy, brought something this tab did not have.
store.onChange = what => {
  try {
    app.applySettings();
    if (!app.hub) return;
    if (what.reset) { endGame(); app.hub.showTitle(); return; }     // "Start over" was used in another tab
    if (app.game) return;                                           // a level in progress carries on; it catches up when it ends
    app.hub.refresh();
  } catch (e) { console.error(e); }
};
// The device started or stopped keeping the progress.
store.onKeeping = () => { try { if (app.hub) app.hub.keeping(); } catch (e) { console.error(e); } };

function bootError(msg) {
  const b = $('boot');
  b.classList.add('err'); b.classList.remove('gone');
  b.querySelector('p').textContent = msg;
}

async function boot() {
  store.load();
  const kept = store.restore().catch(e => console.error(e));        // brings in the spare copy, then saves both
  ui.init($('ui'));
  ui.tapSound = s => audio.play(s || 'ui');
  fx.init($('fx'));
  try {
    app.renderer = createRenderer($('gl'));
  } catch (e) {
    console.error(e);
    bootError('This device could not start the 3D picture. Close other apps and open the game again.');
    return;
  }
  app.applySettings();
  setupInput();
  setupLifecycle();
  try {
    app.world = await loadWorld();
  } catch (e) {
    console.error(e);
    bootError('The world map did not load. Check the connection and open the game again.');
    return;
  }
  // the spare copy answers within a few milliseconds; a device where it hangs is not waited for
  await Promise.race([kept, new Promise(r => setTimeout(r, 1500))]);
  app.applySettings();
  app.hub = createHub(app);
  resize();
  app.hub.showTitle();
  last = performance.now();
  requestAnimationFrame(frame);
  $('boot').classList.add('gone');
  setTimeout(() => $('boot').remove(), 600);

  // lets the game open with no connection once it has been loaded one time
  // (on a web address that starts with https; while developing only when the address ends in ?sw=1)
  const wantSW = location.protocol === 'https:' || /[?&]sw=1/.test(location.search);
  if ('serviceWorker' in navigator) {
    if (wantSW) navigator.serviceWorker.register('sw.js').catch(() => {});
    else navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  }
  // ask the browser not to clear the saved progress when the device runs low on space
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* fine */ }
}

boot();
