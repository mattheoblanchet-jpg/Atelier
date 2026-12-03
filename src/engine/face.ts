// Filtres visage façon Snapchat : effets qui suivent la tête (oreilles, lunettes, couronnes…),
// effets animés déclenchés par les expressions (bouche ouverte, sourcils, clin d'œil),
// déformations (gros yeux, grosse tête…), retouche (peau lisse, visage affiné) et maquillage.
// Tout est dessiné à partir de l'instant du clip : l'export est identique à l'aperçu.

import type { FaceFx } from '../types';
import type { FaceData } from '../ai/face';
import { EFFECT_HEADER } from './effects';

export type Pt = [number, number];
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Géométrie d'un visage dans son repère local : origine entre les yeux, largeur du visage = 100, y vers le menton. */
export interface Geo {
  L: (i: number) => Pt;
  /** Haut du front, menton (y local). */
  ft: number;
  chin: number;
  eyeA: Pt;
  eyeB: Pt;
  eyeR: number;
  nose: Pt;
  mouth: Pt;
  mw: number;
  /** Expressions 0..1. */
  open: number;
  blink: number;
  smile: number;
  brow: number;
  pucker: number;
  /** Rotation gauche/droite approximative (-1..1). */
  yaw: number;
  /** Angle de la tête dans l'image (radians) : pour que la gravité reste vers le bas. */
  ang: number;
  /** Indice du visage (0, 1, 2) : varie un peu les animations. */
  n: number;
}

type Draw = (g: CanvasRenderingContext2D, f: Geo, t: number, k: number) => void;

export interface LensDef {
  id: string;
  name: string;
  cat: string;
  icon: string;
  /** Petite consigne (« Ouvre la bouche ! »). */
  hint?: string;
  /** Déformations ajoutées (multipliées par l'intensité). */
  warp?: Partial<Record<WarpKey, number>>;
  /** Retouche ajoutée (lisser, éclat). */
  beauty?: { smooth?: number; glow?: number };
  /** Calque fusionné avec la peau (maquillage, peinture), qui suit les déformations. */
  tint?: Draw;
  /** Stickers par-dessus. */
  draw?: Draw;
}

export type WarpKey = 'eyes' | 'slim' | 'chin' | 'nose' | 'mouth' | 'smile' | 'head';

export interface BeautyPreset {
  id: string;
  name: string;
  icon: string;
  values: Partial<FaceFx>;
}

// ---------- Points du maillage MediaPipe ----------

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const LIPS_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_B = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const LID_A = [33, 246, 161, 160, 159, 158, 157, 173, 133];
const LID_B = [263, 466, 388, 387, 386, 385, 384, 398, 362];
const BROW_A = [46, 53, 52, 65, 55];
const BROW_B = [276, 283, 282, 295, 285];

// ---------- Petits outils de dessin ----------

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (u: number) => 1 - Math.pow(1 - clamp01(u), 3);
const fract = (v: number) => v - Math.floor(v);
const hash = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

function poly(g: Ctx, pts: Pt[], close = true) {
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (close) g.closePath();
}

function ell(g: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
}

function heart(g: Ctx, x: number, y: number, s: number) {
  const k = s / 2;
  g.beginPath();
  g.moveTo(x, y + k * 0.85);
  g.bezierCurveTo(x - k * 1.55, y - k * 0.15, x - k * 0.7, y - k * 1.3, x, y - k * 0.45);
  g.bezierCurveTo(x + k * 0.7, y - k * 1.3, x + k * 1.55, y - k * 0.15, x, y + k * 0.85);
  g.closePath();
}

function star(g: Ctx, x: number, y: number, r: number, n = 5, inner = 0.45, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const rr = i % 2 ? r * inner : r;
    if (i) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

function sparkle(g: Ctx, x: number, y: number, r: number, color = '#ffffff', glow = '#fff6a8') {
  g.save();
  g.shadowColor = glow;
  g.shadowBlur = r * 1.5;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.quadraticCurveTo(x, y, x, y + r);
  g.quadraticCurveTo(x, y, x - r, y);
  g.quadraticCurveTo(x, y, x, y - r);
  g.fill();
  g.restore();
}

function fillGrad(g: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr;
}

/** Direction « vers le bas de l'image » dans le repère du visage. */
const down = (f: Geo): Pt => [Math.sin(f.ang), Math.cos(f.ang)];

function whiskers(g: Ctx, f: Geo, color: string, len = 34) {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.lineCap = 'round';
  const ny = f.nose[1] + 6;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(f.nose[0] + s * 12, ny + i * 3);
      g.quadraticCurveTo(f.nose[0] + s * (12 + len * 0.5), ny - 4 + i * 5, f.nose[0] + s * (12 + len), ny - 6 + i * 8);
      g.stroke();
    }
  }
  g.restore();
}

function animalNose(g: Ctx, f: Geo, color: string, w = 11, h = 8) {
  const [x, y] = f.nose;
  ell(g, x, y - 1, w, h);
  fillGrad(g, x, y - h, x, y + h, [[0, color], [1, shade(color, -0.35)]]);
  g.fill();
  ell(g, x - w * 0.35, y - h * 0.45, w * 0.35, h * 0.25, -0.3);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fill();
}

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k));
  return `rgb(${ch[0]},${ch[1]},${ch[2]})`;
}

function earPair(g: Ctx, f: Geo, draw: (side: number) => void) {
  for (const s of [-1, 1]) {
    g.save();
    g.translate(s * (1 + f.yaw * s * 0.15), 0);
    draw(s);
    g.restore();
  }
}

function glassesFrame(g: Ctx, f: Geo, lens: (x: number, y: number, side: number) => void, frame: string, width = 2.5) {
  g.save();
  g.lineWidth = width;
  g.strokeStyle = frame;
  for (const [e, s] of [[f.eyeA, -1], [f.eyeB, 1]] as [Pt, number][]) lens(e[0], e[1], s);
  // Pont et branches
  g.beginPath();
  g.moveTo(f.eyeA[0] + 15, f.eyeA[1] - 4);
  g.quadraticCurveTo((f.eyeA[0] + f.eyeB[0]) / 2, f.eyeA[1] - 10, f.eyeB[0] - 15, f.eyeB[1] - 4);
  g.moveTo(f.eyeA[0] - 19, f.eyeA[1] - 4);
  g.lineTo(-52, f.eyeA[1] - 2);
  g.moveTo(f.eyeB[0] + 19, f.eyeB[1] - 4);
  g.lineTo(52, f.eyeB[1] - 2);
  g.stroke();
  g.restore();
}

function eyeHoles(g: Ctx, f: Geo, grow = 1.25) {
  for (const ids of [EYE_A, EYE_B]) {
    const pts = ids.map(f.L);
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    poly(g, pts.map(([x, y]) => [cx + (x - cx) * grow, cy + (y - cy) * grow * 1.3] as Pt));
  }
}

function faceOvalPath(g: Ctx, f: Geo, holes = true) {
  g.beginPath();
  poly(g, OVAL.map(f.L));
  if (holes) {
    eyeHoles(g, f, 1.1);
    poly(g, LIPS_OUT.map(f.L));
  }
}

function particles(n: number, t: number, speed: number, fn: (i: number, ph: number, r1: number, r2: number) => void) {
  for (let i = 0; i < n; i++) {
    const ph = fract(t * speed + hash(i + 1));
    fn(i, ph, hash(i * 7.31 + 2), hash(i * 3.17 + 5));
  }
}

// ---------- Maquillage (calque fusionné) ----------

function lipsTint(g: Ctx, f: Geo, color: string, alpha: number) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = Math.min(1, alpha);
  g.fillStyle = color;
  g.beginPath();
  poly(g, LIPS_OUT.map(f.L));
  poly(g, LIPS_IN.map(f.L));
  g.fill('evenodd');
  g.restore();
}

function blushTint(g: Ctx, f: Geo, color: string, alpha: number, r = 17) {
  if (alpha <= 0) return;
  for (const i of [50, 280]) {
    const [x, y] = f.L(i);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, withAlpha(color, Math.min(1, alpha * 0.85)));
    gr.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = gr;
    ell(g, x, y, r, r * 0.8);
    g.fill();
  }
}

function shadowTint(g: Ctx, f: Geo, color: string, alpha: number) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = Math.min(1, alpha);
  for (const [lid, brow] of [[LID_A, BROW_A], [LID_B, BROW_B]]) {
    const l = lid.map(f.L);
    const b = brow.map(f.L);
    const top = l.map(([x, y], i) => {
      const bb = b[Math.min(b.length - 1, Math.round((i / (l.length - 1)) * (b.length - 1)))];
      return [x, y + (bb[1] - y) * 0.55] as Pt;
    });
    const cy = l.reduce((a, p) => a + p[1], 0) / l.length;
    const gr = g.createLinearGradient(0, cy, 0, cy - 8);
    gr.addColorStop(0, color);
    gr.addColorStop(1, withAlpha(color, 0.1));
    g.fillStyle = gr;
    g.beginPath();
    poly(g, [...l, ...top.reverse()]);
    g.fill();
  }
  g.restore();
}

