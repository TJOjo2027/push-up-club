// Animated pixel backgrounds: dithered "felt" for menus/games, and the Unlimited climb sky.
import { useEffect, useRef } from 'preact/hooks';
import type { Character } from '../shared/cosmetics';
import { critterCanvas } from './sprites';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16);
const pack = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16); };
const FELT = ['#0a1c1f', '#0e2629', '#123134', '#163c3e', '#1b4848', '#205553'].map(pack);

function useCanvasLoop(scale: number, fps: number, draw: (g: CanvasRenderingContext2D, w: number, h: number, t: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const c = ref.current!;
    const g = c.getContext('2d')!;
    let raf = 0, last = 0;
    const size = () => { c.width = Math.ceil(innerWidth / scale); c.height = Math.ceil(innerHeight / scale); };
    size();
    addEventListener('resize', size);
    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || ts - last < 1000 / fps) return;
      last = ts;
      drawRef.current(g, c.width, c.height, ts / 1000);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, [scale, fps]);
  return ref;
}

export function FeltBG({ hot = 0 }: { hot?: number }) {
  const img = useRef<ImageData | null>(null);
  const ref = useCanvasLoop(6, 15, (g, w, h, t) => {
    if (!img.current || img.current.width !== w || img.current.height !== h) img.current = g.createImageData(w, h);
    const buf = new Uint32Array(img.current.data.buffer);
    const cx = w * (0.5 + 0.3 * Math.sin(t * 0.07)), cy = h * (0.45 + 0.25 * Math.cos(t * 0.05));
    const speed = 1 + hot * 1.5;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        const a = Math.atan2(dy, dx);
        let v = Math.sin(x * 0.07 + t * 0.3 * speed) * 0.3 + Math.sin(y * 0.06 - t * 0.25 * speed) * 0.3
          + Math.sin(d * 0.085 - t * 0.6 * speed + a * 2) * 0.35 + Math.sin((x + y) * 0.03 + t * 0.15) * 0.25;
        v = v * 0.42 + 0.5 - d / (w + h) * 0.6;
        const lvl = Math.max(0, Math.min(FELT.length - 1, Math.floor(v * (FELT.length - 1) + BAYER[(y & 3) * 4 + (x & 3)])));
        buf[y * w + x] = FELT[lvl];
      }
    }
    g.putImageData(img.current, 0, 0);
  });
  return <canvas ref={ref} class="bg-canvas" aria-hidden="true" />;
}

// ---------------- Unlimited climb sky ----------------

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(52);
const STARS = Array.from({ length: 140 }, () => ({ x: R(), y: R(), b: R(), p: R() * 6 }));
const CLOUDS = Array.from({ length: 26 }, () => ({ x: R(), z: 105 + R() * 240, w: 14 + R() * 26, s: 0.3 + R() * 0.7 }));
const BIRDS = Array.from({ length: 9 }, () => ({ x: R(), z: 70 + R() * 140, s: 4 + R() * 6, p: R() * 6 }));
const BUILDINGS = Array.from({ length: 16 }, (_, i) => ({ x: i / 16 + R() * 0.02, w: 0.05 + R() * 0.05, h: 25 + R() * 70, c: R() }));
const SKY = [
  { at: 0, top: [86, 170, 236], bot: [196, 232, 255] },
  { at: 150, top: [62, 140, 220], bot: [158, 208, 255] },
  { at: 300, top: [40, 92, 178], bot: [104, 160, 232] },
  { at: 430, top: [30, 40, 104], bot: [88, 70, 150] },
  { at: 560, top: [10, 12, 38], bot: [28, 22, 66] },
  { at: 900, top: [4, 5, 14], bot: [16, 10, 40] },
];
function skyAt(a: number, k: 'top' | 'bot') {
  let i = 0;
  while (i < SKY.length - 2 && a > SKY[i + 1].at) i++;
  const A = SKY[i], B = SKY[i + 1];
  const t = Math.max(0, Math.min(1, (a - A.at) / (B.at - A.at)));
  return A[k].map((v, j) => Math.round(v + (B[k][j] - v) * t));
}

