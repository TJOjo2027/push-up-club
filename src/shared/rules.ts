// Core rules shared by the server and the client.

export type Suit = 'S' | 'H' | 'D' | 'C' | 'X'; // X = joker
export interface Card { s: Suit; r: number } // r: 2..10, 11=J, 12=Q, 13=K, 14=A, joker r=0
export type Exercise = 'pushups' | 'situps';
export type Mode = 'party' | 'climb';

export const CARD_MS = 30_000;
export const BREAK_MS = 120_000;
export const HALF_DECK = 27;
export const MAX_PLAYERS = 12;
export const MIN_PLAYERS = 2;
export const ITEM_SLOTS = 3;
export const MAX_PATCHES = 6;
export const DONE_GRACE_MS = 300;
export const WEEKLY_GOAL = 500; // personal push-ups per week (keeps your streak)
export const CREW_GOAL_PER_MEMBER = 1000; // pooled push-ups per member per week

/** Minimum time per rep before DONE unlocks (honor-system speed bump). */
export const REP_FLOOR_MS: Record<Exercise, number> = { pushups: 600, situps: 800 };

export const EXERCISE_LABEL: Record<Exercise, string> = { pushups: 'PUSH-UPS', situps: 'SIT-UPS' };
export const EXERCISE_ONE: Record<Exercise, string> = { pushups: 'PUSH-UP', situps: 'SIT-UP' };

export const JOKER: Card = { s: 'X', r: 0 };

export function cardReps(c: Card): number {
  if (c.s === 'X') return 15;
  if (c.r >= 11) return 10; // J, Q, K and A are all 10
  return c.r;
}

export function rankLabel(r: number): string {
  return r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : r === 14 ? 'A' : String(r);
}

export const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs', X: 'Joker' };

export function cardName(c: Card): string {
  if (c.s === 'X') return 'Joker';
  const r = c.r === 11 ? 'Jack' : c.r === 12 ? 'Queen' : c.r === 13 ? 'King' : c.r === 14 ? 'Ace' : String(c.r);
  return `${r} of ${SUIT_NAME[c.s]}`;
}

export function newDeck(rand: () => number = Math.random): Card[] {
  const deck: Card[] = [];
  for (const s of ['S', 'H', 'D', 'C'] as Suit[]) for (let r = 2; r <= 14; r++) deck.push({ s, r });
  deck.push({ s: 'X', r: 0 }, { s: 'X', r: 0 });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Room codes: 4 letters, no vowels (and no Y) so they never spell words. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
export function randomCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

/** Monday (America/Chicago) of the week containing `ms`, as YYYY-MM-DD. */
export function weekKey(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  const d = new Date(Date.UTC(+get('year'), +get('month') - 1, +get('day')));
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function shiftWeek(key: string, weeks: number): string {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}

/** Unlimited mode: scenery zones by altitude (1 rep = 1 unit up). */
export const ZONES = [
  { at: 0, name: 'The Park' },
  { at: 60, name: 'Rooftops' },
  { at: 130, name: 'Cloud Line' },
  { at: 250, name: 'Jet Stream' },
  { at: 400, name: 'Stratosphere' },
  { at: 550, name: 'Outer Space' },
  { at: 800, name: 'The Moon' },
  { at: 1100, name: 'Deep Space' },
];
export function zoneAt(alt: number) {
  let z = ZONES[0];
  for (const q of ZONES) if (alt >= q.at) z = q;
  return z;
}
export const SPACE_ALT = 550;
