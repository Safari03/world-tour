// Small DOM helpers for menus and the in-game display. No framework.

const ICONS = {
  pause: '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>',
  play: '<path d="M8 5l12 7-12 7z"/>',
  next: '<path d="M6 5l9 7-9 7zM16 5h3v14h-3z"/>',
  replay: '<path d="M12 5V1L6.5 6.5 12 12V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z"/>',
  home: '<path d="M12 3l9 8h-2.5v9h-5v-6h-3v6h-5v-9H3z"/>',
  close: '<path d="M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/>',
  gear: '<path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-1.7-1L15 3.5h-4L10.700 6a7.500 7.500 0 0 0-1.700 1l-2.400-1-2 3.400L6.600 11a7.600 7.600 0 0 0 0 2l-2 1.600 2 3.400 2.400-1a7.500 7.500 0 0 0 1.700 1l.300 2.500h4l.300-2.500a7.500 7.500 0 0 0 1.700-1l2.400 1 2-3.400zM13 15.200a3.200 3.200 0 1 1 0-6.400 3.200 3.200 0 0 1 0 6.400z" transform="translate(-1 0)"/>',
  book: '<path d="M5 3h11a3 3 0 0 1 3 3v15H7a2 2 0 0 1-2-2zm2 2v12h10V6a1 1 0 0 0-1-1zm2 2h6v2H9zm0 4h6v2H9z"/>',
  star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.800 21l1.200-6.800-5-4.900 6.900-1z"/>',
  ball: '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.700 5.600c3.100 3.400 3.100 9.400 0 12.800M18.300 5.600c-3.100 3.400-3.100 9.400 0 12.800"/></g>',
  lock: '<path d="M7 10V7a5 5 0 0 1 10 0v3h1.500v11h-13V10zm2 0h6V7a3 3 0 0 0-6 0z"/>',
  globe: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.900a15.600 15.600 0 0 0-1.400-3.600A8 8 0 0 1 18.900 8zM12 4c.800 1.200 1.500 2.500 1.900 4h-3.800c.400-1.500 1.100-2.800 1.900-4zM4.300 14a8.200 8.200 0 0 1 0-4h3.400a16.500 16.500 0 0 0 0 4zm.800 2h2.900c.300 1.300.800 2.500 1.400 3.600A8 8 0 0 1 5.100 16zM8 8H5.100a8 8 0 0 1 4.300-3.600C8.800 5.500 8.300 6.700 8 8zm4 12c-.800-1.200-1.500-2.500-1.900-4h3.800c-.400 1.500-1.100 2.800-1.900 4zm2.300-6H9.700a14.700 14.700 0 0 1 0-4h4.600a14.700 14.700 0 0 1 0 4zm.300 5.600c.600-1.100 1.100-2.300 1.400-3.600h2.900a8 8 0 0 1-4.300 3.600zM16.300 14a16.500 16.500 0 0 0 0-4h3.400a8.200 8.200 0 0 1 0 4z"/>',
};

export function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ic ' + cls);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

export function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) n.style.setProperty(sk, sv); else n.style[sk] = sv; } }
      else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'data') Object.assign(n.dataset, v);
      else n.setAttribute(k, v === true ? '' : v);
    }
  }
  add(n, kids);
  return n;
}

function add(n, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(n, k);
    else n.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
  }
}

export const ui = {
  root: null,
  screen: null,
  hudNode: null,
  modalNode: null,
  tapSound: () => {},

  init(root) {
    this.root = root;
    this.layerScreen = el('div', { class: 'layer' });
    this.layerHud = el('div', { class: 'layer' });
    this.layerCall = el('div', { class: 'layer' });
    this.layerModal = el('div', { class: 'layer' });
    root.append(this.layerScreen, this.layerHud, this.layerCall, this.layerModal);
  },

  // A tappable button. Plays the tap sound and guards against double taps.
  button(props, ...kids) {
    const { onTap, sound, ...rest } = props || {};
    const b = el('button', { type: 'button', ...rest }, ...kids);
    let last = 0;
    b.addEventListener('click', ev => {
      const now = performance.now();
      if (now - last < 250) return;
      last = now;
      if (sound !== false) this.tapSound(sound);
      if (onTap) onTap(ev);
    });
    return b;
  },

  // A button a grown-up has to hold down. Stops small fingers from pressing it by accident.
  holdButton(props, ms, onDone, ...kids) {
    const fill = el('span', { class: 'hold-fill' });
    const b = el('button', { type: 'button', ...props, class: (props.class || '') + ' hold' }, fill, ...kids);
    let t0 = 0, raf = 0;
    const stop = () => { cancelAnimationFrame(raf); t0 = 0; fill.style.width = '0%'; };
    const step = () => {
      if (!t0) return;
      const k = Math.min(1, (performance.now() - t0) / ms);
      fill.style.width = (k * 100) + '%';
      if (k >= 1) { stop(); onDone(); return; }
      raf = requestAnimationFrame(step);
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); t0 = performance.now(); raf = requestAnimationFrame(step); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    return b;
  },

  setScreen(node) {
    const old = this.screen;
    if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 220); }
    this.screen = node;
    if (node) { this.layerScreen.appendChild(node); }
  },

  setHud(node) {
    if (this.hudNode) this.hudNode.remove();
    this.hudNode = node;
    if (node) this.layerHud.appendChild(node);
  },

  openModal(node) {
    this.closeModal(true);
    this.modalNode = el('div', { class: 'modal' }, node);
    this.layerModal.appendChild(this.modalNode);
    return this.modalNode;
  },

  closeModal(now) {
    const m = this.modalNode;
    if (!m) return;
    this.modalNode = null;
    if (now) { m.remove(); return; }
    m.classList.add('out');
    setTimeout(() => m.remove(), 200);
  },

  // Big short message in the middle of the screen ("2 more!", "Swish!").
  callout(text, cls = '', ms = 1100) {
    const c = el('div', { class: 'callout ' + cls, text });
    this.layerCall.appendChild(c);
    setTimeout(() => { c.classList.add('out'); setTimeout(() => c.remove(), 320); }, ms);
    return c;
  },

  clearCallouts() { this.layerCall.replaceChildren(); },

  stars(n, max = 3, cls = '') {
    const row = el('span', { class: 'stars ' + cls });
    for (let i = 0; i < max; i++) row.appendChild(icon('star', i < n ? 'on' : 'off'));
    return row;
  },
};

