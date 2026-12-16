// Critter cosmetics, unlocks and pins.

export interface Character { body: string; ears: string; hat: string; plate: string }

export interface BodyDef { name: string; b: string; s: string; h: string }
export const BODIES: Record<string, BodyDef> = {
  mint: { name: 'Mint', b: '#5fd3a6', s: '#2f9e78', h: '#b4f5dc' },
  peach: { name: 'Peach', b: '#ffb38a', s: '#d9785a', h: '#ffe0c9' },
  sky: { name: 'Sky', b: '#6fb7ff', s: '#3d7fd1', h: '#c6e3ff' },
  grape: { name: 'Grape', b: '#b48cff', s: '#7d55cf', h: '#e2d2ff' },
  lemon: { name: 'Lemon', b: '#ffe066', s: '#d4a92b', h: '#fff4b8' },
  coral: { name: 'Coral', b: '#ff7b7b', s: '#cc4a52', h: '#ffc4c4' },
  // unlockables
  midnight: { name: 'Midnight', b: '#4a5a8c', s: '#2c365c', h: '#8a9bd1' },
  lava: { name: 'Lava', b: '#ff6a2b', s: '#b8331a', h: '#ffc06b' },
  gold: { name: 'Gold', b: '#ffc93c', s: '#c48a1a', h: '#fff1a8' },
  galaxy: { name: 'Galaxy', b: '#5b3fa8', s: '#33206e', h: '#c79bff' },
  frost: { name: 'Frost', b: '#dff4ff', s: '#9ccbe3', h: '#ffffff' },
};

export const EARS: Record<string, { name: string }> = {
  none: { name: 'Bean' }, cat: { name: 'Cat' }, bear: { name: 'Bear' }, bunny: { name: 'Bunny' },
  fox: { name: 'Fox' }, frog: { name: 'Frog' }, horns: { name: 'Horns' }, antenna: { name: 'Antenna' },
};

export const HATS: Record<string, { name: string }> = {
  none: { name: 'None' }, headband: { name: 'Headband' }, cap: { name: 'Cap' }, beanie: { name: 'Beanie' },
  party: { name: 'Party Hat' }, crown: { name: 'Crown' }, halo: { name: 'Halo' }, sweatband: { name: 'Gold Band' },
};

export const PLATES: Record<string, { name: string }> = {
  basic: { name: 'Basic' }, wood: { name: 'Wood' }, bronze: { name: 'Bronze' }, silver: { name: 'Silver' },
  gold: { name: 'Gold' }, neon: { name: 'Neon' }, flame: { name: 'Flame' }, galaxy: { name: 'Galaxy' },
};

export const DEFAULT_CHAR: Character = { body: 'mint', ears: 'cat', hat: 'headband', plate: 'basic' };

export const DEFAULT_UNLOCKS = [
  'body:mint', 'body:peach', 'body:sky', 'body:grape', 'body:lemon', 'body:coral',
  'ears:none', 'ears:cat', 'ears:bear',
  'hat:none', 'hat:headband',
  'plate:basic', 'plate:wood',
];

/** Rewards for weekly streaks (weeks in a row hitting the 500 push-up goal). */
export const STREAK_REWARDS: { weeks: number; unlock: string }[] = [
  { weeks: 1, unlock: 'plate:bronze' },
  { weeks: 2, unlock: 'ears:bunny' },
  { weeks: 3, unlock: 'hat:cap' },
  { weeks: 4, unlock: 'plate:silver' },
  { weeks: 6, unlock: 'body:midnight' },
  { weeks: 8, unlock: 'plate:gold' },
  { weeks: 10, unlock: 'hat:crown' },
  { weeks: 12, unlock: 'ears:horns' },
  { weeks: 16, unlock: 'body:gold' },
  { weeks: 26, unlock: 'hat:halo' },
];

/** Crew rewards rotate weekly; you get the first one you don't own yet. */
export const CREW_REWARDS = [
  'ears:fox', 'hat:beanie', 'plate:neon', 'body:lava', 'ears:frog',
  'hat:party', 'plate:flame', 'ears:antenna', 'body:frost', 'hat:sweatband', 'body:galaxy', 'plate:galaxy',
];

export const PINS: Record<string, { name: string; desc: string }> = {
  first_win: { name: 'First Win', desc: 'Won a party game.' },
  pushups_1k: { name: '1K Club', desc: '1,000 lifetime push-ups.' },
  pushups_10k: { name: '10K Club', desc: '10,000 lifetime push-ups.' },
  double_joker: { name: 'Double Trouble', desc: 'Finished a double-joker card. Insanely unlucky.' },
  space: { name: 'Liftoff', desc: 'Reached Outer Space in Unlimited.' },
  streak_4: { name: 'Month Strong', desc: 'Hit your weekly goal 4 weeks in a row.' },
  crew_goal: { name: 'Team Player', desc: 'Helped your Crew hit its weekly goal.' },
};

export function unlockLabel(u: string): string {
  const [k, id] = u.split(':');
  const name = k === 'body' ? BODIES[id]?.name : k === 'ears' ? EARS[id]?.name : k === 'hat' ? HATS[id]?.name : PLATES[id]?.name;
  const kind = k === 'body' ? 'Color' : k === 'ears' ? 'Critter' : k === 'hat' ? 'Headwear' : 'Nameplate';
  return `${name ?? id} ${kind}`;
}

export function sanitizeChar(c: Partial<Character> | undefined, unlocked?: Set<string>): Character {
  const ok = (k: string, id: string | undefined, table: Record<string, unknown>) =>
    !!id && id in table && (!unlocked || unlocked.has(`${k}:${id}`));
  return {
    body: ok('body', c?.body, BODIES) ? c!.body! : DEFAULT_CHAR.body,
    ears: ok('ears', c?.ears, EARS) ? c!.ears! : DEFAULT_CHAR.ears,
    hat: ok('hat', c?.hat, HATS) ? c!.hat! : DEFAULT_CHAR.hat,
    plate: ok('plate', c?.plate, PLATES) ? c!.plate! : DEFAULT_CHAR.plate,
  };
}

export const GUEST_UNLOCKS = new Set(DEFAULT_UNLOCKS);
