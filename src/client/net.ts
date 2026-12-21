// WebSocket connection to a room, with clock sync and auto-reconnect.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ClientMsg, GameEvent, ServerMsg, StateMsg } from '../shared/protocol';
import { displayChar, displayName, store } from './store';

export class RoomConn {
  ws: WebSocket | null = null;
  offset = 0;
  bestRtt = Infinity;
  closed = false;
  retry = 0;
  outbox: { m: ClientMsg; at: number }[] = [];
  needFlush = false;
  timer: ReturnType<typeof setTimeout> | null = null;
  pingTimer: ReturnType<typeof setInterval> | null = null;
  onState: (s: StateMsg) => void = () => {};
  onEvent: (e: GameEvent) => void = () => {};
  onError: (msg: string, fatal: boolean) => void = () => {};
  onStatus: (up: boolean) => void = () => {};

  constructor(public code: string) {}

  connect() {
    if (this.closed) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.ws && this.ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws/room/${this.code}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus(true);
      this.send({ t: 'hello', clientId: store.clientId, name: displayName(), char: displayChar(), token: store.token ?? undefined });
      this.needFlush = true;
      for (let i = 0; i < 5; i++) setTimeout(() => this.ping(), i * 200);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.ping(), 10_000);
    };
    ws.onmessage = (e) => {
      let m: ServerMsg;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'state') {
        if (this.bestRtt === Infinity) this.offset = m.now - Date.now();
        this.onState(m);
        if (this.needFlush && m.you) {
          // Only after the server knows who we are, or a queued DONE would be ignored.
          this.needFlush = false;
          const fresh = this.outbox.filter(o => Date.now() - o.at < 8000);
          this.outbox = [];
          for (const o of fresh) this.send(o.m);
        }
      } else if (m.t === 'pong') {
        const now = Date.now();
        const rtt = now - m.c;
        if (rtt <= this.bestRtt * 1.3 + 15) {
          const est = m.s + rtt / 2 - now;
          this.offset = this.bestRtt === Infinity ? est : this.offset * 0.5 + est * 0.5;
          this.bestRtt = Math.min(this.bestRtt, rtt);
        }
      } else if (m.t === 'event') this.onEvent(m.ev);
      else if (m.t === 'error') {
        this.onError(m.msg, !!m.fatal);
        if (m.fatal) this.close();
      }
    };
    ws.onclose = () => {
      this.onStatus(false);
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      if (this.closed) return;
      const wait = Math.min(3000, 300 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), wait);
    };
  }

  ping() { this.send({ t: 'ping', c: Date.now() }); }
  send(m: ClientMsg) {
    if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(m)); return; }
    if (m.t !== 'ping' && m.t !== 'hello') { this.outbox.push({ m, at: Date.now() }); this.outbox = this.outbox.slice(-5); }
    this.connect();
  }
  get online() { return this.ws?.readyState === 1; }
  now() { return Date.now() + this.offset; }
  close() { this.closed = true; if (this.pingTimer) clearInterval(this.pingTimer); try { this.ws?.close(); } catch { /* */ } }
}

export function useRoom(code: string, handlers: { onEvent: (e: GameEvent) => void; onError: (m: string, fatal: boolean) => void }) {
  const [state, setState] = useState<StateMsg | null>(null);
  const [online, setOnline] = useState(false);
  const conn = useRef<RoomConn | null>(null);
  const h = useRef(handlers);
  h.current = handlers;
  useEffect(() => {
    const c = new RoomConn(code);
    conn.current = c;
    c.onState = setState;
    c.onEvent = (e) => h.current.onEvent(e);
    c.onError = (m, f) => h.current.onError(m, f);
    c.onStatus = setOnline;
    c.connect();
    const wake = () => { if (document.visibilityState === 'visible' && !c.closed) { c.connect(); c.ping(); } };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('focus', wake);
    return () => { c.close(); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); window.removeEventListener('focus', wake); };
  }, [code]);
  return { state, online, conn: conn.current };
}

/** Re-render on an interval (for countdowns). */
export function useTicker(ms = 100) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), ms); return () => clearInterval(t); }, [ms]);
}

/** Keep the screen awake while a game runs. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: any = null;
    let dead = false;
    const get = async () => { try { lock = await (navigator as any).wakeLock.request('screen'); } catch { /* denied */ } };
    get();
    const vis = () => { if (document.visibilityState === 'visible' && !dead) get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; document.removeEventListener('visibilitychange', vis); try { lock?.release(); } catch { /* */ } };
  }, [on]);
}