function withAlpha(hex: string, a: number) {
  if (!hex.startsWith('#')) return hex;
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function paintFace(g: Ctx, f: Geo, color: string, alpha: number) {
  g.save();
  const m = g.getTransform();
  g.filter = `blur(${Math.max(1, 3.5 * Math.hypot(m.a, m.b)).toFixed(1)}px)`;
  g.globalAlpha = alpha;
  g.fillStyle = color;
  faceOvalPath(g, f);
  g.fill('evenodd');
  g.restore();
}

function freckles(g: Ctx, f: Geo, alpha: number) {
  g.save();
  g.fillStyle = withAlpha('#8a4b2a', alpha);
  const [nx, ny] = f.nose;
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1;
    const x = nx + side * (6 + hash(i) * 26);
    const y = ny - 10 + hash(i + 50) * 16 - Math.abs(x - nx) * 0.1;
    ell(g, x, y, 0.9 + hash(i + 9) * 0.9, 0.8 + hash(i + 9) * 0.8);
    g.fill();
  }
  g.restore();
}

// ---------- Catalogue ----------

export const FACE_CATS = ['Animaux', 'Accessoires', 'Animés', 'Déformations', 'Maquillage fun'];

export const FACE_LENSES: LensDef[] = [
  // ----- Animaux -----
  {
    id: 'dog', name: 'Chien', cat: 'Animaux', icon: '🐶', hint: 'Ouvre la bouche pour tirer la langue',
    draw: (g, f, t) => {
      earPair(g, f, (s) => {
        g.save();
        g.translate(s * 40, f.ft + 6);
        g.rotate(-s * (0.55 + Math.sin(t * 3 + s) * 0.06));
        ell(g, 0, 26, 16, 34);
        fillGrad(g, 0, -10, 0, 60, [[0, '#9a6633'], [1, '#5b3716']]);
        g.fill();
        ell(g, 0, 30, 8.5, 23);
        g.fillStyle = '#c98f63';
        g.fill();
        g.restore();
      });
      if (f.open > 0.18) {
        const len = 12 + 45 * clamp01((f.open - 0.18) / 0.5);
        const [mx, my] = f.mouth;
        const wig = Math.sin(t * 9) * 2;
        g.beginPath();
        g.moveTo(mx - 10, my);
        g.bezierCurveTo(mx - 13, my + len * 0.6, mx - 8 + wig, my + len, mx + wig, my + len);
        g.bezierCurveTo(mx + 8 + wig, my + len, mx + 13, my + len * 0.6, mx + 10, my);
        g.closePath();
        fillGrad(g, mx, my, mx, my + len, [[0, '#e8537a'], [1, '#ff8fab']]);
        g.fill();
        g.strokeStyle = 'rgba(160,30,70,0.6)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(mx, my + 2);
        g.lineTo(mx + wig * 0.6, my + len * 0.7);
        g.stroke();
      }
      animalNose(g, f, '#2b2b2b', 12, 8.5);
    },
  },
  {
    id: 'cat', name: 'Chat', cat: 'Animaux', icon: '🐱',
    tint: (g, f) => blushTint(g, f, '#ff8fab', 0.45, 13),
    draw: (g, f, t) => {
      earPair(g, f, (s) => {
        const wig = Math.sin(t * 2.5 + s) * 1.5;
        g.beginPath();
        poly(g, [[s * 20, f.ft - 2], [s * (44 + wig), f.ft - 44], [s * 52, f.ft + 6]]);
        fillGrad(g, 0, f.ft - 44, 0, f.ft + 6, [[0, '#4a4a55'], [1, '#2a2a30']]);
        g.fill();
        g.beginPath();
        poly(g, [[s * 28, f.ft - 4], [s * (43 + wig), f.ft - 34], [s * 47, f.ft + 1]]);
        g.fillStyle = '#ff9bb8';
        g.fill();
      });
      const [x, y] = f.nose;
      g.beginPath();
      poly(g, [[x - 6, y - 4], [x + 6, y - 4], [x, y + 3]]);
      g.fillStyle = '#ff7aa2';
      g.fill();
      whiskers(g, f, 'rgba(255,255,255,0.9)');
    },
  },
  {
    id: 'bunny', name: 'Lapin', cat: 'Animaux', icon: '🐰',
    tint: (g, f) => blushTint(g, f, '#ffa3c4', 0.5, 14),
    draw: (g, f, t) => {
      earPair(g, f, (s) => {
        g.save();
        g.translate(s * 17, f.ft - 4);
        g.rotate(s * 0.18 + Math.sin(t * 2 + s * 2) * 0.06);
        ell(g, 0, -40, 12, 42);
        fillGrad(g, -12, 0, 12, 0, [[0, '#f2f2f2'], [0.5, '#ffffff'], [1, '#e6e6e6']]);
        g.fill();
        ell(g, 0, -38, 6, 32);
        g.fillStyle = '#ffb3c9';
        g.fill();
        g.restore();
      });
      animalNose(g, f, '#ff8fb1', 6, 4.5);
      if (f.open > 0.12) {
        const [x, y] = f.L(13);
        g.fillStyle = '#fffdf6';
        g.strokeStyle = 'rgba(0,0,0,0.25)';
        g.lineWidth = 0.6;
        for (const s of [-1, 1]) {
          g.beginPath();
          g.roundRect(x + (s < 0 ? -6.5 : 0.5), y - 1, 6, 9, 1.5);
          g.fill();
          g.stroke();
        }
      }
    },
  },
  {
    id: 'bear', name: 'Ours', cat: 'Animaux', icon: '🐻',
    draw: (g, f) => {
      earPair(g, f, (s) => {
        ell(g, s * 40, f.ft - 4, 17, 17);
        g.fillStyle = '#7a4b25';
        g.fill();
        ell(g, s * 40, f.ft - 3, 9, 9);
        g.fillStyle = '#c9925e';
        g.fill();
      });
      animalNose(g, f, '#3b2414', 11, 8);
    },
  },
  {
    id: 'panda', name: 'Panda', cat: 'Animaux', icon: '🐼',
    draw: (g, f) => {
      earPair(g, f, (s) => {
        ell(g, s * 40, f.ft - 4, 16, 16);
        g.fillStyle = '#151515';
        g.fill();
      });
      g.save();
      g.fillStyle = 'rgba(15,15,15,0.82)';
      g.beginPath();
      for (const [e, s] of [[f.eyeA, -1], [f.eyeB, 1]] as [Pt, number][]) g.ellipse(e[0] + s * 1.5, e[1] + 2, 15, 12, s * 0.5, 0, TAU);
      eyeHoles(g, f, 1.35);
      g.fill('evenodd');
      g.restore();
      animalNose(g, f, '#111111', 10, 7);
    },
  },
  {
    id: 'fox', name: 'Renard', cat: 'Animaux', icon: '🦊',
    tint: (g, f) => blushTint(g, f, '#ff9a3c', 0.35, 16),
    draw: (g, f) => {
      earPair(g, f, (s) => {
        g.beginPath();
        poly(g, [[s * 16, f.ft], [s * 40, f.ft - 50], [s * 56, f.ft + 8]]);
        fillGrad(g, 0, f.ft - 50, 0, f.ft + 8, [[0, '#2b1a10'], [0.25, '#e8732c'], [1, '#c4561a']]);
        g.fill();
        g.beginPath();
        poly(g, [[s * 25, f.ft - 1], [s * 39, f.ft - 36], [s * 49, f.ft + 3]]);
        g.fillStyle = '#fff1e0';
        g.fill();
      });
      animalNose(g, f, '#1d1d1d', 8, 6);
      whiskers(g, f, 'rgba(255,255,255,0.85)', 30);
    },
  },
  {
    id: 'pig', name: 'Cochon', cat: 'Animaux', icon: '🐷',
    tint: (g, f) => blushTint(g, f, '#ff8fab', 0.55, 15),
    draw: (g, f, t) => {
      earPair(g, f, (s) => {
        g.save();
        g.translate(s * 40, f.ft - 2);
        g.rotate(s * (0.5 + Math.sin(t * 3) * 0.08));
        g.beginPath();
        poly(g, [[-12, 6], [0, -22], [12, 6]]);
        g.fillStyle = '#f7a1b5';
        g.fill();
        g.beginPath();
        poly(g, [[-6, 4], [0, -12], [6, 4]]);
        g.fillStyle = '#e37793';
        g.fill();
        g.restore();
      });
      const [x, y] = f.nose;
      ell(g, x, y + 1, 14, 10.5);
      fillGrad(g, x, y - 9, x, y + 12, [[0, '#ffc1cf'], [1, '#f08aa4']]);
      g.fill();
      g.strokeStyle = '#d9667f';
      g.lineWidth = 1.2;
      g.stroke();
      for (const s of [-1, 1]) {
        ell(g, x + s * 5, y + 1.5, 2.6, 4.2);
        g.fillStyle = '#b4465f';
        g.fill();
      }
    },
  },
  {
    id: 'mouse', name: 'Souris', cat: 'Animaux', icon: '🐭',
    draw: (g, f) => {
      earPair(g, f, (s) => {
        ell(g, s * 44, f.ft - 14, 24, 24);
        g.fillStyle = '#9ea3ad';
        g.fill();
        ell(g, s * 44, f.ft - 13, 14, 14);
        g.fillStyle = '#ffb0c4';
        g.fill();
      });
      animalNose(g, f, '#ff7fa3', 5.5, 4.5);
      whiskers(g, f, 'rgba(40,40,40,0.8)', 36);
    },
  },
  {
    id: 'unicorn', name: 'Licorne', cat: 'Animaux', icon: '🦄',
    tint: (g, f) => blushTint(g, f, '#ff9ad5', 0.5, 15),
    draw: (g, f, t) => {
      const by = f.ft - 2;
      g.beginPath();
      poly(g, [[-9, by], [0, by - 48], [9, by]]);
      fillGrad(g, -9, 0, 9, 0, [[0, '#f9d976'], [0.5, '#fff6c9'], [1, '#e2b54a']]);
      g.fill();
      g.strokeStyle = 'rgba(190,140,40,0.8)';
      g.lineWidth = 1.2;
      for (let i = 1; i < 5; i++) {
        const y = by - i * 9.5;
        const w = 9 * (1 - (i * 9.5) / 48);
        g.beginPath();
        g.moveTo(-w, y + 3);
        g.lineTo(w, y - 2);
        g.stroke();
      }
      particles(7, t, 0.5, (i, ph) => {
        const a = (i / 7) * TAU + t;
        sparkle(g, Math.cos(a) * 52, by - 20 + Math.sin(a) * 18, 3 + 3 * Math.sin(ph * Math.PI), ['#ffd1f0', '#c6f0ff', '#fff3b0'][i % 3]);
      });
    },
  },
  {
    id: 'butterflies', name: 'Papillons', cat: 'Animaux', icon: '🦋',
    draw: (g, f, t) => {
      for (let i = 0; i < 4; i++) {
        const a = t * (0.9 + i * 0.15) + (i * TAU) / 4;
        const x = Math.cos(a) * (60 + i * 6);
        const y = f.ft + 10 + Math.sin(a * 1.3) * 34 - 20;
        const flap = 0.25 + 0.75 * Math.abs(Math.sin(t * 11 + i));
        g.save();
        g.translate(x, y);
        g.rotate(Math.sin(a) * 0.4);
        g.scale(flap, 1);
        const col = ['#7ad7ff', '#ff9ad5', '#ffd166', '#b28dff'][i];
        for (const s of [-1, 1]) {
          ell(g, s * 6, -4, 7, 8, s * 0.5);
          g.fillStyle = col;
          g.fill();
          ell(g, s * 5, 5, 4.5, 5.5, -s * 0.4);
          g.fillStyle = shade(col, -0.2);
          g.fill();
        }
        g.restore();
        ell(g, x, y, 1.2, 6);
        g.fillStyle = '#2b2b2b';
        g.fill();
      }
    },
  },

  // ----- Accessoires -----
  {
    id: 'sunglasses', name: 'Lunettes de soleil', cat: 'Accessoires', icon: '😎',
    draw: (g, f) => {
      glassesFrame(g, f, (x, y) => {
        g.beginPath();
        g.moveTo(x - 19, y - 9);
        g.quadraticCurveTo(x, y - 13, x + 18, y - 9);
        g.quadraticCurveTo(x + 19, y + 13, x, y + 13);
        g.quadraticCurveTo(x - 20, y + 12, x - 19, y - 9);
        g.closePath();
        fillGrad(g, x, y - 12, x, y + 13, [[0, 'rgba(25,25,35,0.97)'], [1, 'rgba(70,60,80,0.95)']]);
        g.fill();
        g.stroke();
        g.save();
        g.clip();
        g.fillStyle = 'rgba(255,255,255,0.22)';
        g.beginPath();
        poly(g, [[x - 14, y + 13], [x - 2, y - 13], [x + 5, y - 13], [x - 7, y + 13]]);
        g.fill();
        g.restore();
      }, '#1b1b1b', 2.2);
    },
  },
  {
    id: 'thug', name: 'Thug life', cat: 'Accessoires', icon: '🕶️',
    draw: (g, f, t) => {
      const u = clamp01(t / 0.9);
      const drop = (1 - ease(u)) * -160 + (u < 1 ? 0 : Math.max(0, Math.sin((t - 0.9) * 14) * 3 * Math.exp(-(t - 0.9) * 6)));
      g.save();
      g.translate(0, drop);
      const px = 4;
      const y0 = Math.min(f.eyeA[1], f.eyeB[1]) - 8;
      const x0 = f.eyeA[0] - 24;
      const cols = Math.round((f.eyeB[0] + 24 - x0) / px);
      g.fillStyle = '#000';
      g.fillRect(x0, y0, cols * px, px * 1.2);
      for (const [cx, w] of [[f.eyeA[0], 7], [f.eyeB[0], 7]] as [number, number][]) {
        for (let r = 0; r < 4; r++) {
          const ww = w - Math.max(0, r - 1);
          g.fillRect(cx - ww * px * 0.5 - px, y0 + px * (1 + r), (ww + 1) * px, px);
        }
        g.fillStyle = '#fff';
        g.fillRect(cx - px * 2, y0 + px * 1.2, px, px);
        g.fillRect(cx - px, y0 + px * 2.2, px, px);
        g.fillStyle = '#000';
      }
      g.fillRect(x0 - px * 3, y0, px * 3, px);
      g.fillRect(x0 + cols * px, y0, px * 3, px);
      g.restore();
    },
  },
  {
    id: 'heart-glasses', name: 'Lunettes cœur', cat: 'Accessoires', icon: '😍',
    draw: (g, f, t) => {
      const p = 1 + Math.sin(t * 7) * 0.06;
      glassesFrame(g, f, (x, y) => {
        heart(g, x, y + 1, 34 * p);
        fillGrad(g, x, y - 15, x, y + 15, [[0, 'rgba(255,70,130,0.9)'], [1, 'rgba(200,20,80,0.92)']]);
        g.fill();
        g.stroke();
        ell(g, x - 7, y - 6, 4, 2.5, -0.5);
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.fill();
      }, '#ff2d6f', 2);
    },
  },
  {
    id: 'star-glasses', name: 'Lunettes étoiles', cat: 'Accessoires', icon: '🤩',
    draw: (g, f, t) => {
      glassesFrame(g, f, (x, y, s) => {
        star(g, x, y, 19, 5, 0.5, -Math.PI / 2 + Math.sin(t * 2 + s) * 0.08);
        g.fillStyle = 'rgba(120,60,200,0.72)';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = '#ffd24a';
        g.stroke();
      }, '#ffd24a', 2.4);
      sparkle(g, f.eyeB[0] + 18, f.eyeB[1] - 16, 4 + 2 * Math.sin(t * 5));
    },
  },
  {
    id: 'nerd', name: 'Lunettes rondes', cat: 'Accessoires', icon: '🤓',
    draw: (g, f) => {
      glassesFrame(g, f, (x, y) => {
        ell(g, x, y, 16, 15);
        g.fillStyle = 'rgba(200,230,255,0.12)';
        g.fill();
        g.lineWidth = 4;
        g.stroke();
        g.save();
        g.lineWidth = 1.5;
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.beginPath();
        g.arc(x, y, 11, Math.PI * 1.1, Math.PI * 1.45);
        g.stroke();
        g.restore();
      }, '#151515', 3);
    },
  },
  {
    id: 'crown', name: 'Couronne', cat: 'Accessoires', icon: '👑',
    draw: (g, f, t) => {
      const y = f.ft - 6;
      const pts: Pt[] = [[-34, y], [-38, y - 30], [-20, y - 14], [-10, y - 38], [0, y - 18], [10, y - 38], [20, y - 14], [38, y - 30], [34, y]];
      g.beginPath();
      poly(g, pts);
      fillGrad(g, 0, y - 38, 0, y, [[0, '#fff3a6'], [0.45, '#f7c531'], [1, '#c88b0f']]);
      g.fill();
      g.strokeStyle = '#9c6a05';
      g.lineWidth = 1.2;
      g.stroke();
      g.fillStyle = '#c88b0f';
      g.fillRect(-35, y - 6, 70, 6);
      for (const [x, c] of [[-18, '#e63946'], [0, '#3a86ff'], [18, '#2ec27e']] as [number, string][]) {
        ell(g, x, y - 3, 3.5, 3.5);
        g.fillStyle = c;
        g.fill();
      }
      for (const [x, yy] of [[-38, y - 30], [-10, y - 38], [10, y - 38], [38, y - 30]] as Pt[]) {
        ell(g, x, yy, 2.5, 2.5);
        g.fillStyle = '#fffbe6';
        g.fill();
      }
      sparkle(g, -10 + Math.sin(t * 1.3) * 22, y - 22, 3 + 2.5 * Math.abs(Math.sin(t * 4)));
    },
  },
  {
    id: 'flowers', name: 'Couronne de fleurs', cat: 'Accessoires', icon: '🌸',
    draw: (g, f, t) => {
      const cols = ['#ff8fab', '#ffffff', '#ffd166', '#c9a7ff', '#ff6b8b'];
      for (let i = 0; i < 9; i++) {
        const u = i / 8 - 0.5;
        const x = u * 96;
        const y = f.ft - 2 + u * u * 70 - 6;
        g.save();
        g.translate(x, y);
        g.rotate(u * 1.2 + Math.sin(t * 1.5 + i) * 0.05);
        ell(g, -9, 4, 7, 3, 0.6);
        g.fillStyle = '#5fae5a';
        g.fill();
        const c = cols[i % cols.length];
        const r = 8 + (i % 3) * 1.5;
        for (let p = 0; p < 5; p++) {
          const a = (p * TAU) / 5;
          ell(g, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.55, r * 0.42, a);
          g.fillStyle = c;
          g.fill();
        }
        ell(g, 0, 0, r * 0.3, r * 0.3);
        g.fillStyle = '#ffb703';
        g.fill();
        g.restore();
      }
    },
  },
  {
    id: 'party', name: 'Chapeau de fête', cat: 'Accessoires', icon: '🥳',
    draw: (g, f, t) => {
      g.save();
      g.translate(14, f.ft - 4);
      g.rotate(0.25);
      g.beginPath();
      poly(g, [[-20, 0], [0, -62], [20, 0]]);
      g.save();
      g.clip();
      for (let i = -4; i < 8; i++) {
        g.fillStyle = i % 2 ? '#3a86ff' : '#ff006e';
        g.beginPath();
        poly(g, [[-30, -i * 10], [30, -i * 10 - 14], [30, -i * 10 - 22], [-30, -i * 10 - 8]]);
        g.fill();
      }
      g.restore();
      const bob = Math.sin(t * 6) * 2;
      ell(g, 0, -63 + bob, 7, 7);
      g.fillStyle = '#ffd166';
      g.fill();
      g.restore();
      particles(14, t, 0.35, (i, ph, r1, r2) => {
        g.save();
        g.translate((r1 - 0.5) * 160, -90 + ph * 220);
        g.rotate(ph * 10 + i);
        g.globalAlpha = 1 - ph * 0.6;
        g.fillStyle = ['#ff006e', '#3a86ff', '#ffbe0b', '#8338ec', '#06d6a0'][i % 5];
        g.fillRect(-2.5, -1.2, 5 * (0.6 + r2), 2.4);
        g.restore();
      });
    },
  },
  {
    id: 'santa', name: 'Bonnet de Noël', cat: 'Accessoires', icon: '🎅',
    draw: (g, f, t) => {
      const y = f.ft + 2;
      const sway = Math.sin(t * 2.2) * 4;
      g.beginPath();
      g.moveTo(-40, y - 6);
      g.quadraticCurveTo(-30, y - 58, 10, y - 62);
      g.quadraticCurveTo(44 + sway, y - 60, 52 + sway, y - 30);
      g.quadraticCurveTo(30, y - 40, 40, y - 6);
      g.closePath();
      fillGrad(g, 0, y - 62, 0, y, [[0, '#e5383b'], [1, '#a4161a']]);
      g.fill();
      g.beginPath();
      g.roundRect(-44, y - 14, 88, 14, 7);
      g.fillStyle = '#f8f9fa';
      g.fill();
      ell(g, 52 + sway, y - 28, 8, 8);
      g.fill();
    },
  },
  {
    id: 'cowboy', name: 'Chapeau de cowboy', cat: 'Accessoires', icon: '🤠',
    draw: (g, f) => {
      const y = f.ft + 4;
      ell(g, 0, y - 6, 66, 12);
      fillGrad(g, 0, y - 18, 0, y + 6, [[0, '#a0662f'], [1, '#6b3f17']]);
      g.fill();
      g.beginPath();
      g.moveTo(-30, y - 8);
      g.quadraticCurveTo(-32, y - 50, -12, y - 46);
      g.quadraticCurveTo(0, y - 38, 12, y - 46);
      g.quadraticCurveTo(32, y - 50, 30, y - 8);
      g.closePath();
      fillGrad(g, 0, y - 50, 0, y - 8, [[0, '#b97a3d'], [1, '#7d4a1e']]);
      g.fill();
      g.fillStyle = '#3d2410';
      g.fillRect(-30, y - 16, 60, 6);
    },
  },
  {
    id: 'mustache', name: 'Moustache', cat: 'Accessoires', icon: '🥸',
    draw: (g, f) => {
      const [x0, y0] = f.L(164);
      const [x1, y1] = f.L(0);
      const x = (x0 + x1) / 2;
      const y = (y0 * 0.4 + y1 * 0.6) - 1;
      g.beginPath();
      g.moveTo(x, y - 3);
      for (const s of [1, -1]) {
        g.bezierCurveTo(x + s * 8, y - 9, x + s * 20, y - 6, x + s * 24, y + 1);
        g.bezierCurveTo(x + s * 28, y + 6, x + s * 34, y + 2, x + s * 33, y - 4);
        g.bezierCurveTo(x + s * 33, y + 9, x + s * 18, y + 10, x, y + 3);
      }
      fillGrad(g, x, y - 9, x, y + 9, [[0, '#4a2c17'], [1, '#2a170a']]);
      g.fill();
    },
  },
  {
    id: 'clown', name: 'Clown', cat: 'Accessoires', icon: '🤡',
    tint: (g, f) => {
      blushTint(g, f, '#ff1e3c', 0.75, 14);
      g.fillStyle = 'rgba(40,120,255,0.75)';
      for (const e of [f.eyeA, f.eyeB]) {
        g.beginPath();
        poly(g, [[e[0], e[1] - 22], [e[0] + 5, e[1] - 12], [e[0], e[1] - 9], [e[0] - 5, e[1] - 12]]);
        g.fill();
      }
    },
    draw: (g, f) => {
      const [x, y] = f.nose;
      const r = 10;
      const gr = g.createRadialGradient(x - 3, y - 4, 1, x, y, r);
      gr.addColorStop(0, '#ff8a8a');
      gr.addColorStop(0.4, '#ff1e3c');
      gr.addColorStop(1, '#a3001a');
      g.fillStyle = gr;
      ell(g, x, y - 1, r, r);
      g.fill();
    },
  },
  {
    id: 'hero', name: 'Masque de héros', cat: 'Accessoires', icon: '🦸',
    draw: (g, f) => {
      const [a, b] = [f.eyeA, f.eyeB];
      g.beginPath();
      g.moveTo(a[0] - 26, a[1] - 4);
      g.quadraticCurveTo(a[0] - 10, a[1] - 20, 0, a[1] - 10);
      g.quadraticCurveTo(b[0] + 10, b[1] - 20, b[0] + 26, b[1] - 4);
      g.quadraticCurveTo(b[0] + 20, b[1] + 16, 4, b[1] + 6);
      g.quadraticCurveTo(0, b[1] + 3, -4, a[1] + 6);
      g.quadraticCurveTo(a[0] - 20, a[1] + 16, a[0] - 26, a[1] - 4);
      g.closePath();
      eyeHoles(g, f, 1.25);
      fillGrad(g, 0, a[1] - 18, 0, a[1] + 14, [[0, '#e63946'], [1, '#8d0801']]);
      g.fill('evenodd');
    },
  },
  {
    id: 'pirate', name: 'Bandeau pirate', cat: 'Accessoires', icon: '🏴‍☠️',
    draw: (g, f) => {
      const [x, y] = f.eyeB;
      g.strokeStyle = '#111';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(-50, f.ft + 6);
      g.lineTo(x - 10, y - 8);
      g.moveTo(x + 12, y - 4);
      g.lineTo(50, y + 2);
      g.stroke();
      ell(g, x, y + 1, 15, 13);
      g.fillStyle = '#111';
      g.fill();
    },
  },
  {
    id: 'halo', name: 'Auréole', cat: 'Accessoires', icon: '😇',
    draw: (g, f, t) => {
      const y = f.ft - 34 + Math.sin(t * 2.4) * 3;
      g.save();
      g.shadowColor = '#fff4a3';
      g.shadowBlur = 14;
      g.lineWidth = 5;
      g.strokeStyle = '#ffe066';
      ell(g, 0, y, 36, 9);
      g.stroke();
      g.lineWidth = 1.5;
      g.strokeStyle = '#fffbe0';
      g.stroke();
      g.restore();
    },
  },
  {
    id: 'devil', name: 'Cornes de diable', cat: 'Accessoires', icon: '😈',
    tint: (g, f, _t, k) => paintFace(g, f, '#ff2a2a', 0.22 * k),
    draw: (g, f) => {
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * 18, f.ft + 2);
        g.quadraticCurveTo(s * 22, f.ft - 22, s * 38, f.ft - 34);
        g.quadraticCurveTo(s * 32, f.ft - 14, s * 34, f.ft + 4);
        g.closePath();
        fillGrad(g, 0, f.ft - 34, 0, f.ft + 4, [[0, '#ff5a5a'], [1, '#8b0000']]);
        g.fill();
      }
    },
  },

  // ----- Animés -----
  {
    id: 'rainbow', name: 'Arc-en-ciel', cat: 'Animés', icon: '🌈', hint: 'Ouvre grand la bouche !',
    draw: (g, f, t) => {
      const o = clamp01((f.open - 0.2) / 0.4);
      if (o <= 0) return;
      const cols = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7ff', '#5856d6', '#af52de'];
      const [mx, my] = f.mouth;
      const [dx, dy] = down(f);
      const len = 260 * o;
      for (let i = 0; i < cols.length; i++) {
        const off = (i - 3) * 4.2;
        g.beginPath();
        for (let s = 0; s <= 24; s++) {
          const u = s / 24;
          const spread = 1 + u * 2.4;
          const wob = Math.sin(u * 8 - t * 10) * 3 * u;
          const x = mx + dx * len * u + (off * spread + wob) * dy;
          const y = my + dy * len * u - (off * spread + wob) * dx;
          if (s) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.strokeStyle = cols[i];
        g.lineWidth = 4.6 * (1 + o * 0.6);
        g.lineCap = 'round';
        g.stroke();
      }
      particles(10, t, 1.2, (i, ph, r1) => sparkle(g, mx + dx * len * ph + (r1 - 0.5) * 50 * dy, my + dy * len * ph - (r1 - 0.5) * 50 * dx, 3 + 3 * (1 - ph)));
    },
  },
  {
    id: 'fire', name: 'Cracheur de feu', cat: 'Animés', icon: '🔥', hint: 'Ouvre la bouche pour cracher du feu',
    draw: (g, f, t) => {
      const o = clamp01((f.open - 0.2) / 0.4);
      if (o <= 0) return;
      const [mx, my] = f.mouth;
      const [dx, dy] = down(f);
      g.save();
      g.globalCompositeOperation = 'lighter';
      particles(60, t, 1.8, (i, ph, r1, r2) => {
        const d = ph * 180 * o;
        const sp = (r1 - 0.5) * (8 + ph * 70);
        const x = mx + dx * d + sp * dy;
        const y = my + dy * d - sp * dx - ph * ph * 30;
        const r = (4 + r2 * 6) * (0.6 + ph * 1.6);
        const col = ph < 0.25 ? '255,240,150' : ph < 0.6 ? '255,150,30' : '230,60,20';
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${col},${0.85 * (1 - ph)})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr;
        ell(g, x, y, r, r);
        g.fill();
      });
      g.restore();
    },
  },
  {
    id: 'love-eyes', name: 'Yeux cœurs', cat: 'Animés', icon: '😍',
    draw: (g, f, t) => {
      for (const e of [f.eyeA, f.eyeB]) {
        const p = 1 + Math.max(0, Math.sin(t * 8)) * 0.25;
        heart(g, e[0], e[1] + 1, 26 * p);
        fillGrad(g, e[0], e[1] - 12, e[0], e[1] + 12, [[0, '#ff4d6d'], [1, '#c9184a']]);
        g.fill();
        ell(g, e[0] - 5, e[1] - 4, 3, 2, -0.5);
        g.fillStyle = 'rgba(255,255,255,0.7)';
        g.fill();
      }
      particles(6, t, 0.5, (i, ph, r1) => {
        g.save();
        g.globalAlpha = 1 - ph;
        heart(g, (r1 - 0.5) * 110, f.ft - ph * 70, 9 + r1 * 6);
        g.fillStyle = i % 2 ? '#ff4d6d' : '#ff8fab';
        g.fill();
        g.restore();
      });
    },
  },
  {
    id: 'dizzy', name: 'Tête qui tourne', cat: 'Animés', icon: '💫',
    draw: (g, f, t) => {
      const y0 = f.ft - 10;
      for (let i = 0; i < 5; i++) {
        const a = t * 3.2 + (i * TAU) / 5;
        const front = Math.sin(a) > 0;
        const x = Math.cos(a) * 52;
        const y = y0 + Math.sin(a) * 11;
        g.save();
        g.globalAlpha = front ? 1 : 0.55;
        star(g, x, y, front ? 8 : 6, 5, 0.45, a);
        g.fillStyle = '#ffd60a';
        g.fill();
        g.strokeStyle = '#e09f00';
        g.lineWidth = 1;
        g.stroke();
        g.restore();
      }
    },
  },
  {
    id: 'tears', name: 'Larmes', cat: 'Animés', icon: '😭',
    draw: (g, f, t) => {
      const [dx, dy] = down(f);
      for (const e of [f.eyeA, f.eyeB]) {
        const sx = e[0];
        const sy = e[1] + 7;
        g.save();
        g.strokeStyle = 'rgba(120,200,255,0.55)';
        g.lineWidth = 5;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(sx + dx * 40, sy + dy * 40);
        g.stroke();
        g.restore();
        particles(4, t, 1.4, (_i, ph) => {
          const d = 10 + ph * 120;
          const x = sx + dx * d;
          const y = sy + dy * d + ph * ph * 20;
          g.beginPath();
          g.moveTo(x, y - 6);
          g.quadraticCurveTo(x + 4.5, y + 1, x, y + 4);
          g.quadraticCurveTo(x - 4.5, y + 1, x, y - 6);
          g.fillStyle = `rgba(110,195,255,${0.95 - ph * 0.5})`;
          g.fill();
        });
      }
    },
  },
  {
    id: 'angry', name: 'En colère', cat: 'Animés', icon: '😡',
    tint: (g, f, t, k) => paintFace(g, f, '#ff1a1a', (0.35 + 0.1 * Math.sin(t * 6)) * k),
    draw: (g, f, t) => {
      particles(8, t, 0.9, (i, ph) => {
        const s = i % 2 ? 1 : -1;
        const x = s * (54 + ph * 28);
        const y = f.L(s < 0 ? 234 : 454)[1] - 6 - ph * 30;
        g.save();
        g.globalAlpha = 0.85 * (1 - ph);
        ell(g, x, y, 6 + ph * 14, 5 + ph * 12);
        g.fillStyle = '#f1f3f5';
        g.fill();
        g.restore();
      });
      g.save();
      g.translate(26, f.ft + 8);
      g.scale(1 + Math.sin(t * 10) * 0.08, 1 + Math.sin(t * 10) * 0.08);
      g.strokeStyle = '#e5383b';
      g.lineWidth = 3;
      g.lineCap = 'round';
      for (let q = 0; q < 4; q++) {
        g.save();
        g.rotate((q * Math.PI) / 2);
        g.beginPath();
        g.moveTo(3, -9);
        g.quadraticCurveTo(3, -3, 9, -3);
        g.stroke();
        g.restore();
      }
      g.restore();
    },
  },
  {
    id: 'hearts-orbit', name: 'Amoureux', cat: 'Animés', icon: '💕',
    draw: (g, f, t) => {
      const cy = (f.ft + f.chin) / 2 - 10;
      for (let i = 0; i < 8; i++) {
        const a = t * 1.6 + (i * TAU) / 8;
        const front = Math.sin(a) > 0;
        const x = Math.cos(a) * 68;
        const y = cy + Math.sin(a) * 14 - 40 + Math.sin(t * 3 + i) * 4;
        g.save();
        g.globalAlpha = front ? 1 : 0.5;
        heart(g, x, y, front ? 14 : 10);
        g.fillStyle = ['#ff4d6d', '#ff8fab', '#ff006e'][i % 3];
        g.fill();
        g.restore();
      }
    },
  },
  {
    id: 'sparkles', name: 'Paillettes', cat: 'Animés', icon: '✨',
    beauty: { glow: 0.3 },
    draw: (g, f, t) => {
      particles(16, t, 0.7, (i, ph, r1, r2) => {
        const a = r1 * TAU;
        const rad = 55 + r2 * 30;
        const tw = Math.sin(ph * Math.PI);
        sparkle(g, Math.cos(a) * rad, (f.ft + f.chin) / 2 - 8 + Math.sin(a) * rad * 0.95, 2 + tw * 5, i % 3 ? '#ffffff' : '#fff1a8');
      });
    },
  },
  {
    id: 'kiss', name: 'Bisous', cat: 'Animés', icon: '💋', hint: 'Fais un bisou (lèvres en avant)',
    draw: (g, f, t) => {
      const on = Math.max(f.pucker, 0.25);
      const [mx, my] = f.mouth;
      particles(5, t, 0.6 * (0.5 + on), (i, ph, r1) => {
        g.save();
        g.globalAlpha = (1 - ph) * clamp01(on * 2);
        heart(g, mx + (r1 - 0.5) * 30 + Math.sin(ph * 9 + i) * 6 + ph * 40, my - ph * 90, 8 + ph * 12);
        g.fillStyle = i % 2 ? '#ff3366' : '#ff7aa2';
        g.fill();
        g.restore();
      });
    },
  },
  {
    id: 'sleepy', name: 'Dodo', cat: 'Animés', icon: '😴', hint: 'Ferme les yeux',
    draw: (g, f, t) => {
      const speed = 0.4 + f.blink * 0.6;
      particles(3, t, speed, (i, ph) => {
        g.save();
        g.globalAlpha = Math.sin(ph * Math.PI);
        g.translate(40 + ph * 30, f.ft - 4 - ph * 50);
        g.rotate(-0.2 + Math.sin(ph * 6 + i) * 0.15);
        g.font = `bold ${10 + ph * 12}px "Fredoka", "Arial Rounded MT Bold", sans-serif`;
        g.fillStyle = '#ffffff';
        g.strokeStyle = '#3a86ff';
        g.lineWidth = 2;
        g.strokeText('Z', 0, 0);
        g.fillText('Z', 0, 0);
        g.restore();
      });
    },
  },
  {
    id: 'idea', name: 'Idée !', cat: 'Animés', icon: '💡', hint: 'Lève les sourcils',
    draw: (g, f, t) => {
      const on = clamp01((f.brow - 0.15) / 0.4);
      const y = f.ft - 38 + Math.sin(t * 2) * 2;
      if (on > 0.05) {
        g.save();
        g.strokeStyle = `rgba(255,214,10,${on})`;
        g.lineWidth = 2.5;
        g.lineCap = 'round';
        for (let i = 0; i < 7; i++) {
          const a = -Math.PI + (i / 6) * Math.PI;
          g.beginPath();
          g.moveTo(Math.cos(a) * 20, y + Math.sin(a) * 20);
          g.lineTo(Math.cos(a) * (27 + Math.sin(t * 9) * 2), y + Math.sin(a) * (27 + Math.sin(t * 9) * 2));
          g.stroke();
        }
        g.restore();
      }
      g.save();
      g.shadowColor = '#ffe066';
      g.shadowBlur = 20 * on;
      ell(g, 0, y, 13, 13);
      g.fillStyle = on > 0.05 ? '#ffe066' : '#f1f3f5';
      g.fill();
      g.restore();
      g.fillStyle = '#9aa0a6';
      g.fillRect(-6, y + 11, 12, 8);
      g.fillStyle = '#6c757d';
      g.fillRect(-6, y + 13, 12, 1.5);
      g.fillRect(-6, y + 16, 12, 1.5);
    },
  },
  {
    id: 'money', name: 'Argent', cat: 'Animés', icon: '🤑',
    draw: (g, f, t) => {
      for (const e of [f.eyeA, f.eyeB]) {
        ell(g, e[0], e[1], 11, 11);
        g.fillStyle = '#2ec27e';
        g.fill();
        g.font = 'bold 16px "Inter", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.fillText('$', e[0], e[1] + 1);
      }
      particles(10, t, 0.35, (i, ph, r1, r2) => {
        g.save();
        g.translate((r1 - 0.5) * 220, -120 + ph * 320);
        g.rotate(Math.sin(ph * 8 + i) * 0.8);
        g.scale(1, 0.6 + 0.4 * Math.abs(Math.cos(ph * 10 + r2 * 6)));
        g.fillStyle = '#85bb65';
        g.fillRect(-11, -5.5, 22, 11);
        g.strokeStyle = '#3d6b2a';
        g.lineWidth = 1;
        g.strokeRect(-9, -3.5, 18, 7);
        g.restore();
      });
    },
  },
  {
    id: 'music', name: 'Notes de musique', cat: 'Animés', icon: '🎵',
    draw: (g, f, t) => {
      particles(6, t, 0.45, (i, ph, r1) => {
        g.save();
        g.globalAlpha = Math.sin(ph * Math.PI);
        g.translate((r1 - 0.5) * 150 + Math.sin(ph * 6 + i) * 10, f.ft + 20 - ph * 100);
        g.font = `${16 + r1 * 10}px "Segoe UI Symbol","Apple Symbols","Noto Sans Symbols",sans-serif`;
        g.fillStyle = ['#ffffff', '#ffd166', '#8ecae6'][i % 3];
        g.textAlign = 'center';
        g.fillText(i % 2 ? '♪' : '♫', 0, 0);
        g.restore();
      });
    },
  },
  {
    id: 'googly', name: 'Yeux rigolos', cat: 'Animés', icon: '👀',
    draw: (g, f, t) => {
      const [dx, dy] = down(f);
      for (const [e, s] of [[f.eyeA, -1], [f.eyeB, 1]] as [Pt, number][]) {
        const r = 15;
        ell(g, e[0], e[1], r, r);
        g.fillStyle = '#ffffff';
        g.fill();
        g.strokeStyle = '#222';
        g.lineWidth = 1.5;
        g.stroke();
        const wob = Math.sin(t * 7 + s) * 0.6;
        const px = e[0] + (dx * Math.cos(wob) - dy * Math.sin(wob)) * 6.5;
        const py = e[1] + (dy * Math.cos(wob) + dx * Math.sin(wob)) * 6.5;
        ell(g, px, py, 7.5, 7.5);
        g.fillStyle = '#111';
        g.fill();
      }
    },
  },

  // ----- Déformations -----
  { id: 'big-eyes', name: 'Gros yeux', cat: 'Déformations', icon: '👀', warp: { eyes: 0.9 } },
  { id: 'big-head', name: 'Grosse tête', cat: 'Déformations', icon: '🎈', warp: { head: 0.9 } },
  { id: 'tiny-face', name: 'Mini visage', cat: 'Déformations', icon: '🤏', warp: { head: -0.8 } },
  {
    id: 'alien', name: 'Alien', cat: 'Déformations', icon: '👽', warp: { eyes: 1, chin: 0.7, slim: 0.8, mouth: -0.6, nose: 0.8 },
    tint: (g, f, _t, k) => paintFace(g, f, '#7cff8a', 0.35 * k),
  },
  {
    id: 'baby', name: 'Bébé', cat: 'Déformations', icon: '👶', warp: { eyes: 0.55, nose: 0.5, chin: -0.5, slim: -0.3, mouth: -0.3 },
    beauty: { smooth: 0.6, glow: 0.3 },
    tint: (g, f) => blushTint(g, f, '#ff9eb5', 0.45, 15),
  },
  { id: 'big-mouth', name: 'Grosse bouche', cat: 'Déformations', icon: '👄', warp: { mouth: 1 } },
  { id: 'long-face', name: 'Visage allongé', cat: 'Déformations', icon: '🥖', warp: { chin: 1, slim: 0.5 } },
  { id: 'chubby', name: 'Bonnes joues', cat: 'Déformations', icon: '🐹', warp: { slim: -1, chin: -0.5 } },
  { id: 'smiley', name: 'Grand sourire', cat: 'Déformations', icon: '😁', warp: { smile: 1, eyes: 0.2 } },

  // ----- Maquillage fun -----
  {
    id: 'zombie', name: 'Zombie', cat: 'Maquillage fun', icon: '🧟',
    tint: (g, f, _t, k) => {
      paintFace(g, f, '#7a9a6a', 0.6 * k);
      g.save();
      g.globalAlpha = 0.7 * k;
      for (const e of [f.eyeA, f.eyeB]) {
        const gr = g.createRadialGradient(e[0], e[1] + 3, 4, e[0], e[1] + 3, 16);
        gr.addColorStop(0, 'rgba(40,20,40,0.9)');
        gr.addColorStop(1, 'rgba(40,20,40,0)');
        g.fillStyle = gr;
        ell(g, e[0], e[1] + 3, 16, 14);
        g.fill();
      }
      g.restore();
      lipsTint(g, f, '#3a2a3a', 0.7 * k);
    },
  },
  {
    id: 'freckles', name: 'Taches de rousseur', cat: 'Maquillage fun', icon: '🧡',
    tint: (g, f, _t, k) => {
      freckles(g, f, 0.75 * k);
      blushTint(g, f, '#ff9a76', 0.3 * k, 18);
    },
  },
  {
    id: 'tan', name: 'Teint doré', cat: 'Maquillage fun', icon: '☀️', beauty: { glow: 0.35 },
    tint: (g, f, _t, k) => {
      paintFace(g, f, '#d8873e', 0.35 * k);
      blushTint(g, f, '#ff7b54', 0.35 * k, 18);
    },
  },
  {
    id: 'glitter', name: 'Paillettes visage', cat: 'Maquillage fun', icon: '💎',
    draw: (g, f, t) => {
      for (let i = 0; i < 40; i++) {
        const side = i % 2 ? 1 : -1;
        const [cx, cy] = f.L(side < 0 ? 50 : 280);
        const x = cx + (hash(i) - 0.5) * 26;
        const y = cy - 8 + (hash(i + 30) - 0.5) * 18;
        const tw = 0.5 + 0.5 * Math.sin(t * 6 + i * 1.7);
        g.save();
        g.globalAlpha = 0.4 + tw * 0.6;
        ell(g, x, y, 0.8 + tw, 0.8 + tw);
        g.fillStyle = ['#ffffff', '#ffd6f5', '#c5f6ff', '#fff3b0'][i % 4];
        g.fill();
        g.restore();
        if (i % 9 === 0) sparkle(g, x, y, 2 + tw * 3);
      }
    },
  },
  {
    id: 'tiger', name: 'Tigre', cat: 'Maquillage fun', icon: '🐯',
    tint: (g, f, _t, k) => {
      paintFace(g, f, '#ff9f1c', 0.45 * k);
      g.save();
      g.fillStyle = `rgba(20,15,10,${0.8 * k})`;
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const y = f.eyeA[1] + 12 + i * 10;
          g.beginPath();
          poly(g, [[s * 48, y - 3], [s * (30 - i * 2), y + 1], [s * 48, y + 4]]);
          g.fill();
        }
      }
      for (let i = -1; i <= 1; i++) {
        g.beginPath();
        poly(g, [[i * 9 - 3, f.ft + 2], [i * 9, f.ft + 18 - Math.abs(i) * 4], [i * 9 + 3, f.ft + 2]]);
        g.fill();
      }
      g.restore();
    },
    draw: (g, f) => animalNose(g, f, '#2b1a10', 8, 6),
  },
];

