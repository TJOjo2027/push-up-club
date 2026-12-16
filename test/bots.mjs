// Simulated players for local testing (run the dev server with TIME_SCALE=0.1 in .dev.vars).
// Usage: node test/bots.mjs [baseUrl]
import WebSocket from 'ws';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');
const S = 0.1; // must match TIME_SCALE
const post = async (path, body, token) => {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return r.json();
};
const get = async (path, token) => (await fetch(BASE + path, { headers: token ? { authorization: 'Bearer ' + token } : {} })).json();
const assert = (c, msg) => { if (!c) { console.error('ASSERT FAILED:', msg); process.exitCode = 1; } else console.log('  ok -', msg); };

function bot(code, name, opts = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${WS}/ws/room/${code}`);
    const me = { name, state: null, events: [], sentDone: new Set(), ws, used: 0, spins: 0, final: null };
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'hello', clientId: 'bot-' + name, name, char: { body: 'sky', ears: 'bear', hat: 'none', plate: 'basic' }, token: opts.token }));
      if (opts.host) setTimeout(() => ws.send(JSON.stringify({ t: 'start' })), opts.startDelay ?? 700);
    });
    if (opts.onEvent) ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.t === 'event') opts.onEvent(m.ev); });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'event') {
        me.events.push(m.ev);
        if (m.ev.kind === 'spin' && m.ev.who && m.ev.private) me.spins++;
        return;
      }
      if (m.t === 'error') { me.events.push({ kind: 'error', text: m.msg }); return; }
      if (m.t !== 'state') return;
      me.state = m;
      if (m.room.phase === 'over') { me.final = m; ws.close(); resolve(me); return; }
      const y = m.you;
      if (!y) return;
      // Use items sometimes
      if (opts.useItems && y.items.length && Math.random() < 0.5) {
        const id = y.items[0];
        const targets = m.players.filter(p => p.status === 'alive' && p.id !== y.id);
        const needT = ['shave', 'extra', 'borrow', 'doubledare', 'ankle', 'blindfold', 'benched'].includes(id);
        if (!needT || targets.length) { ws.send(JSON.stringify({ t: 'use', slot: 0, target: needT ? targets[0].id : undefined })); me.used++; }
      }
      if (y.standsItem) {
        const targets = m.players.filter(p => p.status === 'alive');
        if (targets.length) ws.send(JSON.stringify({ t: 'use', slot: -1, target: targets[0].id }));
      }
      if (m.room.phase === 'break' && y.shop) {
        const i = y.shop.offers.findIndex(o => !o.bought && o.price <= y.gains);
        if (i >= 0) ws.send(JSON.stringify({ t: 'buy', index: i }));
      }
      const q = y.queue[0];
      if (q && q.availableAt && !me.sentDone.has(q.n) && !opts.lazy) {
        me.sentDone.add(q.n);
        if (opts.missRate && Math.random() < opts.missRate) return;
        const floor = q.reps * 600 * S;
        const wait = Math.max(0, q.availableAt + floor - m.now) + (opts.slow ? 3200 * S * 10 : Math.random() * 1200 * S * 10 * 0.5);
        setTimeout(() => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'done' })), wait + 30);
      }
    });
  });
}

async function party() {
  console.log('PARTY GAME (3 bots: fast, fast+items, lazy)');
  const { code } = await post('/api/rooms', { mode: 'party', exercise: 'pushups', hearts: 2, maxPlayers: 4 });
  assert(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(code), `room code ${code}`);
  const info = await get(`/api/rooms/${code}`);
  assert(info.exists && info.max === 4, 'room info');
  const a = bot(code, 'Ana', { host: true });
  await new Promise(r => setTimeout(r, 150));
  const b = bot(code, 'Ben', { useItems: true, missRate: 0.4 });
  const c = bot(code, 'Cal', { lazy: true });
  // a walk-in joins mid-game
  setTimeout(() => bot(code, 'Dee', {}), 2500);
  const results = await Promise.all([a, b, c]);
  const fin = results[0].final;
  const lazy = fin.players.find(p => p.name === 'Cal');
  assert(fin.room.phase === 'over', 'game ended');
  assert(lazy.status === 'stands' && lazy.hearts === 0, 'lazy player tapped out');
  assert(fin.room.winnerId && fin.room.ranking[0] === fin.room.winnerId, `winner ${fin.players.find(p => p.id === fin.room.winnerId)?.name}`);
  assert(results[0].spins + results[1].spins > 0, `spins won: Ana ${results[0].spins}, Ben ${results[1].spins}`);
  console.log('  cards dealt:', fin.room.card?.n, ' events:', results[0].events.slice(-6).map(e => e.text).join(' | '));
}

async function overtimeAndBreak() {
  console.log('OVERTIME + WATER BREAK (2 lazy bots, 1 heart each, then one fast)');
  const { code } = await post('/api/rooms', { mode: 'party', exercise: 'situps', hearts: 1, maxPlayers: 2 });
  const evs = [];
  const a = bot(code, 'Lazy1', { lazy: true, host: true, onEvent: (e) => evs.push(e) });
  await new Promise(r => setTimeout(r, 150));
  const b = bot(code, 'Lazy2', { lazy: true });
  await new Promise(r => setTimeout(r, 5000));
  assert(evs.some(e => e.kind === 'overtime'), 'overtime triggered when both tapped out on the same card');
  // Water break: a fresh room with two good players, watch for the break after card 27-ish
  const r2 = await post('/api/rooms', { mode: 'party', exercise: 'pushups', hearts: 3, maxPlayers: 2 });
  const evs2 = [];
  let shopSeen = false;
  const x = bot(r2.code, 'Fit1', { host: true, onEvent: (e) => evs2.push(e) });
  const y = bot(r2.code, 'Fit2', { missRate: 0.02 });
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !evs2.some(e => e.kind === 'break')) await new Promise(r => setTimeout(r, 500));
  assert(evs2.some(e => e.kind === 'break'), `water break at half deck (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

async function climbAndAccounts() {
  console.log('ACCOUNTS + UNLIMITED CLIMB');
  const u = 'bot' + Math.floor(Math.random() * 1e6);
  const s = await post('/api/signup', { username: u, password: 'secret123', char: { body: 'gold', ears: 'cat', hat: 'crown', plate: 'gold' } });
  assert(s.token && s.profile.char.body === 'mint' && s.profile.char.hat === 'headband', 'signup (locked cosmetics fall back to defaults)');
  const bad = await post('/api/login', { username: u, password: 'nope' });
  assert(bad.error, 'wrong password rejected');
  const l = await post('/api/login', { username: u, password: 'secret123' });
  assert(l.token, 'login');
  const crew = await post('/api/crew/create', { name: 'Test Crew' }, l.token);
  assert(crew.profile?.crew?.code?.length === 5, `crew created ${crew.profile?.crew?.code}`);
  const { code } = await post('/api/rooms', { mode: 'climb', exercise: 'pushups', hearts: 1 });
  const zones = [];
  const p = bot(code, 'Climber', { token: l.token, host: true, missRate: 0.12, onEvent: (e) => e.kind === 'zone' && zones.push(e.text) });
  const done = await p;
  const me0 = await get('/api/me', l.token);
  const alt = done.final.players[0].altitude;
  console.log('  run altitude', alt, 'zones', zones.join(' > '), 'account totals', JSON.stringify(me0.profile.totals), 'week', me0.profile.week.pushups);
  assert(me0.profile.totals.bestHeight === alt, 'best height saved to account');
  assert(me0.profile.week.pushups === done.final.players[0].reps, 'weekly push-ups recorded');
  const second = await post('/api/rooms', { mode: 'climb', exercise: 'pushups', hearts: 1 });
  const ws2 = new WebSocket(`${WS}/ws/room/${second.code}`);
  await new Promise(r => ws2.on('open', r));
  const msgs = [];
  ws2.on('message', (raw) => msgs.push(JSON.parse(raw.toString())));
  ws2.send(JSON.stringify({ t: 'hello', clientId: 'solo2', name: 'x', char: {} }));
  ws2.send(JSON.stringify({ t: 'hello', clientId: 'solo3', name: 'y', char: {} }));
  await new Promise(r => setTimeout(r, 400));
  assert(msgs.some(m => m.t === 'error' && /solo/.test(m.msg)), 'second player blocked from a solo climb');
  ws2.close();
  const lb = await get('/api/leaderboard');
  assert(Array.isArray(lb.boards.pushups), 'leaderboard loads');
  process.exit(process.exitCode || 0);
}

await party();
await overtimeAndBreak();
await climbAndAccounts();
