// Spins, items and patches: the roguelike layer.

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type ItemKind = 'boost' | 'prank' | 'cramp' | 'stands';

export interface ItemDef {
  name: string;
  kind: ItemKind;
  rarity: Rarity;
  target: boolean; // needs a target player
  desc: string;
  climb?: boolean; // allowed in Unlimited (solo)
}

export const ITEMS: Record<string, ItemDef> = {
  // Boosts (yourself)
  breather: { name: 'Breather', kind: 'boost', rarity: 'common', target: false, desc: '+5s on your next card.', climb: true },
  spotter: { name: 'Spotter', kind: 'boost', rarity: 'rare', target: false, desc: 'Catches the next heart you would lose.', climb: true },
  halfrep: { name: 'Half Rep', kind: 'boost', rarity: 'rare', target: false, desc: 'Your next card is halved (rounded up).', climb: true },
  restday: { name: 'Rest Day', kind: 'boost', rarity: 'epic', target: false, desc: 'Sit out your next card.', climb: true },
  mirror: { name: 'Mirror', kind: 'boost', rarity: 'epic', target: false, desc: 'The next Prank or Cramp aimed at you bounces back.' },
  secondwind: { name: 'Second Wind', kind: 'boost', rarity: 'legendary', target: false, desc: '+1 heart (up to your starting hearts).', climb: true },
  // Pranks (a friend, one card)
  shave: { name: 'Shave', kind: 'prank', rarity: 'common', target: true, desc: '-5s on their next card.' },
  extra: { name: 'Extra Credit', kind: 'prank', rarity: 'common', target: true, desc: '+3 reps on their next card.' },
  borrow: { name: 'Borrow', kind: 'prank', rarity: 'rare', target: true, desc: 'Take one of their items. No give-backs.' },
  doubledare: { name: 'Double Dare', kind: 'prank', rarity: 'epic', target: true, desc: 'If they miss their next card, they lose 2 hearts.' },
  wildcard: { name: 'Wild Card', kind: 'prank', rarity: 'legendary', target: false, desc: 'Everyone else gets a joker (+15 reps) on their next card.' },
  // Cramps (a friend, several cards)
  ankle: { name: 'Ankle Weights', kind: 'cramp', rarity: 'rare', target: true, desc: '+2 reps on their next 3 cards.' },
  blindfold: { name: 'Blindfold', kind: 'cramp', rarity: 'rare', target: true, desc: 'Their timer is hidden for one card. Sounds only!' },
  benched: { name: 'Benched', kind: 'cramp', rarity: 'epic', target: true, desc: "They can't win spins for 3 cards." },
  // From the Stands
  cheer: { name: 'Cheer', kind: 'stands', rarity: 'common', target: true, desc: '+3s on their next card. Go team!' },
  heckle_shave: { name: 'Heckle: Shave', kind: 'stands', rarity: 'common', target: true, desc: '-5s on their next card.' },
  heckle_extra: { name: 'Heckle: Extra Credit', kind: 'stands', rarity: 'common', target: true, desc: '+3 reps on their next card.' },
  heckle_blind: { name: 'Heckle: Blindfold', kind: 'stands', rarity: 'common', target: true, desc: 'Their timer is hidden for one card.' },
};

export interface PatchDef { name: string; desc: string; price: number; climb?: boolean }

export const PATCHES: Record<string, PatchDef> = {
  ironlungs: { name: 'Iron Lungs', desc: '+2s on every card.', price: 24, climb: true },
  payback: { name: 'Payback', desc: 'Anyone who Pranks or Cramps you gets +3 reps on their next card.', price: 18 },
  luckysocks: { name: 'Lucky Socks', desc: 'Your spins roll one rarity tier higher.', price: 20, climb: true },
  clutch: { name: 'Clutch', desc: '+5s on every card while you have 1 heart.', price: 16, climb: true },
  hotstreak: { name: 'Hot Streak', desc: 'Finish first 3 cards in a row for a bonus spin.', price: 18 },
  leftovers: { name: 'Leftovers', desc: 'Gain a heart when someone taps out (up to your starting hearts).', price: 24 },
};

export const RARITY_ORDER: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
export const RARITY_WEIGHT: Record<Rarity, number> = { common: 56, rare: 28, epic: 12, legendary: 4 };
export const ITEM_PRICE: Record<Rarity, number> = { common: 8, rare: 14, epic: 22, legendary: 34 };

export type SpinResult = { type: 'item'; id: string; rarity: Rarity } | { type: 'patch'; id: string; rarity: Rarity };

/**
 * Roll a spin. `shift` > 0 pushes odds toward rarer tiers (catch-up for players
 * with fewer hearts, plus Lucky Socks).
 */
export function rollSpin(mode: 'party' | 'climb', shift: number, ownedPatches: string[], rand: () => number = Math.random): SpinResult {
  const w = { ...RARITY_WEIGHT };
  if (shift > 0) {
    w.rare *= 1 + 0.5 * shift;
    w.epic *= 1 + 0.9 * shift;
    w.legendary *= 1 + 1.4 * shift;
    w.common /= 1 + 0.35 * shift;
  }
  const total = RARITY_ORDER.reduce((a, r) => a + w[r], 0);
  let x = rand() * total;
  let rarity: Rarity = 'common';
  for (const r of RARITY_ORDER) { if ((x -= w[r]) < 0) { rarity = r; break; } }

  // Epic/legendary rolls sometimes hand out a patch instead.
  if ((rarity === 'epic' || rarity === 'legendary') && rand() < 0.2) {
    const pool = Object.keys(PATCHES).filter(p => !ownedPatches.includes(p) && (mode === 'party' || PATCHES[p].climb));
    if (pool.length) return { type: 'patch', id: pool[Math.floor(rand() * pool.length)], rarity };
  }
  let pool = Object.keys(ITEMS).filter(id => {
    const d = ITEMS[id];
    if (d.kind === 'stands' || d.rarity !== rarity) return false;
    return mode === 'party' || !!d.climb;
  });
  if (!pool.length) pool = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'boost' && ITEMS[id].climb);
  const id = pool[Math.floor(rand() * pool.length)];
  return { type: 'item', id, rarity: ITEMS[id].rarity };
}

export function rollStands(rand: () => number = Math.random): string {
  const x = rand();
  return x < 0.4 ? 'cheer' : x < 0.6 ? 'heckle_shave' : x < 0.8 ? 'heckle_extra' : 'heckle_blind';
}
