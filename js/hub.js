// The home of the app: the globe scene and every menu (title, home, level list, passport, balls,
// grown-up settings, the flight to the next country, and the result card).
import { THREE, gradientTex, skinIcon } from './core/three-kit.js';
import { Globe, MAP_COLORS } from './core/globe.js';
import { el, ui, icon } from './core/ui.js';
import { APP, GAMES, SKINS, DEFAULT_SKIN } from './config.js';
import { flag, CONTINENT_ORDER } from './core/tour.js';
import { store } from './core/store.js';
import { audio } from './core/audio.js';
import { fx } from './core/fx.js';

const FOV = 25, CAM_Z = 9, RAD = Math.PI / 180;
const fmt = n => Number(n || 0).toLocaleString('en-US');

export function createHub(app) {
  const { world } = app;
  const route = world.route;
  const N = route.length;

  const scene = new THREE.Scene();
  scene.background = gradientTex(['#060a22', '#0f1848', '#2a1a63', '#431f72']);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(0, 0, CAM_Z);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x1a2a66, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(-3, 4, 6);
  scene.add(key);

  const starGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(520 * 3);
  for (let i = 0; i < 520; i++) { pos[i * 3] = (Math.random() - 0.5) * 34; pos[i * 3 + 1] = (Math.random() - 0.5) * 34; pos[i * 3 + 2] = -8 - Math.random() * 26; }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, sizeAttenuation: true, transparent: true, opacity: 0.85 }));
  scene.add(stars);

  const globe = new Globe(world);
  scene.add(globe.group);

  let mode = 'title';
  let slot = null, fill = 0.9, zoom = 1;
  let bubble = null, bubbleTimer = 0;
  const raycaster = new THREE.Raycaster();
  const ptr = { down: false, x: 0, y: 0, sx: 0, sy: 0, t: 0, moved: 0 };

  // ---- helpers -----------------------------------------------------------
  const counts = () => store.collectedCounts(N);
  const collected = () => counts().filter(c => c > 0).length;
  const nextIdx = g => Math.min(store.done(g), N - 1);
  const gameOf = id => GAMES.find(g => g.id === id);

  function refreshGlobe(highlight = null, pins = true) {
    globe.paint(counts(), highlight);
    if (!pins) { globe.setMarkers([]); return; }
    globe.setMarkers(GAMES.filter(g => store.done(g.id) < N).map(g => {
      const c = route[store.done(g.id)];
      return { lat: c.lat, lon: c.lon, color: g.color, label: g.id === 'hoops' ? 'H' : 'R' };
    }));
  }

  function layoutGlobe(instant) {
    if (!slot || !slot.isConnected) return;
    const r = slot.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const upp = (2 * CAM_Z * Math.tan((FOV / 2) * RAD)) / app.h;
    const size = Math.min(r.width, r.height) * fill;
    globe.placeAt((r.left + r.width / 2 - app.w / 2) * upp, -(r.top + r.height / 2 - app.h / 2) * upp, (size * upp) / 2 * zoom, instant);
  }

  function setScreen(node, o = {}) {
    ui.closeModal(true);
    ui.setHud(null);
    ui.clearCallouts();
    hideBubble();
    ui.setScreen(node);
    slot = node ? node.querySelector('.globe-slot') : null;
    fill = o.fill ?? 0.9; zoom = o.zoom ?? 1;
    requestAnimationFrame(() => layoutGlobe(o.instant));
  }

  function skinFor(gameId) {
    const s = store.settings.skin;
    if (s && s !== 'auto' && skinUnlocked(s)) return s;
    return DEFAULT_SKIN[gameId];
  }
  const skinUnlocked = id => { const s = SKINS.find(k => k.id === id); return !!s && store.totalStars() >= s.stars; };

  // ---- is the progress being kept? ---------------------------------------
  // These notes show only while nothing on the device is keeping the progress, and they say so plainly.
  // They are worded for a grown-up; the game itself carries on either way.
  let notes = [], saveRow = null;
  const notKept = () => store.keeping === 'memory';
  function saveNote(tag, cls, text, always = false) {
    const node = el(tag, { class: cls + (always || notKept() ? '' : ' off'), text });
    notes.push({ node, always });
    return node;
  }
  const SAVING = {
    device: 'Working. Stars, countries and the wind-down count are kept on this iPad.',
    spare: 'Working, from the spare copy. The iPad would not take the main copy, so the game keeps trying. Nothing is lost.',
    memory: 'Not working. The iPad is not letting the game save, so new stars and the wind-down count are lost when the game closes. Turn off Private Browsing, allow website data, or free some storage. Then press Try again.',
  };
  function drawSaving(tried) {
    const k = store.keeping;
    saveRow.className = 'row col save-row ' + k;
    saveRow.replaceChildren(...[
      el('div', null, el('b', { text: 'Saving' }), el('small', { text: SAVING[k] })),
      k === 'device' ? null : ui.button({ class: 'btn', id: 'btn-save-retry', onTap: () => { store.retry(); if (store.keeping !== 'device') drawSaving(true); } }, 'Try again'),
      tried && k !== 'device' ? el('small', { class: 'save-tried', text: 'Tried just now. The iPad still would not take it.' }) : null,
    ].filter(Boolean));
  }
  // The device started or stopped keeping the progress: bring every note on the screen up to date.
  function keeping() {
    notes = notes.filter(n => n.node.isConnected);
    for (const n of notes) n.node.classList.toggle('off', !(n.always || notKept()));
    if (saveRow && saveRow.isConnected) drawSaving();
  }
  // The saved progress changed behind this screen (another tab of the game, or the spare copy).
  function refresh() {
    if (mode === 'title') return;
    if (store.shut) { if (mode !== 'done') showAllDone(); return; }
    if (mode === 'done') { showHome(); return; }
    if (mode === 'home' && !ui.modalNode) showHome();
  }

  // ---- title -------------------------------------------------------------
  function showTitle() {
    mode = 'title';
    globe.autoSpin = 10; globe.clearFlight();
    refreshGlobe(null, false);
    setScreen(el('div', { class: 'screen title' },
      el('div', { class: 'title-top' },
        APP.player ? el('div', { class: 'title-name', text: APP.player + '’s' }) : null,
        el('h1', { text: 'World Tour' }),
        el('p', { class: 'title-sub', text: `${GAMES.length} ball games · ${N} countries` }),
      ),
      el('div', { class: 'globe-slot' }),
      el('div', { class: 'title-bottom' },
        ui.button({ class: 'btn big primary pulse', id: 'btn-play', onTap: () => { audio.unlock(); showHome(); } }, icon('play'), 'Play'),
      ),
    ), { fill: 0.86, instant: true });
  }

  // ---- home --------------------------------------------------------------
  function showHome(focus) {
    if (store.shut) { showAllDone(); return; }
    mode = 'home';
    globe.clearFlight();
    globe.autoSpin = 0;
    refreshGlobe();
    audio.playSong('hub');
    const got = collected();
    const cards = GAMES.map(g => {
      const done = store.done(g.id);
      const all = done >= N;
      const c = route[Math.min(done, N - 1)];
      const ball = skinIcon(skinFor(g.id), 112, globe.canvas);
      ball.className = 'card-ball';
      return ui.button({ class: 'card ' + g.id, id: 'card-' + g.id, style: { '--c1': g.color, '--c2': g.color2 }, onTap: () => showLevels(g.id) },
        ball,
        el('div', { class: 'card-text' },
          el('b', { text: g.name }),
          el('small', { text: all ? 'All countries collected!' : `Level ${done + 1} · ${flag(c.a2)} ${c.name}` }),
          el('div', { class: 'card-prog' }, el('i', { style: { width: Math.max(2, (done / N) * 100) + '%' } })),
        ),
        el('span', { class: 'card-play' }, icon('play')),
      );
    });
    const lim = store.data.limit;
    setScreen(el('div', { class: 'screen home' },
      el('header', { class: 'home-head' },
        el('div', { class: 'brand' }, el('b', { text: 'World Tour' }), APP.player ? el('small', { text: APP.player }) : null),
        el('div', { class: 'stats' },
          el('span', { class: 'pill' }, icon('globe'), `${got}/${N}`),
          el('span', { class: 'pill gold' }, icon('star'), fmt(store.totalStars())),
        ),
        el('div', { class: 'head-btns' },
          ui.button({ class: 'rbtn', 'aria-label': 'Passport', id: 'btn-passport', onTap: showPassport }, icon('book')),
          ui.button({ class: 'rbtn', 'aria-label': 'Balls', id: 'btn-balls', onTap: showBalls }, icon('ball')),
          ui.holdButton({ class: 'rbtn', 'aria-label': 'Grown-ups: hold to open settings', id: 'btn-settings' }, 900, showSettings, icon('gear')),
        ),
      ),
      el('div', { class: 'home-body' },
        el('div', { class: 'globe-wrap' },
          el('div', { class: 'globe-slot' }),
          el('div', { class: 'chips' },
            lim ? el('div', { class: 'limit-chip', text: lim.left === 1 ? 'Last level for today' : `${lim.left} more levels today` }) : null,
            saveNote('div', 'save-chip', 'Not saving right now · grown-ups: hold the gear'),
          ),
          el('div', { class: 'globe-hint', text: 'Spin the globe · tap a country' }),
        ),
        el('div', { class: 'cards' }, cards),
      ),
    ), { fill: 0.92 });
    const f = focus || route[Math.max(...GAMES.map(g => nextIdx(g.id)))];
    globe.lookAt(f.lat, f.lon, 1.1);
  }

  // ---- level list ----------------------------------------------------------
  function showLevels(gameId) {
    const g = gameOf(gameId);
    const done = store.done(gameId);
    const all = done >= N;
    const grid = el('div', { class: 'grid scroll' });
    let nextTile = null;
    route.forEach((c, i) => {
      const st = store.stars(gameId, i);
      const state = st > 0 ? 'done' : i === done ? 'next' : 'locked';
      const tile = ui.button({
        class: 'tile ' + state, disabled: state === 'locked', 'aria-label': `Level ${i + 1} ${c.name}`,
        onTap: () => { ui.closeModal(); app.play(gameId, i); },
      },
        el('span', { class: 'tflag', text: flag(c.a2) }),
        el('span', { class: 'tnum', text: String(i + 1) }),
        state === 'locked' ? icon('lock', 'tlock') : ui.stars(st, 3, 'mini'),
      );
      if (state === 'next') nextTile = tile;
      grid.appendChild(tile);
    });
    const c = route[Math.min(done, N - 1)];
    ui.openModal(el('div', { class: 'sheet levels', style: { '--c1': g.color, '--c2': g.color2 } },
      el('header', { class: 'sheet-head' },
        el('h2', { text: g.name }),
        el('p', { text: g.tag }),
        ui.button({ class: 'rbtn close', 'aria-label': 'Close', sound: 'back', onTap: () => ui.closeModal() }, icon('close')),
      ),
      all
        ? el('div', { class: 'all-done-note', text: 'You collected every country! Tap any flag to play it again.' })
        : ui.button({ class: 'btn big primary', id: 'btn-go-level', onTap: () => { ui.closeModal(); app.play(gameId, done); } },
          icon('play'), `Level ${done + 1} · ${flag(c.a2)} ${c.name}`),
      grid,
    ));
    requestAnimationFrame(() => { if (nextTile) nextTile.scrollIntoView({ block: 'center' }); });
  }

  // ---- passport ------------------------------------------------------------
  function showPassport() {
    const cs = counts();
    const t = store.data.totals;
    const body = el('div', { class: 'scroll pass-body' });
    body.appendChild(el('div', { class: 'pstats' },
      stat(collected() + '/' + N, 'countries'), stat(fmt(store.totalStars()), 'stars'),
      stat(fmt(t.baskets), 'baskets'), stat(fmt(t.gems), 'gems'), stat(fmt(t.colours), 'colors'), stat(fmt(t.bestStreak), 'best streak'),
    ));
    for (const cont of CONTINENT_ORDER) {
      const list = route.filter(c => c.cont === cont);
      if (!list.length) continue;
      const have = list.filter(c => cs[c.idx] > 0).length;
      const stamps = el('div', { class: 'stamps' });
      for (const c of list) {
        const dots = el('span', { class: 'sdots' }, GAMES.map(g => el('i', { style: store.stars(g.id, c.idx) > 0 ? { background: g.color } : null })));
        stamps.appendChild(ui.button({ class: 'stamp' + (cs[c.idx] > 0 ? ' got' : ''), style: cs[c.idx] > 0 ? { '--sc': MAP_COLORS[c.idx % MAP_COLORS.length] } : null, onTap: () => showCountry(c) },
          el('span', { class: 'sflag', text: flag(c.a2) }), el('span', { class: 'sname', text: c.name }), dots));
      }
      body.appendChild(el('section', { class: 'pcont' }, el('h3', null, cont, el('span', { text: `${have}/${list.length}` })), stamps));
    }
    ui.openModal(el('div', { class: 'sheet passport' },
      el('header', { class: 'sheet-head' },
        el('h2', { text: (APP.player ? APP.player + '’s ' : '') + 'Passport' }),
        ui.button({ class: 'rbtn close', 'aria-label': 'Close', sound: 'back', onTap: () => ui.closeModal() }, icon('close')),
      ),
      body,
    ));
  }
  const stat = (n, label) => el('div', { class: 'pstat' }, el('b', { text: String(n) }), el('small', { text: label }));

  function countryCard(c) {
    return el('div', { class: 'cinfo' },
      el('div', { class: 'cflag', text: c.a2 ? flag(c.a2) : '🌍' }),
      el('h2', { text: c.name }),
      c.cap ? el('p', { class: 'cmeta' }, el('span', { text: 'Capital' }), el('b', { text: c.cap })) : null,
      c.cont ? el('p', { class: 'cmeta' }, el('span', { text: 'Continent' }), el('b', { text: c.cont })) : null,
    );
  }

  function showCountry(c) {
    const rows = c.play ? GAMES.map(g => {
      const st = store.stars(g.id, c.idx);
      const open = store.unlocked(g.id, c.idx);
      return ui.button({ class: 'crow', disabled: !open, style: { '--c1': g.color }, onTap: () => { ui.closeModal(); app.play(g.id, c.idx); } },
        el('b', { text: g.name }), open ? ui.stars(st, 3, 'mini') : icon('lock', 'tlock'), open ? icon('play', 'cplay') : null);
    }) : null;
    ui.openModal(el('div', { class: 'sheet small' },
      el('header', { class: 'sheet-head' },
        el('h2', { text: c.play ? `Stop ${c.idx + 1} of ${N}` : 'On the map' }),
        ui.button({ class: 'rbtn close', 'aria-label': 'Close', sound: 'back', onTap: () => ui.closeModal() }, icon('close')),
      ),
      countryCard(c),
      rows ? el('div', { class: 'crows' }, rows) : null,
      ui.button({ class: 'btn ghost', onTap: () => { ui.closeModal(); globe.lookAt(c.lat, c.lon, 1.0); refreshGlobe(c.a2); } }, icon('globe'), 'Show on the globe'),
    ));
    audio.speak(c.name);
  }

  // ---- ball skins -----------------------------------------------------------
  function showBalls() {
    const total = store.totalStars();
    const cur = store.settings.skin;
    const grid = el('div', { class: 'skins scroll' });
    const add = (id, name, need, canvas) => {
      const open = total >= need;
      grid.appendChild(ui.button({
        class: 'skin' + (cur === id ? ' sel' : '') + (open ? '' : ' locked'), disabled: !open,
        onTap: () => { store.set('skin', id); audio.play('token'); showBalls(); },
      }, canvas, el('b', { text: name }), open ? null : el('small', null, icon('star'), String(need))));
    };
    const auto = document.createElement('canvas'); auto.width = auto.height = 96;
    const ag = auto.getContext('2d');
    ['basket', 'beach'].forEach((id, i) => ag.drawImage(skinIcon(id, 58, globe.canvas), [2, 36][i], [3, 35][i]));
    add('auto', 'Each game its own', 0, auto);
    for (const s of SKINS) add(s.id, s.name, s.stars, skinIcon(s.id, 96, globe.canvas));
    ui.openModal(el('div', { class: 'sheet balls' },
      el('header', { class: 'sheet-head' },
        el('h2', { text: 'Balls' }),
        el('p', { text: `You have ${fmt(total)} stars. More stars open more balls.` }),
        ui.button({ class: 'rbtn close', 'aria-label': 'Close', sound: 'back', onTap: () => { ui.closeModal(); if (mode === 'home') showHome(); } }, icon('close')),
      ),
      grid,
    ));
  }

  // ---- grown-up settings ------------------------------------------------------
  function showSettings() {
    const s = store.settings;
    const toggle = (label, hint, key, after) => {
      const sw = ui.button({ class: 'switch' + (s[key] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!s[key]), onTap: () => {
        store.set(key, !s[key]);
        sw.classList.toggle('on', s[key]); sw.setAttribute('aria-checked', String(!!s[key]));
        app.applySettings(); if (after) after(s[key]);
      } }, el('i'));
      return el('div', { class: 'row' }, el('div', null, el('b', { text: label }), el('small', { text: hint })), sw);
    };
    const lim = store.data.limit;
    const limBtns = el('div', { class: 'seg' }, [0, 1, 2, 3, 5].map(n => ui.button({
      class: 'segb' + ((lim ? lim.left : 0) === n && !(lim && lim.done) ? ' on' : ''),
      onTap: () => { store.setLimit(n); showSettings(); },
    }, n === 0 ? 'Off' : String(n))));
    saveRow = el('div');
    drawSaving();
    ui.openModal(el('div', { class: 'sheet settings' },
      el('header', { class: 'sheet-head' },
        el('h2', { text: 'For grown-ups' }),
        ui.button({ class: 'rbtn close', 'aria-label': 'Close', sound: 'back', onTap: () => { ui.closeModal(); if (mode === 'home') showHome(); } }, icon('close')),
      ),
      el('div', { class: 'scroll set-body' },
        saveRow,
        toggle('Music', 'Background music in menus and games', 'music'),
        toggle('Sounds', 'Bounces, chimes and cheers', 'sfx'),
        toggle('Calm mode', 'Fewer flashes, softer shakes, smaller celebrations', 'calm'),
        toggle('Say country names', 'Uses the iPad voice. Off by default', 'voice'),
        el('div', { class: 'row col' },
          el('div', null, el('b', { text: 'Wind-down' }), el('small', { text: 'Pick how many more levels today. The game counts down ("2 more", "last one") and then says goodbye until you unlock it.' })),
          limBtns,
        ),
        el('div', { class: 'row col' },
          el('div', null, el('b', { text: 'Start over' }), el('small', { text: 'Clears all stars, countries and counters on this iPad. The switches above and the wind-down stay as they are.' })),
          ui.holdButton({ class: 'btn danger' }, 1800, () => { store.reset(); app.applySettings(); ui.closeModal(); showTitle(); }, 'Hold to erase progress'),
        ),
        el('p', { class: 'about', text: `World Tour ${APP.version}. No ads, no purchases, no links, nothing collected. Progress is saved only on this iPad. Map outlines: Natural Earth (public domain). Country names and capitals: the world-countries data set (Open Database License). 3D engine: three.js (MIT license).` }),
      ),
    ));
  }

  // ---- wind-down end screen -----------------------------------------------------
  function showAllDone() {
    mode = 'done';
    globe.autoSpin = 6; globe.clearFlight();
    refreshGlobe(null, false);
    audio.stopSong();
    setScreen(el('div', { class: 'screen title alldone' },
      el('div', { class: 'title-top' },
        el('h1', { text: 'All done for today' }),
        el('p', { class: 'title-sub', text: `Great playing${APP.player ? ', ' + APP.player : ''}! See you next time.` }),
        saveNote('p', 'save-chip', 'Not saving right now · if the game is closed, it opens unlocked'),
      ),
      el('div', { class: 'globe-slot' }),
      el('div', { class: 'title-bottom' },
        ui.holdButton({ class: 'btn ghost', id: 'btn-unlock' }, 2000, () => { store.setLimit(0); showHome(); }, 'Grown-up: hold to unlock'),
      ),
    ), { fill: 0.8 });
  }

  // ---- flight to a country, then its card -------------------------------------------
  function travel(gameId, idx, onGo) {
    mode = 'travel';
    const g = gameOf(gameId);
    const c = route[idx];
    const prev = idx > 0 ? route[idx - 1] : null;
    globe.autoSpin = 0;
    globe.paint(counts(), c.a2);
    globe.setMarkers([{ lat: c.lat, lon: c.lon, color: g.color, label: String(idx + 1).length > 2 ? '★' : String(idx + 1) }]);
    const card = el('div', { class: 'ccard hidden', style: { '--c1': g.color, '--c2': g.color2 } });
    const top = el('div', { class: 'travel-top', text: prev ? 'Flying to the next country…' : 'Your trip starts here' });
    const z = Math.max(1, Math.min(2.3, 2.9 - Math.log10(Math.max(1000, c.area)) * 0.36));
    setScreen(el('div', { class: 'screen travel' }, top, el('div', { class: 'globe-slot' }), card), { fill: 0.8, zoom: z });
    const info = app.describe(gameId, idx);
    const showCard = () => {
      if (mode !== 'travel') return;
      top.textContent = `${g.name} · Level ${idx + 1}`;
      card.replaceChildren(
        countryCard(c),
        el('p', { class: 'cgoal', text: info }),
        el('div', { class: 'cbtns' },
          ui.button({ class: 'btn ghost', sound: 'back', onTap: () => showHome(c) }, icon('home'), 'Back'),
          ui.button({ class: 'btn big primary', id: 'btn-go', onTap: () => { globe.clearFlight(); onGo(); } }, icon('play'), 'Go!'),
        ),
      );
      card.classList.remove('hidden');
      audio.play('open');
      audio.speak(c.cap ? `${c.name}. The capital is ${c.cap}.` : c.name);
    };
    if (prev) {
      globe.setView(prev.lat, prev.lon);
      const ang = Math.acos(Math.max(-1, Math.min(1, Math.sin(prev.lat * RAD) * Math.sin(c.lat * RAD) + Math.cos(prev.lat * RAD) * Math.cos(c.lat * RAD) * Math.cos((prev.lon - c.lon) * RAD))));
      audio.play('fly');
      globe.fly(prev, c, Math.max(1.1, Math.min(2.4, 0.9 + ang * 1.3)), showCard);
    } else {
      globe.lookAt(c.lat, c.lon, 1.0, showCard);
    }
  }

  // ---- result card (shown over the finished game) ----------------------------------------
  function showResult(gameId, idx, res, rec) {
    const g = gameOf(gameId);
    const c = route[idx];
    const passed = res.stars > 0;
    const lim = store.data.limit;
    const limDone = store.shut;
    const starRow = ui.stars(0, 3, 'big');
    const lines = el('div', { class: 'rlines' }, (res.lines || []).map(t => el('p', { text: t })));
    const head = passed
      ? (rec.firstClear ? `${c.name} collected!` : res.stars > rec.before ? 'New best!' : 'Nice playing!')
      : (res.title || 'So close!');
    const btns = el('div', { class: 'rbtns' });
    if (limDone) {
      btns.appendChild(ui.button({ class: 'btn big primary', id: 'btn-done', onTap: () => app.home() }, 'All done for today'));
    } else {
      btns.appendChild(ui.button({ class: 'btn ghost', id: 'btn-home', sound: 'back', onTap: () => app.home(c) }, icon('home'), 'Home'));
      if (passed) {
        btns.appendChild(ui.button({ class: 'btn', id: 'btn-again', onTap: () => app.startLevel(gameId, idx) }, icon('replay'), 'Again'));
        if (idx + 1 < N) btns.appendChild(ui.button({ class: 'btn big primary', id: 'btn-next', onTap: () => app.play(gameId, idx + 1) }, 'Next', icon('next')));
      } else {
        btns.appendChild(ui.button({ class: 'btn big primary', id: 'btn-again', onTap: () => app.startLevel(gameId, idx) }, icon('replay'), 'Try again'));
      }
    }
    const flagEl = el('div', { class: 'rflag' + (passed && rec.firstClear ? ' stamp-in' : ''), text: flag(c.a2) });
    const limNote = lim && !limDone ? el('p', { class: 'rlimit', text: lim.left === 1 ? 'One more level, and that’s it.' : `${lim.left} more levels, and that’s it.` }) : null;
    ui.setHud(null);
    ui.openModal(el('div', { class: 'sheet result ' + (passed ? 'pass' : 'miss'), style: { '--c1': g.color, '--c2': g.color2 } },
      flagEl, el('h2', { text: head }), starRow, lines,
      !passed && res.hint ? el('p', { class: 'rhint', text: res.hint }) : null,
      passed && rec.firstClear && idx === N - 1 ? el('p', { class: 'rhint', text: 'You traveled the whole world! Every flag can be played again.' }) : null,
      limNote, saveNote('p', 'rsave', 'Not saved on this iPad yet.', !!rec.unsaved), btns,
    ));
    if (passed) {
      audio.play('win');
      for (let i = 0; i < res.stars; i++) {
        setTimeout(() => {
          const s = starRow.children[i];
          if (!s || !s.isConnected) return;
          s.setAttribute('class', 'ic on pop'); audio.play('star', i);
          const r = s.getBoundingClientRect();
          fx.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 14, colors: ['#ffd54a', '#fff3b0', '#ffffff'], shape: 'star', size: 12, speed: 300 });
        }, 520 + i * 380);
      }
      if (rec.firstClear) setTimeout(() => { if (flagEl.isConnected) { audio.play('stamp'); fx.shake(4); } }, 260);
      fx.confetti(store.settings.calm ? 20 : 70);
    } else {
      audio.play('tryAgain');
    }
  }

  // ---- tapping the globe -----------------------------------------------------------------
  function hideBubble() { if (bubble) { bubble.remove(); bubble = null; } clearTimeout(bubbleTimer); }
  function showBubble(c, x, y) {
    hideBubble();
    bubble = ui.button({ class: 'bubble', style: { left: Math.round(x) + 'px', top: Math.round(y) + 'px' }, onTap: () => { hideBubble(); showCountry(c); } },
      el('span', { class: 'bflag', text: c.a2 ? flag(c.a2) : '🌍' }),
      el('span', null, el('b', { text: c.name }), c.cap ? el('small', { text: c.cap }) : null));
    ui.layerCall.appendChild(bubble);
    bubbleTimer = setTimeout(hideBubble, 3200);
    audio.play('tick', 3);
    audio.speak(c.name);
  }

  function onPointer(type, e) {
    if (mode !== 'home' && mode !== 'title' && mode !== 'done') return;
    if (type === 'down') {
      Object.assign(ptr, { down: true, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: 0 });
      globe.velLat = globe.velLon = 0;
    } else if (type === 'move' && ptr.down) {
      const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
      ptr.x = e.clientX; ptr.y = e.clientY; ptr.moved += Math.abs(dx) + Math.abs(dy);
      if (ptr.moved > 6) {
        const upp = (2 * CAM_Z * Math.tan((FOV / 2) * RAD)) / app.h;
        globe.drag(dx, dy, Math.max(40, globe.cur.s / upp));
        if (mode === 'title') globe.autoSpin = 0;
        hideBubble();
      }
    } else if (type === 'up' && ptr.down) {
      ptr.down = false;
      if (ptr.moved <= 10 && performance.now() - ptr.t < 500 && mode === 'home') {
        raycaster.setFromCamera(new THREE.Vector2((e.clientX / app.w) * 2 - 1, -(e.clientY / app.h) * 2 + 1), camera);
        const hit = globe.pick(raycaster);
        if (hit && hit.country) { showBubble(hit.country, e.clientX, e.clientY); refreshGlobe(hit.country.a2); }
      }
    }
  }

  return {
    scene, camera, globe, isHub: true,
    update(dt, t) { globe.update(dt, t); stars.rotation.z += dt * 0.004; },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); requestAnimationFrame(() => layoutGlobe(true)); },
    onPointer,
    showTitle, showHome, showLevels, showPassport, showSettings, showBalls, showAllDone, travel, showResult, skinFor,
    refresh, keeping,
  };
}