// The strip shown at the top of every game: pause button, country, counter and the star bar.
// versus: { me, them } turns the single number into a scoreboard: the player's picture and score, a dash, then the
// other side's score and picture.
export function makeHud({ flag, title, sub, label, onPause, versus }) {
  const num = el('span', { class: 'num', text: '0' });
  const lab = el('small', { text: label || '' });
  const them = versus ? el('span', { class: 'num', text: '0' }) : null;
  const count = versus
    ? el('div', { class: 'hud-count vs' },
      el('div', { class: 'vs-row' },
        el('span', { class: 'vs-side me' }, versus.me, num),
        el('span', { class: 'vs-dash' }),
        el('span', { class: 'vs-side them' }, them, versus.them)),
      lab)
    : el('div', { class: 'hud-count' }, num, lab);
  const pop = n => { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); };
  const fill = el('div', { class: 'fill' });
  const marks = el('div', { class: 'marks' });
  const bar = el('div', { class: 'hud-bar' }, fill, marks);
  const chips = el('div', { class: 'hud-chips' });
  const root = el('div', { class: 'hud' },
    el('div', { class: 'hud-top' },
      ui.button({ class: 'rbtn', 'aria-label': 'Pause', onTap: onPause }, icon('pause')),
      el('div', { class: 'hud-title' }, el('span', { class: 'flag', text: flag }), el('div', null, el('b', { text: title }), el('small', { text: sub }))),
      count,
    ),
    bar, chips,
  );
  const chipMap = new Map();
  const markNodes = [];
  return {
    root,
    count(n, show = true) {
      num.textContent = n;
      if (show) pop(num);
    },
    // a scoreboard only: the other side's score, and whether the player is in front
    rival(n, show = true) {
      if (!them) return;
      them.textContent = n;
      if (show) pop(them);
    },
    lead(on) { count.classList.toggle('ahead', !!on); },
    label(t) { lab.textContent = t; },
    bar(frac) { fill.style.width = (Math.max(0, Math.min(1, frac)) * 100) + '%'; },
    barColor(c) { fill.style.background = c; },
    // list: where each star sits along the bar (0..1). labels: optional number shown inside each star.
    marks(list, labels) {
      marks.replaceChildren(); markNodes.length = 0;
      list.forEach((f, i) => {
        const m = el('div', { class: 'mark', style: { left: (f * 100) + '%' } }, icon('star', 'off'),
          labels ? el('span', { class: 'mnum', text: labels[i] }) : null);
        marks.appendChild(m); markNodes.push(m);
      });
    },
    lit(k) {
      markNodes.forEach((m, i) => {
        const on = i < k;
        if (on && !m.classList.contains('on')) { m.classList.add('on'); m.firstChild.setAttribute('class', 'ic on'); }
        if (!on && m.classList.contains('on')) { m.classList.remove('on'); m.firstChild.setAttribute('class', 'ic off'); }
      });
    },
    // light or dim one star by itself
    mark(i, on) {
      const m = markNodes[i];
      if (!m) return;
      m.classList.toggle('on', on); m.firstChild.setAttribute('class', on ? 'ic on' : 'ic off');
    },
    chip(id, content, cls = '') {
      let c = chipMap.get(id);
      if (!c) { c = el('div', { class: 'chip ' + cls }); chipMap.set(id, c); chips.appendChild(c); }
      if (typeof content === 'string') { if (c.textContent !== content) c.textContent = content; }
      else c.replaceChildren(content);
      return c;
    },
    hideBar() { bar.style.display = 'none'; },
  };
}
