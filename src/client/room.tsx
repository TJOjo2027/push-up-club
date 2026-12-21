// The room: lobby → cards → Water Breaks → results. Party and Unlimited share this screen.
import { useEffect, useRef, useState } from 'preact/hooks';
import { CARD_MS, EXERCISE_LABEL, EXERCISE_ONE, REP_FLOOR_MS, ZONES, zoneAt, cardName } from '../shared/rules';
import { ITEMS, PATCHES } from '../shared/items';
import type { GameEvent, PlayerView, StateMsg } from '../shared/protocol';
import { useRoom, useTicker, useWakeLock, type RoomConn } from './net';
import { sfx, unlockAudio } from './sound';
import { api, displayChar, navigate, refreshProfile, setGuestBest, setName, store, useStore } from './store';
import { FeltBG, SkyBG } from './bg';
import { Btn, CardFan, CodeTiles, Critter, Gains, Hearts, ItemTile, Modal, Nameplate, Panel, ProgressBar, SpinReel, itemKindLabel } from './ui';

interface Toast { id: number; text: string; kind: string; mine: boolean }

export function RoomScreen({ code }: { code: string }) {
  const s = useStore();
  if (!s.profile && !s.name) return <NameGate />;
  return <RoomInner code={code} />;
}

function NameGate() {
  const [n, setN] = useState('');
  return (
    <div class="screen center">
      <FeltBG />
      <Panel class="narrow pop" title="WHO'S REPPING?">
        <Critter char={displayChar()} size={72} anim="bounce" />
        <form onSubmit={(e) => { e.preventDefault(); if (n.trim()) setName(n.trim()); }}>
          <input class="text-input" maxLength={14} placeholder="Your name" value={n} onInput={(e) => setN((e.target as HTMLInputElement).value)} autoFocus />
          <Btn type="submit" color="red" size="lg" disabled={!n.trim()}>LET'S GO</Btn>
        </form>
        <p class="muted small">Have an account? <a href="/club" onClick={(e) => { e.preventDefault(); navigate('/club'); }}>Sign in</a></p>
      </Panel>
    </div>
  );
}

