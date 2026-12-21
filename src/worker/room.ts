// One Durable Object per room. It owns the deck, the clock, hearts, spins and the shop.
// All timing is server-side so a laggy phone can't buy itself extra time.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import {
  type Card, type Exercise, type Mode, CARD_MS, BREAK_MS, HALF_DECK, ITEM_SLOTS, MAX_PATCHES, MIN_PLAYERS,
  DONE_GRACE_MS, REP_FLOOR_MS, JOKER, cardReps, newDeck, zoneAt, SPACE_ALT, MAX_PLAYERS,
} from '../shared/rules';
import { ITEMS, PATCHES, ITEM_PRICE, rollSpin, rollStands, type Rarity } from '../shared/items';
import { type Character, sanitizeChar, GUEST_UNLOCKS } from '../shared/cosmetics';
import type {
  CardResult, ClientMsg, GameEvent, Phase, PlayerView, QueueView, RoomSettings, RoomView, ShopOffer, StateMsg, YouView,
} from '../shared/protocol';

interface Meta { code: string; mode: Mode; settings: RoomSettings; createdAt: number }

interface Mods {
  bonusMs: number; extraReps: number; half: boolean; skip: boolean; blind: boolean; doubleDare: boolean; wild: boolean; labels: string[];
}
const noMods = (): Mods => ({ bonusMs: 0, extraReps: 0, half: false, skip: false, blind: false, doubleDare: false, wild: false, labels: [] });

interface Q {
  n: number; cards: Card[]; reps: number; dealtAt: number; availableAt: number; deadline: number;
  blind: boolean; doubleDare: boolean; labels: string[]; resolved: boolean;
}

interface P {
  id: string; name: string; char: Character; userId: string | null;
  hearts: number; maxHearts: number; status: 'alive' | 'stands'; walkIn: boolean;
  items: string[]; standsItem: string | null; patches: string[]; gains: number;
  spotter: number; mirror: boolean; benchedUntil: number; ankleUntil: number;
  next: Mods; queue: Q[]; results: Map<number, CardResult>;
  outOrder: number | null; outCard: number | null;
  altitude: number; reps: number; zone: string;
  unsent: { pushups: number; situps: number; flags: Set<string> };
  connected: boolean;
  shop: { offers: ShopOffer[]; rerollCost: number } | null;
  bestHeight: number;
}

const TICK_MS = 100;