export function SkyBG({ altitude, char }: { altitude: number; char: Character }) {
  const shown = useRef(0);
  const target = useRef(altitude);
  target.current = altitude;
  const ref = useCanvasLoop(4, 30, (g, w, h, t) => {
    const prev = shown.current;
    shown.current += (target.current - shown.current) * 0.06;
    if (Math.abs(target.current - shown.current) < 0.05) shown.current = target.current;
    const a = shown.current;
    const rising = shown.current - prev > 0.02;
    const feet = Math.round(h * 0.7);
    const K = Math.max(1.3, h / 120);
    const Y = (z: number) => Math.round(feet - (z - a) * K);
    g.imageSmoothingEnabled = false;

    // Sky bands
    const top = skyAt(a + 60, 'top'), bot = skyAt(a, 'bot');
    const bands = 14;
    for (let i = 0; i < bands; i++) {
      const f = i / (bands - 1);
      g.fillStyle = `rgb(${top.map((v, j) => Math.round(v + (bot[j] - v) * f)).join(',')})`;
      g.fillRect(0, Math.floor((i * h) / bands), w, Math.ceil(h / bands) + 1);
    }
    // Stars
    const sa = Math.max(0, Math.min(1, (a - 360) / 220));
    if (sa > 0) {
      for (const s of STARS) {
        const tw = 0.55 + 0.45 * Math.sin(t * 2 + s.p);
        g.globalAlpha = sa * tw * (0.4 + s.b * 0.6);
        g.fillStyle = s.b > 0.85 ? '#ffe9a8' : '#ffffff';
        const y = ((s.y * h + a * 0.15) % h + h) % h;
        g.fillRect(Math.floor(s.x * w), Math.floor(y), s.b > 0.92 ? 2 : 1, 1);
      }
      g.globalAlpha = 1;
    }
    // Aurora
    if (a > 330 && a < 640) {
      for (let k = 0; k < 3; k++) {
        const z = 440 + k * 30;
        g.globalAlpha = 0.25;
        g.fillStyle = k === 1 ? '#9b6cf0' : '#4ff0a8';
        for (let x = 0; x < w; x += 2) g.fillRect(x, Y(z) + Math.round(Math.sin(x * 0.08 + t + k) * 4), 2, 3);
      }
      g.globalAlpha = 1;
    }
    // Moon + planets
    const moonY = Y(850);
    if (moonY > -40 && moonY < h + 40) {
      const mx = Math.round(w * 0.72), r = Math.round(w * 0.12);
      g.fillStyle = '#d9d6cf';
      for (let dy = -r; dy <= r; dy++) { const dx = Math.round(Math.sqrt(r * r - dy * dy)); g.fillRect(mx - dx, moonY + dy, dx * 2, 1); }
      g.fillStyle = '#b4b0a6';
      for (const [cx, cy, cr] of [[-0.3, -0.2, 0.22], [0.35, 0.1, 0.15], [-0.05, 0.45, 0.12]]) {
        const rr = Math.round(r * cr);
        for (let dy = -rr; dy <= rr; dy++) { const dx = Math.round(Math.sqrt(rr * rr - dy * dy)); g.fillRect(mx + Math.round(cx * r) - dx, moonY + Math.round(cy * r) + dy, dx * 2, 1); }
      }
    }
    const planetY = Y(1180);
    if (planetY > -40 && planetY < h + 40) {
      const px = Math.round(w * 0.28), r = Math.round(w * 0.09);
      g.fillStyle = '#e0884a';
      for (let dy = -r; dy <= r; dy++) { const dx = Math.round(Math.sqrt(r * r - dy * dy)); g.fillRect(px - dx, planetY + dy, dx * 2, 1); }
      g.fillStyle = '#f5d28a';
      g.fillRect(px - r * 2, planetY, r * 4, 2);
    }
    // Satellite
    const satY = Y(640);
    if (satY > -10 && satY < h + 10) {
      const sx = Math.round(((t * 4) % (w + 30)) - 15);
      g.fillStyle = '#3a8dde'; g.fillRect(sx - 6, satY, 4, 3); g.fillRect(sx + 4, satY, 4, 3);
      g.fillStyle = '#c9ced8'; g.fillRect(sx - 2, satY - 1, 6, 5);
    }
    // Plane
    const planeY = Y(285);
    if (planeY > -10 && planeY < h + 10) {
      const px = Math.round(w + 20 - ((t * 9) % (w + 60)));
      g.fillStyle = '#f2f2f2'; g.fillRect(px, planeY, 12, 3); g.fillRect(px + 4, planeY - 3, 3, 9); g.fillRect(px + 10, planeY - 3, 2, 3);
      g.fillStyle = '#ef4a3c'; g.fillRect(px + 1, planeY + 1, 10, 1);
    }
    // Balloon
    const balY = Y(190);
    if (balY > -20 && balY < h + 20) {
      const bx = Math.round(w * 0.2 + Math.sin(t * 0.3) * 6);
      g.fillStyle = '#ef4a3c'; g.fillRect(bx - 5, balY - 12, 10, 9); g.fillRect(bx - 4, balY - 13, 8, 11);
      g.fillStyle = '#ffd23f'; g.fillRect(bx - 1, balY - 13, 2, 11);
      g.fillStyle = '#8a5a2b'; g.fillRect(bx - 2, balY, 4, 3);
    }
    // Clouds
    for (const c of CLOUDS) {
      const y = Y(c.z);
      if (y < -20 || y > h + 20) continue;
      const x = Math.round((((c.x * (w + 60) + t * c.s * 3) % (w + 60)) + w + 60) % (w + 60) - 30);
      const cw = Math.round(c.w);
      g.fillStyle = '#ffffff';
      g.fillRect(x, y - 3, cw, 5);
      g.fillRect(x + 3, y - 6, Math.round(cw * 0.45), 4);
      g.fillRect(x + Math.round(cw * 0.4), y - 8, Math.round(cw * 0.35), 6);
      g.fillStyle = '#d8e6f3';
      g.fillRect(x + 1, y + 1, cw - 2, 2);
    }
    // Birds
    g.fillStyle = '#26314a';
    for (const b of BIRDS) {
      const y = Y(b.z);
      if (y < -5 || y > h + 5) continue;
      const x = Math.round((((b.x * (w + 20) + t * b.s) % (w + 20)) + w + 20) % (w + 20) - 10);
      const up = Math.sin(t * 8 + b.p) > 0;
      g.fillRect(x, y, 1, 1); g.fillRect(x + 4, y, 1, 1); g.fillRect(x + 2, y + 1, 1, 1);
      g.fillRect(x + 1, up ? y - 1 : y + 1, 1, 1); g.fillRect(x + 3, up ? y - 1 : y + 1, 1, 1);
    }
    // City + ground
    const gy = Y(0);
    if (gy < h + 120 * K) {
      for (const b of BUILDINGS) {
        const top = Y(b.h);
        const x = Math.round(b.x * w), bw = Math.max(6, Math.round(b.w * w));
        g.fillStyle = b.c > 0.5 ? '#5b6b8c' : '#6f7fa0';
        g.fillRect(x, top, bw, gy - top);
        g.fillStyle = '#ffe9a0';
        for (let wy = top + 3; wy < gy - 3; wy += 5) for (let wx = x + 2; wx < x + bw - 2; wx += 4) if ((wx * 7 + wy * 13) % 5 > 1) g.fillRect(wx, wy, 2, 2);
      }
    }
    if (gy < h) {
      g.fillStyle = '#4a9c4e'; g.fillRect(0, gy, w, h - gy);
      g.fillStyle = '#7fd36b'; g.fillRect(0, gy, w, 2);
      g.fillStyle = '#3b7f40';
      for (let x = 0; x < w; x += 3) if ((x * 37) % 7 < 3) g.fillRect(x, gy + 3 + ((x * 11) % 6), 1, 1);
      for (const tx of [0.12, 0.85, 0.93]) {
        const x = Math.round(tx * w);
        g.fillStyle = '#7a522c'; g.fillRect(x, gy - 9, 3, 9);
        g.fillStyle = '#2f8f4a'; g.fillRect(x - 5, gy - 19, 13, 10); g.fillRect(x - 3, gy - 22, 9, 3);
        g.fillStyle = '#4cc36a'; g.fillRect(x - 3, gy - 18, 4, 3);
      }
    }
    // Lift pad + critter
    const cx = Math.round(w / 2);
    const bob = rising ? Math.round(Math.sin(t * 20)) : 0;
    if (a > 1) {
      g.fillStyle = '#7d55cf'; g.fillRect(cx - 12, feet, 24, 3);
      g.fillStyle = '#b48cff'; g.fillRect(cx - 12, feet, 24, 1);
      g.fillStyle = '#3d2a6e'; g.fillRect(cx - 9, feet + 3, 18, 2);
      const fl = rising ? 5 + Math.round(Math.random() * 3) : 2;
      g.fillStyle = '#ffd23f'; g.fillRect(cx - 7, feet + 5, 3, fl); g.fillRect(cx + 4, feet + 5, 3, fl);
      g.fillStyle = '#f08a24'; g.fillRect(cx - 7, feet + 5 + fl, 3, 2); g.fillRect(cx + 4, feet + 5 + fl, 3, 2);
    }
    g.drawImage(critterCanvas(char), cx - 8, feet - 18 + bob);
  });
  return <canvas ref={ref} class="bg-canvas" aria-hidden="true" />;
}
