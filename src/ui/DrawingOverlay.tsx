// Outil Dessin : on dessine directement sur l'aperçu, à l'Apple Pencil (pression, inclinaison,
// survol), au stylet, au doigt ou à la souris. Chaque trait devient une partie d'un clip « Dessin ».

import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import {
  Brush, Check, Eraser, Feather, Hand, Highlighter, Paintbrush, PenLine, Pencil, Sparkles, SprayCan, Trash2, Undo2,
} from 'lucide-react';
import type { BrushId, Clip, Stroke } from '../types';
import { useEditor } from '../state/store';
import { addStroke, clearDrawing, stopDrawing, undoStroke } from '../state/actions';
import { BRUSHES, DRAW_COLORS, PT, drawStroke, setDrawingEditing } from '../engine/drawing';
import { getProp } from '../engine/timeline';
import { usePen } from './pen';

const KEY = 'atelier.brush';

interface BrushSettings {
  brush: BrushId;
  color: string;
  /** Taille et opacité mémorisées pour chaque pinceau. */
  sizes: Partial<Record<BrushId, number>>;
  opacities: Partial<Record<BrushId, number>>;
  smoothing: number;
  pressure: boolean;
  /** Dessiner au doigt : 'auto' = oui tant qu'aucun stylet n'a été utilisé. */
  finger: 'auto' | 'on' | 'off';
  recent: string[];
}

const DEFAULTS: BrushSettings = { brush: 'pen', color: '#ffffff', sizes: {}, opacities: {}, smoothing: 0.35, pressure: true, finger: 'auto', recent: [] };

function load(): BrushSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export const useBrush = create<BrushSettings>(load);
useBrush.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage indisponible */
  }
});

const brushDef = (id: BrushId) => BRUSHES.find((b) => b.id === id) ?? BRUSHES[0];
export const brushSize = (s: BrushSettings) => s.sizes[s.brush] ?? brushDef(s.brush).size;
export const brushOpacity = (s: BrushSettings) => s.opacities[s.brush] ?? brushDef(s.brush).opacity;

export const BRUSH_ICONS: Record<BrushId, typeof Brush> = {
  pen: PenLine, marker: Brush, highlighter: Highlighter, neon: Sparkles, pencil: Pencil,
  brush: Paintbrush, airbrush: SprayCan, calligraphy: Feather, eraser: Eraser,
};

/** Libellés courts dans la barre (le nom complet est dans l'info-bulle). */
const SHORT: Partial<Record<BrushId, string>> = { airbrush: 'Aéro', calligraphy: 'Plume', highlighter: 'Surligneur' };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Inclinaison du stylet : 1 = droit, 0 = couché (Apple Pencil). */
function tiltOf(e: PointerEvent) {
  if (e.pointerType !== 'pen') return 1;
  const alt = (e as PointerEvent & { altitudeAngle?: number }).altitudeAngle;
  if (typeof alt === 'number' && alt > 0) return clamp(alt / (Math.PI / 2), 0, 1);
  if (e.tiltX || e.tiltY) {
    const tx = Math.tan((e.tiltX * Math.PI) / 180);
    const ty = Math.tan((e.tiltY * Math.PI) / 180);
    return clamp(Math.atan(1 / Math.max(1e-6, Math.hypot(tx, ty))) / (Math.PI / 2), 0, 1);
  }
  return 1;
}

interface Live {
  id: number;
  type: string;
  pts: number[];
  real: boolean;
  sim: number;
  last: { x: number; y: number; t: number } | null;
  sx: number;
  sy: number;
}

