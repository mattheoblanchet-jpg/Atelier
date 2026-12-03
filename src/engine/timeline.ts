// Logique temporelle pure, partagée par l'aperçu et l'export :
// quels clips sont visibles à un instant t, avec quelles animations,
// transitions, images clés et quel volume.

import type { AnimProp, AnimType, Clip, LoopType, ParamValue, Project, Track, TransitionType } from '../types';

export const EPS = 1e-3;

export const clipEnd = (c: Clip) => c.start + c.duration;

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, clipEnd(c));
  return d;
}

/** Vitesse instantanée à l'instant local lt (courbe de vitesse ou vitesse constante). */
export function speedAt(c: Clip, lt: number): number {
  const pts = c.speedCurve;
  if (!pts || pts.length < 2) return c.speed;
  const x = Math.min(1, Math.max(0, lt / Math.max(1e-6, c.duration)));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (x >= a.x && x <= b.x) return a.v + ((b.v - a.v) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
  }
  return pts[pts.length - 1].v;
}

/** Secondes de média source consommées entre le début du clip et l'instant local lt. */
export function sourceOffset(c: Clip, lt: number): number {
  const pts = c.speedCurve;
  if (!pts || pts.length < 2) return lt * c.speed;
  const D = Math.max(1e-6, c.duration);
  if (lt <= 0) return lt * pts[0].v;
  if (lt >= D) return sourceOffset(c, D - 1e-9) + (lt - D) * pts[pts.length - 1].v;
  const x = lt / D;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (x <= a.x) break;
    const x1 = Math.min(x, b.x);
    const vb = a.v + ((b.v - a.v) * (x1 - a.x)) / Math.max(1e-6, b.x - a.x);
    acc += ((a.v + vb) / 2) * (x1 - a.x);
  }
  return acc * D;
}

/** Durée de média source couverte par le clip entier. */
export const sourceSpan = (c: Clip) => (c.hold ? 0 : sourceOffset(c, c.duration));

/** Vitesse moyenne d'une courbe (pour recalculer la durée d'un clip). */
export function curveAverage(pts: { x: number; v: number }[]): number {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) acc += ((pts[i].v + pts[i + 1].v) / 2) * (pts[i + 1].x - pts[i].x);
  return Math.max(0.01, acc);
}

export const sourceTime = (c: Clip, t: number) => {
  if (c.hold) return c.inPoint;
  const off = sourceOffset(c, t - c.start);
  return c.reverse ? c.inPoint + sourceSpan(c) - off : c.inPoint + off;
};

export const isGLTransition = (t: TransitionType | undefined | null): t is `gl:${string}` => !!t && t.startsWith('gl:');

export const isMediaClip = (c: Clip) => c.type === 'video' || c.type === 'audio';

export function trackClips(p: Project, trackId: string): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (u: number) => u * u * (3 - 2 * u);
const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3);
const backOut = (u: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};

// ---------- Images clés ----------

export function baseValue(c: Clip, prop: AnimProp): number {
  return prop === 'volume' ? c.volume : c.transform[prop];
}

