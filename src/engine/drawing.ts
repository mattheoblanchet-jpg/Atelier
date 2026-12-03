// Rendu des dessins à main levée : 9 pinceaux sensibles à la pression et à l'inclinaison
// (Apple Pencil), tracé animé. Utilisé à l'identique par l'aperçu, l'export et le trait en cours.

import type { BrushId, Drawing, Stroke } from '../types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export const BRUSHES: { id: BrushId; name: string; size: number; opacity: number; help: string }[] = [
  { id: 'pen', name: 'Stylo', size: 8, opacity: 1, help: 'Trait net, plus épais quand tu appuies' },
  { id: 'marker', name: 'Feutre', size: 12, opacity: 1, help: 'Épaisseur régulière, bien couvrant' },
  { id: 'highlighter', name: 'Surligneur', size: 26, opacity: 0.4, help: 'Large et transparent, pour entourer ou souligner' },
  { id: 'neon', name: 'Néon', size: 10, opacity: 1, help: 'Trait lumineux qui brille' },
  { id: 'pencil', name: 'Crayon', size: 6, opacity: 0.9, help: 'Grain du papier · penche le Pencil pour ombrer' },
  { id: 'brush', name: 'Pinceau', size: 22, opacity: 0.95, help: 'Très sensible à la pression, traces de poils' },
  { id: 'airbrush', name: 'Aérographe', size: 40, opacity: 0.6, help: 'Bombe de peinture douce' },
  { id: 'calligraphy', name: 'Calligraphie', size: 16, opacity: 1, help: 'Plume biseautée : pleins et déliés' },
  { id: 'eraser', name: 'Gomme', size: 30, opacity: 1, help: 'Efface les traits en dessous' },
];

export const DRAW_COLORS = ['#ffffff', '#111111', '#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#00c7be', '#0a84ff', '#5e5ce6', '#ff2d92', '#a2845e', '#8e8e93'];

/** Nombre de valeurs par point dans Stroke.pts. */
export const PT = 4;

/** Clip en cours de modification : toujours affiché en entier (pas de tracé animé). */
let editingId: string | null = null;
export const setDrawingEditing = (id: string | null) => void (editingId = id);
export const isDrawingEditing = (id: string) => editingId === id;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface P {
  x: number;
  y: number;
  p: number;
  tilt: number;
}

/** Points en pixels, éventuellement coupés à une longueur (tracé animé). */
function pixelPoints(s: Stroke, W: number, H: number, maxLen = Infinity): P[] {
  const out: P[] = [];
  let len = 0;
  for (let i = 0; i < s.pts.length; i += PT) {
    const pt = { x: s.pts[i] * W, y: s.pts[i + 1] * H, p: s.pts[i + 2], tilt: s.pts[i + 3] ?? 1 };
    if (out.length) {
      const prev = out[out.length - 1];
      const d = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      if (len + d > maxLen) {
        const k = (maxLen - len) / d;
        out.push({ x: prev.x + (pt.x - prev.x) * k, y: prev.y + (pt.y - prev.y) * k, p: prev.p + (pt.p - prev.p) * k, tilt: pt.tilt });
        return out;
      }
      len += d;
    }
    out.push(pt);
  }
  return out;
}

export function strokeLength(s: Stroke, W: number, H: number) {
  let len = 0;
  for (let i = PT; i < s.pts.length; i += PT) len += Math.hypot((s.pts[i] - s.pts[i - PT]) * W, (s.pts[i + 1] - s.pts[i + 1 - PT]) * H);
  return Math.max(len, 2);
}

/** Chemin lissé (courbes passant par les milieux) : traits d'épaisseur constante. */
function smoothPath(ctx: Ctx, pts: P[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) {
    ctx.lineTo(pts[0].x + 0.01, pts[0].y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

/** Trait à épaisseur variable : segments arrondis dont l'épaisseur suit la pression. */
function variableStroke(ctx: Ctx, pts: P[], width: (p: P) => number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(0.3, width(pts[0]) / 2), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Points intermédiaires pour éviter les « perles » quand la pression varie vite.
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const wa = width(a);
    const wb = width(b);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.min(12, Math.ceil(Math.abs(wb - wa) / 1.5), Math.ceil(d / 6)));
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      ctx.lineWidth = Math.max(0.3, wa + (wb - wa) * (t0 + t1) / 2);
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0);
      ctx.lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
      ctx.stroke();
    }
  }
}

