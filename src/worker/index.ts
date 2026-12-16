// Worker entry: routes /api/* and /ws/* ; everything else is the static app.
import type { Env } from './env';
import { CODE_RE, MAX_PLAYERS, randomCode, type Exercise, type Mode } from '../shared/rules';
import type { Character } from '../shared/cosmetics';

export { Room } from './room';
export { Club } from './club';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const clamp = (n: unknown, lo: number, hi: number, d: number) => {
  const x = Math.round(Number(n));
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};

async function body(req: Request): Promise<Record<string, unknown>> {
  try { return (await req.json()) as Record<string, unknown>; } catch { return {}; }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (path.startsWith('/ws/room/')) {
        const code = path.slice('/ws/room/'.length).toUpperCase();
        if (!CODE_RE.test(code)) return new Response('Bad room code', { status: 400 });
        return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
      }
      if (path.startsWith('/api/')) return await api(req, env, url);
      return env.ASSETS.fetch(req);
    } catch (err) {
      console.error(err);
      return json({ error: 'Server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = req.method;
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const club = env.CLUB.get(env.CLUB.idFromName('club'));
  const reply = (r: unknown) => json(r, r && typeof r === 'object' && 'error' in r ? 400 : 200);

  // Rooms
  if (path === '/api/rooms' && method === 'POST') {
    const b = await body(req);
    const mode: Mode = b.mode === 'climb' ? 'climb' : 'party';
    const exercise: Exercise = b.exercise === 'situps' ? 'situps' : 'pushups';
    const settings = {
      exercise,
      hearts: clamp(b.hearts, 1, 5, 3),
      maxPlayers: mode === 'climb' ? 1 : clamp(b.maxPlayers, 2, MAX_PLAYERS, MAX_PLAYERS),
    };
    for (let i = 0; i < 25; i++) {
      const code = randomCode();
      const ok = await env.ROOMS.get(env.ROOMS.idFromName(code)).init(code, mode, settings);
      if (ok) return json({ code });
    }
    return json({ error: 'Could not find a free room code. Try again.' }, 503);
  }
  const m = path.match(/^\/api\/rooms\/([A-Za-z]{4})$/);
  if (m && method === 'GET') {
    const code = m[1].toUpperCase();
    if (!CODE_RE.test(code)) return json({ exists: false });
    return json(await env.ROOMS.get(env.ROOMS.idFromName(code)).info());
  }

  // Accounts
  if (path === '/api/signup' && method === 'POST') {
    const b = await body(req);
    return reply(await club.signup(String(b.username ?? ''), String(b.password ?? ''), b.char as Character));
  }
  if (path === '/api/login' && method === 'POST') {
    const b = await body(req);
    return reply(await club.login(String(b.username ?? ''), String(b.password ?? '')));
  }
  if (path === '/api/logout' && method === 'POST') return reply(await club.logout(token));
  if (path === '/api/me' && method === 'GET') return json(await club.me(token), 200);
  if (path === '/api/me/character' && method === 'POST') {
    const b = await body(req);
    return reply(await club.setCharacter(token, b.char as Character));
  }
  if (path === '/api/leaderboard' && method === 'GET') return json(await club.leaderboard());

  // Crews
  if (path === '/api/crew/create' && method === 'POST') { const b = await body(req); return reply(await club.createCrew(token, String(b.name ?? ''))); }
  if (path === '/api/crew/join' && method === 'POST') { const b = await body(req); return reply(await club.joinCrew(token, String(b.code ?? ''))); }
  if (path === '/api/crew/leave' && method === 'POST') return reply(await club.leaveCrew(token));

  // Admin: reset a friend's password.  curl -X POST .../api/admin/reset -H "x-admin-key: KEY" -d '{"username":"x","password":"newpass"}'
  if (path === '/api/admin/reset' && method === 'POST') {
    if (!env.ADMIN_KEY || req.headers.get('x-admin-key') !== env.ADMIN_KEY) return json({ error: 'Forbidden' }, 403);
    const b = await body(req);
    return reply(await club.adminReset(String(b.username ?? ''), String(b.password ?? '')));
  }

  return json({ error: 'Not found' }, 404);
}
