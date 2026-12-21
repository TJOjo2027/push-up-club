// Shared pixel UI components.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Character } from '../shared/cosmetics';
import { ITEMS, PATCHES, type Rarity } from '../shared/items';
import { type Card, rankLabel } from '../shared/rules';
import { ITEM_ART, critterURL, heartURL, iconURL, suitURL } from './sprites';
import { sfx } from './sound';

type BtnColor = 'red' | 'blue' | 'gold' | 'green' | 'slate' | 'orange' | 'purple';

export function Btn(props: {
  color?: BtnColor; size?: 'sm' | 'md' | 'lg' | 'xl'; onClick?: () => void; disabled?: boolean;
  children: ComponentChildren; class?: string; title?: string; type?: 'button' | 'submit';
}) {
  return (
    <button
      type={props.type ?? 'button'}
      title={props.title}
      class={`btn btn-${props.color ?? 'blue'} btn-${props.size ?? 'md'} ${props.class ?? ''}`}
      disabled={props.disabled}
      onClick={() => { if (!props.disabled) { sfx.click(); props.onClick?.(); } }}
    >
      {props.children}
    </button>
  );
}

export function Panel({ children, class: cls, title }: { children: ComponentChildren; class?: string; title?: ComponentChildren }) {
  return (
    <section class={`panel ${cls ?? ''}`}>
      {title && <h3 class="panel-title">{title}</h3>}
      {children}
    </section>
  );
}

export function Critter({ char, size = 48, anim, class: cls }: { char: Character; size?: number; anim?: 'bounce' | 'work' | 'idle' | 'sad'; class?: string }) {
  return <img class={`critter ${anim ? 'anim-' + anim : ''} ${cls ?? ''}`} src={critterURL(char)} width={size} height={size * 18 / 16} alt="" draggable={false} />;
}

export function Nameplate({ plate, children, small }: { plate: string; children: ComponentChildren; small?: boolean }) {
  return <span class={`plate plate-${plate} ${small ? 'plate-sm' : ''}`}>{children}</span>;
}

export function Hearts({ n, max, size = 18 }: { n: number; max: number; size?: number }) {
  return (
    <span class="hearts">
      {Array.from({ length: max }, (_, i) => (
        <img key={i} src={heartURL(i < n)} width={size} height={size * 8 / 9} alt="" class={i < n ? '' : 'empty'} />
      ))}
    </span>
  );
}

export function PlayingCard({ card, w = 120, class: cls, style }: { card: Card; w?: number; class?: string; style?: Record<string, string | number> }) {
  if (card.s === 'X') {
    return (
      <div class={`pcard joker ${cls ?? ''}`} style={{ '--w': `${w}px`, ...style }}>
        <div class="corner tl"><b>★</b></div>
        <div class="pip"><img class="big" src={iconURL('star')} alt="" /><span class="joker-word">JOKER</span><span class="joker-plus">+15</span></div>
        <div class="corner br"><b>★</b></div>
      </div>
    );
  }
  const r = rankLabel(card.r);
  const red = card.s === 'H' || card.s === 'D';
  const face = card.r >= 11;
  return (
    <div class={`pcard ${red ? 'red' : 'black'} ${cls ?? ''}`} style={{ '--w': `${w}px`, ...style }}>
      <div class="corner tl"><b>{r}</b><img src={suitURL(card.s)} alt="" /></div>
      <div class="pip">
        {face ? <span class="face">{r}<img src={suitURL(card.s)} alt="" /></span> : <img class="big" src={suitURL(card.s)} alt="" />}
      </div>
      <div class="corner br"><b>{r}</b><img src={suitURL(card.s)} alt="" /></div>
    </div>
  );
}

export function CardFan({ cards, w = 130, dealKey }: { cards: Card[]; w?: number; dealKey?: string | number }) {
  const n = cards.length;
  const cw = n > 1 ? Math.round(w * 0.82) : w;
  return (
    <div class="fan" style={{ height: `${Math.round(cw * 1.4) + 16}px`, width: `${cw + (n - 1) * cw * 0.55}px` }} key={dealKey}>
      {cards.map((c, i) => (
        <PlayingCard key={i} card={c} w={cw} class="dealt" style={{
          left: `${i * cw * 0.55}px`, '--rot': `${(i - (n - 1) / 2) * 7}deg`, animationDelay: `${i * 140}ms, ${i * 140 + 500}ms`, zIndex: i,
        }} />
      ))}
    </div>
  );
}

export function rarityOf(id: string, kind: 'item' | 'patch'): Rarity | 'patch' | 'stands' {
  if (kind === 'patch') return 'patch';
  const d = ITEMS[id];
  return d?.kind === 'stands' ? 'stands' : d?.rarity ?? 'common';
}

