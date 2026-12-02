// Rendu des textes dans un canevas, mis en cache tant que le style ne change pas.

import type { TextStyle } from '../types';
import { bumpMedia } from '../media/registry';

export const FONTS = [
  'Inter',
  'Montserrat',
  'Poppins',
  'Bebas Neue',
  'Anton',
  'Oswald',
  'Playfair Display',
  'Lobster',
  'Pacifico',
  'Caveat',
  'Permanent Marker',
  'Roboto Mono',
];

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

interface Entry {
  key: string;
  canvas: AnyCanvas;
  w: number;
  h: number;
}

const cache = new Map<string, Entry>();
const pendingFonts = new Set<string>();

const makeCanvas = (w: number, h: number): AnyCanvas => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

export const fontString = (s: TextStyle, px: number) =>
  `${s.italic ? 'italic ' : ''}${s.bold ? '700' : '400'} ${px}px "${s.fontFamily}", system-ui, sans-serif`;

export async function ensureFonts(styles: TextStyle[]) {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all(styles.map((s) => document.fonts.load(fontString(s, 48), s.content).catch(() => undefined)));
}

export function renderText(
  id: string,
  s: TextStyle,
  scale: number,
  reveal: number,
): { canvas: AnyCanvas; w: number; h: number; key: string } {
  const px = Math.max(4, s.fontSize * scale);
  const font = fontString(s, px);
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(font) && !pendingFonts.has(font)) {
    pendingFonts.add(font);
    document.fonts.load(font).then(() => {
      cache.clear();
      bumpMedia();
    });
  }
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  const total = content.replace(/\n/g, '').length;
  const visible = reveal >= 1 ? total : Math.floor(total * reveal);
  const key = JSON.stringify([s, scale, visible]);
  const hit = cache.get(id);
  if (hit && hit.key === key) return hit;

  const lines = content.split('\n');
  const measure = makeCanvas(1, 1).getContext('2d') as CanvasRenderingContext2D;
  measure.font = font;
  const ls = s.letterSpacing * scale;
  if ('letterSpacing' in measure) (measure as unknown as { letterSpacing: string }).letterSpacing = `${ls}px`;
  const widths = lines.map((l) => measure.measureText(l || ' ').width);
  const lineH = px * s.lineHeight;
  const pad = s.bgPadding * scale;
  const margin = px * 0.25 + s.strokeWidth * scale + px * 0.3 * s.shadow;
  const textW = Math.max(...widths, 1);
  const w = Math.ceil(textW + pad * 2 + margin * 2);
  const h = Math.ceil(lineH * lines.length + pad * 2 + margin * 2);
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.font = font;
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${ls}px`;
  ctx.textBaseline = 'middle';

  if (s.bgOpacity > 0) {
    ctx.save();
    ctx.globalAlpha = s.bgOpacity;
    ctx.fillStyle = s.bgColor;
    ctx.beginPath();
    const r = Math.min(s.bgRadius * scale, (h - margin * 2) / 2);
    ctx.roundRect(margin, margin, w - margin * 2, h - margin * 2, r);
    ctx.fill();
    ctx.restore();
  }

  let remaining = visible;
  lines.forEach((line, i) => {
    const shown = remaining >= line.length ? line : line.slice(0, Math.max(0, remaining));
    remaining -= line.length;
    if (!shown) return;
    const y = margin + pad + lineH * i + lineH / 2;
    let x: number;
    if (s.align === 'left') {
      ctx.textAlign = 'left';
      x = margin + pad;
    } else if (s.align === 'right') {
      ctx.textAlign = 'right';
      x = w - margin - pad;
    } else {
      ctx.textAlign = 'left';
      x = margin + pad + (textW - widths[i]) / 2;
    }
    if (s.shadow > 0) {
      ctx.shadowColor = s.shadowColor;
      ctx.shadowBlur = px * 0.25 * s.shadow;
      ctx.shadowOffsetY = px * 0.06 * s.shadow;
    }
    if (s.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.strokeColor;
      ctx.lineWidth = s.strokeWidth * scale * 2;
      ctx.strokeText(shown, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = s.color;
    ctx.fillText(shown, x, y);
    ctx.shadowColor = 'transparent';
  });

  const entry = { key, canvas, w, h };
  cache.set(id, entry);
  return entry;
}

export function dropText(id: string) {
  cache.delete(id);
}
