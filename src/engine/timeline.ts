// Logique temporelle pure, partagée par l'aperçu et l'export :
// quels clips sont visibles à un instant t, avec quelles animations,
// transitions, images clés et quel volume.

import type { AnimProp, AnimType, Clip, Project, Track, TransitionType } from '../types';

export const EPS = 1e-3;

export const clipEnd = (c: Clip) => c.start + c.duration;

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, clipEnd(c));
  return d;
}

export const sourceTime = (c: Clip, t: number) => c.inPoint + (t - c.start) * c.speed;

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

export function getProp(c: Clip, prop: AnimProp, localT: number): number {
  const kfs = c.keyframes[prop];
  if (!kfs || kfs.length === 0) return baseValue(c, prop);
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

export function keyframeAt(c: Clip, prop: AnimProp, localT: number, tol = 1 / 60) {
  return (c.keyframes[prop] ?? []).findIndex((k) => Math.abs(k.t - localT) <= tol);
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
});

/** q = 1 : complètement présent, q = 0 : absent. */
function applyAnim(fx: LayerFx, type: AnimType, q: number) {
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
      fx.scale *= Math.max(0, backOut(q));
      fx.opacity *= clamp01(q * 3);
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
      fx.reveal = Math.min(fx.reveal, q);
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
  const local = t - c.start;
  const remain = clipEnd(c) - t;
  if (c.anim.inType !== 'none' && c.anim.inDuration > 0 && local < c.anim.inDuration) {
    applyAnim(fx, c.anim.inType, easeOutCubic(clamp01(local / c.anim.inDuration)));
  }
  if (c.anim.outType !== 'none' && c.anim.outDuration > 0 && remain < c.anim.outDuration) {
    applyAnim(fx, c.anim.outType, easeOutCubic(clamp01(remain / c.anim.outDuration)));
  }
  if (w.inTrans && t < w.inTrans.start + w.inTrans.duration) {
    applyTransition(fx, w.inTrans.type, (t - w.inTrans.start) / w.inTrans.duration, true);
  }
  if (w.outTrans && t >= w.outTrans.start) {
    applyTransition(fx, w.outTrans.type, (t - w.outTrans.start) / w.outTrans.duration, false);
  }
  return fx;
}

/** Calques visuels à dessiner à l'instant t, du plus bas au plus haut. */
export function buildLayers(p: Project, t: number): Layer[] {
  const layers: Layer[] = [];
  const videoTracks = p.tracks.filter((tr) => tr.kind === 'video');
  for (let i = videoTracks.length - 1; i >= 0; i--) {
    const track = videoTracks[i];
    if (track.hidden) continue;
    for (const w of trackWindows(p, track)) {
      if (t < w.from || t >= w.to) continue;
      if (w.clip.type === 'audio') continue;
      const fx = computeFx(w, t);
      if (fx.hidden) continue;
      layers.push({ clip: w.clip, track, localT: t - w.clip.start, srcT: sourceTime(w.clip, t), fx });
    }
  }
  return layers;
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
