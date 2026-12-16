// All pixel art is authored here as character grids and rendered to canvases.
import { BODIES, type Character } from '../shared/cosmetics';
import type { Suit } from '../shared/rules';

const INK = '#1b1b2f';
const cache = new Map<string, HTMLCanvasElement>();
const urlCache = new Map<string, string>();

export function gridCanvas(rows: string[], pal: Record<string, string>, key: string): HTMLCanvasElement {
  const hit = cache.get(key);
  if (hit) return hit;
  const h = rows.length;
  const w = Math.max(...rows.map(r => r.length));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = pal[row[x]];
      if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
    }
  });
  cache.set(key, c);
  return c;
}

export function gridURL(rows: string[], pal: Record<string, string>, key: string): string {
  const hit = urlCache.get(key);
  if (hit) return hit;
  const url = gridCanvas(rows, pal, key).toDataURL();
  urlCache.set(key, url);
  return url;
}

// ---------------- Critters (16 x 18) ----------------

const BODY = [
  '.....oooooo.....',
  '...oohhbbbboo...',
  '..ohhbbbbbbbbo..',
  '.ohbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  'obbbwebbbbwebbbo',
  'obbbeebbbbeebbbo',
  'obppbbbmmbbbppbo',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbso',
  '.obbbbbbbbbbsso.',
  '..osssssssssso..',
  '...oooooooooo...',
]; // starts at y=5

const EAR_ROWS: Record<string, string[]> = {
  none: [],
  cat: ['', '..o..........o..', '..oo........oo..', '..oio......oio..', '..obio....oibo..', '..obbo....obbo..'],
  bear: ['', '', '..ooo......ooo..', '.obbbo....obbbo.', '.obibo....obibo.', '..ooo......ooo..'],
  bunny: ['...oo......oo...', '..obbo....obbo..', '..obio....oibo..', '..obio....oibo..', '..obio....oibo..', '..obbo....obbo..'],
  fox: ['', '.o............o.', '.oo..........oo.', '.obo........obo.', '.owbo......obwo.', '.owwbo....obwwo.'],
  frog: ['', '', '..oooo....oooo..', '.obhbbo..ohbbbo.', '.obbbbo..obbbbo.', '..obbo....obbo..'],
  horns: ['', '.o............o.', '.oco........oco.', '..oco......oco..', '..occo....occo..', '...occo..occo...'],
  antenna: ['...yy......yy...', '...yy......yy...', '....o......o....', '.....o....o.....', '.....o....o.....'],
};

const HAT_ROWS: Record<string, string[]> = {
  none: [],
  headband: ['', '', '', '', '', '', '', '...rrrrrrrrrr...', '..............rr', '...............r'],
  sweatband: ['', '', '', '', '', '', '', '...GGGGGGGGGG...', '..............GG', '...............G'],
  cap: ['', '', '', '.....oooooo.....', '....oBBwBBBo....', '...oBBBBBBBBo...', '..oBBBBBBBBBBo..', '..ooooooooooBBBo'],
  beanie: ['', '.......ww.......', '.....oooooo.....', '....oRRRRRRo....', '...oRRRRRRRRo...', '..oRRRRRRRRRRo..', '..owwwwwwwwwwo..', '..owwwwwwwwwwo..'],
  party: ['.......yy.......', '.......oo.......', '......oPPo......', '......oYPo......', '.....oPPYPo.....', '.....oYPPPo.....', '....oPPYPPPo....'],
  crown: ['', '', '', '...G...GG...G...', '...GG.GGGG.GG...', '...GGGGrrGGGG...', '...GGGGGGGGGG...'],
  halo: ['....yyyyyyyy....', '...y........y...', '....yyyyyyyy....'],
};