export const FACE_LENS_BY_ID = new Map(FACE_LENSES.map((l) => [l.id, l]));

export const BEAUTY_PRESETS: BeautyPreset[] = [
  { id: 'natural', name: 'Naturel', icon: '🌿', values: { smooth: 0.45, glow: 0.2, eyes: 0.1, slim: 0.15, lips: 0, blush: 0.15, shadow: 0 } },
  { id: 'glam', name: 'Glamour', icon: '💄', values: { smooth: 0.55, glow: 0.25, eyes: 0.15, slim: 0.25, chin: 0.15, lips: 0.75, lipColor: '#b0002a', blush: 0.35, blushColor: '#ff6f91', shadow: 0.55, shadowColor: '#6b3e2e' } },
  { id: 'soft', name: 'Douceur', icon: '🌸', values: { smooth: 0.6, glow: 0.45, eyes: 0.12, slim: 0.1, lips: 0.35, lipColor: '#ff6f91', blush: 0.55, blushColor: '#ff8fab', shadow: 0.2, shadowColor: '#d291bc' } },
  { id: 'doll', name: 'Poupée', icon: '🎀', values: { smooth: 0.65, glow: 0.35, eyes: 0.45, nose: 0.3, slim: 0.3, chin: 0.2, lips: 0.5, lipColor: '#ff4f81', blush: 0.6, blushColor: '#ff8fab', shadow: 0.25, shadowColor: '#c77dff' } },
  { id: 'night', name: 'Soirée', icon: '🌙', values: { smooth: 0.4, glow: 0.15, eyes: 0.12, slim: 0.2, lips: 0.85, lipColor: '#7a0019', blush: 0.25, blushColor: '#c9184a', shadow: 0.85, shadowColor: '#2b2d42' } },
  { id: 'v-shape', name: 'Visage en V', icon: '💎', values: { slim: 0.55, chin: 0.4, nose: 0.25, smooth: 0.3 } },
  { id: 'reset', name: 'Sans retouche', icon: '↺', values: { smooth: 0, glow: 0, eyes: 0, slim: 0, chin: 0, nose: 0, mouth: 0, smile: 0, head: 0, lips: 0, blush: 0, shadow: 0 } },
];

