// The Club: one Durable Object (SQLite) for accounts, weekly goals, streaks, Crews and leaderboards.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { CODE_ALPHABET, CREW_GOAL_PER_MEMBER, WEEKLY_GOAL, shiftWeek, weekKey } from '../shared/rules';
import {
  type Character, CREW_REWARDS, DEFAULT_UNLOCKS, PINS, STREAK_REWARDS, sanitizeChar, unlockLabel,
} from '../shared/cosmetics';

type Row = Record<string, SqlStorageValue>;
type Err = { error: string };

const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => new Uint8Array(s.match(/.{2}/g)!.map(h => parseInt(h, 16)));
const randHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: 100_000 }, key, 256);
  return hex(bits);
}

function sameHash(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export interface StatEntry {
  userId: string; pushups: number; situps: number; flags: string[]; win: boolean; game: boolean; height: number;
}

export class Club extends DurableObject<Env> {
  sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, salt TEXT NOT NULL, hash TEXT NOT NULL,
        char TEXT NOT NULL, created INTEGER NOT NULL, pushups INTEGER NOT NULL DEFAULT 0, situps INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0, best_height INTEGER NOT NULL DEFAULT 0, crew_id TEXT
      );
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS weekly (
        user_id TEXT NOT NULL, week TEXT NOT NULL, exercise TEXT NOT NULL, reps INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, week, exercise)
      );
      CREATE TABLE IF NOT EXISTS unlocks (user_id TEXT NOT NULL, item TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, item));
      CREATE TABLE IF NOT EXISTS pins (user_id TEXT NOT NULL, pin TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, pin));
      CREATE TABLE IF NOT EXISTS crews (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS crew_claims (user_id TEXT NOT NULL, week TEXT NOT NULL, item TEXT, PRIMARY KEY (user_id, week));
    `);
  }

  // ---------- small SQL helpers ----------
  all(q: string, ...a: SqlStorageValue[]): Row[] { return this.sql.exec(q, ...a).toArray() as Row[]; }
  one(q: string, ...a: SqlStorageValue[]): Row | null { return this.all(q, ...a)[0] ?? null; }

  userByToken(token: string): Row | null {
    if (!token) return null;
    return this.one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', token);
  }

  unlockedSet(userId: string): Set<string> {
    const s = new Set(DEFAULT_UNLOCKS);
    for (const r of this.all('SELECT item FROM unlocks WHERE user_id = ?', userId)) s.add(String(r.item));
    return s;
  }

  grant(userId: string, item: string, source: string): boolean {
    if (DEFAULT_UNLOCKS.includes(item)) return false;
    const had = this.one('SELECT 1 AS x FROM unlocks WHERE user_id = ? AND item = ?', userId, item);
    if (had) return false;
    this.sql.exec('INSERT INTO unlocks (user_id, item, source, at) VALUES (?, ?, ?, ?)', userId, item, source, Date.now());
    return true;
  }

  pin(userId: string, pin: string): boolean {
    if (!PINS[pin]) return false;
    const had = this.one('SELECT 1 AS x FROM pins WHERE user_id = ? AND pin = ?', userId, pin);
    if (had) return false;
    this.sql.exec('INSERT INTO pins (user_id, pin, at) VALUES (?, ?, ?)', userId, pin, Date.now());
    return true;
  }

  weekReps(userId: string, week: string, exercise = 'pushups'): number {
    const r = this.one('SELECT reps FROM weekly WHERE user_id = ? AND week = ? AND exercise = ?', userId, week, exercise);
    return r ? Number(r.reps) : 0;
  }

  streak(userId: string) {
    const met = new Set(this.all('SELECT week FROM weekly WHERE user_id = ? AND exercise = ? AND reps >= ?', userId, 'pushups', WEEKLY_GOAL).map(r => String(r.week)));
    const W = weekKey(Date.now());
    let chain = 0;
    for (let k = shiftWeek(W, -1); met.has(k); k = shiftWeek(k, -1)) chain++;
    const current = chain + (met.has(W) ? 1 : 0);
    let longest = 0;
    for (const w of met) {
      if (met.has(shiftWeek(w, -1))) continue;
      let len = 0;
      for (let k = w; met.has(k); k = shiftWeek(k, 1)) len++;
      longest = Math.max(longest, len);
    }
    return { current, longest, metThisWeek: met.has(W) };
  }

  crewReward(userId: string, week: string): string | null {
    const owned = this.unlockedSet(userId);
    const idx = Math.floor(new Date(week + 'T00:00:00Z').getTime() / (7 * 86_400_000));
    for (let i = 0; i < CREW_REWARDS.length; i++) {
      const u = CREW_REWARDS[(idx + i) % CREW_REWARDS.length];
      if (!owned.has(u)) return u;
    }
    return null;
  }

  session(userId: string): string {
    const token = randHex(24);
    this.sql.exec('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)', token, userId, Date.now());
    return token;
  }

  // ---------- accounts ----------

  async signup(username: string, password: string, char: Character): Promise<Err | { token: string; profile: ReturnType<Club['profile']> }> {
    username = String(username ?? '').trim();
    password = String(password ?? '');
    if (!/^[A-Za-z0-9_]{3,14}$/.test(username)) return { error: 'Username: 3–14 letters, numbers or _' };
    if (password.length < 6) return { error: 'Password needs at least 6 characters.' };
    if (this.one('SELECT 1 AS x FROM users WHERE username = ?', username)) return { error: 'That username is taken.' };
    const id = crypto.randomUUID();
    const salt = randHex(16);
    const hash = await hashPassword(password, salt);
    const c = sanitizeChar(char, new Set(DEFAULT_UNLOCKS));
    this.sql.exec('INSERT INTO users (id, username, salt, hash, char, created) VALUES (?, ?, ?, ?, ?, ?)', id, username, salt, hash, JSON.stringify(c), Date.now());
    return { token: this.session(id), profile: this.profile(id) };
  }

  async login(username: string, password: string): Promise<Err | { token: string; profile: ReturnType<Club['profile']> }> {
    const u = this.one('SELECT * FROM users WHERE username = ?', String(username ?? '').trim());
    if (!u) return { error: 'Wrong username or password.' };
    const h = await hashPassword(String(password ?? ''), String(u.salt));
    if (!sameHash(h, String(u.hash))) return { error: 'Wrong username or password.' };
    return { token: this.session(String(u.id)), profile: this.profile(String(u.id)) };
  }

  async logout(token: string) { this.sql.exec('DELETE FROM sessions WHERE token = ?', token); return { ok: true }; }

  async whoami(token: string): Promise<{ userId: string; username: string; char: Character; bestHeight: number } | null> {
    const u = this.userByToken(token);
    if (!u) return null;
    return { userId: String(u.id), username: String(u.username), char: JSON.parse(String(u.char)), bestHeight: Number(u.best_height) };
  }

  async me(token: string) {
    const u = this.userByToken(token);
    if (!u) return { error: 'Not signed in.' };
    return { profile: this.profile(String(u.id)) };
  }

  profile(userId: string) {
    const u = this.one('SELECT * FROM users WHERE id = ?', userId)!;
    const W = weekKey(Date.now());
    const st = this.streak(userId);
    const next = STREAK_REWARDS.find(r => r.weeks > st.current) ?? null;
    return {
      id: userId,
      username: String(u.username),
      char: JSON.parse(String(u.char)) as Character,
      unlocked: [...this.unlockedSet(userId)],
      pins: this.all('SELECT pin, at FROM pins WHERE user_id = ? ORDER BY at', userId).map(r => ({ id: String(r.pin), at: Number(r.at) })),
      totals: { pushups: Number(u.pushups), situps: Number(u.situps), wins: Number(u.wins), games: Number(u.games), bestHeight: Number(u.best_height) },
      week: { key: W, pushups: this.weekReps(userId, W, 'pushups'), situps: this.weekReps(userId, W, 'situps'), goal: WEEKLY_GOAL },
      streak: st,
      nextStreakReward: next ? { weeks: next.weeks, label: unlockLabel(next.unlock) } : null,
      crew: u.crew_id ? this.crewView(String(u.crew_id), userId) : null,
    };
  }

  async setCharacter(token: string, char: Character) {
    const u = this.userByToken(token);
    if (!u) return { error: 'Not signed in.' };
    const c = sanitizeChar(char, this.unlockedSet(String(u.id)));
    this.sql.exec('UPDATE users SET char = ? WHERE id = ?', JSON.stringify(c), u.id);
    return { profile: this.profile(String(u.id)) };
  }

  async adminReset(username: string, password: string) {
    const u = this.one('SELECT id FROM users WHERE username = ?', String(username ?? '').trim());
    if (!u) return { error: 'No such user.' };
    if (String(password ?? '').length < 6) return { error: 'Password needs at least 6 characters.' };
    const salt = randHex(16);
    const hash = await hashPassword(password, salt);
    this.sql.exec('UPDATE users SET salt = ?, hash = ? WHERE id = ?', salt, hash, u.id);
    this.sql.exec('DELETE FROM sessions WHERE user_id = ?', u.id);
    return { ok: true };
  }

  // ---------- stats from rooms ----------

  async recordStats(entries: StatEntry[]): Promise<{ userId: string; unlocks: string[]; pins: string[] }[]> {
    const W = weekKey(Date.now());
    const out: { userId: string; unlocks: string[]; pins: string[] }[] = [];
    for (const e of entries) {
      const u = this.one('SELECT * FROM users WHERE id = ?', e.userId);
      if (!u) continue;
      const unlocks: string[] = [];
      const pins: string[] = [];
      const addPin = (p: string) => { if (this.pin(e.userId, p)) pins.push(PINS[p].name); };
      const pu = Math.max(0, Math.floor(e.pushups || 0));
      const su = Math.max(0, Math.floor(e.situps || 0));
      this.sql.exec(
        'UPDATE users SET pushups = pushups + ?, situps = situps + ?, wins = wins + ?, games = games + ?, best_height = MAX(best_height, ?) WHERE id = ?',
        pu, su, e.win ? 1 : 0, e.game ? 1 : 0, Math.max(0, Math.floor(e.height || 0)), e.userId,
      );
      for (const [ex, n] of [['pushups', pu], ['situps', su]] as const) {
        if (n > 0) this.sql.exec(
          'INSERT INTO weekly (user_id, week, exercise, reps) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, week, exercise) DO UPDATE SET reps = reps + excluded.reps',
          e.userId, W, ex, n,
        );
      }
      for (const f of e.flags || []) addPin(f);
      if (e.win) addPin('first_win');
      const total = Number(u.pushups) + pu;
      if (total >= 1000) addPin('pushups_1k');
      if (total >= 10_000) addPin('pushups_10k');

      // Weekly goal → streak rewards
      if (pu > 0 && this.weekReps(e.userId, W) >= WEEKLY_GOAL) {
        const st = this.streak(e.userId);
        for (const r of STREAK_REWARDS) if (r.weeks <= st.current && this.grant(e.userId, r.unlock, `streak${r.weeks}`)) unlocks.push(unlockLabel(r.unlock));
        if (st.current >= 4) addPin('streak_4');
      }

      // Crew goal (pooled), you need your own 500 to collect
      if (pu > 0 && u.crew_id) {
        const crewId = String(u.crew_id);
        const members = this.all('SELECT id FROM users WHERE crew_id = ?', crewId).map(r => String(r.id));
        const pooled = members.reduce((a, m) => a + this.weekReps(m, W), 0);
        if (pooled >= CREW_GOAL_PER_MEMBER * members.length) {
          for (const m of members) {
            if (this.weekReps(m, W) < WEEKLY_GOAL) continue;
            if (this.one('SELECT 1 AS x FROM crew_claims WHERE user_id = ? AND week = ?', m, W)) continue;
            const reward = this.crewReward(m, W);
            this.sql.exec('INSERT INTO crew_claims (user_id, week, item) VALUES (?, ?, ?)', m, W, reward);
            if (reward) this.grant(m, reward, `crew:${W}`);
            this.pin(m, 'crew_goal');
            if (m === e.userId) {
              if (reward) unlocks.push(unlockLabel(reward));
              pins.push(PINS.crew_goal.name);
            }
          }
        }
      }
      out.push({ userId: e.userId, unlocks, pins });
    }
    return out;
  }

  // ---------- Crews ----------

  crewView(crewId: string, viewerId: string) {
    const c = this.one('SELECT * FROM crews WHERE id = ?', crewId);
    if (!c) return null;
    const W = weekKey(Date.now());
    const members = this.all('SELECT id, username, char FROM users WHERE crew_id = ? ORDER BY username', crewId).map(m => {
      const wk = this.weekReps(String(m.id), W);
      return { username: String(m.username), char: JSON.parse(String(m.char)) as Character, week: wk, met: wk >= WEEKLY_GOAL };
    });
    members.sort((a, b) => b.week - a.week);
    const total = members.reduce((a, m) => a + m.week, 0);
    const claim = this.one('SELECT item FROM crew_claims WHERE user_id = ? AND week = ?', viewerId, W);
    const reward = claim ? (claim.item ? String(claim.item) : null) : this.crewReward(viewerId, W);
    return {
      id: crewId, name: String(c.name), code: String(c.code), members, total,
      target: CREW_GOAL_PER_MEMBER * members.length,
      reward: reward ? unlockLabel(reward) : null, claimed: !!claim,
    };
  }

  async createCrew(token: string, name: string) {
    const u = this.userByToken(token);
    if (!u) return { error: 'Sign in to make a Crew.' };
    if (u.crew_id) return { error: 'Leave your current Crew first.' };
    name = String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);
    if (name.length < 2) return { error: 'Crew name needs at least 2 characters.' };
    let code = '';
    for (let i = 0; i < 50; i++) {
      code = Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
      if (!this.one('SELECT 1 AS x FROM crews WHERE code = ?', code)) break;
    }
    const id = crypto.randomUUID();
    this.sql.exec('INSERT INTO crews (id, name, code, owner, created) VALUES (?, ?, ?, ?, ?)', id, name, code, u.id, Date.now());
    this.sql.exec('UPDATE users SET crew_id = ? WHERE id = ?', id, u.id);
    return { profile: this.profile(String(u.id)) };
  }

  async joinCrew(token: string, code: string) {
    const u = this.userByToken(token);
    if (!u) return { error: 'Sign in to join a Crew.' };
    if (u.crew_id) return { error: 'Leave your current Crew first.' };
    const c = this.one('SELECT * FROM crews WHERE code = ?', String(code ?? '').trim().toUpperCase());
    if (!c) return { error: 'No Crew with that code.' };
    const n = Number(this.one('SELECT COUNT(*) AS n FROM users WHERE crew_id = ?', c.id)!.n);
    if (n >= 20) return { error: 'That Crew is full (20 max).' };
    this.sql.exec('UPDATE users SET crew_id = ? WHERE id = ?', c.id, u.id);
    return { profile: this.profile(String(u.id)) };
  }

  async leaveCrew(token: string) {
    const u = this.userByToken(token);
    if (!u) return { error: 'Not signed in.' };
    if (!u.crew_id) return { profile: this.profile(String(u.id)) };
    this.sql.exec('UPDATE users SET crew_id = NULL WHERE id = ?', u.id);
    const left = Number(this.one('SELECT COUNT(*) AS n FROM users WHERE crew_id = ?', u.crew_id)!.n);
    if (left === 0) this.sql.exec('DELETE FROM crews WHERE id = ?', u.crew_id);
    return { profile: this.profile(String(u.id)) };
  }

  // ---------- leaderboards ----------

  async leaderboard() {
    const W = weekKey(Date.now());
    const pick = (r: Row, v: SqlStorageValue) => ({ username: String(r.username), char: JSON.parse(String(r.char)) as Character, value: Number(v) });
    const top = (col: string) => this.all(`SELECT username, char, ${col} AS v FROM users WHERE ${col} > 0 ORDER BY ${col} DESC LIMIT 25`).map(r => pick(r, r.v));
    const week = this.all(
      "SELECT u.username, u.char, w.reps AS v FROM weekly w JOIN users u ON u.id = w.user_id WHERE w.week = ? AND w.exercise = 'pushups' ORDER BY w.reps DESC LIMIT 25", W,
    ).map(r => pick(r, r.v));
    const streaks = this.all('SELECT id, username, char FROM users').map(r => ({ ...pick(r, 0), value: this.streak(String(r.id)).current }))
      .filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 25);
    const crews = this.all('SELECT id, name FROM crews').map(c => {
      const ids = this.all('SELECT id FROM users WHERE crew_id = ?', c.id).map(r => String(r.id));
      const total = ids.reduce((a, m) => a + this.weekReps(m, W), 0);
      return { name: String(c.name), members: ids.length, total, target: CREW_GOAL_PER_MEMBER * ids.length };
    }).sort((a, b) => b.total / Math.max(1, b.target) - a.total / Math.max(1, a.target));
    return {
      week: W,
      boards: { week, pushups: top('pushups'), situps: top('situps'), wins: top('wins'), climb: top('best_height'), streaks },
      crews,
    };
  }
}