export function critterCanvas(c: Character): HTMLCanvasElement {
  const key = `critter:${c.body}:${c.ears}:${c.hat}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const W = 16, H = 18;
  const grid: string[][] = Array.from({ length: H }, () => Array(W).fill('.'));
  const paint = (rows: string[], y0: number) => rows.forEach((row, dy) => {
    for (let x = 0; x < row.length; x++) if (row[x] !== '.' && y0 + dy < H) grid[y0 + dy][x] = row[x];
  });
  paint(EAR_ROWS[c.ears] ?? [], 0);
  paint(BODY, 5);
  paint(HAT_ROWS[c.hat] ?? [], 0);
  const b = BODIES[c.body] ?? BODIES.mint;
  const pal: Record<string, string> = {
    o: INK, b: b.b, s: b.s, h: b.h, w: '#ffffff', e: INK, m: INK, p: '#ff8fa3', i: '#ff9fb2',
    c: '#f4ead0', y: '#ffd23f', r: '#ef4a3c', G: '#ffcc33', B: '#3a8dde', R: '#e64a6b', P: '#ff6fb1', Y: '#ffd23f',
  };
  return gridCanvas(grid.map(r => r.join('')), pal, key);
}

export function critterURL(c: Character): string {
  const key = `critterurl:${c.body}:${c.ears}:${c.hat}`;
  const hit = urlCache.get(key);
  if (hit) return hit;
  const url = critterCanvas(c).toDataURL();
  urlCache.set(key, url);
  return url;
}

// ---------------- Suits, hearts, icons ----------------

const SUIT_ROWS: Record<Exclude<Suit, 'X'>, string[]> = {
  H: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  D: ['...X...', '..XXX..', '.XXXXX.', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  S: ['...X...', '..XXX..', '.XXXXX.', 'XXXXXXX', 'XXXXXXX', '.XX.XX.', '...X...', '..XXX..'],
  C: ['..XXX..', '..XXX..', 'XX.X.XX', 'XXXXXXX', 'XX.X.XX', '...X...', '..XXX..'],
};
export const SUIT_COLOR: Record<Suit, string> = { H: '#e0483e', D: '#e0483e', S: '#22253a', C: '#22253a', X: '#7b4fd6' };

export function suitURL(s: Suit, color?: string): string {
  if (s === 'X') return iconURL('star');
  const col = color ?? SUIT_COLOR[s];
  return gridURL(SUIT_ROWS[s], { X: col }, `suit:${s}:${col}`);
}

const HEART = ['.kkk.kkk.', 'krrwkrrrk', 'krwrrrrrk', 'krrrrrrrk', '.krrrrrk.', '..krrrk..', '...krk...', '....k....'];
export function heartURL(full: boolean): string {
  return gridURL(HEART, full ? { k: INK, r: '#ef4a3c', w: '#ffd0c8' } : { k: '#0006', r: '#3b4656', w: '#4a5668' }, `heart:${full}`);
}

const ICONS: Record<string, string[]> = {
  star: ['....y....', '....y....', '...yyy...', 'yyyyyyyyy', '.yyyyyyy.', '..yyyyy..', '..yy.yy..', '.yy...yy.', '.y.....y.'],
  mirror: ['..kkkkk..', '.kcccwck.', '.kccwcck.', '.kcwccck.', '.kccccck.', '.kccccck.', '..kkkkk..', '....k....', '...kkk...'],
  eyebar: ['.........', '..kkkkk..', '.kwwwwwk.', 'rrrrrrrrr', '.kwwwwwk.', '..kkkkk..', '.........'],
  dumbbell: ['.........', 'dd.....dd', 'dd.....dd', 'ddlllllll', 'dd.....dd', 'dd.....dd', '.........'],
  bench: ['.........', 'nnnnnnnnn', 'NNNNNNNNN', '.d.....d.', '.d.....d.', '.d.....d.', '.........'],
  flame: ['....r....', '...ro....', '...roo...', '..rooor..', '..royor..', '.royyyor.', '.royyyor.', '..ryyyr..', '...rrr...'],
  sock: ['..wwww...', '..wggw...', '..wwww...', '..wggw...', '..wwww...', '..wwwww..', '..wwwwwww', '..wwwwwww', '...wwwww.'],
  shield: ['.kkkkkkk.', 'kbbbbbbbk', 'kbbwbbbbk', 'kbbbbbbbk', 'kbbbbbbbk', '.kbbbbbk.', '..kbbbk..', '...kbk...', '....k....'],
  back: ['...o.....', '..oo.....', '.oooooo..', '..oo...o.', '...o...o.', '.......o.', '..ooooo..'],
  swap: ['......o..', 'oooooooo.', '......o..', '.........', '..c......', '.cccccccc', '..c......'],
  megaphone: ['......kk.', '....kkyk.', 'kk.kyyyk.', 'kyyyyyyyk', 'kk.kyyyk.', '....kkyk.', '......kk.'],
  heart: HEART,
  drop: ['....b....', '....b....', '...bbb...', '..bbbbb..', '.bbwbbbb.', '.bwbbbbb.', '.bbbbbbb.', '..bbbbb..', '...bbb...'],
  lungs: ['....k....', '..mmkmm..', '.mmmkmmm.', '.mmmmmmm.', '.mmmmmmm.', '.mmm.mmm.', '..m...m..'],
  plate: ['.........', '..wwwww..', '.wwrrrww.', '.wwrrrww.', '.wwwwwww.', '..wwwww..', '.........'],
  coin: ['..kkkkk..', '.kyyyyyk.', 'kyywyyyyk', 'kyyyyyyyk', 'kyyyyyyyk', '.kyyyyyk.', '..kkkkk..'],
};
const ICON_PAL: Record<string, string> = {
  k: INK, w: '#ffffff', r: '#ef4a3c', y: '#ffd23f', o: '#f08a24', b: '#4fb3ff', c: '#55e0d0', g: '#4cc38a',
  d: '#5b6474', l: '#aab4c3', n: '#b07a45', N: '#7a522c', m: '#ff8fa3',
};
export function iconURL(name: string): string {
  return gridURL(ICONS[name] ?? ICONS.star, ICON_PAL, `icon:${name}`);
}

/** How each item / patch is drawn: a sprite, some chunky text, or both. */
export const ITEM_ART: Record<string, { icon?: string; text?: string }> = {
  breather: { text: '+5s' }, spotter: { icon: 'shield' }, halfrep: { text: '½' }, restday: { text: 'Zz' },
  mirror: { icon: 'mirror' }, secondwind: { icon: 'heart', text: '+1' },
  shave: { text: '-5s' }, extra: { text: '+3' }, borrow: { icon: 'swap' }, doubledare: { text: 'x2' }, wildcard: { icon: 'star' },
  ankle: { icon: 'dumbbell' }, blindfold: { icon: 'eyebar' }, benched: { icon: 'bench' },
  cheer: { icon: 'megaphone' }, heckle_shave: { text: '-5s' }, heckle_extra: { text: '+3' }, heckle_blind: { icon: 'eyebar' },
  // patches
  ironlungs: { icon: 'lungs', text: '+2s' }, payback: { icon: 'back' }, luckysocks: { icon: 'sock' },
  clutch: { icon: 'heart', text: '+5s' }, hotstreak: { icon: 'flame' }, leftovers: { icon: 'plate' },
};