function RoomInner({ code }: { code: string }) {
  useStore();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [spins, setSpins] = useState<GameEvent[]>([]);
  const [fatal, setFatal] = useState<string | null>(null);
  const [zoneBanner, setZoneBanner] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const myId = useRef<string | null>(null);
  const startBest = useRef(0);

  const toast = (text: string, kind: string, mine: boolean) => {
    const id = Math.random();
    setToasts(t => [...t.slice(-3), { id, text, kind, mine }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3400);
  };

  const { state, online, conn } = useRoom(code, {
    onEvent: (e) => {
      const me = myId.current;
      const mine = e.who === me || e.target === me;
      if (e.kind === 'spin' && e.private) { setSpins(q => [...q, e]); return; }
      if (e.kind === 'zone') { sfx.zone(); setZoneBanner(e.text); setTimeout(() => setZoneBanner(null), 2600); return; }
      if (e.kind === 'heart' && e.who === me) { sfx.lose(); setShake(x => x + 1); }
      if (e.kind === 'out' && e.who === me) sfx.out();
      if (e.kind === 'overtime') sfx.overtime();
      if (e.kind === 'break') { sfx.water(); return; }
      if (e.kind === 'win') sfx.win();
      if (e.kind === 'item' && e.target === me && e.who !== me) { sfx.pranked(); setShake(x => x + 1); }
      else if (e.kind === 'item' && e.who === me) sfx.item();
      toast(e.text, e.kind, mine);
    },
    onError: (m, f) => { if (f) setFatal(m); else { sfx.locked(); toast(m, 'error', true); } },
  });

  myId.current = state?.you?.id ?? null;
  const phase = state?.room.phase;
  if (phase === 'lobby' || !state) startBest.current = store.profile?.totals.bestHeight ?? store.guestBest;
  useWakeLock(phase === 'card' || phase === 'break');

  // Deal sound
  const lastN = useRef(0);
  useEffect(() => {
    const n = state?.room.card?.n ?? 0;
    if (n && n !== lastN.current && phase === 'card') { sfx.deal(); setSpins([]); }
    lastN.current = n;
  }, [state?.room.card?.n]);

  // Refresh account stats after a game
  useEffect(() => { if (phase === 'over') { setTimeout(refreshProfile, 800); if (state?.room.mode === 'climb' && !store.profile) setGuestBest(state.players[0]?.altitude ?? 0); } }, [phase]);

  if (fatal) {
    return (
      <div class="screen center">
        <FeltBG />
        <Panel class="narrow pop" title="HOLD UP">
          <p>{fatal}</p>
          <Btn color="blue" onClick={() => navigate('/')}>HOME</Btn>
        </Panel>
      </div>
    );
  }
  if (!state || !conn) {
    return <div class="screen center"><FeltBG /><div class="loading">CONNECTING<span class="dots" /></div></div>;
  }

  const climb = state.room.mode === 'climb';
  const me = state.players.find(p => p.id === state.you?.id);
  return (
    <div class={`screen room phase-${phase} ${climb ? 'climb' : ''} ${shake ? 'shake-' + (shake % 2) : ''}`} onPointerDown={unlockAudio}>
      {climb && phase !== 'lobby' ? <SkyBG altitude={me?.altitude ?? 0} char={me?.char ?? displayChar()} /> : <FeltBG hot={phase === 'card' ? 0.5 : 0} />}
      {!online && <div class="offline-bar">RECONNECTING…</div>}
      <div class="toasts">
        {toasts.map(t => <div key={t.id} class={`toast t-${t.kind} ${t.mine ? 'mine' : ''}`}>{t.text}</div>)}
      </div>
      {zoneBanner && <div class="zone-banner pop">{zoneBanner.toUpperCase()}</div>}
      {phase === 'lobby' && <Lobby st={state} conn={conn} />}
      {(phase === 'card' || phase === 'break') && <Game st={state} conn={conn} />}
      {phase === 'over' && <Over st={state} conn={conn} prevBest={startBest.current} />}
      {spins[0] && (
        <SpinReel
          key={spins[0].id}
          id={spins[0].item ?? spins[0].patch!}
          kind={spins[0].patch ? 'patch' : 'item'}
          rarity={spins[0].rarity ?? 'common'}
          converted={spins[0].converted}
          onClose={() => setSpins(q => q.slice(1))}
        />
      )}
    </div>
  );
}

// ---------------- Lobby ----------------

function Lobby({ st, conn }: { st: StateMsg; conn: RoomConn }) {
  const { room, players, you } = st;
  const host = you?.id === room.hostId;
  const climb = room.mode === 'climb';
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = `${location.origin}/${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Push-Up Club', text: `Join my Push-Up Club room: ${room.code}`, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    } catch { /* cancelled */ }
  };
  const best = store.profile?.totals.bestHeight ?? store.guestBest;
  return (
    <div class="lobby">
      <TopBar left={<Btn size="sm" color="slate" onClick={() => navigate('/')}>← HOME</Btn>} />
      {climb ? (
        <Panel class="lobby-head pop">
          <div class="eyebrow">UNLIMITED</div>
          <h1 class="big-title">THE CLIMB</h1>
          <p class="muted">Every rep lifts you higher. Ground to outer space. 30s per card, {room.settings.hearts} {room.settings.hearts === 1 ? 'heart' : 'hearts'}.</p>
          <div class="best">BEST <b>{best}</b></div>
          <ol class="zones">{[...ZONES].reverse().map(z => <li key={z.at} class={best >= z.at ? 'reached' : ''}><span>{z.name}</span><b>{z.at}</b></li>)}</ol>
        </Panel>
      ) : (
        <Panel class="lobby-head pop">
          <div class="eyebrow">ROOM CODE</div>
          <CodeTiles code={room.code} />
          <Btn size="sm" color="slate" onClick={share}>{copied ? 'LINK COPIED!' : 'SHARE LINK'}</Btn>
        </Panel>
      )}
      <div class="chips">
        <span class="chip">{EXERCISE_LABEL[room.settings.exercise]}</span>
        <span class="chip"><Hearts n={room.settings.hearts} max={room.settings.hearts} size={14} /></span>
        {!climb && <span class="chip">{players.length}/{room.settings.maxPlayers} PLAYERS</span>}
      </div>
      {!climb && (
        <div class="lobby-players">
          {players.map((p, i) => (
            <div class="lobby-player pop" key={p.id} style={{ animationDelay: `${i * 60}ms` }}>
              <Critter char={p.char} size={56} anim="bounce" />
              <Nameplate plate={p.char.plate}>{p.name}</Nameplate>
              {p.id === room.hostId && <span class="tag">HOST</span>}
            </div>
          ))}
        </div>
      )}
      <div class="lobby-actions">
        {host ? (
          <Btn color="red" size="xl" disabled={!climb && players.length < 2} onClick={() => { unlockAudio(); conn.send({ t: 'start' }); }}>
            {climb ? 'START CLIMB' : players.length < 2 ? 'NEED 2+ PLAYERS' : 'START'}
          </Btn>
        ) : (
          <div class="waiting">Waiting for the host to start<span class="dots" /></div>
        )}
      </div>
      {!climb && <HowToPlay />}
    </div>
  );
}

function HowToPlay() {
  const [open, setOpen] = useState(false);
  return (
    <Panel class="howto">
      <button class="howto-toggle" onClick={() => setOpen(!open)}>HOW TO PLAY {open ? '▲' : '▼'}</button>
      {open && (
        <ul class="rules">
          <li>Everyone gets the same card. Number cards are face value; J, Q, K and A are 10; a joker is 15 + the next card.</li>
          <li>You have 30 seconds. Tap DONE when your reps are done. Whatever time is left is your rest — the next card drops at 0 no matter what.</li>
          <li>Miss the clock and you lose a heart. Out of hearts? You're Tapped Out and head to the Stands (keep repping, no penalty).</li>
          <li>Fastest player each card wins a spin: Boosts for you, Pranks and Cramps for friends.</li>
          <li>Every half deck there's a 2-minute Water Break with the Club Shop. Spend your Gains on Patches.</li>
          <li>Last one standing wins. Honor system — your friends can see your times!</li>
        </ul>
      )}
    </Panel>
  );
}

function TopBar({ left, mid, right }: { left?: preact.ComponentChildren; mid?: preact.ComponentChildren; right?: preact.ComponentChildren }) {
  return <header class="topbar"><div>{left}</div><div class="topbar-mid">{mid}</div><div class="topbar-right">{right}</div></header>;
}

// ---------------- Game ----------------

function Game({ st, conn }: { st: StateMsg; conn: RoomConn }) {
  useTicker(100);
  const { room, players, you } = st;
  const me = players.find(p => p.id === you?.id) ?? null;
  const now = conn.now();
  const climb = room.mode === 'climb';
  const scale = room.card ? (room.card.nextAt - room.card.start) / CARD_MS : 1;
  const q = you?.queue[0] && you.queue[0].availableAt > 0 ? you.queue[0] : null;
  const [sent, setSent] = useState<{ n: number; at: number } | null>(null);
  const [sheet, setSheet] = useState<{ slot: number } | null>(null);

  const lockMs = q ? q.reps * REP_FLOOR_MS[room.settings.exercise] * scale : 0;
  const unlockAt = q ? q.availableAt + lockMs : 0;
  const locked = !!q && now < unlockAt;
  const left = q ? q.deadline - now : 0;

  const sending = !!q && sent?.n === q.n && Date.now() - sent.at < 1200;
  const tap = () => {
    if (!q || sending) return;
    if (locked) { sfx.locked(); return; }
    if (sent?.n !== q.n) sfx.done();
    setSent({ n: q.n, at: Date.now() });
    conn.send({ t: 'done', n: q.n });
  };

  // spacebar = DONE
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); tapRef.current(); } };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  // countdown ticks for the last 5 seconds
  const lastTick = useRef(-1);
  useEffect(() => {
    if (!q || room.phase !== 'card') return;
    const sec = Math.ceil(left / 1000 / Math.max(scale, 0.05) * scale);
    if (left > 0 && sec <= 5 && sec !== lastTick.current) { lastTick.current = sec; sec <= 3 ? sfx.urgent() : sfx.tick(); }
  });

  const working = !!q;
  const ordered = [...players].sort((a, b) =>
    (a.status === 'alive' ? 0 : 1) - (b.status === 'alive' ? 0 : 1)
    || (a.result?.ms ?? 9e9) - (b.result?.ms ?? 9e9) || a.name.localeCompare(b.name));

  return (
    <div class="game">
      <TopBar
        left={<Btn size="sm" color="slate" onClick={() => { if (confirm('Leave the game? You will keep missing cards while you are gone.')) navigate('/'); }}>✕</Btn>}
        mid={climb ? <span class="alt">ALT <b>{me?.altitude ?? 0}</b> <small>{zoneAt(me?.altitude ?? 0).name}</small></span>
          : <span class="deckinfo">{room.code} · DECK {room.deckNo} · {room.cardsLeft} LEFT · ★{room.jokersLeft}</span>}
        right={me && <span class="me-stats">{me.status === 'alive' ? <Hearts n={me.hearts} max={me.maxHearts} size={16} /> : <span class="tag stands">STANDS</span>}{you && <Gains n={you.gains} />}</span>}
      />

      <div class="game-grid">
        {!climb && (
          <aside class="players-col">
            <div class="players">
              {ordered.map(p => <PlayerChip key={p.id} p={p} me={p.id === you?.id} spin={room.spinWinner === p.id} />)}
            </div>
          </aside>
        )}

        <main class="center-col">
          {room.phase === 'break' && !q ? <Break st={st} conn={conn} now={now} /> : (
            <>
              <div class={`card-stage ${working ? '' : 'resting'}`}>
                {q ? <CardFan cards={q.cards} w={cardWidth(climb)} dealKey={q.n} /> : room.card && <CardFan cards={room.card.cards} w={cardWidth(climb)} dealKey={room.card.n} />}
                <div class="reps">
                  {q && <div class="reps-n">{q.reps}</div>}
                  <div class="reps-ex">{q ? (q.reps === 1 ? EXERCISE_ONE : EXERCISE_LABEL)[room.settings.exercise] : 'RESTING'}</div>
                  {q && q.cards.length > 0 && <div class="card-name">{q.cards.map(cardName).join(' + ')}</div>}
                </div>
                {q && q.labels.length > 0 && <div class="mods">{q.labels.map((l, i) => <span key={i} class="mod">{l}</span>)}</div>}
                {q?.doubleDare && <div class="mods"><span class="mod danger">DOUBLE DARE: miss = −2 hearts</span></div>}
              </div>
              {working && q ? (
                q.blind ? <div class="timer blind">BLINDFOLDED — LISTEN FOR THE BEEPS</div> : <Timer left={left} total={q.deadline - q.availableAt} />
              ) : (
                <RestPanel st={st} now={now} me={me} />
              )}
            </>
          )}
        </main>

        <aside class="side-col">
          <Items st={st} onOpen={(slot) => setSheet({ slot })} />
        </aside>
      </div>

      {(room.phase === 'card' || q) && (
        <div class="done-wrap">
          {working ? (
            <button class={`done-btn ${locked ? 'locked' : sending ? 'sending' : 'ready'}`} onPointerDown={tap}>
              {locked && <span class="lock-fill" style={{ width: `${Math.min(100, ((now - q!.availableAt) / lockMs) * 100)}%` }} />}
              <span class="done-label">{locked ? 'REPPING…' : sending ? 'SENDING…' : 'DONE!'}</span>
              <span class="done-sub">{locked ? `unlocks in ${((unlockAt - now) / 1000).toFixed(1)}s` : !conn.online ? 'reconnecting — tap still counts' : sent?.n === q!.n && !sending ? 'didn’t go through — tap again' : 'tap or press space'}</span>
            </button>
          ) : (
            <div class="done-btn resting">
              <span class="done-label">RESTING</span>
              <span class="done-sub">next card in {Math.max(0, ((room.card?.nextAt ?? now) - now) / 1000).toFixed(1)}s</span>
            </div>
          )}
        </div>
      )}

      {sheet && you && <ItemSheet st={st} slot={sheet.slot} onClose={() => setSheet(null)} onUse={(target) => { conn.send({ t: 'use', slot: sheet.slot, target }); setSheet(null); }} />}
    </div>
  );
}

function cardWidth(climb: boolean) { return climb ? 84 : innerWidth >= 900 ? 150 : Math.min(130, Math.round(innerHeight * 0.15)); }

function Timer({ left, total }: { left: number; total: number }) {
  const pct = Math.max(0, Math.min(1, left / Math.max(1, total)));
  const secs = Math.max(0, left / 1000);
  const col = pct > 0.5 ? 'green' : pct > 0.2 ? 'gold' : 'red';
  return (
    <div class={`timer t-${col} ${pct < 0.17 ? 'panic' : ''}`}>
      <div class="timer-fill" style={{ width: `${pct * 100}%` }} />
      <div class="timer-text">{secs.toFixed(1)}s</div>
    </div>
  );
}

function RestPanel({ st, now, me }: { st: StateMsg; now: number; me: PlayerView | null }) {
  const r = me?.result;
  const msg = !r ? (me?.status === 'stands' ? 'In the Stands — rep along, no penalty' : 'Get ready…')
    : r.skipped ? 'REST DAY — enjoy it'
      : r.missed ? (me?.status === 'stands' ? 'Missed it — no penalty in the Stands' : 'MISSED IT')
        : `DONE IN ${((r.ms ?? 0) / 1000).toFixed(1)}s`;
  const next = Math.max(0, ((st.room.card?.nextAt ?? now) - now) / 1000);
  return (
    <div class={`rest ${r?.missed ? 'bad' : r?.ms !== undefined ? 'good' : ''}`}>
      <div class="rest-msg">{msg}</div>
      <div class="rest-next">NEXT CARD <b>{next.toFixed(0)}</b></div>
    </div>
  );
}

function PlayerChip({ p, me, spin }: { p: PlayerView; me: boolean; spin: boolean }) {
  const r = p.result;
  const status = p.status === 'stands' ? (p.walkIn ? 'WALK-IN' : 'STANDS') : null;
  return (
    <div class={`pchip ${me ? 'me' : ''} ${p.status} ${p.connected ? '' : 'offline'}`}>
      <Critter char={p.char} size={34} anim={p.working ? 'work' : p.status === 'stands' ? 'idle' : undefined} />
      <div class="pchip-main">
        <Nameplate plate={p.char.plate} small>{p.name}{spin && <span class="star">★</span>}</Nameplate>
        <div class="pchip-sub">
          {status ? <span class="tag stands">{status}</span> : <Hearts n={p.hearts} max={p.maxHearts} size={11} />}
          {p.spotter && <span class="mini" title="Spotter ready">🛡</span>}
          {p.mirror && <span class="mini" title="Mirror up">◇</span>}
          {p.benched && <span class="mini" title="Benched">B</span>}
        </div>
      </div>
      <div class="pchip-res">
        {r?.ms !== undefined ? <span class="res good">{(r.ms / 1000).toFixed(1)}s</span>
          : r?.missed ? <span class="res bad">MISS</span>
            : r?.skipped ? <span class="res">REST</span>
              : p.working ? <span class="res working">···</span> : null}
      </div>
    </div>
  );
}

function Items({ st, onOpen }: { st: StateMsg; onOpen: (slot: number) => void }) {
  const { you, players } = st;
  if (!you) return null;
  const me = players.find(p => p.id === you.id);
  return (
    <div class="items">
      <div class="items-row">
        {[0, 1, 2].map(i => you.items[i]
          ? <ItemTile key={i} id={you.items[i]} onClick={() => onOpen(i)} size={52} />
          : <div key={i} class="tile empty" style={{ '--s': '52px' }} />)}
        {me?.status === 'stands' && st.room.mode === 'party' && (
          you.standsItem ? <ItemTile id={you.standsItem} onClick={() => onOpen(-1)} size={52} /> : <div class="tile empty stands" style={{ '--s': '52px' }}>📣</div>
        )}
      </div>
      {me && me.patches.length > 0 && (
        <div class="patches-row">{me.patches.map(id => <ItemTile key={id} id={id} kind="patch" size={30} />)}</div>
      )}
    </div>
  );
}

function ItemSheet({ st, slot, onClose, onUse }: { st: StateMsg; slot: number; onClose: () => void; onUse: (target?: string) => void }) {
  const id = slot === -1 ? st.you!.standsItem! : st.you!.items[slot];
  if (!id) return null;
  const d = ITEMS[id];
  const targets = st.players.filter(p => p.status === 'alive' && p.id !== st.you!.id);
  return (
    <Modal onClose={onClose} class="sheet">
      <div class="sheet-head">
        <ItemTile id={id} size={72} />
        <div>
          <h2>{d.name}</h2>
          <div class="kind-tag">{itemKindLabel(id, 'item')}</div>
        </div>
      </div>
      <p>{d.desc}</p>
      {d.target ? (
        targets.length ? (
          <div class="targets">
            <div class="eyebrow">PICK A TARGET</div>
            {targets.map(t => (
              <button key={t.id} class="target" onClick={() => onUse(t.id)}>
                <Critter char={t.char} size={30} /> <span>{t.name}</span> <Hearts n={t.hearts} max={t.maxHearts} size={11} />
              </button>
            ))}
          </div>
        ) : <p class="muted">Nobody to target right now.</p>
      ) : <Btn color="gold" size="lg" onClick={() => onUse()}>USE IT</Btn>}
      <p class="muted small">Effects hit the next card.</p>
    </Modal>
  );
}

// ---------------- Water Break ----------------

function Break({ st, conn, now }: { st: StateMsg; conn: RoomConn; now: number }) {
  const { room, you, players } = st;
  const leftS = Math.max(0, ((room.breakEnds ?? now) - now) / 1000);
  const mm = Math.floor(leftS / 60), ss = Math.floor(leftS % 60);
  const me = players.find(p => p.id === you?.id);
  return (
    <div class="break">
      <div class="break-head pop">
        <div class="eyebrow">{room.breakReason === 'half' ? 'HALFWAY THROUGH THE DECK' : 'FRESH DECK NEXT'}</div>
        <h1 class="big-title water">WATER BREAK</h1>
        <div class="break-clock">{mm}:{String(ss).padStart(2, '0')}</div>
      </div>
      {you?.shop && me?.status === 'alive' ? (
        <Panel class="shop" title={<>CLUB SHOP <Gains n={you.gains} /></>}>
          <div class="offers">
            {you.shop.offers.map((o, i) => {
              const d = o.kind === 'patch' ? PATCHES[o.id] : ITEMS[o.id];
              return (
                <div key={i} class={`offer ${o.bought ? 'bought' : ''}`}>
                  <ItemTile id={o.id} kind={o.kind} size={54} />
                  <div class="offer-text"><b>{d.name}</b><span class="kind-tag">{itemKindLabel(o.id, o.kind)}</span><small>{d.desc}</small></div>
                  <Btn size="sm" color={o.bought ? 'slate' : 'gold'} disabled={o.bought || you.gains < o.price} onClick={() => conn.send({ t: 'buy', index: i })}>
                    {o.bought ? 'OWNED' : <><span class="coin-sm" />{o.price}</>}
                  </Btn>
                </div>
              );
            })}
          </div>
          <Btn size="sm" color="purple" disabled={you.gains < you.shop.rerollCost} onClick={() => conn.send({ t: 'reroll' })}>REROLL PATCHES ({you.shop.rerollCost})</Btn>
          <p class="muted small">Fewer hearts = cheaper prices. Patches last the whole game.</p>
        </Panel>
      ) : (
        <Panel class="shop"><p>{me?.status === 'stands' ? "You're in the Stands — the shop is for players still in. Grab some water!" : 'Grab some water!'}</p></Panel>
      )}
    </div>
  );
}

// ---------------- Results ----------------

function Over({ st, conn, prevBest }: { st: StateMsg; conn: RoomConn; prevBest: number }) {
  const { room, players, you } = st;
  const host = you?.id === room.hostId;
  const ranked = (room.ranking ?? []).map(id => players.find(p => p.id === id)!).filter(Boolean);
  const [busy, setBusy] = useState(false);
  if (room.mode === 'climb') {
    const p = players[0];
    const alt = p?.altitude ?? 0;
    const again = async () => {
      setBusy(true);
      const r = await api<{ code?: string }>('/api/rooms', { mode: 'climb', exercise: room.settings.exercise, hearts: room.settings.hearts });
      setBusy(false);
      if (r.code) navigate('/' + r.code);
    };
    return (
      <div class="over">
        <Panel class="results pop">
          <div class="eyebrow">RUN OVER</div>
          <h1 class="big-title">{alt}</h1>
          <div class="zone-reached">{zoneAt(alt).name}</div>
          {alt > prevBest && <div class="new-best">NEW BEST!</div>}
          <p class="muted">{p?.reps ?? 0} {EXERCISE_LABEL[room.settings.exercise].toLowerCase()} this run</p>
          <div class="row">
            <Btn color="purple" size="lg" disabled={busy} onClick={again}>CLIMB AGAIN</Btn>
            <Btn color="slate" size="lg" onClick={() => navigate('/')}>HOME</Btn>
          </div>
        </Panel>
      </div>
    );
  }
  const w = ranked[0];
  return (
    <div class="over">
      <Panel class="results pop">
        <div class="eyebrow">LAST ONE STANDING</div>
        {w && <>
          <Critter char={w.char} size={110} anim="bounce" class="winner" />
          <h1 class="big-title">{w.name}</h1>
        </>}
        <ol class="ranking">
          {ranked.map((p, i) => (
            <li key={p.id} class={p.id === you?.id ? 'me' : ''}>
              <span class="rank">#{i + 1}</span>
              <Critter char={p.char} size={28} />
              <Nameplate plate={p.char.plate} small>{p.name}</Nameplate>
              <span class="reps-total">{p.reps} reps</span>
            </li>
          ))}
        </ol>
        <div class="row">
          {host && <Btn color="red" size="lg" onClick={() => conn.send({ t: 'rematch' })}>REMATCH</Btn>}
          <Btn color="slate" size="lg" onClick={() => navigate('/')}>HOME</Btn>
        </div>
        {!host && <p class="muted small">The host can start a rematch.</p>}
      </Panel>
    </div>
  );
}
