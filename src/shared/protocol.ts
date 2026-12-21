// Messages between the browser and a Room.
import type { Card, Exercise, Mode } from './rules';
import type { Character } from './cosmetics';
import type { Rarity } from './items';

export interface RoomSettings { exercise: Exercise; hearts: number; maxPlayers: number }

export type Phase = 'lobby' | 'card' | 'break' | 'over';

export interface CardResult { ms?: number; missed?: boolean; skipped?: boolean; reps: number }

export interface PlayerView {
  id: string;
  name: string;
  char: Character;
  hearts: number;
  maxHearts: number;
  status: 'alive' | 'stands';
  walkIn: boolean;
  connected: boolean;
  account: boolean;
  patches: string[];
  itemCount: number;
  result: CardResult | null; // for the current card
  working: boolean; // has an unfinished card right now
  benched: boolean;
  spotter: boolean;
  mirror: boolean;
  altitude: number;
  reps: number; // reps done this game
  outOrder: number | null;
}

export interface QueueView {
  n: number;
  cards: Card[];
  reps: number;
  availableAt: number; // server ms; 0 = waiting on previous card
  deadline: number;
  blind: boolean;
  doubleDare: boolean;
  labels: string[];
}

export interface ShopOffer { kind: 'patch' | 'item'; id: string; price: number; bought: boolean }

export interface YouView {
  id: string;
  items: string[];
  standsItem: string | null;
  gains: number;
  queue: QueueView[];
  shop: { offers: ShopOffer[]; rerollCost: number } | null;
  bestHeight: number;
}

export interface RoomView {
  code: string;
  mode: Mode;
  settings: RoomSettings;
  phase: Phase;
  hostId: string | null;
  deckNo: number;
  cardsLeft: number;
  jokersLeft: number;
  half: 1 | 2;
  card: { n: number; cards: Card[]; baseReps: number; start: number; nextAt: number } | null;
  breakEnds: number | null;
  breakReason: 'half' | 'deck' | null;
  spinWinner: string | null; // for the current card
  ranking: string[] | null;
  winnerId: string | null;
}

export interface StateMsg { t: 'state'; now: number; room: RoomView; players: PlayerView[]; you: YouView | null }

export interface GameEvent {
  id: number;
  kind: 'info' | 'spin' | 'heart' | 'out' | 'overtime' | 'item' | 'break' | 'win' | 'zone' | 'join' | 'save';
  text: string;
  who?: string;
  target?: string;
  item?: string;
  patch?: string;
  rarity?: Rarity;
  converted?: boolean;
  private?: boolean;
}

export type ServerMsg =
  | StateMsg
  | { t: 'event'; ev: GameEvent }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; msg: string; fatal?: boolean };

export type ClientMsg =
  | { t: 'hello'; clientId: string; name: string; char: Character; token?: string }
  | { t: 'start' }
  | { t: 'done'; n?: number }
  | { t: 'use'; slot: number; target?: string } // slot -1 = stands item
  | { t: 'buy'; index: number }
  | { t: 'reroll' }
  | { t: 'rematch' }
  | { t: 'ping'; c: number };