const RETOUCH_KEYS: (keyof FaceFx)[] = ['smooth', 'glow', 'eyes', 'slim', 'chin', 'nose', 'mouth', 'smile', 'head', 'lips', 'blush', 'shadow'];

/** Le filtre visage modifie-t-il l'image ? */
export const faceActive = (f: FaceFx | null | undefined) => !!f && (!!f.lens || RETOUCH_KEYS.some((k) => Math.abs(Number(f[k])) > 1e-3));

// ---------- Construction d'une image ----------

/** Fonction qui convertit un point de l'image source (0..1) en pixels de sortie. */
export type SourceToOutput = (x: number, y: number) => Pt;

interface OutGeo {
  P: (i: number) => Pt;
  c: Pt;
  ex: Pt;
  ey: Pt;
  w: number;
  ang: number;
}

function outGeo(d: FaceData, map: SourceToOutput): OutGeo {
  const n = d.pts.length / 2;
  const cache = new Map<number, Pt>();
  const P = (i: number): Pt => {
    const j = Math.min(i, n - 1);
    let p = cache.get(j);
    if (!p) {
      p = map(d.pts[j * 2], d.pts[j * 2 + 1]);
      cache.set(j, p);
    }
    return p;
  };
  const a = n > 473 ? P(468) : mid(P(33), P(133));
  const b = n > 473 ? P(473) : mid(P(263), P(362));
  const c = mid(a, b);
  const vy = norm(sub(P(152), P(10)));
  const ex: Pt = [vy[1], -vy[0]];
  const w = Math.max(4, dist(P(234), P(454)));
  return { P, c, ex, ey: vy, w, ang: Math.atan2(ex[1], ex[0]) };
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm = (a: Pt): Pt => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};

