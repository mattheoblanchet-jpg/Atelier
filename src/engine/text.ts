// Rendu des textes dans un canevas (mis en cache), avec animations lettre par lettre.

import type { TextStyle } from '../types';
import type { TextAnimState } from './timeline';
import { bumpMedia } from '../media/registry';
import { ensureFontLoaded } from '../media/fonts';

/** Polices proposées en premier dans la liste (toutes les polices Google restent disponibles). */
export const FONTS = [
  'Inter', 'Montserrat', 'Poppins', 'Bebas Neue', 'Anton', 'Oswald', 'Playfair Display', 'Lobster', 'Pacifico',
  'Caveat', 'Permanent Marker', 'Roboto Mono',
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
  await Promise.all(
    styles.map(async (s) => {
      await ensureFontLoaded(s.fontFamily).catch(() => undefined);
      await document.fonts.load(fontString(s, 48), s.content).catch(() => undefined);
    }),
  );
  cache.clear();
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (u: number) => 1 - Math.pow(1 - clamp01(u), 3);
const backOut = (u: number) => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
const bounceOut = (u: number) => {
  const n1 = 7.5625, d1 = 2.75;
  if (u < 1 / d1) return n1 * u * u;
  if (u < 2 / d1) return n1 * (u -= 1.5 / d1) * u + 0.75;
  if (u < 2.5 / d1) return n1 * (u -= 2.25 / d1) * u + 0.9375;
  return n1 * (u -= 2.625 / d1) * u + 0.984375;
};

interface Glyph {
  ch: string;
  x: number;
  w: number;
  line: number;
  index: number;
  word: number;
}

export function renderText(
  id: string,
  s: TextStyle,
  scale: number,
  reveal: number,
  anim: TextAnimState | null = null,
): { canvas: AnyCanvas; w: number; h: number; key: string } {
  const px = Math.max(4, s.fontSize * scale);
  const font = fontString(s, px);
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(font) && !pendingFonts.has(font)) {
    pendingFonts.add(font);
    ensureFontLoaded(s.fontFamily)
      .catch(() => undefined)
      .then(() => document.fonts.load(font))
      .then(() => {
        cache.clear();
        bumpMedia();
      })
      .catch(() => undefined);
  }
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  const total = content.replace(/\n/g, '').length;
  const visible = reveal >= 1 ? total : Math.floor(total * reveal);
  const animKey = anim
    ? [anim.inType, anim.inQ.toFixed(3), anim.outType, anim.outQ.toFixed(3), anim.loop, anim.loop ? anim.time.toFixed(3) : 0, anim.speed, anim.amount]
    : null;
  const key = JSON.stringify([s, scale, visible, animKey]);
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
  const extra = anim ? px * 0.9 : 0;
  const margin = px * 0.25 + s.strokeWidth * scale + px * 0.3 * s.shadow + extra;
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
    ctx.roundRect(margin - extra * 0, margin, w - margin * 2, h - margin * 2, r);
    ctx.fill();
    ctx.restore();
  }

  const lineX = (i: number) => {
    if (s.align === 'left') return margin + pad;
    if (s.align === 'right') return w - margin - pad - widths[i];
    return margin + pad + (textW - widths[i]) / 2;
  };
  const lineY = (i: number) => margin + pad + lineH * i + lineH / 2;

  const setShadow = () => {
    if (s.shadow > 0) {
      ctx.shadowColor = s.shadowColor;
      ctx.shadowBlur = px * 0.25 * s.shadow;
      ctx.shadowOffsetY = px * 0.06 * s.shadow;
    }
  };
  const drawRun = (text: string, x: number, y: number, fill: string) => {
    ctx.textAlign = 'left';
    setShadow();
    if (s.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.strokeColor;
      ctx.lineWidth = s.strokeWidth * scale * 2;
      ctx.strokeText(text, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
    ctx.shadowColor = 'transparent';
  };

  if (!anim) {
    let remaining = visible;
    lines.forEach((line, i) => {
      const shown = remaining >= line.length ? line : line.slice(0, Math.max(0, remaining));
      remaining -= line.length;
      if (shown) drawRun(shown, lineX(i), lineY(i), s.color);
    });
  } else {
    // Découpe en lettres avec leur position.
    const glyphs: Glyph[] = [];
    let index = 0;
    let word = 0;
    lines.forEach((line, li) => {
      const chars = Array.from(line);
      let prefix = '';
      for (const ch of chars) {
        const x0 = measure.measureText(prefix).width;
        prefix += ch;
        const x1 = measure.measureText(prefix).width;
        if (ch === ' ') word++;
        glyphs.push({ ch, x: lineX(li) + x0, w: x1 - x0, line: li, index, word });
        index++;
      }
      word++;
    });
    const n = Math.max(1, glyphs.length);
    const nWords = Math.max(1, word);
    for (const g of glyphs) {
      if (g.ch === ' ' || g.index >= visible) continue;
      const rank = (anim.inType === 'words-fade' || anim.outType === 'words-fade' ? g.word / nWords : g.index / n);
      const qi = anim.inType ? clamp01(anim.inQ * 2 - rank) : 1;
      const qo = anim.outType ? clamp01(anim.outQ * 2 - (1 - rank)) : 1;
      let alpha = 1;
      let dy = 0;
      let sc = 1;
      let blur = 0;
      const apply = (type: string | null, q: number) => {
        if (!type) return;
        const e = ease(q);
        switch (type) {
          case 'letters-fade':
          case 'words-fade':
            alpha *= e;
            break;
          case 'letters-rise':
            alpha *= e;
            dy += (1 - e) * px * 0.6;
            break;
          case 'letters-pop':
            sc *= Math.max(0, backOut(clamp01(q)));
            alpha *= clamp01(q * 3);
            break;
          case 'letters-drop':
            dy -= (1 - bounceOut(clamp01(q))) * px * 1.2;
            alpha *= clamp01(q * 4);
            break;
          case 'letters-blur':
            blur += (1 - e) * px * 0.25;
            alpha *= e;
            break;
        }
      };
      apply(anim.inType, qi);
      apply(anim.outType, qo);
      let fill = s.color;
      if (anim.loop === 'wave-letters') dy += Math.sin(anim.time * anim.speed * Math.PI * 2 + g.index * 0.5) * px * 0.15 * anim.amount;
      if (anim.loop === 'rainbow') fill = `hsl(${(g.index * 25 + anim.time * 120 * anim.speed) % 360}, 90%, 62%)`;
      if (alpha <= 0.002 || sc <= 0.002) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(1)}px)`;
      const cx = g.x + g.w / 2;
      const cy = lineY(g.line) + dy;
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      drawRun(g.ch, -g.w / 2, 0, fill);
      ctx.restore();
    }
  }

  const entry = { key, canvas, w, h };
  cache.set(id, entry);
  return entry;
}

export function dropText(id: string) {
  cache.delete(id);
}

export function clearTextCache() {
  cache.clear();
}
