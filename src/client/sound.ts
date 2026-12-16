// 8-bit sound effects synthesized with Web Audio (no audio files).
import { store } from './store';

let ac: AudioContext | null = null;
function ctx(): AudioContext | null {
  if (store.muted) return null;
  try {
    if (!ac) ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  } catch { return null; }
}

/** Browsers only allow sound after a tap; call this on the first one. */
export function unlockAudio() { ctx(); }

function tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.07, when = 0, slideTo?: number) {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime + when;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol = 0.06, when = 0) {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime + when;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource();
  const g = a.createGain();
  g.gain.value = vol;
  s.buffer = buf;
  s.connect(g).connect(a.destination);
  s.start(t);
}

export const sfx = {
  click() { tone(720, 0.04, 'square', 0.04); },
  deal() { noise(0.07, 0.09); tone(523, 0.06, 'square', 0.06, 0.03); tone(784, 0.09, 'square', 0.06, 0.09); },
  tick() { tone(1180, 0.03, 'square', 0.035); },
  urgent() { tone(1480, 0.06, 'square', 0.06); },
  done() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.1, 'square', 0.06, i * 0.055)); },
  locked() { tone(196, 0.06, 'square', 0.05); },
  lose() { tone(392, 0.2, 'square', 0.07, 0, 150); tone(196, 0.3, 'triangle', 0.08, 0.16, 90); },
  out() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.16, 'triangle', 0.08, i * 0.13)); },
  spinTick() { tone(700 + Math.random() * 500, 0.025, 'square', 0.035); },
  reveal(r: string) {
    const top = r === 'legendary' ? 6 : r === 'epic' ? 5 : r === 'rare' ? 4 : 3;
    const notes = [523, 659, 784, 1047, 1319, 1568];
    for (let i = 0; i < top; i++) tone(notes[i], 0.12, 'square', 0.06, i * 0.07);
    if (r === 'legendary') noise(0.4, 0.04, 0.4);
  },
  item() { tone(880, 0.05, 'square', 0.05); tone(1320, 0.08, 'square', 0.05, 0.05); },
  pranked() { tone(300, 0.08, 'square', 0.06, 0, 500); tone(500, 0.1, 'square', 0.05, 0.08, 250); },
  water() { [0, 0.12, 0.24].forEach((w, i) => tone(400 + i * 150, 0.12, 'sine', 0.08, w, 900 + i * 150)); },
  overtime() { [659, 659, 880, 659, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.07, i * 0.1)); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.16, 'square', 0.07, i * 0.11)); },
  zone() { tone(330, 0.5, 'triangle', 0.08, 0, 990); tone(660, 0.3, 'square', 0.03, 0.25); },
};