function localGeo(d: FaceData, o: OutGeo, n: number): Geo {
  const k = 100 / o.w;
  const L = (i: number): Pt => {
    const p = sub(o.P(i), o.c);
    return [(p[0] * o.ex[0] + p[1] * o.ex[1]) * k, (p[0] * o.ey[0] + p[1] * o.ey[1]) * k];
  };
  const cnt = d.pts.length / 2;
  let ea = cnt > 473 ? L(468) : mid(L(33), L(133));
  let eb = cnt > 473 ? L(473) : mid(L(263), L(362));
  if (ea[0] > eb[0]) [ea, eb] = [eb, ea];
  const mouth = mid(L(13), L(14));
  const mw = dist(L(61), L(291));
  const geomOpen = clamp01((dist(L(13), L(14)) / Math.max(1, mw) - 0.08) / 0.5);
  const cheekMid = (L(234)[0] + L(454)[0]) / 2;
  return {
    L,
    ft: L(10)[1],
    chin: L(152)[1],
    eyeA: ea,
    eyeB: eb,
    eyeR: dist(L(33), L(133)) / 2,
    nose: L(1),
    mouth,
    mw,
    open: Math.max(d.jaw, geomOpen),
    blink: (d.blinkA + d.blinkB) / 2,
    smile: d.smile,
    brow: d.brow,
    pucker: d.pucker,
    yaw: Math.max(-1, Math.min(1, (L(1)[0] - cheekMid) / 30)),
    ang: o.ang,
    n,
  };
}

