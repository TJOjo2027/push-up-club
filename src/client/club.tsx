// The Club (account), Crews and the leaderboard.
import { useEffect, useState } from 'preact/hooks';
import { PINS, type Character } from '../shared/cosmetics';
import { WEEKLY_GOAL, zoneAt } from '../shared/rules';
import { FeltBG } from './bg';
import { Btn, Critter, Nameplate, Panel, ProgressBar } from './ui';
import { Customizer } from './home';
import { api, navigate, refreshProfile, setSession, store, useStore, type Profile } from './store';

function Shell({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <div class="screen page">
      <FeltBG />
      <div class="page-inner">
        <header class="page-head">
          <Btn size="sm" color="slate" onClick={() => navigate('/')}>← HOME</Btn>
          <h1 class="page-title">{title}</h1>
        </header>
        {children}
      </div>
    </div>
  );
}

function Auth() {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [u, setU] = useState(store.name.replace(/[^A-Za-z0-9_]/g, ''));
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const r = await api<{ token?: string; profile?: Profile; error?: string }>(`/api/${mode}`, { username: u, password: p, char: store.char });
    setBusy(false);
    if (r.token && r.profile) setSession(r.token, r.profile); else setErr(r.error ?? 'Something went wrong');
  };
  return (
    <Panel class="narrow pop">
      <div class="seg tabs">
        <button class={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>JOIN THE CLUB</button>
        <button class={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>SIGN IN</button>
      </div>
      <p class="muted">An account keeps your lifetime reps, weekly streak, Crew and unlocks. Guests can still play any time.</p>
      <form class="auth" onSubmit={submit}>
        <input class="text-input" placeholder="Username" autoComplete="username" maxLength={14} value={u} onInput={(e) => setU((e.target as HTMLInputElement).value)} />
        <input class="text-input" type="password" placeholder="Password (6+ characters)" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={p} onInput={(e) => setP((e.target as HTMLInputElement).value)} />
        {err && <div class="err">{err}</div>}
        <Btn type="submit" color="red" size="lg" disabled={busy || !u || !p}>{mode === 'signup' ? 'JOIN' : 'SIGN IN'}</Btn>
      </form>
      <p class="muted small">No email needed. Forgot your password? Ask whoever runs the site to reset it.</p>
    </Panel>
  );
}

export function ClubScreen() {
  const s = useStore();
  const [custom, setCustom] = useState(false);
  useEffect(() => { refreshProfile(); }, []);
  if (!s.profile) return <Shell title="THE CLUB"><Auth /></Shell>;
  const pr = s.profile;
  const pct = pr.week.pushups / WEEKLY_GOAL;
  return (
    <Shell title="MY CLUB">
      <Panel class="profile-card pop">
        <button class="me-critter" onClick={() => setCustom(true)}><Critter char={pr.char} size={88} anim="bounce" /><span class="edit">EDIT</span></button>
        <Nameplate plate={pr.char.plate}>{pr.username}</Nameplate>
        <div class="streak">
          <span class={`flame ${pr.streak.current > 0 ? 'lit' : ''}`}>🔥</span>
          <b>{pr.streak.current}</b> WEEK STREAK
          <span class="muted small">best {pr.streak.longest}</span>
        </div>
      </Panel>
      <Panel title="THIS WEEK">
        <ProgressBar value={pr.week.pushups} max={pr.week.goal} color={pct >= 1 ? 'gold' : 'green'} label={`${pr.week.pushups} / ${pr.week.goal} PUSH-UPS`} />
        <p class="muted small">{pct >= 1 ? 'Goal hit! Your streak is safe this week.' : `${pr.week.goal - pr.week.pushups} to go. Weeks reset Monday at midnight (Central).`}
          {pr.week.situps > 0 && ` · ${pr.week.situps} sit-ups`}</p>
        {pr.nextStreakReward && <p class="small">Next streak reward: <b>{pr.nextStreakReward.label}</b> at {pr.nextStreakReward.weeks} weeks</p>}
      </Panel>
      <Panel title="LIFETIME">
        <div class="stats">
          <div><b>{pr.totals.pushups.toLocaleString()}</b><span>PUSH-UPS</span></div>
          <div><b>{pr.totals.situps.toLocaleString()}</b><span>SIT-UPS</span></div>
          <div><b>{pr.totals.wins}</b><span>WINS</span></div>
          <div><b>{pr.totals.games}</b><span>GAMES</span></div>
          <div><b>{pr.totals.bestHeight}</b><span>BEST CLIMB · {zoneAt(pr.totals.bestHeight).name}</span></div>
        </div>
      </Panel>
      <Panel title="PINS">
        <div class="pins">
          {Object.entries(PINS).map(([id, d]) => {
            const got = pr.pins.some(p => p.id === id);
            return <div key={id} class={`pin ${got ? 'got' : ''}`} title={d.desc}><span class="pin-badge">★</span><b>{d.name}</b><small>{d.desc}</small></div>;
          })}
        </div>
      </Panel>
      <div class="row">
        <Btn color="blue" onClick={() => navigate('/crew')}>{pr.crew ? 'MY CREW' : 'JOIN A CREW'}</Btn>
        <Btn color="slate" onClick={async () => { await api('/api/logout', {}); setSession(null, null); }}>SIGN OUT</Btn>
      </div>
      {custom && <Customizer onClose={() => setCustom(false)} />}
    </Shell>
  );
}

export function CrewScreen() {
  const s = useStore();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { refreshProfile(); }, []);
  if (!s.profile) {
    return <Shell title="CREWS"><Panel class="narrow"><p>Crews are for Club members. Sign in to make or join one.</p><Btn color="red" onClick={() => navigate('/club')}>JOIN THE CLUB</Btn></Panel></Shell>;
  }
  const act = async (path: string, body: unknown) => {
    setErr('');
    const r = await api<{ profile?: Profile; error?: string }>(path, body);
    if (r.profile) { store.profile = r.profile; setSession(store.token, r.profile); } else setErr(r.error ?? 'Something went wrong');
  };
  const c = s.profile.crew;
  if (!c) {
    return (
      <Shell title="CREWS">
        <Panel title="WHAT'S A CREW?">
          <p>A Crew pools its push-ups every week. Goal: <b>1,000 per member</b>. Hit it together — and get your own 500 — to unlock that week's Crew reward.</p>
        </Panel>
        <Panel title="JOIN A CREW">
          <form class="join" onSubmit={(e) => { e.preventDefault(); act('/api/crew/join', { code }); }}>
            <input class="code-input" maxLength={5} placeholder="CODE" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z]/g, ''))} />
            <Btn type="submit" color="blue" disabled={code.length !== 5}>JOIN</Btn>
          </form>
        </Panel>
        <Panel title="START A CREW">
          <form class="join" onSubmit={(e) => { e.preventDefault(); act('/api/crew/create', { name }); }}>
            <input class="text-input" maxLength={20} placeholder="Crew name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            <Btn type="submit" color="red" disabled={name.trim().length < 2}>CREATE</Btn>
          </form>
        </Panel>
        {err && <div class="err">{err}</div>}
      </Shell>
    );
  }
  return (
    <Shell title={c.name.toUpperCase()}>
      <Panel class="pop">
        <div class="crew-code">
          <span class="eyebrow">CREW CODE</span>
          <b>{c.code}</b>
          <Btn size="sm" color="slate" onClick={async () => { try { await navigator.clipboard.writeText(c.code); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* */ } }}>{copied ? 'COPIED' : 'COPY'}</Btn>
        </div>
        <ProgressBar value={c.total} max={c.target} color={c.total >= c.target ? 'gold' : 'blue'} label={`${c.total.toLocaleString()} / ${c.target.toLocaleString()} THIS WEEK`} />
        <p class="small">{c.claimed ? 'Goal hit — reward collected!' : c.reward ? <>This week's reward: <b>{c.reward}</b> (you need 500 of your own too)</> : 'You own every Crew reward. Legend.'}</p>
      </Panel>
      <Panel title="MEMBERS">
        <ul class="board">
          {c.members.map((m, i) => (
            <li key={m.username}><span class="rank">#{i + 1}</span><Critter char={m.char} size={28} /><Nameplate plate={m.char.plate} small>{m.username}</Nameplate>
              <span class="val">{m.week}{m.met && <span class="check"> ✓</span>}</span></li>
          ))}
        </ul>
      </Panel>
      {err && <div class="err">{err}</div>}
      <Btn color="slate" size="sm" onClick={() => { if (confirm('Leave this Crew?')) act('/api/crew/leave', {}); }}>LEAVE CREW</Btn>
    </Shell>
  );
}

