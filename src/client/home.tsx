// Home, room setup, Unlimited setup and the critter customizer.
import { useEffect, useState } from 'preact/hooks';
import { CODE_RE, MAX_PLAYERS, ZONES, type Exercise, type Card } from '../shared/rules';
import { BODIES, CREW_REWARDS, EARS, HATS, PLATES, STREAK_REWARDS, type Character } from '../shared/cosmetics';
import { FeltBG } from './bg';
import { Btn, Critter, Hearts, Modal, Nameplate, Panel, PlayingCard } from './ui';
import { unlockAudio } from './sound';
import { api, displayChar, displayName, navigate, saveChar, setMuted, setName, store, unlockedSet, useStore } from './store';

const DECOR: Card[] = [{ s: 'S', r: 14 }, { s: 'X', r: 0 }, { s: 'H', r: 10 }];

export function Home() {
  const s = useStore();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [custom, setCustom] = useState(false);
  const named = !!(s.profile || s.name.trim());

  const join = async (e?: Event) => {
    e?.preventDefault();
    unlockAudio();
    const c = code.toUpperCase();
    if (/[AEIOUY]/.test(c)) { setErr('Room codes never have vowels — double-check it.'); return; }
    if (!CODE_RE.test(c)) { setErr('Codes are 4 letters.'); return; }
    if (!named) { setErr('Type your name first.'); return; }
    const info = await api<{ exists: boolean; players?: number; max?: number; mode?: string }>(`/api/rooms/${c}`);
    if (!info.exists) { setErr('No room with that code.'); return; }
    if (info.mode === 'climb') { setErr("That's someone's solo climb."); return; }
    navigate('/' + c);
  };

  return (
    <div class="screen home">
      <FeltBG />
      <div class="home-inner">
        <div class="logo-wrap">
          <div class="decor">{DECOR.map((c, i) => <PlayingCard key={i} card={c} w={64} class={`decor-${i}`} />)}</div>
          <h1 class="logo"><span>PUSH-UP</span><span>CLUB</span></h1>
          <div class="tagline">draw a card · drop and give me that many</div>
        </div>

        <Panel class="me-panel">
          <button class="me-critter" onClick={() => setCustom(true)} title="Customize">
            <Critter char={displayChar()} size={64} anim="bounce" />
            <span class="edit">EDIT</span>
          </button>
          <div class="me-name">
            {s.profile ? (
              <><Nameplate plate={s.profile.char.plate}>{s.profile.username}</Nameplate>
                <span class="muted small">Club member · {s.profile.week.pushups}/{s.profile.week.goal} this week</span></>
            ) : (
              <><input class="text-input" maxLength={14} placeholder="Your name" value={s.name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
                <span class="muted small">Playing as a guest · <a href="/club" onClick={(e) => { e.preventDefault(); navigate('/club'); }}>join the Club</a></span></>
            )}
          </div>
        </Panel>

        <Panel class="join-panel">
          <form class="join" onSubmit={join}>
            <input class="code-input" maxLength={4} placeholder="CODE" value={code} autoCapitalize="characters" autoComplete="off"
              onInput={(e) => { setErr(''); setCode((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z]/g, '')); }} />
            <Btn type="submit" color="blue" size="lg" disabled={code.length !== 4}>JOIN</Btn>
          </form>
          {err && <div class="err">{err}</div>}
        </Panel>

        <div class="home-actions">
          <Btn color="red" size="xl" disabled={!named} onClick={() => navigate('/new')}>CREATE ROOM</Btn>
          <Btn color="purple" size="xl" disabled={!named} onClick={() => navigate('/climb')}>UNLIMITED</Btn>
        </div>
        {!named && <div class="muted small center-text">Type your name to play</div>}

        <nav class="home-nav">
          <Btn color="slate" size="sm" onClick={() => navigate('/club')}>{s.profile ? 'MY CLUB' : 'SIGN IN'}</Btn>
          <Btn color="slate" size="sm" onClick={() => navigate('/crew')}>CREW</Btn>
          <Btn color="slate" size="sm" onClick={() => navigate('/board')}>LEADERBOARD</Btn>
          <Btn color="slate" size="sm" onClick={() => setMuted(!s.muted)}>{s.muted ? 'SOUND OFF' : 'SOUND ON'}</Btn>
        </nav>
      </div>
      {custom && <Customizer onClose={() => setCustom(false)} />}
    </div>
  );
}

function Stepper({ value, min, max, onChange, render }: { value: number; min: number; max: number; onChange: (n: number) => void; render?: (n: number) => preact.ComponentChildren }) {
  return (
    <div class="stepper">
      <Btn size="sm" color="slate" disabled={value <= min} onClick={() => onChange(value - 1)}>−</Btn>
      <div class="stepper-val">{render ? render(value) : value}</div>
      <Btn size="sm" color="slate" disabled={value >= max} onClick={() => onChange(value + 1)}>+</Btn>
    </div>
  );
}

function ExercisePick({ value, onChange }: { value: Exercise; onChange: (e: Exercise) => void }) {
  return (
    <div class="seg">
      <button class={value === 'pushups' ? 'on' : ''} onClick={() => onChange('pushups')}>PUSH-UPS</button>
      <button class={value === 'situps' ? 'on' : ''} onClick={() => onChange('situps')}>SIT-UPS</button>
    </div>
  );
}