export const MAX_WARPS = 48;

export interface FaceFrame {
  /** Calque de stickers (null si vide). */
  overlay: boolean;
  tint: boolean;
  wa: Float32Array;
  wb: Float32Array;
  wn: number;
  fa: Float32Array;
  fb: Float32Array;
  fn: number;
}

type Canvas2D = HTMLCanvasElement | OffscreenCanvas;
const makeCanvas = (w: number, h: number): Canvas2D => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

const layers = new Map<string, { ov: Canvas2D; tint: Canvas2D }>();

export function faceCanvases(id: string, W: number, H: number) {
  let l = layers.get(id);
  if (!l || l.ov.width !== W || l.ov.height !== H) {
    l = { ov: makeCanvas(W, H), tint: makeCanvas(W, H) };
    layers.set(id, l);
  }
  return l;
}

export function forgetFaceCanvases(id: string) {
  layers.delete(id);
}

/** Prépare les calques et les déformations d'une image pour les visages trouvés. */
export function buildFaceFrame(id: string, fx: FaceFx, faces: FaceData[], map: SourceToOutput, W: number, H: number, t: number): FaceFrame {
  const lens = fx.lens ? FACE_LENS_BY_ID.get(fx.lens) : undefined;
  const k = Math.max(0, fx.amount);
  const wa = new Float32Array(MAX_WARPS * 4);
  const wb = new Float32Array(MAX_WARPS * 4);
  const fa = new Float32Array(12);
  const fb = new Float32Array(12);
  let wn = 0;
  let fn = 0;
  const { ov, tint } = faceCanvases(id, W, H);
  const go = ov.getContext('2d') as CanvasRenderingContext2D;
  const gt = tint.getContext('2d') as CanvasRenderingContext2D;
  go.setTransform(1, 0, 0, 1, 0, 0);
  gt.setTransform(1, 0, 0, 1, 0, 0);
  go.clearRect(0, 0, W, H);
  gt.clearRect(0, 0, W, H);
  let usedOv = false;
  let usedTint = false;
  const w = (key: WarpKey) => Math.max(-1.5, Math.min(1.5, (fx[key] ?? 0) + (lens?.warp?.[key] ?? 0) * k));
  const addScale = (c: Pt, r: number, s: number) => {
    if (wn >= MAX_WARPS || Math.abs(s) < 1e-3 || r < 1) return;
    wa.set([c[0], c[1], r, Math.max(-0.6, Math.min(0.6, s))], wn * 4);
    wb.set([0, 0, 0, 0], wn * 4);
    wn++;
  };
  const addMove = (c: Pt, r: number, m: Pt) => {
    const dm = dist(c, m);
    if (wn >= MAX_WARPS || r < 1 || dm < 0.05) return;
    // Au-delà de 0,6 r, la déformation replierait l'image sur elle-même.
    if (dm > r * 0.6) m = [c[0] + ((m[0] - c[0]) * r * 0.6) / dm, c[1] + ((m[1] - c[1]) * r * 0.6) / dm];
    wa.set([c[0], c[1], r, 0], wn * 4);
    wb.set([1, m[0], m[1], 0], wn * 4);
    wn++;
  };

  faces.slice(0, 3).forEach((d, n) => {
    const o = outGeo(d, map);
    const g = localGeo(d, o, n);
    const P = o.P;
    const fw = o.w;
    const fh = dist(P(10), P(152));
    // ---- Déformations ----
    const eyes = w('eyes');
    if (eyes) for (const [i, a, b] of [[468, 33, 133], [473, 263, 362]]) addScale(d.pts.length / 2 > 473 ? P(i) : mid(P(a), P(b)), dist(P(a), P(b)) * 1.15, eyes * 0.36);
    const head = w('head');
    if (head) addScale(mid(P(10), P(152)), fh * 1.15, head * 0.4);
    const slim = w('slim');
    if (slim) {
      const axisC = P(4);
      for (const [a, b] of [[234, 454], [93, 323], [132, 361], [58, 288], [172, 397]]) {
        for (const i of [a, b]) {
          const p = P(i);
          const side = Math.sign((p[0] - axisC[0]) * o.ex[0] + (p[1] - axisC[1]) * o.ex[1]) || 1;
          addMove(p, fw * 0.3, [p[0] - o.ex[0] * side * fw * 0.06 * slim, p[1] - o.ex[1] * side * fw * 0.06 * slim]);
        }
      }
    }
    const chin = w('chin');
    if (chin) {
      const p = P(152);
      addMove(p, fw * 0.34, [p[0] + o.ey[0] * fw * 0.07 * chin, p[1] + o.ey[1] * fw * 0.07 * chin]);
      for (const i of [172, 397]) {
        const q = P(i);
        const toC = norm(sub(P(152), q));
        addMove(q, fw * 0.22, [q[0] + toC[0] * fw * 0.04 * chin, q[1] + toC[1] * fw * 0.04 * chin]);
      }
    }
    const nose = w('nose');
    if (nose) addScale(mid(P(1), P(2)), dist(P(98), P(327)) * 0.95, -nose * 0.35);
    const mouth = w('mouth');
    if (mouth) addScale(mid(P(13), P(14)), dist(P(61), P(291)) * 0.8, mouth * 0.32);
    const smile = w('smile');
    if (smile) {
      for (const i of [61, 291]) {
        const p = P(i);
        const side = Math.sign((p[0] - P(13)[0]) * o.ex[0] + (p[1] - P(13)[1]) * o.ex[1]) || 1;
        addMove(p, fw * 0.15, [p[0] + (-o.ey[0] * 0.035 + o.ex[0] * side * 0.012) * fw * smile, p[1] + (-o.ey[1] * 0.035 + o.ex[1] * side * 0.012) * fw * smile]);
      }
    }
    // ---- Peau ----
    const smooth = clamp01(fx.smooth + (lens?.beauty?.smooth ?? 0) * k);
    const glow = clamp01(fx.glow + (lens?.beauty?.glow ?? 0) * k);
    if (fn < 3) {
      const cc = mid(P(10), P(152));
      fa.set([cc[0], cc[1], fw * 0.52, fh * 0.62], fn * 4);
      fb.set([o.ang, smooth, glow, Math.max(1.5, fw * 0.03)], fn * 4);
      fn++;
    }
    // ---- Calques ----
    const toLocal = (ctx: CanvasRenderingContext2D) => {
      const s = o.w / 100;
      ctx.setTransform(o.ex[0] * s, o.ex[1] * s, o.ey[0] * s, o.ey[1] * s, o.c[0], o.c[1]);
    };
    const makeup = fx.lips > 0 || fx.blush > 0 || fx.shadow > 0;
    if (makeup || lens?.tint) {
      toLocal(gt);
      const blurPx = Math.max(0.5, (o.w / 100) * 1.6);
      try {
        gt.filter = `blur(${blurPx.toFixed(1)}px)`;
      } catch {
        /* navigateur sans filtre : bords plus nets */
      }
      shadowTint(gt, g, fx.shadowColor, fx.shadow * 0.8);
      blushTint(gt, g, fx.blushColor, fx.blush * 0.8);
      lipsTint(gt, g, fx.lipColor, fx.lips * 0.85);
      gt.filter = 'none';
      lens?.tint?.(gt, g, t, k);
      usedTint = true;
    }
    if (lens?.draw) {
      toLocal(go);
      if (Math.abs(k - 1) > 1e-3) {
        // Taille de l'effet : agrandi autour du centre du visage.
        go.translate(0, (g.ft + g.chin) / 2);
        go.scale(k, k);
        go.translate(0, -(g.ft + g.chin) / 2);
      }
      lens.draw(go, g, t + n * 0.37, k);
      usedOv = true;
    }
  });
  return { overlay: usedOv, tint: usedTint, wa, wb, wn, fa, fb, fn };
}

