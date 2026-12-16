// Local identity, account session and API helpers.
import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_CHAR, DEFAULT_UNLOCKS, sanitizeChar, type Character } from '../shared/cosmetics';

export interface Profile {
  id: string; username: string; char: Character; unlocked: string[];
  pins: { id: string; at: number }[];
  totals: { pushups: number; situps: number; wins: number; games: number; bestHeight: number };
  week: { key: string; pushups: number; situps: number; goal: number };
  streak: { current: number; longest: number; metThisWeek: boolean };
  nextStreakReward: { weeks: number; label: string } | null;
  crew: null | {
    id: string; name: string; code: string; total: number; target: number; reward: string | null; claimed: boolean;
    members: { username: string; char: Character; week: number; met: boolean }[];
  };
}

const ls = {
  get: (k: string) => { try { return localStorage.getItem('puc.' + k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem('puc.' + k) : localStorage.setItem('puc.' + k, v); } catch { /* private mode */ } },
};

function initClientId() {
  let id = ls.get('clientId');
  if (!id) { id = crypto.randomUUID?.() ?? String(Math.random()).slice(2) + Date.now(); ls.set('clientId', id); }
  return id;
}

export const store = {
  clientId: initClientId(),
  name: ls.get('name') ?? '',
  char: sanitizeChar(JSON.parse(ls.get('char') ?? 'null') ?? DEFAULT_CHAR, new Set(DEFAULT_UNLOCKS)),
  token: ls.get('token'),
  profile: null as Profile | null,
  muted: ls.get('muted') === '1',
  guestBest: Number(ls.get('guestBest') ?? 0),
};

const subs = new Set<() => void>();
export function emit() { subs.forEach(f => f()); }
export function useStore() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set(x => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return store;
}

export function setName(n: string) { store.name = n.slice(0, 14); ls.set('name', store.name); emit(); }
export function setMuted(m: boolean) { store.muted = m; ls.set('muted', m ? '1' : '0'); emit(); }
export function setGuestBest(h: number) { if (h > store.guestBest) { store.guestBest = h; ls.set('guestBest', String(h)); emit(); } }

export function displayName() { return store.profile?.username ?? (store.name || 'Player'); }
export function displayChar(): Character { return store.profile?.char ?? store.char; }
export function unlockedSet() { return new Set(store.profile?.unlocked ?? DEFAULT_UNLOCKS); }

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(store.token ? { authorization: 'Bearer ' + store.token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: any;
  try { data = await r.json(); } catch { data = { error: 'Network error' }; }
  if (!r.ok && !data.error) data.error = 'Something went wrong';
  return data;
}

export function setSession(token: string | null, profile: Profile | null) {
  store.token = token; ls.set('token', token);
  store.profile = profile;
  emit();
}

export async function refreshProfile() {
  if (!store.token) return;
  const r = await api<{ profile?: Profile; error?: string }>('/api/me');
  if (r.profile) { store.profile = r.profile; emit(); } else if (r.error === 'Not signed in.') setSession(null, null);
}

export async function saveChar(c: Character) {
  if (store.profile) {
    const r = await api<{ profile?: Profile }>('/api/me/character', { char: c });
    if (r.profile) { store.profile = r.profile; emit(); }
  } else {
    store.char = sanitizeChar(c, new Set(DEFAULT_UNLOCKS));
    ls.set('char', JSON.stringify(store.char));
    emit();
  }
}

// ---- tiny router ----
export function navigate(path: string, replace = false) {
  if (location.pathname === path) return;
  replace ? history.replaceState(null, '', path) : history.pushState(null, '', path);
  emit();
}
export function usePath() {
  useStore();
  const [p, setP] = useState(location.pathname);
  useEffect(() => {
    const f = () => setP(location.pathname);
    window.addEventListener('popstate', f);
    subs.add(f);
    return () => { window.removeEventListener('popstate', f); subs.delete(f); };
  }, []);
  return p;
}