type Board = { username: string; char: Character; value: number }[];
interface LB { week: string; boards: Record<'week' | 'pushups' | 'situps' | 'wins' | 'climb' | 'streaks', Board>; crews: { name: string; members: number; total: number; target: number }[] }

const TABS: { id: keyof LB['boards'] | 'crews'; label: string; unit: string }[] = [
  { id: 'week', label: 'THIS WEEK', unit: 'push-ups' }, { id: 'pushups', label: 'PUSH-UPS', unit: '' }, { id: 'situps', label: 'SIT-UPS', unit: '' },
  { id: 'wins', label: 'WINS', unit: '' }, { id: 'climb', label: 'CLIMB', unit: '' }, { id: 'streaks', label: 'STREAKS', unit: 'wks' }, { id: 'crews', label: 'CREWS', unit: '' },
];

export function BoardScreen() {
  useStore();
  const [lb, setLb] = useState<LB | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('week');
  useEffect(() => { api<LB>('/api/leaderboard').then(setLb); }, []);
  const me = store.profile?.username;
  return (
    <Shell title="LEADERBOARD">
      <div class="seg tabs scroll">
        {TABS.map(t => <button key={t.id} class={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <Panel>
        {!lb ? <div class="loading">LOADING<span class="dots" /></div> : tab === 'crews' ? (
          lb.crews.length ? (
            <ul class="board">{lb.crews.map((c, i) => (
              <li key={c.name}><span class="rank">#{i + 1}</span><b class="grow">{c.name}</b><span class="muted small">{c.members} members</span>
                <span class="val">{Math.round((c.total / Math.max(1, c.target)) * 100)}%</span></li>
            ))}</ul>
          ) : <p class="muted">No Crews yet.</p>
        ) : lb.boards[tab].length ? (
          <ul class="board">{lb.boards[tab].map((r, i) => (
            <li key={r.username} class={r.username === me ? 'me' : ''}><span class="rank">#{i + 1}</span><Critter char={r.char} size={28} />
              <Nameplate plate={r.char.plate} small>{r.username}</Nameplate><span class="val">{r.value.toLocaleString()} <small>{TABS.find(t => t.id === tab)!.unit}</small></span></li>
          ))}</ul>
        ) : <p class="muted">Nobody here yet. Go get some reps.</p>}
      </Panel>
      {!store.profile && <p class="muted small center-text">Guests don't show up here — <a href="/club" onClick={(e) => { e.preventDefault(); navigate('/club'); }}>join the Club</a>.</p>}
    </Shell>
  );
}
