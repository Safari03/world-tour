// Saved progress. Everything stays on this device; nothing is sent anywhere.
//
// The save is one short piece of text. It is kept in the browser's own storage (localStorage), and a spare copy
// is kept in the browser's second storage (IndexedDB) for the day the first one refuses a save or loses it.
// Four rules keep it safe:
//   1. Whatever is read is checked value by value before it is used (`clean`), so a damaged save cannot stop a level.
//   2. Nothing is written before reading what is already there. Another tab of the game may have saved since this
//      one last looked, and whatever was earned there is kept (`merge`). A main copy that cannot be read is left alone.
//   3. The spare copy is read and written in one step, so a tab that started empty can never wipe it.
//   4. A save that did not go through is never passed off as kept: `store.keeping` says where the progress is now.
import { APP, GAMES, SKINS } from '../config.js';

const LISTS = ['stars', 'best', 'fails'];
const ADDED = ['baskets', 'swishes', 'shots', 'gems', 'colours', 'falls'];   // counters that only ever go up
const SWITCHES = ['music', 'sfx', 'calm', 'voice'];
const MOST = 1e12;              // no real count comes near this; it only stops a damaged number growing without end
const MOST_LEVELS = 1000;       // the route has 165
const MOST_LEFT = 99;           // the wind-down buttons offer 1, 2, 3 and 5
const FLICK = [1.3, 3.2];       // the same limits Globe Hoops keeps the learned flick speed within
const SPARE_DB = 'world-tour', SPARE_BOX = 'save';
const SPARE_WAIT = 5000;        // milliseconds to wait for the spare storage before counting it as not working
const SPARE_TURNS = 20;         // two or three turns bring the copies in step; this only stops a mistake here running for ever

function fresh() {
  const games = {};
  for (const g of GAMES) games[g.id] = { stars: [], best: [], fails: [] };
  return {
    v: 1,
    rev: 0,           // goes up by one with every save; tells a newer copy from an older one
    epoch: 0,         // goes up by one with every "Start over", so that erased progress can never come back
    games,
    totals: { baskets: 0, swishes: 0, shots: 0, gems: 0, colours: 0, levels: 0, bestStreak: 0, falls: 0 },
    settings: { music: true, sfx: true, calm: false, voice: false, skin: 'auto' },
    flick: 2.0,       // learned flick speed for the basketball game
    flickN: 0,        // how many flicks that speed is based on
    limit: null,      // the wind-down: null, or { left: levels still allowed, done: true once they are used up }
    limitRev: 0,      // goes up by one each time a grown-up sets or clears the wind-down
  };
}

// ---- rule 1: check everything that is read --------------------------------------------------------------
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const whole = (v, lo, hi) => (isNum(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);
const sansRev = d => JSON.stringify({ ...d, rev: 0 });     // what a save holds, whatever its number
const cleared = d => GAMES.reduce((n, g) => n + d.games[g.id].stars.filter(s => s > 0).length, 0);

function cleanLimit(l) {
  if (!isObj(l) || !isNum(l.left)) return null;
  const left = whole(l.left, 0, MOST_LEFT);
  const done = l.done === true || left === 0;
  return { left: done ? 0 : left, done };
}

// A clean save made from anything at all. A value that is missing, of the wrong kind or out of range becomes the
// starting value, and every valid value is kept. Also used to copy a save.
function clean(raw) {
  const out = fresh();
  if (!isObj(raw)) return out;
  out.rev = whole(raw.rev, 0, MOST);
  out.epoch = whole(raw.epoch, 0, MOST);
  if (isObj(raw.games)) {
    const list = (a, hi) => (Array.isArray(a) ? Array.from(a.slice(0, MOST_LEVELS), v => whole(v, 0, hi)) : []);
    for (const g of GAMES) {
      const from = raw.games[g.id];
      if (isObj(from)) out.games[g.id] = { stars: list(from.stars, 3), best: list(from.best, MOST), fails: list(from.fails, 999) };
    }
  }
  if (isObj(raw.totals)) for (const k of Object.keys(out.totals)) out.totals[k] = whole(raw.totals[k], 0, MOST);
  out.totals.levels = cleared(out);
  if (isObj(raw.settings)) {
    for (const k of SWITCHES) if (typeof raw.settings[k] === 'boolean') out.settings[k] = raw.settings[k];
    if (SKINS.some(s => s.id === raw.settings.skin)) out.settings.skin = raw.settings.skin;
  }
  if (isNum(raw.flick)) out.flick = Math.min(FLICK[1], Math.max(FLICK[0], raw.flick));
  out.flickN = whole(raw.flickN, 0, MOST);
  out.limit = cleanLimit(raw.limit);
  out.limitRev = whole(raw.limitRev, 0, MOST);
  return out;
}

// The save a piece of stored text holds, or null when the text holds none.
function parse(text) {
  if (typeof text !== 'string' || !text) return null;
  try { const v = JSON.parse(text); return isObj(v) ? clean(v) : null; } catch { return null; }
}

// ---- rule 2: keep what both sides earned ----------------------------------------------------------------
const at = (a, i) => a[i] || 0;
const both = (a, b, pick) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => pick(i));

