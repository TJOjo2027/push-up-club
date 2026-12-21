// Verifies the server deals each card of a shuffled 54-card deck exactly once before reshuffling.
import WebSocket from 'ws';
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const { code } = await (await fetch(BASE + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'climb', hearts: 5 }) })).json();
const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws/room/' + code);
const seen = new Map(); // deckNo -> [cards]
let lastN = 0, sent = new Set();
ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', clientId: 'deckbot', name: 'Deck', char: {} })); setTimeout(() => ws.send(JSON.stringify({ t: 'start' })), 300); });
ws.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t !== 'state') return;
  const c = m.room.card;
  if (c && c.n !== lastN) { lastN = c.n; const k = m.room.deckNo; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(...c.cards); }
  const q = m.you?.queue?.[0];
  if (q && q.availableAt && !sent.has(q.n)) { sent.add(q.n); setTimeout(() => ws.send(JSON.stringify({ t: 'done' })), Math.max(0, q.availableAt + q.reps * 600 * 0.04 - m.now) + 40); }
  if ((seen.get(2)?.length ?? 0) > 3 || m.room.phase === 'over') {
    const d1 = seen.get(1) || [];
    const keys = d1.map(c => c.s + c.r);
    const uniq = new Set(keys.filter(k => k !== 'X0'));
    const jokers = keys.filter(k => k === 'X0').length;
    const tens = d1.filter(c => c.s !== 'X' && c.r >= 10).length;
    console.log(`deck 1: ${d1.length} cards dealt, ${uniq.size} unique non-jokers, ${jokers} jokers, repeats: ${keys.length - uniq.size - jokers}, 10-rep cards: ${tens}`);
    process.exit(0);
  }
});
setTimeout(() => { console.log('timeout', [...seen.entries()].map(([k, v]) => k + ':' + v.length)); process.exit(1); }, 200000);