export class Room extends DurableObject<Env> {
  meta: Meta | null = null;
  sockets = new Map<WebSocket, string | null>();
  players = new Map<string, P>();
  phase: Phase = 'lobby';
  hostId: string | null = null;
  deck: Card[] = [];
  deckPos = 0;
  deckNo = 1;
  halfTaken = false;
  n = 0;
  cur: RoomView['card'] = null;
  pendingBreak: 'half' | 'deck' | null = null;
  breakEnds: number | null = null;
  breakReason: 'half' | 'deck' | null = null;
  spinWon = new Map<number, string>();
  standsWon = new Map<number, string>();
  lastFirst = { id: '', n: -1, streak: 0 };
  outCounter = 0;
  winnerId: string | null = null;
  ranking: string[] | null = null;
  timer: ReturnType<typeof setInterval> | null = null;
  evId = 0;
  S: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.S = Math.min(1, Math.max(0.02, Number(env.TIME_SCALE || 1)));
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get<Meta>('meta')) ?? null;
    });
  }

  // ---------- RPC from the Worker ----------

  async init(code: string, mode: Mode, settings: RoomSettings): Promise<boolean> {
    if (this.meta && (this.sockets.size > 0 || Date.now() - this.meta.createdAt < 10 * 60_000)) return false;
    this.meta = { code, mode, settings, createdAt: Date.now() };
    this.players.clear();
    this.hostId = null;
    this.resetGame();
    await this.ctx.storage.put('meta', this.meta);
    await this.ctx.storage.setAlarm(Date.now() + 15 * 60_000);
    return true;
  }

  async info() {
    if (!this.meta) return { exists: false as const };
    return {
      exists: true as const, mode: this.meta.mode, phase: this.phase, players: this.players.size,
      max: this.meta.settings.maxPlayers, exercise: this.meta.settings.exercise,
    };
  }

  async alarm() {
    if (this.sockets.size === 0) {
      this.stopTimer();
      await this.ctx.storage.deleteAll();
      this.meta = null;
      this.players.clear();
      this.resetGame();
    } else {
      await this.ctx.storage.setAlarm(Date.now() + 15 * 60_000);
    }
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    if (!this.meta) {
      server.send(JSON.stringify({ t: 'error', msg: "That room doesn't exist (or it closed).", fatal: true }));
      server.close(4004, 'not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    this.sockets.set(server, null);
    server.addEventListener('message', (e) => {
      this.onMessage(server, typeof e.data === 'string' ? e.data : '').catch((err) => console.error('msg error', err));
    });
    const closed = () => this.onClose(server);
    server.addEventListener('close', closed);
    server.addEventListener('error', closed);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- helpers ----------

  get ex(): Exercise { return this.meta!.settings.exercise; }
  get mode(): Mode { return this.meta!.mode; }
  club() { return this.env.CLUB.get(this.env.CLUB.idFromName('club')); }
  ms(x: number) { return x * this.S; }
  alive() { return [...this.players.values()].filter(p => p.status === 'alive'); }

  send(ws: WebSocket, msg: unknown) { try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } }
  sendTo(pid: string, msg: unknown) { for (const [ws, id] of this.sockets) if (id === pid) this.send(ws, msg); }
  fatal(ws: WebSocket, msg: string) { this.send(ws, { t: 'error', msg, fatal: true }); try { ws.close(4001, msg.slice(0, 100)); } catch { /* */ } }

  event(ev: Omit<GameEvent, 'id'>, onlyTo?: string) {
    const msg = { t: 'event', ev: { id: ++this.evId, ...ev } };
    if (onlyTo) this.sendTo(onlyTo, msg); else for (const ws of this.sockets.keys()) this.send(ws, msg);
  }

  newPlayer(id: string, walkIn: boolean): P {
    const h = this.meta!.settings.hearts;
    return {
      id, name: 'Player', char: sanitizeChar(undefined), userId: null,
      hearts: walkIn ? 0 : h, maxHearts: h, status: walkIn ? 'stands' : 'alive', walkIn,
      items: [], standsItem: null, patches: [], gains: 0, spotter: 0, mirror: false, benchedUntil: 0, ankleUntil: 0,
      next: noMods(), queue: [], results: new Map(), outOrder: null, outCard: null,
      altitude: 0, reps: 0, zone: 'The Park', unsent: { pushups: 0, situps: 0, flags: new Set() },
      connected: true, shop: null, bestHeight: 0,
    };
  }

  resetPlayer(p: P) {
    const h = this.meta!.settings.hearts;
    Object.assign(p, {
      hearts: h, maxHearts: h, status: 'alive', walkIn: false, items: [], standsItem: null, patches: [], gains: 0,
      spotter: 0, mirror: false, benchedUntil: 0, ankleUntil: 0, next: noMods(), queue: [], results: new Map(),
      outOrder: null, outCard: null, altitude: 0, reps: 0, zone: 'The Park', shop: null,
    });
  }

  resetGame() {
    this.stopTimer();
    this.phase = 'lobby';
    this.deck = []; this.deckPos = 0; this.deckNo = 1; this.halfTaken = false;
    this.n = 0; this.cur = null; this.pendingBreak = null; this.breakEnds = null; this.breakReason = null;
    this.spinWon.clear(); this.standsWon.clear(); this.lastFirst = { id: '', n: -1, streak: 0 };
    this.outCounter = 0; this.winnerId = null; this.ranking = null;
  }

  stopTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  cleanName(raw: unknown, selfId: string): string {
    let s = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Player';
    const taken = new Set([...this.players.values()].filter(p => p.id !== selfId).map(p => p.name.toLowerCase()));
    if (!taken.has(s.toLowerCase())) return s;
    for (let i = 2; i < 99; i++) { const t = `${s.slice(0, 12)}${i}`; if (!taken.has(t.toLowerCase())) return t; }
    return s;
  }

  // ---------- socket handling ----------

  async onMessage(ws: WebSocket, data: string) {
    let m: ClientMsg;
    try { m = JSON.parse(data); } catch { return; }
    if (m.t === 'ping') { this.send(ws, { t: 'pong', c: m.c, s: Date.now() }); return; }
    if (m.t === 'hello') { await this.hello(ws, m); return; }
    const pid = this.sockets.get(ws);
    if (!pid) return;
    const p = this.players.get(pid);
    if (!p) return;
    const now = Date.now();
    switch (m.t) {
      case 'start': this.start(p); break;
      case 'done': this.done(p, now, m.n); break;
      case 'use': this.use(p, m.slot, m.target); break;
      case 'buy': this.buy(p, m.index); break;
      case 'reroll': this.reroll(p); break;
      case 'rematch': this.rematch(p); break;
    }
  }

  async hello(ws: WebSocket, m: Extract<ClientMsg, { t: 'hello' }>) {
    if (!this.meta) return;
    const id = String(m.clientId || '').slice(0, 64);
    if (!id) return;
    let acct: Awaited<ReturnType<ReturnType<Room['club']>['whoami']>> = null;
    if (m.token) { try { acct = await this.club().whoami(String(m.token)); } catch { acct = null; } }
    for (const [s, sid] of [...this.sockets]) {
      if (sid === id && s !== ws) { this.sockets.delete(s); try { s.close(4000, 'Opened in another tab'); } catch { /* */ } }
    }
    let p = this.players.get(id);
    if (!p) {
      if (this.mode === 'climb' && this.players.size >= 1) return this.fatal(ws, 'Unlimited climbs are solo.');
      if (this.players.size >= Math.min(MAX_PLAYERS, this.meta.settings.maxPlayers)) return this.fatal(ws, `Room is full (max ${this.meta.settings.maxPlayers}).`);
      const walkIn = this.phase !== 'lobby';
      p = this.newPlayer(id, walkIn);
      this.players.set(id, p);
      if (!this.hostId) this.hostId = id;
      p.name = acct ? acct.username : this.cleanName(m.name, id);
      this.event({ kind: 'join', text: walkIn ? `${p.name} walked in — they're in the Stands` : `${p.name} joined`, who: id });
    }
    if (acct) {
      p.userId = acct.userId; p.name = acct.username; p.char = acct.char; p.bestHeight = acct.bestHeight;
    } else {
      p.userId = null; p.name = this.cleanName(m.name, id); p.char = sanitizeChar(m.char, GUEST_UNLOCKS);
    }
    p.connected = true;
    this.sockets.set(ws, id);
    this.broadcast();
  }

  onClose(ws: WebSocket) {
    const id = this.sockets.get(ws);
    this.sockets.delete(ws);
    if (this.sockets.size === 0) this.ctx.storage.setAlarm(Date.now() + 5 * 60_000).catch(() => {});
    if (!id) return;
    if ([...this.sockets.values()].includes(id)) return;
    const p = this.players.get(id);
    if (!p) return;
    if (this.phase === 'lobby') {
      this.players.delete(id);
      if (this.hostId === id) this.hostId = this.players.keys().next().value ?? null;
    } else {
      p.connected = false;
      this.flushPlayer(p);
    }
    this.broadcast();
  }

  // ---------- game flow ----------

  start(p: P) {
    if (this.phase !== 'lobby' || p.id !== this.hostId) return;
    const need = this.mode === 'climb' ? 1 : MIN_PLAYERS;
    if (this.players.size < need) { this.sendTo(p.id, { t: 'error', msg: `Need at least ${need} players to start.` }); return; }
    this.resetGame();
    for (const q of this.players.values()) this.resetPlayer(q);
    this.deck = newDeck();
    this.phase = 'card';
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.deal(Date.now());
  }

  rematch(p: P) {
    if (this.phase !== 'over' || p.id !== this.hostId) return;
    for (const [id, q] of [...this.players]) {
      if (!q.connected) this.players.delete(id); else this.resetPlayer(q);
    }
    this.resetGame();
    this.broadcast();
  }

  deal(now: number) {
    const cards: Card[] = [];
    let c = this.deck[this.deckPos++];
    cards.push(c);
    while (c.s === 'X' && this.deckPos < this.deck.length) { c = this.deck[this.deckPos++]; cards.push(c); }
    const base = cards.reduce((a, x) => a + cardReps(x), 0);
    this.n++;
    const n = this.n;
    this.cur = { n, cards, baseReps: base, start: now, nextAt: now + this.ms(CARD_MS) };

    for (const p of this.players.values()) {
      const m = p.next;
      p.next = noMods();
      let reps = base + m.extraReps + (m.wild ? 15 : 0);
      const labels = [...m.labels];
      if (p.ankleUntil >= n) { reps += 2; labels.push('Ankle Weights +2'); }
      if (m.half) { reps = Math.ceil(reps / 2); labels.push('Half Rep'); }
      let bonus = m.bonusMs;
      if (p.patches.includes('ironlungs')) bonus += 2000;
      if (p.patches.includes('clutch') && p.status === 'alive' && p.hearts === 1) { bonus += 5000; labels.push('Clutch +5s'); }
      const open = p.queue.some(q => !q.resolved);
      const q: Q = {
        n, cards: m.wild ? [JOKER, ...cards] : cards, reps, dealtAt: now, availableAt: open ? 0 : now,
        deadline: now + this.ms(CARD_MS + bonus), blind: m.blind, doubleDare: m.doubleDare, labels, resolved: false,
      };
      if (m.skip) {
        q.resolved = true;
        p.results.set(n, { skipped: true, reps: 0 });
      }
      p.queue.push(q);
      for (const k of p.results.keys()) if (k < n - 2) p.results.delete(k);
    }
    if (!this.halfTaken && this.deckPos >= HALF_DECK) this.pendingBreak = 'half';
    if (this.deckPos >= this.deck.length) this.pendingBreak = 'deck';
    this.broadcast();
  }

  tick() {
    if (!this.meta) return;
    const now = Date.now();
    let changed = false;
    const knocked: P[] = [];
    for (const p of this.players.values()) {
      for (const q of p.queue) {
        if (!q.resolved && q.availableAt !== 0 && now > q.deadline + DONE_GRACE_MS) {
          this.miss(p, q, now, knocked);
          changed = true;
        } else if (!q.resolved && q.availableAt === 0 && now > q.deadline + DONE_GRACE_MS) {
          // Never got to start it (previous card ran long) — still counts as a miss.
          this.miss(p, q, now, knocked);
          changed = true;
        }
      }
      if (p.queue.some(q => q.resolved)) p.queue = p.queue.filter(q => !q.resolved);
    }
    if (knocked.length) this.resolveKnockouts(knocked);
    if (this.phase === 'card' && this.cur && now >= this.cur.nextAt) {
      if (this.pendingBreak) this.startBreak(now, this.pendingBreak); else this.deal(now);
      changed = false; // deal/startBreak broadcast
    } else if (this.phase === 'break' && this.breakEnds && now >= this.breakEnds) {
      this.endBreak(now);
      changed = false;
    }
    if (changed) this.broadcast();
  }

  openNext(p: P, now: number) {
    const w = p.queue.find(q => !q.resolved && q.availableAt === 0);
    if (w) w.availableAt = now;
  }

  miss(p: P, q: Q, now: number, knocked: P[]) {
    q.resolved = true;
    p.results.set(q.n, { missed: true, reps: q.reps });
    this.openNext(p, now);
    if (p.status !== 'alive' || this.phase === 'over') return;
    let loss = q.doubleDare ? 2 : 1;
    if (p.spotter > 0) {
      p.spotter--;
      loss = 0;
      this.event({ kind: 'item', text: `Spotter caught ${p.name}!`, who: p.id, item: 'spotter' });
    }
    if (loss > 0) {
      p.hearts = Math.max(0, p.hearts - loss);
      this.event({ kind: 'heart', text: loss > 1 ? `${p.name} lost 2 hearts (Double Dare!)` : `${p.name} lost a heart`, who: p.id });
      if (p.hearts === 0) { p.outCard = q.n; knocked.push(p); }
    }
  }

  resolveKnockouts(knocked: P[]) {
    const stillAlive = this.alive().filter(p => p.hearts > 0);
    if (stillAlive.length === 0 && this.mode === 'party') {
      // Overtime: everyone knocked out by the same card comes back with 1 heart.
      const lastCard = Math.max(...knocked.map(p => p.outCard ?? 0));
      const back = [...this.players.values()].filter(p => p.outCard === lastCard && !p.walkIn);
      for (const p of back) {
        p.hearts = 1; p.status = 'alive'; p.outOrder = null; p.outCard = null;
      }
      this.event({ kind: 'overtime', text: `OVERTIME! ${back.map(p => p.name).join(', ')} back in with 1 heart` });
      return;
    }
    for (const p of knocked) {
      p.status = 'stands';
      p.outOrder = ++this.outCounter;
      p.shop = null;
      this.event({ kind: 'out', text: this.mode === 'climb' ? `${p.name} tapped out at ${p.altitude}!` : `${p.name} tapped out — off to the Stands!`, who: p.id });
      for (const o of stillAlive) {
        if (o.patches.includes('leftovers') && o.hearts < o.maxHearts) {
          o.hearts++;
          this.event({ kind: 'item', text: `${o.name} grabbed Leftovers (+1 heart)`, who: o.id, patch: 'leftovers' });
        }
      }
    }
    if (this.mode === 'party' && stillAlive.length === 1) this.gameOver(stillAlive[0].id);
    else if (this.mode === 'climb' && stillAlive.length === 0) this.gameOver(null);
  }

  done(p: P, now: number, n?: number) {
    if (this.phase !== 'card' && this.phase !== 'break') return;
    const q = p.queue.find(x => !x.resolved);
    if (!q || q.availableAt === 0) return;
    if (n !== undefined && q.n !== n) return; // a repeat tap for a card that's already done
    if (now > q.deadline + DONE_GRACE_MS) return;
    const floor = this.ms(q.reps * REP_FLOOR_MS[this.ex]);
    if (now < q.availableAt + floor - 600) { this.sendTo(p.id, { t: 'error', msg: 'Too fast! Finish your reps.' }); return; }
    q.resolved = true;
    const ms = now - q.availableAt;
    p.results.set(q.n, { ms, reps: q.reps });
    this.openNext(p, now);
    p.reps += q.reps;
    p.unsent[this.ex] += q.reps;
    if (q.cards.filter(c => c.s === 'X').length >= 2) p.unsent.flags.add('double_joker');
    const left = q.deadline - now;

    if (p.status === 'alive') {
      p.gains += 2 + (left >= this.ms(10_000) ? 1 : 0);
      if (this.mode === 'climb') {
        const before = zoneAt(p.altitude).name;
        p.altitude += q.reps;
        const after = zoneAt(p.altitude).name;
        if (after !== before) this.event({ kind: 'zone', text: after, who: p.id }, p.id);
        if (p.altitude >= SPACE_ALT) p.unsent.flags.add('space');
        if (left >= this.ms(12_000) && q.reps >= 7) this.spin(p);
      } else if (q.n === this.n && !this.spinWon.has(q.n) && p.benchedUntil < q.n) {
        this.spinWon.set(q.n, p.id);
        const lf = this.lastFirst;
        lf.streak = lf.id === p.id && lf.n === q.n - 1 ? lf.streak + 1 : 1;
        lf.id = p.id; lf.n = q.n;
        this.spin(p);
        if (p.patches.includes('hotstreak') && lf.streak >= 3) {
          lf.streak = 0;
          this.event({ kind: 'item', text: `${p.name} is on a Hot Streak! Bonus spin`, who: p.id, patch: 'hotstreak' });
          this.spin(p);
        }
      }
    } else if (q.n === this.n && !this.standsWon.has(q.n) && this.mode === 'party') {
      this.standsWon.set(q.n, p.id);
      p.standsItem = rollStands();
      this.event({ kind: 'spin', text: `${ITEMS[p.standsItem].name}!`, who: p.id, item: p.standsItem, rarity: 'common', private: true }, p.id);
      this.event({ kind: 'info', text: `${p.name} won a Stands spin`, who: p.id });
    }
    this.broadcast();
  }

  spin(p: P) {
    const maxHearts = Math.max(...this.alive().map(o => o.hearts));
    const shift = Math.max(0, (maxHearts - p.hearts) * 0.6) + (p.patches.includes('luckysocks') ? 1 : 0);
    const r = rollSpin(this.mode, shift, p.patches);
    let converted = false;
    if (r.type === 'item') {
      if (p.items.length < ITEM_SLOTS) p.items.push(r.id); else { p.gains += 5; converted = true; }
      this.event({ kind: 'spin', text: ITEMS[r.id].name, who: p.id, item: r.id, rarity: r.rarity, converted, private: true }, p.id);
    } else {
      if (p.patches.length < MAX_PATCHES) p.patches.push(r.id); else { p.gains += 8; converted = true; }
      this.event({ kind: 'spin', text: PATCHES[r.id].name, who: p.id, patch: r.id, rarity: r.rarity, converted, private: true }, p.id);
    }
    if (this.mode === 'party') this.event({ kind: 'info', text: `${p.name} won the spin`, who: p.id });
  }

  use(p: P, slot: number, targetId?: string) {
    if (this.phase !== 'card' && this.phase !== 'break') return;
    const id = slot === -1 ? p.standsItem : p.items[slot];
    if (!id || !ITEMS[id]) return;
    const def = ITEMS[id];
    if (def.kind === 'stands' ? p.status !== 'stands' : p.status !== 'alive') {
      this.sendTo(p.id, { t: 'error', msg: def.kind === 'stands' ? 'Stands items are for the Stands.' : "You're in the Stands — cheer or heckle instead!" });
      return;
    }
    let t = targetId ? this.players.get(targetId) ?? null : null;
    if (def.target && (!t || t.id === p.id || t.status !== 'alive')) { this.sendTo(p.id, { t: 'error', msg: 'Pick a player who is still in.' }); return; }
    if (slot === -1) p.standsItem = null; else p.items.splice(slot, 1);

    let src = p;
    const hostile = def.kind === 'prank' || def.kind === 'cramp' || id.startsWith('heckle');
    if (hostile && t && t.mirror) {
      t.mirror = false;
      this.event({ kind: 'item', text: `${t.name}'s Mirror bounced ${def.name} back at ${p.name}!`, who: t.id, target: p.id, item: 'mirror' });
      if (p.status !== 'alive') { this.broadcast(); return; } // heckles bounce off harmlessly
      [src, t] = [t, p];
    } else if ((def.kind === 'prank' || def.kind === 'cramp') && t && t.patches.includes('payback')) {
      p.next.extraReps += 3;
      p.next.labels.push(`Payback +3 (${t.name})`);
    }
    const tag = (s: string) => `${s} (${src.name})`;
    switch (id) {
      case 'breather': p.next.bonusMs += 5000; p.next.labels.push('Breather +5s'); break;
      case 'spotter': p.spotter = Math.min(2, p.spotter + 1); break;
      case 'halfrep': p.next.half = true; break;
      case 'restday': p.next.skip = true; break;
      case 'mirror': p.mirror = true; break;
      case 'secondwind': p.hearts = Math.min(p.maxHearts, p.hearts + 1); break;
      case 'shave': case 'heckle_shave': t!.next.bonusMs -= 5000; t!.next.labels.push(tag('Shave -5s')); break;
      case 'extra': case 'heckle_extra': t!.next.extraReps += 3; t!.next.labels.push(tag('Extra Credit +3')); break;
      case 'blindfold': case 'heckle_blind': t!.next.blind = true; t!.next.labels.push(tag('Blindfold')); break;
      case 'cheer': t!.next.bonusMs += 3000; t!.next.labels.push(tag('Cheer +3s')); break;
      case 'doubledare': t!.next.doubleDare = true; t!.next.labels.push(tag('Double Dare')); break;
      case 'ankle': t!.ankleUntil = this.n + 3; break;
      case 'benched': t!.benchedUntil = this.n + 3; break;
      case 'borrow': {
        if (t!.items.length) {
          const k = Math.floor(Math.random() * t!.items.length);
          const got = t!.items.splice(k, 1)[0];
          if (src.items.length < ITEM_SLOTS) src.items.push(got); else src.gains += 5;
          this.event({ kind: 'item', text: `${src.name} borrowed ${ITEMS[got].name} from ${t!.name}`, who: src.id, target: t!.id, item: 'borrow' });
        } else {
          this.event({ kind: 'item', text: `${src.name} tried to Borrow from ${t!.name}… empty pockets!`, who: src.id, target: t!.id, item: 'borrow' });
        }
        this.broadcast();
        return;
      }
      case 'wildcard':
        for (const o of this.alive()) if (o.id !== p.id) { o.next.wild = true; o.next.labels.push(tag('Wild Card +15')); }
        break;
    }
    const text = def.target ? `${src.name} used ${def.name} on ${t!.name}` : `${p.name} used ${def.name}`;
    this.event({ kind: 'item', text, who: src.id, target: t?.id, item: id });
    this.broadcast();
  }

  // ---------- Water Break + Club Shop ----------

  startBreak(now: number, reason: 'half' | 'deck') {
    this.phase = 'break';
    this.breakReason = reason;
    this.breakEnds = now + this.ms(BREAK_MS);
    this.pendingBreak = null;
    if (reason === 'half') this.halfTaken = true;
    for (const p of this.players.values()) p.shop = p.status === 'alive' ? this.makeShop(p) : null;
    this.event({ kind: 'break', text: reason === 'half' ? 'WATER BREAK — halfway through the deck' : 'WATER BREAK — fresh deck coming up' });
    this.flushAll();
    this.broadcast();
  }

  endBreak(now: number) {
    if (this.breakReason === 'deck') {
      this.deck = newDeck();
      this.deckPos = 0;
      this.halfTaken = false;
      this.deckNo++;
    }
    for (const p of this.players.values()) p.shop = null;
    this.phase = 'card';
    this.breakEnds = null;
    this.breakReason = null;
    this.deal(now);
  }

  discount(p: P) {
    const top = Math.max(...this.alive().map(o => o.hearts), p.hearts);
    return 1 - Math.min(0.45, 0.15 * (top - p.hearts));
  }

  patchOffers(p: P, d: number): ShopOffer[] {
    const pool = Object.keys(PATCHES).filter(id => !p.patches.includes(id) && (this.mode === 'party' || PATCHES[id].climb));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool.slice(0, 3).map(id => ({ kind: 'patch' as const, id, price: Math.max(1, Math.round(PATCHES[id].price * d)), bought: false }));
  }

  makeShop(p: P) {
    const d = this.discount(p);
    const boosts = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'boost' && (this.mode === 'party' || ITEMS[id].climb) && ITEMS[id].rarity !== 'legendary');
    const itemId = boosts[Math.floor(Math.random() * boosts.length)];
    const offers: ShopOffer[] = [
      ...this.patchOffers(p, d),
      { kind: 'item', id: itemId, price: Math.max(1, Math.round(ITEM_PRICE[ITEMS[itemId].rarity as Rarity] * d)), bought: false },
    ];
    return { offers, rerollCost: 4 };
  }

  buy(p: P, index: number) {
    if (this.phase !== 'break' || !p.shop || p.status !== 'alive') return;
    const o = p.shop.offers[index];
    if (!o || o.bought) return;
    if (p.gains < o.price) { this.sendTo(p.id, { t: 'error', msg: 'Not enough Gains.' }); return; }
    if (o.kind === 'patch') {
      if (p.patches.length >= MAX_PATCHES) { this.sendTo(p.id, { t: 'error', msg: `Max ${MAX_PATCHES} patches.` }); return; }
      p.patches.push(o.id);
    } else {
      if (p.items.length >= ITEM_SLOTS) { this.sendTo(p.id, { t: 'error', msg: 'Your item slots are full.' }); return; }
      p.items.push(o.id);
    }
    p.gains -= o.price;
    o.bought = true;
    this.broadcast();
  }

  reroll(p: P) {
    if (this.phase !== 'break' || !p.shop || p.status !== 'alive') return;
    if (p.gains < p.shop.rerollCost) { this.sendTo(p.id, { t: 'error', msg: 'Not enough Gains.' }); return; }
    p.gains -= p.shop.rerollCost;
    const item = p.shop.offers.find(o => o.kind === 'item')!;
    p.shop = { offers: [...this.patchOffers(p, this.discount(p)), item], rerollCost: p.shop.rerollCost + 2 };
    this.broadcast();
  }

  // ---------- end of game + stats ----------

  gameOver(winnerId: string | null) {
    this.phase = 'over';
    this.stopTimer();
    this.winnerId = winnerId;
    const others = [...this.players.values()].filter(p => p.id !== winnerId)
      .sort((a, b) => (a.walkIn ? 1 : 0) - (b.walkIn ? 1 : 0) || (b.outOrder ?? 0) - (a.outOrder ?? 0) || b.reps - a.reps);
    this.ranking = [...(winnerId ? [winnerId] : []), ...others.map(p => p.id)];
    for (const p of this.players.values()) { p.queue = []; p.shop = null; }
    const w = winnerId ? this.players.get(winnerId) : null;
    if (this.mode === 'climb') {
      const p = [...this.players.values()][0];
      if (p) this.event({ kind: 'win', text: `Run over at ${p.altitude}${p.altitude > p.bestHeight ? ' — NEW BEST!' : ''}` });
    } else if (w) {
      this.event({ kind: 'win', text: `${w.name} is the last one standing!`, who: w.id });
    }
    this.flushAll(true);
    this.broadcast();
  }

  flushAll(final = false) { for (const p of this.players.values()) this.flushPlayer(p, final); }

  flushPlayer(p: P, final = false) {
    if (!p.userId) {
      if (final && this.mode === 'climb') p.bestHeight = Math.max(p.bestHeight, p.altitude);
      return;
    }
    const e = {
      userId: p.userId,
      pushups: p.unsent.pushups,
      situps: p.unsent.situps,
      flags: [...p.unsent.flags],
      win: final && this.mode === 'party' && p.id === this.winnerId,
      game: final && this.mode === 'party' && !p.walkIn,
      height: final && this.mode === 'climb' ? p.altitude : 0,
    };
    p.unsent = { pushups: 0, situps: 0, flags: new Set() };
    if (final && this.mode === 'climb') p.bestHeight = Math.max(p.bestHeight, p.altitude);
    if (!e.pushups && !e.situps && !e.flags.length && !e.win && !e.game && !e.height) return;
    const pid = p.id;
    this.ctx.waitUntil(
      this.club().recordStats([e]).then((res) => {
        for (const r of res) {
          for (const u of r.unlocks) this.event({ kind: 'save', text: `Unlocked: ${u}`, who: pid, private: true }, pid);
          for (const pin of r.pins) this.event({ kind: 'save', text: `New pin: ${pin}`, who: pid, private: true }, pid);
        }
      }).catch((err) => console.error('stats', err)),
    );
  }

  // ---------- views ----------

  broadcast() {
    if (!this.meta) return;
    const now = Date.now();
    const room = this.roomView();
    const players = [...this.players.values()].map(p => this.playerView(p));
    for (const [ws, pid] of this.sockets) {
      const p = pid ? this.players.get(pid) : undefined;
      const msg: StateMsg = { t: 'state', now, room, players, you: p ? this.youView(p) : null };
      this.send(ws, msg);
    }
  }

  roomView(): RoomView {
    const m = this.meta!;
    const rest = this.deck.slice(this.deckPos);
    return {
      code: m.code, mode: m.mode, settings: m.settings, phase: this.phase, hostId: this.hostId,
      deckNo: this.deckNo, cardsLeft: this.phase === 'lobby' ? 54 : rest.length,
      jokersLeft: this.phase === 'lobby' ? 2 : rest.filter(c => c.s === 'X').length,
      half: this.halfTaken ? 2 : 1,
      card: this.cur, breakEnds: this.breakEnds, breakReason: this.breakReason,
      spinWinner: this.spinWon.get(this.n) ?? null, ranking: this.ranking, winnerId: this.winnerId,
    };
  }

  playerView(p: P): PlayerView {
    return {
      id: p.id, name: p.name, char: p.char, hearts: p.hearts, maxHearts: p.maxHearts, status: p.status, walkIn: p.walkIn,
      connected: p.connected, account: !!p.userId, patches: p.patches, itemCount: p.items.length,
      result: p.results.get(this.n) ?? null, working: p.queue.some(q => !q.resolved),
      benched: this.n > 0 && p.benchedUntil >= this.n, spotter: p.spotter > 0, mirror: p.mirror,
      altitude: p.altitude, reps: p.reps, outOrder: p.outOrder,
    };
  }

  youView(p: P): YouView {
    const queue: QueueView[] = p.queue.filter(q => !q.resolved).map(q => ({
      n: q.n, cards: q.cards, reps: q.reps, availableAt: q.availableAt, deadline: q.deadline,
      blind: q.blind, doubleDare: q.doubleDare, labels: q.labels,
    }));
    return {
      id: p.id, items: p.items, standsItem: p.standsItem, gains: p.gains, queue,
      shop: p.shop, bestHeight: p.bestHeight,
    };
  }
}