// Of two wind-down counts made by the same setting, the one that allows less. "Used up" stays used up.
function stricter(a, b) {
  if (!a || !b) return a || b;
  const left = Math.min(a.left, b.left), done = a.done || b.done || left === 0;
  return { left: done ? 0 : left, done };
}

// One save out of three: this tab's (`mine`), the one storage holds now (`theirs`), and the one storage held when
// this tab last looked (`base`). All three are clean. Nothing earned on either side is dropped.
function merge(base, mine, theirs) {
  const out = theirs.epoch === mine.epoch ? progress(base, mine, theirs)
    : clean(theirs.epoch > mine.epoch ? theirs : mine);   // "Start over" beats all progress older than it, whichever side used it
  out.rev = Math.max(mine.rev, theirs.rev);
  // The wind-down is not progress, and "Start over" leaves it alone. The newer setting wins; within one setting the
  // count only goes down.
  const newer = theirs.limitRev > mine.limitRev ? theirs : mine;
  out.limit = theirs.limitRev === mine.limitRev ? stricter(mine.limit, theirs.limit) : newer.limit;
  out.limitRev = newer.limitRev;
  return out;
}

// The stars, scores, counters and switches of two saves that belong to the same "Start over".
function progress(base, mine, theirs) {
  const out = clean(mine);
  for (const g of GAMES) {
    const m = mine.games[g.id], t = theirs.games[g.id], b = base.games[g.id], o = out.games[g.id];
    o.stars = both(m.stars, t.stars, i => Math.max(at(m.stars, i), at(t.stars, i)));      // stars and best scores: the higher
    o.best = both(m.best, t.best, i => Math.max(at(m.best, i), at(t.best, i)));
    // failed tries: this tab's count if this tab changed it, otherwise the stored one
    o.fails = both(m.fails, t.fails, i => (at(m.fails, i) !== at(b.fails, i) ? at(m.fails, i) : at(t.fails, i)));
  }
  // counters: the higher count. They only ever go up, and a level's counts are added right after looking at what
  // storage holds, so the higher one has seen everything the lower one has. (Adding this tab's part on top of the
  // stored count would count twice whatever reached both copies by way of the spare copy.)
  for (const k of ADDED) out.totals[k] = Math.max(mine.totals[k], theirs.totals[k]);
  out.totals.bestStreak = Math.max(mine.totals.bestStreak, theirs.totals.bestStreak);
  out.totals.levels = cleared(out);
  // switches and the chosen ball: this tab's if this tab changed them, otherwise the stored ones
  for (const k of Object.keys(out.settings)) out.settings[k] = mine.settings[k] !== base.settings[k] ? mine.settings[k] : theirs.settings[k];
  // learned flick speed: the one learned from more flicks. Of two learned from equally many, always the same one,
  // whichever side asks: otherwise two copies would keep handing each other their speeds for ever.
  const learned = theirs.flickN > mine.flickN || (theirs.flickN === mine.flickN && theirs.flick > mine.flick) ? theirs : mine;
  out.flick = learned.flick; out.flickN = learned.flickN;
  return out;
}