/** Parcourt le trait à pas réguliers (pour les pinceaux à tampons). */
function walk(pts: P[], step: number, fn: (x: number, y: number, p: number, tilt: number, angle: number) => void) {
  if (pts.length === 1) {
    fn(pts[0].x, pts[0].y, pts[0].p, pts[0].tilt, 0);
    return;
  }
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    let t = carry;
    while (t <= d) {
      const k = d ? t / d : 0;
      fn(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.p + (b.p - a.p) * k, a.tilt + (b.tilt - a.tilt) * k, ang);
      t += step;
    }
    carry = t - d;
  }
}

const spriteCache = new Map<string, AnyCanvas>();
function airSprite(color: string) {
  let s = spriteCache.get(color);
  if (!s) {
    s = makeCanvas(64, 64);
    const c = s.getContext('2d') as Ctx;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, color);
    g.addColorStop(0.45, color + 'aa');
    g.addColorStop(1, color + '00');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    spriteCache.set(color, s);
  }
  return s;
}

const hex6 = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map((x) => x + x).join('') : '#ffffff');

let scratch: AnyCanvas | null = null;
function getScratch(W: number, H: number) {
  if (!scratch || scratch.width !== W || scratch.height !== H) scratch = makeCanvas(W, H);
  const c = scratch.getContext('2d') as Ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.shadowBlur = 0;
  c.clearRect(0, 0, W, H);
  return { canvas: scratch, ctx: c };
}

/** Dessine un trait (entier ou coupé à `maxLen` pixels) sur `ctx`, de taille W×H. */
export function drawStroke(ctx: Ctx, s: Stroke, W: number, H: number, maxLen = Infinity, preview = false) {
  const pts = pixelPoints(s, W, H, maxLen);
  if (!pts.length) return;
  const u = Math.min(W, H) / 1080;
  const size = s.size * u;
  const color = hex6(s.color);
  const op = Math.max(0.02, Math.min(1, s.opacity));
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  switch (s.brush) {
    case 'pen': {
      const target = op < 1 ? getScratch(W, H) : null;
      const c = target?.ctx ?? ctx;
      c.strokeStyle = color;
      c.fillStyle = color;
      variableStroke(c, pts, (q) => size * (0.18 + 0.82 * q.p));
      if (target) {
        ctx.globalAlpha = op;
        ctx.drawImage(target.canvas, 0, 0);
      }
      break;
    }
    case 'marker':
    case 'highlighter': {
      const hl = s.brush === 'highlighter';
      ctx.globalAlpha = op;
      ctx.lineCap = hl ? 'square' : 'round';
      ctx.lineJoin = 'round';
      const avgP = pts.reduce((a, q) => a + q.p, 0) / pts.length;
      ctx.lineWidth = Math.max(0.5, size * (hl ? 1 : 0.85 + 0.3 * avgP));
      smoothPath(ctx, pts);
      ctx.stroke();
      break;
    }
    case 'neon': {
      ctx.globalAlpha = op;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = color;
      ctx.shadowBlur = size * 2.2;
      ctx.lineWidth = size;
      smoothPath(ctx, pts);
      ctx.stroke();
      ctx.stroke();
      ctx.shadowBlur = size * 0.6;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(0.5, size * 0.38);
      ctx.stroke();
      break;
    }
    case 'pencil': {
      const r = rng(s.seed);
      const step = Math.max(0.6, 0.9 * u);
      walk(pts, step, (x, y, p, tilt) => {
        // Pencil penché : mine plus large et plus légère (ombrage).
        const flat = 1 - tilt;
        const rad = Math.max(0.6, size * 0.5 * (0.45 + 0.55 * p) * (1 + flat * 2.4));
        const dots = Math.ceil(2 + rad * 1.1);
        const dot = Math.max(0.7, u * 1.1);
        for (let k = 0; k < dots; k++) {
          const a = r() * Math.PI * 2;
          const d = Math.sqrt(r()) * rad;
          ctx.globalAlpha = op * (0.18 + 0.62 * p) * (1 - flat * 0.55) * (0.4 + r() * 0.6);
          ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, dot, dot);
        }
      });
      break;
    }
    case 'brush': {
      const { canvas, ctx: c } = getScratch(W, H);
      c.strokeStyle = color;
      c.fillStyle = color;
      const w = (q: P) => size * (0.06 + 1.25 * Math.pow(q.p, 1.3));
      variableStroke(c, pts, w);
      // Traces de poils : fines stries retirées dans la peinture.
      if (pts.length > 1) {
        const r = rng(s.seed);
        c.globalCompositeOperation = 'destination-out';
        c.lineCap = 'round';
        const bristles = 7;
        for (let j = 0; j < bristles; j++) {
          const off = (j / (bristles - 1) - 0.5) * 0.9;
          c.globalAlpha = 0.15 + r() * 0.35;
          c.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(0, i - 1)];
            const b = pts[Math.min(pts.length - 1, i + 1)];
            const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
            const ww = w(pts[i]);
            const x = pts[i].x + Math.cos(ang) * off * ww;
            const y = pts[i].y + Math.sin(ang) * off * ww;
            if (i) c.lineTo(x, y);
            else c.moveTo(x, y);
          }
          c.lineWidth = Math.max(0.4, size * 0.05 * (0.5 + r()));
          c.stroke();
        }
      }
      ctx.globalAlpha = op;
      ctx.drawImage(canvas, 0, 0);
      break;
    }
    case 'airbrush': {
      const spr = airSprite(color);
      walk(pts, Math.max(1, size * 0.12), (x, y, p) => {
        const rad = size * (0.55 + 0.45 * p);
        ctx.globalAlpha = op * 0.09 * (0.35 + 0.65 * p);
        ctx.drawImage(spr, x - rad, y - rad, rad * 2, rad * 2);
      });
      break;
    }
    case 'calligraphy': {
      const target = op < 1 ? getScratch(W, H) : null;
      const c = target?.ctx ?? ctx;
      c.fillStyle = color;
      const ang = -Math.PI / 4;
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);
      const half = (q: P) => (size * (0.35 + 0.85 * q.p)) / 2;
      if (pts.length === 1) {
        const h = half(pts[0]);
        c.beginPath();
        c.moveTo(pts[0].x - nx * h, pts[0].y - ny * h);
        c.lineTo(pts[0].x + nx * h, pts[0].y + ny * h);
        c.lineWidth = Math.max(1, size * 0.12);
        c.strokeStyle = color;
        c.stroke();
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const ha = half(a);
        const hb = half(b);
        c.beginPath();
        c.moveTo(a.x - nx * ha, a.y - ny * ha);
        c.lineTo(a.x + nx * ha, a.y + ny * ha);
        c.lineTo(b.x + nx * hb, b.y + ny * hb);
        c.lineTo(b.x - nx * hb, b.y - ny * hb);
        c.closePath();
        c.fill();
        // Recouvrement léger : pas de fissures entre segments.
        c.lineWidth = Math.max(0.6, u * 0.8);
        c.strokeStyle = color;
        c.stroke();
      }
      if (target) {
        ctx.globalAlpha = op;
        ctx.drawImage(target.canvas, 0, 0);
      }
      break;
    }
    case 'eraser': {
      if (preview) {
        // Dans le calque du trait en cours, on montre la gomme en blanc translucide.
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = '#ffffff';
      } else ctx.globalCompositeOperation = 'destination-out';
      variableStroke(ctx, pts, (q) => size * (0.55 + 0.45 * q.p));
      break;
    }
  }
  ctx.restore();
}