export function getProp(c: Clip, prop: AnimProp | string, localT: number): number {
  if (!CORE.has(prop)) return getAnimated(c, prop, localT);
  const kfs = c.keyframes[prop];
  if (!kfs || kfs.length === 0) return baseValue(c, prop as AnimProp);
  if (localT <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (localT >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (localT >= a.t && localT < b.t) {
      if (a.ease === 'hold') return a.v;
      let u = (localT - a.t) / Math.max(1e-6, b.t - a.t);
      if (a.ease === 'ease') u = smooth(u);
      return a.v + (b.v - a.v) * u;
    }
  }
  return last.v;
}

export function keyframeAt(c: Clip, prop: string, localT: number, tol = 1 / 60) {
  return (c.keyframes[prop] ?? []).findIndex((k) => Math.abs(k.t - localT) <= tol);
}

// ---------- Images clés sur n'importe quel réglage (« color.exposure », « mask.x », « fx.<id>.<param> ») ----------

const CORE = new Set(['x', 'y', 'scale', 'rotation', 'opacity', 'volume']);

export function getBase(c: Clip, path: string): number {
  if (CORE.has(path)) return baseValue(c, path as AnimProp);
  const [head, a, b] = path.split('.');
  if (head === 'color') return Number((c.color as unknown as Record<string, unknown>)[a] ?? 0);
  if (head === 'effects') return Number((c.effects as unknown as Record<string, number>)[a] ?? 0);
  if (head === 'mask') return Number((c.mask as unknown as Record<string, unknown>)[a] ?? 0);
  if (head === 'fx') return Number(c.fx.find((e) => e.id === a)?.params[b] ?? 0);
  if (head === 'face') return Number((c.face as unknown as Record<string, unknown> | null)?.[a] ?? 0);
  if (head === 'vr') return Number((c.vr as unknown as Record<string, unknown> | null)?.[a] ?? 0);
  return 0;
}

export function setBase(c: Clip, path: string, v: number) {
  if (CORE.has(path)) {
    if (path === 'volume') c.volume = v;
    else c.transform[path as Exclude<AnimProp, 'volume'>] = v;
    return;
  }
  const [head, a, b] = path.split('.');
  if (head === 'color') (c.color as unknown as Record<string, number>)[a] = v;
  else if (head === 'effects') (c.effects as unknown as Record<string, number>)[a] = v;
  else if (head === 'mask') (c.mask as unknown as Record<string, number>)[a] = v;
  else if (head === 'fx') {
    const e = c.fx.find((x) => x.id === a);
    if (e) e.params[b] = v;
  } else if (head === 'face' && c.face) (c.face as unknown as Record<string, number>)[a] = v;
  else if (head === 'vr' && c.vr) (c.vr as unknown as Record<string, number>)[a] = v;
}

function interp(kfs: { t: number; v: number; ease: string }[], lt: number): number {
  if (lt <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (lt >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (lt >= a.t && lt < b.t) {
      if (a.ease === 'hold') return a.v;
      let u = (lt - a.t) / Math.max(1e-6, b.t - a.t);
      if (a.ease === 'ease') u = u * u * (3 - 2 * u);
      return a.v + (b.v - a.v) * u;
    }
  }
  return last.v;
}

export function getAnimated(c: Clip, path: string, lt: number): number {
  const kfs = c.keyframes[path];
  return kfs && kfs.length ? interp(kfs, lt) : getBase(c, path);
}

/** Copie du clip avec les réglages animés (couleur, masque, effets) évalués à l'instant local lt. */
export function animateClip(c: Clip, lt: number): Clip {
  const paths = Object.keys(c.keyframes).filter((k) => k.includes('.') && c.keyframes[k]?.length);
  if (!paths.length) return c;
  const out: Clip = {
    ...c, color: { ...c.color }, effects: { ...c.effects }, mask: { ...c.mask }, fx: c.fx.map((e) => ({ ...e, params: { ...e.params } })),
    face: c.face ? { ...c.face } : c.face, vr: c.vr ? { ...c.vr } : c.vr,
  };
  for (const p of paths) setBase(out, p, interp(c.keyframes[p]!, lt));
  return out;
}

// ---------- Effets de calque ----------

export interface LayerFx {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  blur: number;
  dim: number;
  dimColor: [number, number, number];
  /** Balayage : direction et progression (0..1), ou null. */
  wipe: { dir: [number, number]; progress: number } | null;
  /** Machine à écrire : fraction du texte visible. */
  reveal: number;
  hidden: boolean;
  /** Étirement horizontal / vertical. */
  sx: number;
  sy: number;
  /** Animations de texte lettre par lettre. */
  text: TextAnimState | null;
}

export interface TextAnimState {
  inType: AnimType | null;
  inQ: number;
  outType: AnimType | null;
  outQ: number;
  loop: LoopType | null;
  time: number;
  speed: number;
  amount: number;
}

const baseFx = (): LayerFx => ({
  opacity: 1,
  dx: 0,
  dy: 0,
  scale: 1,
  rotation: 0,
  blur: 0,
  dim: 0,
  dimColor: [0, 0, 0],
  wipe: null,
  reveal: 1,
  hidden: false,
  sx: 1,
  sy: 1,
  text: null,
});

const bounceOut = (u: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (u < 1 / d1) return n1 * u * u;
  if (u < 2 / d1) return n1 * (u -= 1.5 / d1) * u + 0.75;
  if (u < 2.5 / d1) return n1 * (u -= 2.25 / d1) * u + 0.9375;
  return n1 * (u -= 2.625 / d1) * u + 0.984375;
};

export const TEXT_ANIMS: AnimType[] = ['letters-fade', 'letters-rise', 'letters-pop', 'letters-drop', 'letters-blur', 'words-fade'];

/** u = progression linéaire (1 : complètement présent, 0 : absent). */
function applyAnim(fx: LayerFx, type: AnimType, u: number, isText: boolean) {
  const q = easeOutCubic(clamp01(u));
  const r = 1 - q;
  switch (type) {
    case 'fade':
      fx.opacity *= q;
      break;
    case 'slide-left':
      fx.dx -= r;
      break;
    case 'slide-right':
      fx.dx += r;
      break;
    case 'slide-up':
      fx.dy -= r;
      break;
    case 'slide-down':
      fx.dy += r;
      break;
    case 'zoom-in':
      fx.scale *= 0.3 + 0.7 * q;
      fx.opacity *= q;
      break;
    case 'zoom-out':
      fx.scale *= 1 + 0.8 * r;
      fx.opacity *= q;
      break;
    case 'pop':
      fx.scale *= Math.max(0, backOut(clamp01(u)));
      fx.opacity *= clamp01(u * 3);
      break;
    case 'spin':
      fx.rotation += 180 * r;
      fx.scale *= q;
      break;
    case 'blur':
      fx.blur += r;
      fx.opacity *= q;
      break;
    case 'typewriter':
      fx.reveal = Math.min(fx.reveal, clamp01(u));
      break;
    case 'drop':
      fx.dy -= (1 - bounceOut(clamp01(u))) * 0.7;
      break;
    case 'rise':
      fx.dy += r * 0.25;
      fx.opacity *= q;
      break;
    case 'flip-x':
      fx.sx *= Math.max(0.001, q);
      fx.opacity *= clamp01(u * 2);
      break;
    case 'flip-y':
      fx.sy *= Math.max(0.001, q);
      fx.opacity *= clamp01(u * 2);
      break;
    case 'stretch':
      fx.sx *= 1 + 1.5 * r;
      fx.sy *= Math.max(0.001, 1 - 0.6 * r);
      fx.opacity *= q;
      break;
    case 'squeeze':
      fx.sx *= Math.max(0.001, q);
      fx.sy *= 1 + 0.5 * r;
      break;
    case 'swing':
      fx.rotation += -35 * (1 - backOut(clamp01(u)));
      fx.opacity *= clamp01(u * 3);
      break;
    case 'rotate-in':
      fx.rotation -= 90 * r;
      fx.scale *= 0.5 + 0.5 * q;
      fx.opacity *= q;
      break;
    case 'blur-zoom':
      fx.blur += r;
      fx.scale *= 1 + 0.5 * r;
      fx.opacity *= q;
      break;
    case 'wipe-right':
      fx.wipe = { dir: [1, 0], progress: q };
      break;
    case 'wipe-left':
      fx.wipe = { dir: [-1, 0], progress: q };
      break;
    case 'wipe-up':
      fx.wipe = { dir: [0, -1], progress: q };
      break;
    case 'wipe-down':
      fx.wipe = { dir: [0, 1], progress: q };
      break;
    case 'shake-in':
      fx.dx += Math.sin(u * 45) * 0.04 * r;
      fx.opacity *= clamp01(u * 4);
      break;
    case 'flash':
      fx.dim = Math.max(fx.dim, r);
      fx.dimColor = [1, 1, 1];
      break;
    default:
      // Animations lettre par lettre : gérées par le moteur de texte, simple fondu sinon.
      if (!isText) fx.opacity *= q;
  }
}

function applyLoop(fx: LayerFx, type: LoopType, t: number, f: number, A: number) {
  const w = 2 * Math.PI * f * t;
  switch (type) {
    case 'pulse':
      fx.scale *= 1 + 0.06 * A * Math.sin(w);
      break;
    case 'heartbeat': {
      const ph = (f * t) % 1;
      fx.scale *= 1 + 0.09 * A * (Math.exp(-((ph - 0.1) ** 2) * 400) + 0.7 * Math.exp(-((ph - 0.3) ** 2) * 400));
      break;
    }
    case 'float':
      fx.dy += 0.02 * A * Math.sin(w);
      break;
    case 'swing':
      fx.rotation += 8 * A * Math.sin(w);
      break;
    case 'shake':
      fx.dx += 0.008 * A * Math.sin(w * 7.3);
      fx.dy += 0.008 * A * Math.cos(w * 9.1);
      fx.rotation += 1.5 * A * Math.sin(w * 5.7);
      break;
    case 'spin':
      fx.rotation += 360 * f * t * Math.max(0.2, A);
      break;
    case 'wobble':
      fx.sx *= 1 + 0.06 * A * Math.sin(w);
      fx.sy *= 1 - 0.06 * A * Math.sin(w);
      break;
    case 'bounce':
      fx.dy -= 0.05 * A * Math.abs(Math.sin(w / 2));
      break;
    case 'flicker':
      fx.opacity *= 1 - 0.6 * A * (Math.sin(w * 3.1) * Math.sin(w * 7.7) > 0.3 ? 1 : 0);
      break;
    case 'zoom-loop':
      fx.scale *= 1 + 0.08 * A * (0.5 - 0.5 * Math.cos(w));
      break;
    case 'drift':
      fx.dx += 0.02 * A * Math.sin(w * 0.5);
      fx.dy += 0.015 * A * Math.cos(w * 0.37);
      break;
  }
}

function applyTransition(fx: LayerFx, type: TransitionType, p: number, incoming: boolean) {
  const e = smooth(clamp01(p));
  switch (type) {
    case 'dissolve':
      if (incoming) fx.opacity *= e;
      break;
    case 'dip-black':
    case 'dip-white': {
      fx.dimColor = type === 'dip-black' ? [0, 0, 0] : [1, 1, 1];
      if (incoming) {
        if (p < 0.5) fx.hidden = true;
        else fx.dim = Math.max(fx.dim, 1 - (p - 0.5) * 2);
      } else {
        if (p >= 0.5) fx.hidden = true;
        else fx.dim = Math.max(fx.dim, p * 2);
      }
      break;
    }
    case 'push-left':
      fx.dx += incoming ? 1 - e : -e;
      break;
    case 'push-right':
      fx.dx += incoming ? -(1 - e) : e;
      break;
    case 'push-up':
      fx.dy += incoming ? 1 - e : -e;
      break;
    case 'push-down':
      fx.dy += incoming ? -(1 - e) : e;
      break;
    case 'wipe-left':
      if (incoming) fx.wipe = { dir: [-1, 0], progress: e };
      break;
    case 'wipe-right':
      if (incoming) fx.wipe = { dir: [1, 0], progress: e };
      break;
    case 'wipe-up':
      if (incoming) fx.wipe = { dir: [0, -1], progress: e };
      break;
    case 'wipe-down':
      if (incoming) fx.wipe = { dir: [0, 1], progress: e };
      break;
    case 'zoom':
      if (incoming) {
        fx.opacity *= e;
        fx.scale *= 0.85 + 0.15 * e;
      } else fx.scale *= 1 + 0.35 * e;
      break;
    case 'blur':
      if (incoming) {
        fx.blur += 1 - e;
        fx.opacity *= e;
      } else fx.blur += e;
      break;
    case 'spin':
      if (incoming) {
        fx.rotation -= 90 * (1 - e);
        fx.opacity *= e;
        fx.scale *= 0.6 + 0.4 * e;
      } else {
        fx.rotation += 90 * e;
        fx.scale *= 1 - 0.4 * e;
      }
      break;
  }
}

// ---------- Fenêtres actives (avec transitions) ----------

export interface ClipWindow {
  clip: Clip;
  /** Début effectif (peut précéder clip.start si transition entrante). */
  from: number;
  /** Fin effective (peut dépasser la fin si transition sortante). */
  to: number;
  inTrans: { type: TransitionType; start: number; duration: number } | null;
  outTrans: { type: TransitionType; start: number; duration: number } | null;
}

function transitionDuration(prev: Clip, next: Clip): number {
  if (!next.transition || next.transition.type === 'none') return 0;
  return Math.max(0, Math.min(next.transition.duration, prev.duration, next.duration));
}

export function trackWindows(p: Project, track: Track): ClipWindow[] {
  const clips = trackClips(p, track.id);
  return clips.map((c, i) => {
    const prev = clips[i - 1];
    const next = clips[i + 1];
    let from = c.start;
    let to = clipEnd(c);
    let inTrans: ClipWindow['inTrans'] = null;
    let outTrans: ClipWindow['outTrans'] = null;
    if (prev && Math.abs(clipEnd(prev) - c.start) < EPS) {
      const d = transitionDuration(prev, c);
      if (d > 0) {
        from = c.start - d / 2;
        inTrans = { type: c.transition!.type, start: from, duration: d };
      }
    }
    if (next && Math.abs(clipEnd(c) - next.start) < EPS) {
      const d = transitionDuration(c, next);
      if (d > 0) {
        to = next.start + d / 2;
        outTrans = { type: next.transition!.type, start: next.start - d / 2, duration: d };
      }
    }
    return { clip: c, from, to, inTrans, outTrans };
  });
}

// ---------- Construction d'une image ----------

export interface Layer {
  clip: Clip;
  track: Track;
  localT: number;
  srcT: number;
  fx: LayerFx;
}

function computeFx(w: ClipWindow, t: number): LayerFx {
  const c = w.clip;
  const fx = baseFx();
  const isText = c.type === 'text';
  const local = t - c.start;
  const remain = clipEnd(c) - t;
  let inQ = 1;
  let outQ = 1;
  if (c.anim.inType !== 'none' && c.anim.inDuration > 0 && local < c.anim.inDuration) {
    inQ = clamp01(local / c.anim.inDuration);
    applyAnim(fx, c.anim.inType, inQ, isText);
  }
  if (c.anim.outType !== 'none' && c.anim.outDuration > 0 && remain < c.anim.outDuration) {
    outQ = clamp01(remain / c.anim.outDuration);
    applyAnim(fx, c.anim.outType, outQ, isText);
  }
  if (c.anim.loopType && c.anim.loopType !== 'none') {
    applyLoop(fx, c.anim.loopType, Math.max(0, local), c.anim.loopSpeed || 1, c.anim.loopAmount ?? 1);
  }
  if (isText) {
    const textIn = TEXT_ANIMS.includes(c.anim.inType) ? c.anim.inType : null;
    const textOut = TEXT_ANIMS.includes(c.anim.outType) ? c.anim.outType : null;
    const textLoop = c.anim.loopType === 'wave-letters' || c.anim.loopType === 'rainbow' ? c.anim.loopType : null;
    if (textIn || textOut || textLoop) {
      fx.text = {
        inType: textIn, inQ, outType: textOut, outQ, loop: textLoop,
        time: Math.max(0, local), speed: c.anim.loopSpeed || 1, amount: c.anim.loopAmount ?? 1,
      };
    }
  }
  if (w.inTrans && !isGLTransition(w.inTrans.type) && t < w.inTrans.start + w.inTrans.duration) {
    applyTransition(fx, w.inTrans.type, (t - w.inTrans.start) / w.inTrans.duration, true);
  }
  if (w.outTrans && !isGLTransition(w.outTrans.type) && t >= w.outTrans.start) {
    applyTransition(fx, w.outTrans.type, (t - w.outTrans.start) / w.outTrans.duration, false);
  }
  return fx;
}

export type FrameItem =
  | { kind: 'layer'; layer: Layer }
  | { kind: 'gl'; from: Layer; to: Layer; name: string; progress: number; params?: Record<string, ParamValue> };

/** Éléments à dessiner à l'instant t (calques et transitions GL), du plus bas au plus haut. */
export function buildFrame(p: Project, t: number): FrameItem[] {
  const items: FrameItem[] = [];
  const videoTracks = p.tracks.filter((tr) => tr.kind === 'video');
  for (let i = videoTracks.length - 1; i >= 0; i--) {
    const track = videoTracks[i];
    if (track.hidden) continue;
    const active: { w: ClipWindow; layer: Layer }[] = [];
    for (const w of trackWindows(p, track)) {
      if (t < w.from || t >= w.to) continue;
      if (w.clip.type === 'audio') continue;
      const fx = computeFx(w, t);
      if (fx.hidden) continue;
      active.push({ w, layer: { clip: w.clip, track, localT: t - w.clip.start, srcT: sourceTime(w.clip, t), fx } });
    }
    for (let k = 0; k < active.length; k++) {
      const cur = active[k];
      const next = active[k + 1];
      const tr = next?.w.inTrans;
      if (next && tr && isGLTransition(tr.type) && cur.w.outTrans && t >= tr.start && t < tr.start + tr.duration) {
        items.push({
          kind: 'gl', from: cur.layer, to: next.layer, name: tr.type.slice(3),
          progress: (t - tr.start) / tr.duration, params: next.w.clip.transition?.params,
        });
        k++;
        continue;
      }
      items.push({ kind: 'layer', layer: cur.layer });
    }
  }
  return items;
}

/** Calques visuels à dessiner à l'instant t, du plus bas au plus haut (transitions GL à plat). */
export function buildLayers(p: Project, t: number): Layer[] {
  return buildFrame(p, t).flatMap((it) => (it.kind === 'layer' ? [it.layer] : [it.from, it.to]));
}

// ---------- Audio ----------

/** Gain d'un clip média (vidéo ou audio) à l'instant t, transitions et fondus compris. */
export function audioGain(w: ClipWindow, track: Track, t: number): number {
  const c = w.clip;
  if (c.muted || track.muted) return 0;
  if (t < w.from || t >= w.to) return 0;
  const local = t - c.start;
  let g = getProp(c, 'volume', Math.min(Math.max(local, 0), c.duration));
  if (c.fadeIn > 0 && local < c.fadeIn) g *= clamp01(local / c.fadeIn);
  const remain = clipEnd(c) - t;
  if (c.fadeOut > 0 && remain < c.fadeOut) g *= clamp01(remain / c.fadeOut);
  if (w.inTrans && t < w.inTrans.start + w.inTrans.duration) g *= clamp01((t - w.inTrans.start) / w.inTrans.duration);
  if (w.outTrans && t >= w.outTrans.start) g *= 1 - clamp01((t - w.outTrans.start) / w.outTrans.duration);
  return Math.max(0, g);
}

export interface AudioWindow extends ClipWindow {
  track: Track;
}

/** Tous les clips qui produisent du son (clips audio + vidéos avec piste son). */
export function audioWindows(p: Project, hasAudio: (assetId: string) => boolean): AudioWindow[] {
  const out: AudioWindow[] = [];
  for (const track of p.tracks) {
    for (const w of trackWindows(p, track)) {
      const c = w.clip;
      if (!isMediaClip(c) || !c.assetId) continue;
      if (c.type === 'video' && !hasAudio(c.assetId)) continue;
      out.push({ ...w, track });
    }
  }
  return out;
}

export const fmtTime = (t: number, fps = 30, withFrames = false) => {
  const sign = t < 0 ? '-' : '';
  t = Math.abs(t);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const base = `${sign}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  if (!withFrames) return base;
  const f = Math.floor((t - Math.floor(t)) * fps + 1e-6);
  return `${base}:${String(f).padStart(2, '0')}`;
};
