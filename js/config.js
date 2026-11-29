// One place for the things most likely to be changed by hand.
export const APP = {
  title: 'World Tour',
  player: 'Marken',          // first name shown on the title screen and passport; leave '' for no name
  version: '1.0.0',
  saveKey: 'bwt.save.v1',
};

// The two games, in the order they appear on the home screen.
export const GAMES = [
  { id: 'hoops', name: 'Globe Hoops', verb: 'Shoot', color: '#ff8a1f', color2: '#ffc93c', tag: 'Flick the ball, beat the home team' },
  { id: 'roller', name: 'Sky Roller', verb: 'Roll', color: '#29c4ff', color2: '#7df9c1', tag: 'Roll, jump and match the colors' },
];

// Ball skins. Each one unlocks at a total star count. Two games of 165 levels hold 990 stars in all.
export const SKINS = [
  { id: 'basket', name: 'Basketball', stars: 0 },
  { id: 'beach', name: 'Beach ball', stars: 0 },
  { id: 'marble', name: 'Marble', stars: 0 },
  { id: 'earth', name: 'Little Earth', stars: 8 },
  { id: 'soccer', name: 'Soccer ball', stars: 20 },
  { id: 'tennis', name: 'Tennis ball', stars: 35 },
  { id: 'star', name: 'Star ball', stars: 60 },
  { id: 'eight', name: 'Number ball', stars: 90 },
  { id: 'rainbow', name: 'Rainbow ball', stars: 130 },
  { id: 'gold', name: 'Gold ball', stars: 200 },
];
export const DEFAULT_SKIN = { hoops: 'basket', roller: 'beach' };
