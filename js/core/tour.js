// The world tour: the list of countries in travel order, flags, and the look of each continent.

export async function loadWorld() {
  const res = await fetch('data/world.json');
  if (!res.ok) throw new Error('Could not load the world map');
  const w = await res.json();
  const byA2 = new Map();
  for (const c of w.countries) if (c.a2) byA2.set(c.a2, c);
  const route = w.route.map((a2, i) => { const c = byA2.get(a2); c.idx = i; return c; });
  return { countries: w.countries, route, byA2 };
}

// Flag emoji from a two-letter country code. iPad draws these as real flags.
export function flag(a2) {
  return String.fromCodePoint(...[...a2].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

// One look per continent. Colours are shared by both games so a continent always feels the same.
export const THEMES = {
  'North America': {
    id: 'city', label: 'City Lights',
    sky: ['#0b1026', '#27236b', '#6a3fb5', '#ff7eb3'], fog: '#5a3a9c', ground: '#1a1840',
    floor: '#2d2a7a', floor2: '#3b38a0', line: '#ffd54a', key: '#ff5d8f',
    track: '#4b4fe0', trackSide: '#2a2c8f', edge: '#ffd54a',
    accent: '#ffd54a', accent2: '#ff5d8f', board: '#3a2f8a', wall: '#ffb347',
    prop: 'city', light: '#ffe2c4', ambient: '#8a8cff',
  },
  'South America': {
    id: 'forest', label: 'Rainforest Morning',
    sky: ['#0a5c63', '#1f9d8b', '#7ed9a3', '#eaffc2'], fog: '#8fdcae', ground: '#0f5a3c',
    floor: '#16794f', floor2: '#1f9163', line: '#fff3b0', key: '#ffb703',
    track: '#19a974', trackSide: '#0d6b49', edge: '#ffe066',
    accent: '#ffbe0b', accent2: '#fb5607', board: '#1c7a55', wall: '#ffd166',
    prop: 'forest', light: '#fff6d6', ambient: '#9be8c0',
  },
  Africa: {
    id: 'savanna', label: 'Savanna Gold',
    sky: ['#1565c0', '#58a6e8', '#ffd89b', '#ffb347'], fog: '#ffd9a0', ground: '#c98b3a',
    floor: '#c9772c', floor2: '#dd8c3a', line: '#fff4d6', key: '#8b2f1d',
    track: '#e08a2c', trackSide: '#9c5416', edge: '#fff0b3',
    accent: '#ffd166', accent2: '#ef476f', board: '#b8651f', wall: '#ffe29a',
    prop: 'savanna', light: '#fff1cf', ambient: '#ffd9a8',
  },
  Europe: {
    id: 'alps', label: 'Mountain Day',
    sky: ['#1f5fd0', '#58a8f0', '#b5e3fb', '#f2fbff'], fog: '#cfeaff', ground: '#4c8f5a',
    floor: '#2f6fd6', floor2: '#3f82ea', line: '#ffffff', key: '#ff5d5d',
    track: '#3d7bf0', trackSide: '#2452b5', edge: '#ffffff',
    accent: '#ff5d5d', accent2: '#ffd54a', board: '#2d62c4', wall: '#f4f7ff',
    prop: 'alps', light: '#ffffff', ambient: '#bcdcff',
  },
  Asia: {
    id: 'lantern', label: 'Lantern Evening',
    sky: ['#240a4a', '#7b1fa2', '#e0497a', '#ffb07c'], fog: '#c9508a', ground: '#3a1247',
    floor: '#8e1f5b', floor2: '#a82a6d', line: '#ffe6a7', key: '#ffd166',
    track: '#d6336c', trackSide: '#8a1846', edge: '#ffd166',
    accent: '#ffd166', accent2: '#ff4d6d', board: '#7d1d55', wall: '#ffd9a0',
    prop: 'lantern', light: '#ffe0c2', ambient: '#e59bd0',
  },
  Oceania: {
    id: 'coast', label: 'Island Sky',
    sky: ['#0277bd', '#29b6f6', '#9be7ff', '#e6fbff'], fog: '#b8efff', ground: '#16a3c4',
    floor: '#0fa3b1', floor2: '#17b8c6', line: '#ffffff', key: '#ff9f1c',
    track: '#12b5a6', trackSide: '#0a7d73', edge: '#fff3b0',
    accent: '#ff9f1c', accent2: '#ff5d8f', board: '#0d8f9c', wall: '#fff0c9',
    prop: 'coast', light: '#ffffff', ambient: '#aeeeff',
  },
};

export function themeFor(country) {
  return THEMES[country.cont] || THEMES.Europe;
}

export const CONTINENT_ORDER = ['North America', 'South America', 'Africa', 'Europe', 'Asia', 'Oceania'];