/** Transformation inverse du clip (s'il a été déplacé / agrandi / tourné) : écran → dessin. */
function inverseMap(c: Clip | undefined, t: number, W: number, H: number) {
  if (!c) return { map: (x: number, y: number) => [x, y], k: 1 };
  const lt = Math.max(0, t - c.start);
  const k = Math.max(0.01, getProp(c, 'scale', lt));
  const rot = (-getProp(c, 'rotation', lt) * Math.PI) / 180;
  const ox = getProp(c, 'x', lt);
  const oy = getProp(c, 'y', lt);
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return {
    k,
    map: (x: number, y: number) => {
      const dx = x * W - (W / 2 + ox * W);
      const dy = y * H - (H / 2 + oy * H);
      const rx = (dx * cos - dy * sin) / k;
      const ry = (dx * sin + dy * cos) / k;
      return [rx / W + 0.5, ry / H + 0.5];
    },
  };
}

export function DrawingOverlay({ width, height }: { width: number; height: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live | null>(null);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const raf = useRef(0);
  const clipId = useEditor((s) => s.drawing?.clipId ?? null);
  const penSeen = usePen((s) => s.seen);
  const finger = useBrush((s) => s.finger);
  const fingerDraws = finger === 'on' || (finger === 'auto' && !penSeen);

  useEffect(() => {
    setDrawingEditing(clipId);
    return () => setDrawingEditing(null);
  }, [clipId]);

  // Safari iPad : sans ça, le Pencil peut sélectionner du texte ou faire défiler la page.
  useEffect(() => {
    const el = cv.current;
    if (!el) return;
    const stop = (e: TouchEvent) => e.cancelable && e.preventDefault();
    el.addEventListener('touchstart', stop, { passive: false });
    el.addEventListener('touchmove', stop, { passive: false });
    return () => {
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('touchmove', stop);
    };
  }, []);

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.max(2, Math.round(width * dpr));
  const H = Math.max(2, Math.round(height * dpr));

  const paint = () => {
    raf.current = 0;
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    const b = useBrush.getState();
    const l = live.current;
    if (l && l.pts.length) {
      drawStroke(ctx, { brush: b.brush, color: b.color, size: brushSize(b), opacity: brushOpacity(b), seed: 1, pts: l.pts }, W, H, Infinity, true);
    }
    const h = hover.current;
    if (h && !l) {
      // Survol du Pencil (ou souris) : on montre où et à quelle taille il va dessiner.
      const r = Math.max(2, (brushSize(b) * Math.min(W, H)) / 1080 / 2);
      ctx.beginPath();
      ctx.arc(h.x * W, h.y * H, r, 0, Math.PI * 2);
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = 'rgba(0,0,0,.6)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(h.x * W, h.y * H, Math.max(1, r - 1.5 * dpr), 0, Math.PI * 2);
      ctx.strokeStyle = b.brush === 'eraser' ? '#fff' : b.color;
      ctx.stroke();
    }
  };
  const schedule = () => {
    if (!raf.current) raf.current = requestAnimationFrame(paint);
  };

  const pos = (e: PointerEvent) => {
    const r = cv.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const addPoint = (l: Live, e: PointerEvent) => {
    const b = useBrush.getState();
    const { x, y } = pos(e);
    const k = 1 - b.smoothing * 0.8;
    if (!l.last) {
      l.sx = x;
      l.sy = y;
    } else {
      l.sx += (x - l.sx) * k;
      l.sy += (y - l.sy) * k;
    }
    let p = 0.6;
    if (b.pressure) {
      if (e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1) l.real = true;
      if (l.real) p = clamp(Math.pow(e.pressure, 0.75), 0.03, 1);
      else {
        // Pas de pression (Pencil USB-C, doigt, souris) : on la simule avec la vitesse du geste.
        const unit = Math.min(W, H) / 1080 / dpr;
        if (l.last) {
          const dt = Math.max(1, e.timeStamp - l.last.t);
          const d = Math.hypot((x - l.last.x) * width, (y - l.last.y) * height) / Math.max(1e-6, unit);
          const target = clamp(1.05 - (d / dt) * 0.3, 0.3, 1);
          l.sim += (target - l.sim) * 0.22;
        }
        p = l.sim;
      }
    }
    const prev = l.pts.length - PT;
    // Points trop proches : inutiles (le Pencil envoie jusqu'à 240 points par seconde).
    if (prev >= 0 && Math.hypot((l.sx - l.pts[prev]) * W, (l.sy - l.pts[prev + 1]) * H) < 0.6 * dpr) {
      l.pts[prev + 2] = Math.max(l.pts[prev + 2], p);
    } else l.pts.push(l.sx, l.sy, p, tiltOf(e));
    l.last = { x, y, t: e.timeStamp };
  };

  const onDown = (e: React.PointerEvent) => {
    const ne = e.nativeEvent;
    if (e.pointerType === 'touch' && (!fingerDraws || usePen.getState().down)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (live.current) return; // un deuxième contact (paume) pendant un trait : ignoré
    e.preventDefault();
    cv.current!.setPointerCapture(e.pointerId);
    hover.current = null;
    const l: Live = { id: e.pointerId, type: e.pointerType, pts: [], real: false, sim: 0.55, last: null, sx: 0, sy: 0 };
    live.current = l;
    addPoint(l, ne);
    schedule();
  };

  const onMove = (e: React.PointerEvent) => {
    const l = live.current;
    const ne = e.nativeEvent;
    if (!l) {
      if (e.pointerType !== 'touch' && e.buttons === 0) {
        hover.current = pos(ne);
        schedule();
      }
      return;
    }
    if (e.pointerId !== l.id) return;
    const evs = typeof ne.getCoalescedEvents === 'function' ? ne.getCoalescedEvents() : [];
    for (const ce of evs.length ? evs : [ne]) addPoint(l, ce);
    schedule();
  };

  const finish = (e: React.PointerEvent, cancel = false) => {
    const l = live.current;
    if (!l || e.pointerId !== l.id) return;
    live.current = null;
    if (!cancel && l.pts.length) {
      const s = useEditor.getState();
      const clip = clipId ? s.project.clips.find((c) => c.id === clipId) : undefined;
      const inside = clip && s.time >= clip.start && s.time < clip.start + clip.duration;
      const inv = inverseMap(inside ? clip : undefined, s.time, W, H);
      const pts: number[] = [];
      for (let i = 0; i < l.pts.length; i += PT) {
        const [x, y] = inv.map(l.pts[i], l.pts[i + 1]);
        pts.push(+x.toFixed(5), +y.toFixed(5), +l.pts[i + 2].toFixed(3), +l.pts[i + 3].toFixed(3));
      }
      const b = useBrush.getState();
      const stroke: Stroke = {
        brush: b.brush, color: b.color, size: +(brushSize(b) / inv.k).toFixed(2), opacity: brushOpacity(b),
        seed: Math.floor(Math.random() * 1e9), pts,
      };
      addStroke(stroke);
      if (b.brush !== 'eraser' && !b.recent.includes(b.color) && !DRAW_COLORS.includes(b.color)) {
        useBrush.setState({ recent: [b.color, ...b.recent].slice(0, 6) });
      }
    }
    // On garde le trait affiché une image de plus, le temps que l'aperçu le reprenne.
    requestAnimationFrame(() => requestAnimationFrame(schedule));
  };

  return (
    <canvas
      ref={cv}
      className={`draw-layer ${fingerDraws ? 'finger' : ''}`}
      width={W}
      height={H}
      style={{ width, height }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
      onPointerLeave={() => {
        if (!live.current && hover.current) {
          hover.current = null;
          schedule();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

export function DrawingBar() {
  const b = useBrush();
  const clipId = useEditor((s) => s.drawing?.clipId ?? null);
  const strokes = useEditor((s) => (clipId ? s.project.clips.find((c) => c.id === clipId)?.drawing?.strokes.length ?? 0 : 0));
  const pen = usePen();
  const fingerDraws = b.finger === 'on' || (b.finger === 'auto' && !pen.seen);
  const size = brushSize(b);
  const opacity = brushOpacity(b);
  const [more, setMore] = useState(false);
  const def = brushDef(b.brush);

  return (
    <div className="draw-bar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="draw-row">
        <div className="draw-brushes">
          {BRUSHES.map((br) => {
            const Icon = BRUSH_ICONS[br.id];
            return (
              <button key={br.id} className={`draw-tool ${b.brush === br.id ? 'active' : ''}`} title={`${br.name} — ${br.help}`} onClick={() => useBrush.setState({ brush: br.id })}>
                <Icon size={17} />
                <span>{SHORT[br.id] ?? br.name}</span>
              </button>
            );
          })}
        </div>
        <div className="draw-actions">
          <button className="icon-btn" title="Retirer le dernier trait" disabled={!strokes} onClick={() => clipId && undoStroke(clipId)}>
            <Undo2 size={17} />
          </button>
          <button className="icon-btn" title="Tout effacer" disabled={!strokes} onClick={() => clipId && clearDrawing(clipId)}>
            <Trash2 size={16} />
          </button>
          <button className="btn primary small" onClick={stopDrawing} title="Terminer (Échap)">
            <Check size={15} /> Terminer
          </button>
        </div>
      </div>
      <div className="draw-row">
        <div className="draw-colors">
          {[...DRAW_COLORS, ...b.recent].map((c, i) => (
            <button key={c + i} className={`swatch ${b.color === c ? 'active' : ''}`} style={{ background: c }} title={c} onClick={() => useBrush.setState({ color: c })} />
          ))}
          <label className="swatch custom" title="Autre couleur">
            <input type="color" value={b.color} onChange={(e) => useBrush.setState({ color: e.target.value })} />
          </label>
        </div>
        <label className="draw-slider" title="Épaisseur">
          <span>Taille</span>
          <input type="range" min={1} max={160} step={1} value={size}
            style={{ '--pct': `${((size - 1) / 159) * 100}%` } as React.CSSProperties}
            onChange={(e) => useBrush.setState({ sizes: { ...b.sizes, [b.brush]: Number(e.target.value) } })} />
          <em>{size}</em>
        </label>
        {b.brush !== 'eraser' && (
          <label className="draw-slider" title="Opacité">
            <span>Opacité</span>
            <input type="range" min={0.05} max={1} step={0.05} value={opacity}
              style={{ '--pct': `${((opacity - 0.05) / 0.95) * 100}%` } as React.CSSProperties}
              onChange={(e) => useBrush.setState({ opacities: { ...b.opacities, [b.brush]: Number(e.target.value) } })} />
            <em>{Math.round(opacity * 100)} %</em>
          </label>
        )}
        <button className={`chip ${more ? 'active' : ''}`} onClick={() => setMore(!more)}>Réglages</button>
      </div>
      {more && (
        <div className="draw-row draw-more">
          <label className="draw-slider" title="Lisse les tremblements de la main">
            <span>Lissage</span>
            <input type="range" min={0} max={1} step={0.05} value={b.smoothing}
              style={{ '--pct': `${b.smoothing * 100}%` } as React.CSSProperties}
              onChange={(e) => useBrush.setState({ smoothing: Number(e.target.value) })} />
            <em>{Math.round(b.smoothing * 100)} %</em>
          </label>
          <label className="check">
            <input type="checkbox" checked={b.pressure} onChange={(e) => useBrush.setState({ pressure: e.target.checked })} />
            Sensible à la pression
          </label>
          <button className={`chip ${fingerDraws ? 'active' : ''}`} title="Dessiner aussi avec le doigt (sinon le doigt et la paume sont ignorés)"
            onClick={() => useBrush.setState({ finger: fingerDraws ? 'off' : 'on' })}>
            <Hand size={12} /> Dessiner au doigt : {fingerDraws ? 'oui' : 'non'}
          </button>
        </div>
      )}
      <div className="draw-status">
        {def.help}
        {' · '}
        {pen.seen
          ? pen.pressure
            ? 'Apple Pencil détecté : pression et inclinaison actives, paume ignorée.'
            : 'Stylet détecté (sans pression : elle est simulée avec la vitesse du trait).'
          : 'Dessine à l’Apple Pencil, au doigt ou à la souris.'}
      </div>
    </div>
  );
}