// Copies a save into the one the app is using without replacing its objects, so every part of the app that
// holds the settings or a list keeps seeing the current values.
function assign(to, from) {
  for (const g of GAMES) for (const k of LISTS) { const a = to.games[g.id][k]; a.length = 0; for (const v of from.games[g.id][k]) a.push(v); }
  Object.assign(to.totals, from.totals);
  Object.assign(to.settings, from.settings);
  to.rev = from.rev; to.epoch = from.epoch; to.flick = from.flick; to.flickN = from.flickN;
  to.limit = from.limit ? { ...from.limit } : null; to.limitRev = from.limitRev;
}

// ---- the two places the save is kept --------------------------------------------------------------------
function readMain() {
  try { return { ok: true, text: localStorage.getItem(APP.saveKey) }; } catch { return { ok: false, text: null }; }
}
// True only when the device's main storage really holds the text afterwards.
function writeMain(text) {
  try { localStorage.setItem(APP.saveKey, text); return localStorage.getItem(APP.saveKey) === text; } catch { return false; }
}

// The spare copy: one value in the browser's second storage, on the same device.
function idbSpare() {
  let db = null;
  const shut = () => { const d = db; db = null; try { if (d) d.close(); } catch { /* already shut */ } };
  const open = () => new Promise((done, fail) => {
    if (db) { done(db); return; }
    const req = indexedDB.open(SPARE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(SPARE_BOX);
    req.onsuccess = () => { db = req.result; db.onversionchange = db.onclose = shut; done(db); };
    req.onerror = req.onblocked = () => fail(req.error || new Error('the spare storage did not open'));
  });
  const once = change => open().then(d => new Promise((done, fail) => {
    const tx = d.transaction(SPARE_BOX, 'readwrite');
    const box = tx.objectStore(SPARE_BOX);
    const read = box.get(APP.saveKey);
    read.onsuccess = () => {
      try { box.put(change(typeof read.result === 'string' ? read.result : null), APP.saveKey); }
      catch (e) { fail(e); try { tx.abort(); } catch { /* already over */ } }
    };
    tx.oncomplete = () => done();
    tx.onerror = tx.onabort = () => fail(tx.error || new Error('the spare storage did not save'));
  }));
  return {
    // Reads the copy, hands it to `change`, and writes back what `change` returns: one step that no other tab
    // can get in the middle of (rule 3).
    update: change => new Promise((done, fail) => {
      const late = setTimeout(() => fail(new Error('the spare storage did not answer')), SPARE_WAIT);
      once(change).then(done, e => { shut(); fail(e); }).finally(() => clearTimeout(late));
    }),
  };
}

export const store = {
  data: fresh(),
  base: fresh(),            // what the main storage held when this tab last read or wrote it
  spare: idbSpare(),

  // Where the latest progress is right now (rule 4):
  //   'device'  the main storage holds it
  //   'spare'   the main storage refused it and the spare copy holds it
  //   'memory'  nothing on the device holds it; it lasts only until the game is closed
  keeping: 'device',
  mainWorks: true,
  spareWorks: null,         // true or false once the spare copy has answered
  onKeeping: null,          // called when `keeping` changes
  onChange: null,           // called, a moment later, when another tab or the spare copy brought something new

  tried: null,              // what the last save the main storage was asked to take held (`sansRev`)
  spareHas: null,           // the text the spare copy holds, when this tab knows it
  spareBusy: false, spareAgain: false, spareDone: null,
  news: null,               // what `onChange` is about to be told

  load() {
    assign(this.data, parse(readMain().text) || fresh());
    this.base = clean(this.data);
    return this.data;
  },

  // Takes a merged save into use and says which parts of the app it touches.
  take(next) {
    const d = this.data, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const what = {
      reset: next.epoch !== d.epoch,
      limit: !same(next.limit, d.limit),
      settings: !same(next.settings, d.settings),
      progress: !same(next.games, clean(d).games),
    };
    assign(d, next);
    return what;
  },

  tell(what) {
    if (!(what.reset || what.limit || what.settings || what.progress)) return;
    const waiting = !!this.news;
    this.news = this.news || {};
    for (const k of Object.keys(what)) this.news[k] = this.news[k] || what[k];
    if (waiting) return;
    Promise.resolve().then(() => { const n = this.news; this.news = null; if (this.onChange) this.onChange(n); });
  },

  judge() {
    const now = this.mainWorks ? 'device' : this.spareWorks === true ? 'spare' : 'memory';
    if (now === this.keeping) return;
    this.keeping = now;
    if (this.onKeeping) this.onKeeping(now);
  },

  // Looks at what storage holds now and takes in anything another tab has saved. Writes nothing.
  sync() {
    const theirs = parse(readMain().text);
    if (!theirs) return;
    const what = this.take(merge(this.base, clean(this.data), theirs));
    this.base = theirs;
    this.tell(what);
  },

  // Saves the progress. Returns true only when the device's main storage really holds it.
  save() {
    const main = readMain();
    const theirs = parse(main.text);
    let what = null;
    if (theirs) { what = this.take(merge(this.base, clean(this.data), theirs)); this.base = theirs; }
    else assign(this.data, clean(this.data));
    let text = JSON.stringify(this.data);
    let ok = main.ok && main.text === text;             // storage already holds exactly this
    if (!ok) {
      // a save that holds something new gets the next number; trying the same save again keeps its number
      const holds = sansRev(this.data);
      if (holds !== this.tried) { this.data.rev += 1; this.tried = holds; text = JSON.stringify(this.data); }
      ok = main.ok && writeMain(text);                  // what could not be read is not written over (rule 2)
      if (ok) this.base = clean(this.data);
    }
    this.mainWorks = ok;
    if (this.spareHas !== text) this.toSpare();
    this.judge();
    if (what) this.tell(what);
    return ok;
  },

  // Looks at both copies for anything another open tab has saved: the main one now, the spare one a moment later.
  // A tab that has had nothing to save cannot know that the device has begun refusing the main copy. The spare copy
  // is then the only place where what the other tab earned, or a wind-down set there, can be seen.
  look() {
    this.sync();
    if (!this.spareBusy) this.toSpare();
  },

  // What the app does every few seconds while the device refuses the main copy: try again, and stay in step with
  // any other open tab through the spare copy.
  retry() {
    const ok = this.save();
    if (!ok && !this.spareBusy) this.toSpare();
    return ok;
  },

  // ---- the spare copy ----
  // One turn reads the spare copy, takes in whatever it has that this tab lacks, and writes the result back.
  // Stars, best scores and counters only ever go up here, and a used-up wind-down stays used up. For the switches
  // the copy that is ahead wins. Two tabs that keep taking turns therefore come to hold the same save, and then
  // stop writing.
  toSpare() {
    if (this.spareBusy) { this.spareAgain = true; return this.spareDone; }
    this.spareBusy = true;
    this.spareDone = (async () => {
      let turns = 0;
      do {
        this.spareAgain = false;
        let news = false;
        try {
          await this.spare.update(found => {
            const theirs = parse(found);
            if (theirs) {
              const mine = clean(this.data), before = JSON.stringify(mine);
              // The copy with the higher number is ahead. A spare copy that is ahead was written while the device
              // was refusing the main one. Two different copies with the same number were written by two tabs at
              // the same moment; the same one of the two counts as ahead in both tabs.
              const ahead = theirs.rev > mine.rev || (theirs.rev === mine.rev && JSON.stringify(theirs) > JSON.stringify(mine));
              this.tell(this.take(merge(ahead ? mine : theirs, mine, theirs)));
              // A higher number alone counts too: the main storage must not be left holding an older number
              // than this tab, or the two would disagree later about which copy is ahead.
              news = JSON.stringify(this.data) !== before;
            }
            this.spareHas = JSON.stringify(this.data);
            return this.spareHas;
          });
          this.spareWorks = true;
        } catch { this.spareWorks = false; this.spareHas = null; }
        if (news) this.save();                          // the main storage gets what the spare copy brought
      } while (this.spareAgain && ++turns < SPARE_TURNS);
      this.spareBusy = false;
      this.judge();
    })().catch(e => { this.spareBusy = false; console.error(e); });
    return this.spareDone;
  },

  // At the start: bring in the spare copy, then make sure both copies hold the result. Never fails.
  async restore() {
    await this.toSpare();
    this.save();
    await this.settled();
  },

  // Done when no write to the spare copy is still on its way.
  async settled() { while (this.spareBusy) await this.spareDone; },

  // "Start over": the stars, countries and counters go back to the start, here and in every other open tab.
  // What a grown-up set is not progress and stays as it is: the switches, the chosen ball and the wind-down.
  reset() {
    this.sync();
    const d = this.data, kept = clean(d);
    assign(d, fresh());
    d.epoch = kept.epoch + 1; d.rev = kept.rev;
    Object.assign(d.settings, kept.settings);
    d.limit = kept.limit; d.limitRev = kept.limitRev;
    return this.save();
  },

  get settings() { return this.data.settings; },
  set(key, value) {
    if (!(key in this.data.settings)) return false;
    this.data.settings[key] = value;
    return this.save();
  },

  stars(game, i) { return this.data.games[game].stars[i] || 0; },
  best(game, i) { return this.data.games[game].best[i] || 0; },
  fails(game, i) { return this.data.games[game].fails[i] || 0; },

  // Number of levels finished in order from the start. The next level to play has this index.
  done(game) {
    const s = this.data.games[game].stars;
    let n = 0;
    while (s[n] > 0) n++;
    return n;
  },
  unlocked(game, i) { return i <= this.done(game); },

  // The four below change the progress in this tab only. The caller saves once, after all its changes.
  record(game, i, stars, score) {
    const d = this.data.games[game];
    const before = d.stars[i] || 0;
    const firstClear = before === 0 && stars > 0;
    if (stars > before) d.stars[i] = stars;
    if ((score || 0) > (d.best[i] || 0)) d.best[i] = score;
    if (stars > 0) { d.fails[i] = 0; if (firstClear) this.data.totals.levels++; }
    for (let k = 0; k < d.stars.length; k++) if (d.stars[k] == null) d.stars[k] = 0;
    return { firstClear, improved: stars > before, before };
  },

  fail(game, i) {
    const d = this.data.games[game];
    d.fails[i] = (d.fails[i] || 0) + 1;
    return d.fails[i];
  },

  add(key, n) {
    const t = this.data.totals;
    if (key in t && isNum(n)) t[key] += n;
  },
  max(key, n) {
    const t = this.data.totals;
    if (key in t && isNum(n) && n > t[key]) t[key] = n;
  },

  // ---- the wind-down ----
  // A grown-up sets how many more levels today, or clears the wind-down with 0.
  setLimit(n) {
    this.sync();
    this.data.limit = n > 0 ? { left: whole(n, 1, MOST_LEFT), done: false } : null;
    this.data.limitRev += 1;
    return this.save();
  },
  // One of the allowed levels has been played.
  useLevel() {
    const l = this.data.limit;
    if (!l || l.done) return;
    l.left = Math.max(0, l.left - 1);
    if (l.left === 0) l.done = true;
  },
  // True once the allowed levels are used up: no level may start until a grown-up unlocks the game.
  get shut() { const l = this.data.limit; return !!l && l.done === true; },

  totalStars() {
    let n = 0;
    for (const g of GAMES) for (const s of this.data.games[g.id].stars) n += s || 0;
    return n;
  },

  // Which countries are collected: route index -> how many of the games have finished it.
  collectedCounts(routeLen) {
    const out = new Array(routeLen).fill(0);
    for (const g of GAMES) {
      const s = this.data.games[g.id].stars;
      for (let i = 0; i < routeLen; i++) if (s[i] > 0) out[i]++;
    }
    return out;
  },
};