const versions = new WeakMap<Stroke[], number>();
let versionSeq = 0;
function versionOf(strokes: Stroke[]) {
  let v = versions.get(strokes);
  if (v === undefined) {
    v = ++versionSeq;
    versions.set(strokes, v);
  }
  return v;
}

const cache = new Map<string, { canvas: AnyCanvas; key: string }>();

/** Rend tout le dessin à la taille de l'image. `progress` (0..1) pour le tracé animé. */
export function renderDrawing(id: string, d: Drawing, W: number, H: number, progress = 1) {
  const prog = Math.max(0, Math.min(1, progress));
  const key = `${W}x${H}:${versionOf(d.strokes)}:${prog >= 1 ? 1 : Math.round(prog * 1200)}`;
  let entry = cache.get(id);
  if (entry && entry.key === key) return { canvas: entry.canvas, key, w: W, h: H };
  if (!entry || entry.canvas.width !== W || entry.canvas.height !== H) {
    entry = { canvas: makeCanvas(W, H), key: '' };
    cache.set(id, entry);
  }
  const ctx = entry.canvas.getContext('2d') as Ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (prog >= 1) {
    for (const s of d.strokes) drawStroke(ctx, s, W, H);
  } else {
    const lens = d.strokes.map((s) => (s.brush === 'eraser' ? 0 : strokeLength(s, W, H)));
    let left = lens.reduce((a, b) => a + b, 0) * prog;
    for (let i = 0; i < d.strokes.length && left > 0; i++) {
      const s = d.strokes[i];
      if (s.brush === 'eraser') {
        drawStroke(ctx, s, W, H);
        continue;
      }
      drawStroke(ctx, s, W, H, left >= lens[i] ? Infinity : left);
      left -= lens[i];
    }
  }
  entry.key = key;
  return { canvas: entry.canvas, key, w: W, h: H };
}

export function forgetDrawing(id: string) {
  cache.delete(id);
}