export const FACE_SHADER = `${EFFECT_HEADER}
#define MAXW ${MAX_WARPS}
uniform sampler2D u_ov;
uniform sampler2D u_tint;
uniform vec4 u_wa[MAXW];
uniform vec4 u_wb[MAXW];
uniform int u_wn;
uniform vec4 u_fa[3];
uniform vec4 u_fb[3];
uniform int u_fn;
uniform int u_layers;
vec2 warpPx(vec2 p) {
  for (int i = 0; i < MAXW; i++) {
    if (i >= u_wn) break;
    vec4 a = u_wa[i];
    vec4 b = u_wb[i];
    vec2 d = p - a.xy;
    float r2 = a.z * a.z;
    float d2 = dot(d, d);
    if (d2 >= r2) continue;
    if (b.x < 0.5) {
      float t = sqrt(d2) / a.z;
      float k = 1.0 - t * t;
      p = a.xy + d * (1.0 - a.w * k * k);
    } else {
      // Translation locale à décroissance douce (1 - t²)² : sans repli tant que |m - c| < 0,6 r.
      vec2 mc = b.yz - a.xy;
      float k = 1.0 - d2 / r2;
      p -= mc * (k * k);
    }
  }
  return p;
}
float faceMask(vec2 p, int i) {
  vec4 a = u_fa[i];
  float an = u_fb[i].x;
  vec2 d = p - a.xy;
  float c = cos(an), s = sin(an);
  vec2 q = vec2(c * d.x + s * d.y, -s * d.x + c * d.y) / max(a.zw, vec2(1.0));
  return 1.0 - smoothstep(0.72, 1.0, length(q));
}
vec4 effect(vec2 uv) {
  vec2 p = uv * u_res;
  vec2 q = warpPx(p);
  vec2 quv = q / u_res;
  vec4 c = src(quv);
  vec3 rgb = rgbOf(c);
  for (int i = 0; i < 3; i++) {
    if (i >= u_fn) break;
    vec4 fb = u_fb[i];
    if (fb.y < 0.001 && fb.z < 0.001) continue;
    float m = faceMask(q, i);
    if (m < 0.001) continue;
    if (fb.y > 0.001) {
      vec3 acc = rgb;
      float ws = 1.0;
      for (int k = 0; k < 20; k++) {
        float fk = float(k);
        float rr = sqrt((fk + 0.5) / 20.0) * fb.w;
        float th = fk * 2.39996;
        vec3 sc = rgbOf(src(quv + vec2(cos(th), sin(th)) * rr / u_res));
        vec3 df = sc - rgb;
        float wgt = exp(-dot(df, df) * 45.0);
        acc += sc * wgt;
        ws += wgt;
      }
      rgb = mix(rgb, acc / ws, m * fb.y);
    }
    if (fb.z > 0.001) rgb = mix(rgb, rgb * 1.08 + vec3(0.04, 0.03, 0.025), m * fb.z);
  }
  if ((u_layers & 1) != 0) {
    vec4 tn = texture(u_tint, quv);
    if (tn.a > 0.002) {
      vec3 s = tn.rgb;
      vec3 ovl = mix(2.0 * rgb * s, 1.0 - 2.0 * (1.0 - rgb) * (1.0 - s), step(0.5, rgb));
      vec3 mul = rgb * s * 1.2;
      rgb = mix(rgb, mix(ovl, mul, 0.35), tn.a);
    }
  }
  vec4 outc = withRgb(rgb, c.a);
  if ((u_layers & 2) != 0) {
    vec4 ov = texture(u_ov, uv);
    outc = vec4(ov.rgb * ov.a, ov.a) + outc * (1.0 - ov.a);
  }
  return outc;
}
void main() { o = effect(v_uv); }
`;