export function NewRoom({ climb }: { climb?: boolean }) {
  useStore();
  const [exercise, setExercise] = useState<Exercise>('pushups');
  const [hearts, setHearts] = useState(3);
  const [maxPlayers, setMax] = useState(MAX_PLAYERS);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (!store.profile && !store.name.trim()) navigate('/', true); }, []);
  const create = async () => {
    unlockAudio();
    setBusy(true);
    const r = await api<{ code?: string; error?: string }>('/api/rooms', { mode: climb ? 'climb' : 'party', exercise, hearts, maxPlayers });
    setBusy(false);
    if (r.code) navigate('/' + r.code); else setErr(r.error ?? 'Could not create a room.');
  };
  const best = store.profile?.totals.bestHeight ?? store.guestBest;
  return (
    <div class="screen center">
      <FeltBG />
      <Panel class="narrow pop setup" title={climb ? 'UNLIMITED CLIMB' : 'NEW ROOM'}>
        {climb && <p class="muted">Solo. Every rep you finish lifts you higher — from the park to deep space. Your best: <b>{best}</b></p>}
        <label>EXERCISE</label>
        <ExercisePick value={exercise} onChange={setExercise} />
        <label>HEARTS</label>
        <Stepper value={hearts} min={1} max={5} onChange={setHearts} render={(n) => <Hearts n={n} max={n} size={18} />} />
        {!climb && <><label>MAX PLAYERS</label><Stepper value={maxPlayers} min={2} max={MAX_PLAYERS} onChange={setMax} /></>}
        {climb && <ol class="zones small">{[...ZONES].reverse().map(z => <li key={z.at} class={best >= z.at ? 'reached' : ''}><span>{z.name}</span><b>{z.at}</b></li>)}</ol>}
        {err && <div class="err">{err}</div>}
        <div class="row">
          <Btn color="slate" onClick={() => navigate('/')}>BACK</Btn>
          <Btn color={climb ? 'purple' : 'red'} size="lg" disabled={busy} onClick={create}>{climb ? 'LET\'S CLIMB' : 'CREATE'}</Btn>
        </div>
        {!climb && <p class="muted small">Once the game starts, nobody can pause it. That's the point.</p>}
      </Panel>
    </div>
  );
}

function lockHint(u: string) {
  const sr = STREAK_REWARDS.find(r => r.unlock === u);
  if (sr) return `Hit your weekly goal ${sr.weeks} week${sr.weeks > 1 ? 's' : ''} in a row`;
  if (CREW_REWARDS.includes(u)) return 'Crew weekly reward';
  return 'Locked';
}

export function Customizer({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [c, setC] = useState<Character>(displayChar());
  const [tab, setTab] = useState<'ears' | 'body' | 'hat' | 'plate'>('ears');
  const [hint, setHint] = useState('');
  const unlocked = unlockedSet();
  const tables = { ears: EARS, body: BODIES, hat: HATS, plate: PLATES } as Record<string, Record<string, { name: string }>>;
  const pick = (id: string) => {
    const key = `${tab}:${id}`;
    if (!unlocked.has(key)) { setHint(`${tables[tab][id].name}: ${lockHint(key)}`); return; }
    setHint('');
    setC({ ...c, [tab]: id });
  };
  return (
    <Modal onClose={onClose} class="customizer">
      <div class="cust-preview">
        <Critter char={c} size={96} anim="bounce" />
        <Nameplate plate={c.plate}>{displayName()}</Nameplate>
      </div>
      <div class="seg tabs">
        {(['ears', 'body', 'hat', 'plate'] as const).map(t => (
          <button key={t} class={tab === t ? 'on' : ''} onClick={() => { setTab(t); setHint(''); }}>
            {t === 'ears' ? 'CRITTER' : t === 'body' ? 'COLOR' : t === 'hat' ? 'HEADWEAR' : 'PLATE'}
          </button>
        ))}
      </div>
      <div class="opts">
        {Object.keys(tables[tab]).map(id => {
          const locked = !unlocked.has(`${tab}:${id}`);
          const preview = { ...c, [tab]: id } as Character;
          return (
            <button key={id} class={`opt ${c[tab] === id ? 'on' : ''} ${locked ? 'locked' : ''}`} onClick={() => pick(id)}>
              {tab === 'plate' ? <Nameplate plate={id} small>{tables[tab][id].name}</Nameplate> : <Critter char={preview} size={40} />}
              {tab !== 'plate' && <span>{tables[tab][id].name}</span>}
              {locked && <span class="lock">🔒</span>}
            </button>
          );
        })}
      </div>
      {hint && <div class="hint">{hint}</div>}
      {!s.profile && <p class="muted small">Guests get the starter set. Join the Club to unlock more with weekly goals and Crew rewards.</p>}
      <div class="row">
        <Btn color="slate" onClick={onClose}>CANCEL</Btn>
        <Btn color="gold" onClick={async () => { await saveChar(c); onClose(); }}>SAVE</Btn>
      </div>
    </Modal>
  );
}