export function ItemTile({ id, kind = 'item', size = 56, onClick, dim, price }: { id: string; kind?: 'item' | 'patch'; size?: number; onClick?: () => void; dim?: boolean; price?: number }) {
  const art = ITEM_ART[id] ?? { text: '?' };
  const r = rarityOf(id, kind);
  const name = kind === 'patch' ? PATCHES[id]?.name : ITEMS[id]?.name;
  return (
    <button type="button" class={`tile r-${r} ${dim ? 'dim' : ''} ${onClick ? 'clickable' : ''}`} style={{ '--s': `${size}px` }} onClick={onClick} title={name} disabled={!onClick}>
      {art.icon && <img src={iconURL(art.icon)} alt="" class={art.text ? 'with-text' : ''} />}
      {art.text && <span class={`tile-text ${art.icon ? 'tile-over' : ''}`}>{art.text}</span>}
      {price !== undefined && <span class="tile-price">{price}</span>}
    </button>
  );
}

export function itemKindLabel(id: string, kind: 'item' | 'patch') {
  if (kind === 'patch') return 'PATCH · lasts all game';
  const d = ITEMS[id];
  const k = d.kind === 'boost' ? 'BOOST' : d.kind === 'prank' ? 'PRANK' : d.kind === 'cramp' ? 'CRAMP' : 'FROM THE STANDS';
  return d.kind === 'stands' ? k : `${k} · ${d.rarity.toUpperCase()}`;
}

export function Modal({ children, onClose, class: cls }: { children: ComponentChildren; onClose?: () => void; class?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div class={`modal panel pop ${cls ?? ''}`}>{children}</div>
    </div>
  );
}

const ALL_ITEMS = Object.keys(ITEMS).filter(id => ITEMS[id].kind !== 'stands');

/** The capsule-machine spin: a reel of tiles that lands on the prize. */
export function SpinReel({ id, kind, rarity, converted, onClose }: { id: string; kind: 'item' | 'patch'; rarity: Rarity; converted?: boolean; onClose: () => void }) {
  const strip = useMemo(() => {
    const s = Array.from({ length: 22 }, () => ({ id: ALL_ITEMS[Math.floor(Math.random() * ALL_ITEMS.length)], kind: 'item' as const }));
    s[18] = { id, kind } as any;
    return s;
  }, [id, kind]);
  const [landed, setLanded] = useState(false);
  const win = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  useEffect(() => {
    const w = win.current?.clientWidth ?? 300;
    requestAnimationFrame(() => requestAnimationFrame(() => setX(-(18 * 72) + (w / 2 - 32 - 10))));
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const step = () => { sfx.spinTick(); i++; if (i < 18) t = setTimeout(step, 40 + i * i * 2.6); };
    step();
    const done = setTimeout(() => { setLanded(true); sfx.reveal(rarity); }, 1750);
    const auto = setTimeout(onClose, 4200);
    return () => { clearTimeout(t); clearTimeout(done); clearTimeout(auto); };
  }, []);
  const name = kind === 'patch' ? PATCHES[id].name : ITEMS[id].name;
  const desc = kind === 'patch' ? PATCHES[id].desc : ITEMS[id].desc;
  return (
    <div class="spin-pop panel pop" onClick={() => { if (landed) onClose(); }}>
      <div class="spin-title">{landed ? 'YOU GOT' : 'SPINNING…'}</div>
      <div class="reel-window" ref={win}>
        <div class="reel-marker" />
        <div class={`reel ${landed ? 'landed' : ''}`} style={{ transform: `translateX(${x}px)` }}>
          {strip.map((s, i) => <div class="reel-cell" key={i}><ItemTile id={s.id} kind={s.kind} size={64} /></div>)}
        </div>
      </div>
      {landed && (
        <div class={`spin-result pop r-text-${kind === 'patch' ? 'patch' : rarity}`}>
          <div class="rays" />
          <h2>{name}</h2>
          <div class="kind-tag">{itemKindLabel(id, kind)}</div>
          <p>{desc}</p>
          {converted && <p class="note">Your slots were full, so it turned into Gains.</p>}
          <div class="muted small">tap to close</div>
        </div>
      )}
    </div>
  );
}

export function CodeTiles({ code }: { code: string }) {
  return <span class="code-tiles">{code.split('').map((c, i) => <span key={i} style={{ animationDelay: `${i * 90}ms` }}>{c}</span>)}</span>;
}

export function Gains({ n }: { n: number }) {
  return <span class="gains"><img src={iconURL('coin')} alt="" />{n}</span>;
}

export function ProgressBar({ value, max, color = 'green', label }: { value: number; max: number; color?: string; label?: ComponentChildren }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div class={`bar bar-${color}`}>
      <div class="bar-fill" style={{ width: `${pct}%` }} />
      {label && <div class="bar-label">{label}</div>}
    </div>
  );
}
