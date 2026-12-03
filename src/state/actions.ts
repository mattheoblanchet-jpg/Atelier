// Opérations de montage : ajouter, déplacer, couper, rogner, supprimer, transitions, images clés…

import type { Draft } from 'immer';
import type {
  AnimProp,
  Asset,
  Clip,
  ClipType,
  FaceFx,
  Project,
  SpeedPoint,
  Stroke,
  TextStyle,
  Track,
  TrackKind,
  TransitionType,
  Vr360,
} from '../types';
import { defaultColor as defaultColorParams, defaultFace, defaultVr, makeClip, makeTrack, uid } from './defaults';
import { beginBatch, endBatch, select, toast, update, useEditor } from './store';
import { clipEnd, curveAverage, EPS, getBase, getProp, projectDuration, setBase, sourceOffset, sourceSpan, sourceTime } from '../engine/timeline';
import { EFFECTS_BY_ID, defaultEffectParams } from '../engine/effects';
import { PEAKS_PER_SEC, useMedia } from '../media/registry';

type P = Draft<Project>;
type C = Draft<Clip>;

export const DEFAULT_IMAGE_DURATION = 4;
export const DEFAULT_TEXT_DURATION = 3;

export const trackAccepts = (track: Track, type: ClipType) =>
  track.kind === 'audio' ? type === 'audio' : type !== 'audio';

export function clipTypeForAsset(a: Asset, track?: Track): ClipType {
  if (a.kind === 'audio') return 'audio';
  if (a.kind === 'image') return 'image';
  if (track?.kind === 'audio') return 'audio';
  return 'video';
}

const frame = () => 1 / useEditor.getState().project.fps;

// ---------- Utilitaires internes ----------

function shiftKeyframes(c: C | Clip, delta: number) {
  for (const prop of Object.keys(c.keyframes)) {
    const kfs = (c.keyframes as Record<string, { t: number }[] | undefined>)[prop];
    if (kfs) for (const k of kfs) k.t += delta;
  }
}

function cloneClip(c: Clip | C): Clip {
  const copy = JSON.parse(JSON.stringify(c)) as Clip;
  copy.id = uid('c_');
  return copy;
}

/** Découpe une courbe de vitesse à la fraction f : [gauche, droite], chacune ramenée sur 0..1. */
function splitCurve(pts: SpeedPoint[], f: number): [SpeedPoint[], SpeedPoint[]] {
  const vAt = (x: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (x >= a.x && x <= b.x) return a.v + ((b.v - a.v) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
    }
    return pts[pts.length - 1].v;
  };
  const mid = { x: f, v: vAt(f) };
  const left = [...pts.filter((q) => q.x < f), mid].map((q) => ({ x: q.x / Math.max(1e-6, f), v: q.v }));
  const right = [mid, ...pts.filter((q) => q.x > f)].map((q) => ({ x: (q.x - f) / Math.max(1e-6, 1 - f), v: q.v }));
  return [left, right];
}

/**
 * Coupe le clip `c` à l'instant local `cut` : `c` devient la partie gauche, la partie droite est renvoyée.
 * Gère la vitesse, les courbes de vitesse et la lecture à l'envers.
 */
function cutClip(c: C, cut: number): Clip {
  const right = cloneClip(c);
  const span = sourceSpan(c);
  const off = sourceOffset(c, cut);
  if (c.speedCurve && c.speedCurve.length >= 2) {
    const [l, r] = splitCurve(c.speedCurve, cut / c.duration);
    c.speedCurve = l;
    right.speedCurve = r;
  }
  right.start = c.start + cut;
  right.duration = c.duration - cut;
  if (c.hold) right.inPoint = c.inPoint;
  else if (c.reverse) {
    right.inPoint = c.inPoint;
    c.inPoint = c.inPoint + span - off;
  } else right.inPoint = c.inPoint + off;
  right.transition = null;
  right.fadeIn = 0;
  right.anim.inType = 'none';
  shiftKeyframes(right, -cut);
  if (right.motion) right.motion = { ...right.motion, dx: right.motion.dx.slice(Math.round(cut * right.motion.fps)), dy: right.motion.dy.slice(Math.round(cut * right.motion.fps)) };
  c.duration = cut;
  c.fadeOut = 0;
  c.anim.outType = 'none';
  return right;
}

/** Libère la plage [start, end[ d'une piste : les clips qui s'y trouvent sont rognés, coupés ou supprimés. */
function carve(p: P, trackId: string, start: number, end: number, exclude: Set<string>) {
  const out: Clip[] = [];
  for (const c of p.clips) {
    if (c.trackId !== trackId || exclude.has(c.id)) {
      out.push(c);
      continue;
    }
    const cs = c.start;
    const ce = clipEnd(c);
    if (ce <= start + EPS || cs >= end - EPS) {
      out.push(c);
      continue;
    }
    if (cs >= start - EPS && ce <= end + EPS) continue;
    if (cs < start && ce > end) {
      const right = cutClip(c, end - cs);
      cutClip(c, start - cs);
      out.push(c, right);
      continue;
    }
    if (cs < start) {
      cutClip(c, start - cs);
      out.push(c);
      continue;
    }
    out.push(cutClip(c, end - cs));
  }
  p.clips = out;
}

/** Durée maximale d'un clip selon son média (Infinity pour images, textes…). */
export function maxSourceDuration(p: Project, c: Clip): number {
  if (c.type !== 'video' && c.type !== 'audio') return Infinity;
  const a = p.assets.find((x) => x.id === c.assetId);
  if (!a || !a.duration) return Infinity;
  return Math.max(frame(), (a.duration - c.inPoint) / c.speed);
}

function findTrackFor(p: P, type: ClipType, start: number, end: number, preferred?: string): Draft<Track> {
  const kind: TrackKind = type === 'audio' ? 'audio' : 'video';
  const free = (t: Track) =>
    !t.locked && !p.clips.some((c) => c.trackId === t.id && c.start < end - EPS && clipEnd(c) > start + EPS);
  const pref = p.tracks.find((t) => t.id === preferred && t.kind === kind);
  if (pref && free(pref)) return pref;
  const candidates = p.tracks.filter((t) => t.kind === kind);
  // Pour la vidéo, on préfère la piste du bas (piste principale).
  const ordered = kind === 'video' ? [...candidates].reverse() : candidates;
  const found = ordered.find(free);
  if (found) return found;
  const nt = makeTrack(kind, candidates.length + 1);
  if (kind === 'video') p.tracks.unshift(nt);
  else p.tracks.push(nt);
  return p.tracks.find((t) => t.id === nt.id)!;
}

// ---------- Ajout ----------

export function addAssetClip(assetId: string, opts: { trackId?: string; start?: number; overwrite?: boolean } = {}) {
  const s = useEditor.getState();
  const asset = s.project.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind === 'lut') return;
  let newId = '';
  update((p) => {
    const target = p.tracks.find((t) => t.id === opts.trackId);
    const type = clipTypeForAsset(asset, target);
    const duration = asset.kind === 'image' ? DEFAULT_IMAGE_DURATION : Math.max(frame(), asset.duration);
    let start = opts.start;
    if (start == null) {
      // Par défaut : à la fin de la piste principale, ou au curseur.
      const kind = type === 'audio' ? 'audio' : 'video';
      const main = kind === 'video' ? [...p.tracks].reverse().find((t) => t.kind === 'video') : p.tracks.find((t) => t.kind === 'audio');
      const onMain = p.clips.filter((c) => c.trackId === main?.id);
      start = type === 'video' || type === 'image' ? Math.max(0, ...onMain.map(clipEnd)) : s.time;
    }
    let track: Draft<Track>;
    if (target && trackAccepts(target, type) && opts.overwrite) {
      track = target;
      carve(p, track.id, start, start + duration, new Set());
    } else {
      track = findTrackFor(p, type, start, start + duration, target?.id);
    }
    const clip = makeClip(type, track.id, start, duration, asset);
    if (type === 'video' || type === 'image') clip.fit = 'contain';
    p.clips.push(clip);
    newId = clip.id;
  });
  if (newId) select([newId]);
}

export function addTextClip(style?: Partial<TextStyle>, extra?: Partial<Clip>) {
  const s = useEditor.getState();
  let id = '';
  update((p) => {
    const start = s.time;
    const track = findTopFreeVideoTrack(p, start, start + DEFAULT_TEXT_DURATION);
    const clip = makeClip('text', track.id, start, DEFAULT_TEXT_DURATION);
    clip.text = { ...clip.text!, ...style };
    clip.name = (clip.text.content.split('\n')[0] || 'Texte').slice(0, 40);
    Object.assign(clip, extra);
    p.clips.push(clip);
    id = clip.id;
  });
  select([id]);
}

export const DEFAULT_DRAWING_DURATION = 5;

/** Ouvre l'outil Dessin : modifie le dessin sélectionné s'il est sous le curseur, sinon en commence un nouveau. */
export function startDrawing(clipId?: string) {
  const s = useEditor.getState();
  const sel = clipId ?? s.selection.find((id) => s.project.clips.find((c) => c.id === id)?.type === 'drawing');
  const c = sel ? s.project.clips.find((x) => x.id === sel) : undefined;
  if (s.playing) useEditor.setState({ playing: false });
  if (c && c.type === 'drawing') {
    if (s.time < c.start || s.time >= clipEnd(c) - EPS) useEditor.setState({ time: c.start });
    useEditor.setState({ drawing: { clipId: c.id }, selection: [c.id] });
  } else useEditor.setState({ drawing: { clipId: null } });
}

export function stopDrawing() {
  const id = useEditor.getState().drawing?.clipId;
  useEditor.setState({ drawing: null });
  if (id && useEditor.getState().project.clips.some((c) => c.id === id)) select([id]);
}

/** Ajoute un trait au dessin en cours (crée le clip au premier trait). */
export function addStroke(stroke: Stroke) {
  const s = useEditor.getState();
  const t = s.time;
  const cur = s.drawing?.clipId ? s.project.clips.find((c) => c.id === s.drawing!.clipId) : undefined;
  const usable = cur && cur.type === 'drawing' && t >= cur.start - EPS && t < clipEnd(cur) - EPS;
  let id = usable ? cur.id : '';
  update((p) => {
    let clip = id ? p.clips.find((c) => c.id === id) : undefined;
    if (!clip) {
      const dur = DEFAULT_DRAWING_DURATION;
      const track = findTopFreeVideoTrack(p, t, t + dur);
      clip = makeClip('drawing', track.id, t, dur);
      p.clips.push(clip);
      id = clip.id;
    }
    if (!clip.drawing) clip.drawing = { strokes: [], reveal: 'none', revealDuration: 2 };
    clip.drawing.strokes.push(stroke);
  });
  if (!usable) useEditor.setState({ drawing: { clipId: id }, selection: [id] });
  return id;
}

/** Retire le dernier trait du dessin. */
export function undoStroke(clipId: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === clipId);
    if (c?.drawing?.strokes.length) c.drawing.strokes.pop();
  });
}

export function clearDrawing(clipId: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === clipId);
    if (c?.drawing) c.drawing.strokes = [];
  });
}

export function addAdjustmentClip() {
  const s = useEditor.getState();
  let id = '';
  update((p) => {
    const start = s.time;
    const dur = Math.max(3, projectDuration(p) - start) || 5;
    const track = findTopFreeVideoTrack(p, start, start + dur);
    const clip = makeClip('adjust', track.id, start, dur);
    p.clips.push(clip);
    id = clip.id;
  });
  select([id]);
}

function findTopFreeVideoTrack(p: P, start: number, end: number): Draft<Track> {
  const videos = p.tracks.filter((t) => t.kind === 'video');
  const free = videos.find(
    (t) => !t.locked && !p.clips.some((c) => c.trackId === t.id && c.start < end - EPS && clipEnd(c) > start + EPS),
  );
  // Une piste libre au-dessus de tout le contenu existant, sinon on en crée une en haut.
  if (free && videos.indexOf(free) === 0) return free;
  const nt = makeTrack('video', videos.length + 1);
  p.tracks.unshift(nt);
  return p.tracks[0];
}

export function addTrack(kind: TrackKind) {
  update((p) => {
    const n = p.tracks.filter((t) => t.kind === kind).length + 1;
    const t = makeTrack(kind, n);
    if (kind === 'video') p.tracks.unshift(t);
    else p.tracks.push(t);
  });
}

export function removeTrack(id: string) {
  update((p) => {
    const tr = p.tracks.find((t) => t.id === id);
    if (!tr || p.tracks.filter((t) => t.kind === tr.kind).length <= 1) return;
    p.tracks = p.tracks.filter((t) => t.id !== id);
    p.clips = p.clips.filter((c) => c.trackId !== id);
  });
}

export function updateTrack(id: string, fn: (t: Draft<Track>) => void) {
  update((p) => {
    const t = p.tracks.find((x) => x.id === id);
    if (t) fn(t);
  });
}

// ---------- Modification ----------

export function updateClips(ids: string[], fn: (c: C) => void, mergeKey?: string) {
  update((p) => {
    for (const c of p.clips) if (ids.includes(c.id)) fn(c);
  }, mergeKey);
}

/** Piste principale = la piste vidéo du bas. */
export const mainTrackId = (p: Project) => [...p.tracks].reverse().find((t) => t.kind === 'video')?.id;

/** Mode magnétique : la piste principale ne garde aucun trou. */
function compactMain(p: P) {
  if (!p.magnetic) return;
  const id = mainTrackId(p);
  let t = 0;
  for (const c of p.clips.filter((x) => x.trackId === id).sort((a, b) => a.start - b.start)) {
    c.start = t;
    t += c.duration;
  }
}

/** Ajoute aux identifiants les clips liés (son détaché) et groupés. */
export function withLinked(p: Project, ids: string[]): string[] {
  const keys = new Set<string>();
  for (const c of p.clips) if (ids.includes(c.id)) {
    if (c.linkId) keys.add('l' + c.linkId);
    if (c.groupId) keys.add('g' + c.groupId);
  }
  if (!keys.size) return ids;
  return [...new Set([...ids, ...p.clips.filter((c) => (c.linkId && keys.has('l' + c.linkId)) || (c.groupId && keys.has('g' + c.groupId))).map((c) => c.id)])];
}

/** Déplace des clips (glisser-déposer). Écrase ce qui se trouve à l'arrivée (ou insère, en mode magnétique). */
export function moveClips(moves: { id: string; start: number; trackId: string }[]) {
  update((p) => {
    // Les clips liés suivent le même décalage.
    const all = [...moves];
    for (const m of moves) {
      const c = p.clips.find((x) => x.id === m.id);
      if (!c?.linkId) continue;
      const delta = m.start - c.start;
      for (const o of p.clips) {
        if (o.linkId === c.linkId && !all.some((x) => x.id === o.id)) all.push({ id: o.id, start: o.start + delta, trackId: o.trackId });
      }
    }
    const ids = new Set(all.map((m) => m.id));
    const main = mainTrackId(p);
    for (const m of all) {
      const c = p.clips.find((x) => x.id === m.id);
      if (!c) continue;
      const tr = p.tracks.find((t) => t.id === m.trackId);
      if (tr && trackAccepts(tr, c.type) && !tr.locked) c.trackId = m.trackId;
      c.start = Math.max(0, m.start);
    }
    for (const m of all) {
      const c = p.clips.find((x) => x.id === m.id);
      if (!c) continue;
      if (p.magnetic && c.trackId === main) {
        // Insertion : le clip se glisse entre les autres au lieu de les écraser.
        const others = p.clips.filter((x) => x.trackId === main && !ids.has(x.id)).sort((a, b) => a.start - b.start);
        const before = others.filter((x) => x.start + x.duration / 2 < c.start);
        c.start = before.length ? clipEnd(before[before.length - 1]) - 1e-4 : -1e-4;
      } else carve(p, c.trackId, c.start, clipEnd(c), ids);
    }
    compactMain(p);
  });
}

/** Rogne un bord de clip. `edge` = 'start' ou 'end', `t` = nouvelle position sur la timeline. */
export function trimClip(id: string, edge: 'start' | 'end', t: number, mergeKey: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c) return;
    const f = 1 / p.fps;
    const isMedia = (c.type === 'video' || c.type === 'audio') && !c.hold;
    const curve = !!c.speedCurve && c.speedCurve.length >= 2;
    const asset = p.assets.find((x) => x.id === c.assetId);
    const assetDur = asset?.duration || Infinity;
    const neighbours = p.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id);
    const span = sourceSpan(c);
    if (edge === 'start') {
      const end = clipEnd(c);
      const prevEnd = p.magnetic && c.trackId === mainTrackId(p) ? 0 : Math.max(0, ...neighbours.filter((x) => clipEnd(x) <= c.start + EPS).map(clipEnd));
      let ns = Math.min(Math.max(t, prevEnd), end - f);
      if (isMedia) {
        // Combien peut-on rallonger vers la gauche ?
        const room = curve ? 0 : c.reverse ? (assetDur - c.inPoint - span) / c.speed : c.inPoint / c.speed;
        ns = Math.max(ns, c.start - room);
      }
      const delta = ns - c.start;
      if (Math.abs(delta) < 1e-9) return;
      if (delta > 0) {
        const right = cutClip(c, delta);
        Object.assign(c, { ...right, id: c.id, transition: c.transition, anim: { ...right.anim, inType: c.anim.inType }, fadeIn: c.fadeIn, fadeOut: right.fadeOut });
      } else {
        if (isMedia && !c.reverse) c.inPoint = Math.max(0, c.inPoint + delta * c.speed);
        c.start = ns;
        c.duration = end - ns;
        shiftKeyframes(c, -delta);
      }
    } else {
      const nextStart = p.magnetic && c.trackId === mainTrackId(p) ? Infinity : Math.min(Infinity, ...neighbours.filter((x) => x.start >= clipEnd(c) - EPS).map((x) => x.start));
      let ne = Math.max(t, c.start + f);
      ne = Math.min(ne, nextStart);
      if (isMedia) {
        const room = curve ? 0 : c.reverse ? c.inPoint / c.speed : (assetDur - c.inPoint - span) / c.speed;
        ne = Math.min(ne, clipEnd(c) + room);
      }
      const newDur = Math.max(f, ne - c.start);
      if (newDur < c.duration) {
        if (isMedia && (c.reverse || curve)) cutClip(c, newDur);
        else c.duration = newDur;
      } else {
        if (isMedia && c.reverse) c.inPoint = Math.max(0, c.inPoint - (newDur - c.duration) * c.speed);
        c.duration = newDur;
      }
    }
    compactMain(p);
  }, mergeKey);
}

/** Glisse le contenu d'un clip sans le déplacer (slip) : décale son point d'entrée. */
export function slipClip(id: string, deltaSource: number, mergeKey: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c || (c.type !== 'video' && c.type !== 'audio') || c.hold) return;
    const a = p.assets.find((x) => x.id === c.assetId);
    const max = Math.max(0, (a?.duration ?? Infinity) - sourceSpan(c));
    c.inPoint = Math.min(max, Math.max(0, c.inPoint + deltaSource));
  }, mergeKey);
}

export function splitAt(t: number, ids?: string[]) {
  const s = useEditor.getState();
  const wanted = ids && ids.length ? withLinked(s.project, ids) : null;
  const targets = s.project.clips.filter(
    (c) =>
      c.start + EPS < t &&
      clipEnd(c) - EPS > t &&
      (wanted ? wanted.includes(c.id) : !s.project.tracks.find((tr) => tr.id === c.trackId)?.locked),
  );
  if (!targets.length) {
    toast('Place le curseur sur un clip pour le couper.');
    return;
  }
  const newSel: string[] = [];
  update((p) => {
    const links = new Map<string, string>();
    for (const tc of targets) {
      const c = p.clips.find((x) => x.id === tc.id)!;
      const right = cutClip(c, t - c.start);
      if (c.linkId) {
        if (!links.has(c.linkId)) links.set(c.linkId, uid('l_'));
        right.linkId = links.get(c.linkId)!;
      }
      p.clips.push(right);
      newSel.push(right.id);
    }
  });
  select(newSel);
}

export function deleteClips(ids: string[], ripple = false) {
  if (!ids.length) return;
  update((p) => {
    const removed = p.clips.filter((c) => ids.includes(c.id));
    p.clips = p.clips.filter((c) => !ids.includes(c.id));
    if (ripple) {
      // Suppression avec fermeture du trou : on recule les clips suivants de la même piste.
      for (const r of removed.sort((a, b) => b.start - a.start)) {
        for (const c of p.clips) {
          if (c.trackId === r.trackId && c.start >= clipEnd(r) - EPS) c.start -= r.duration;
        }
      }
    }
    compactMain(p);
  });
  select([]);
}

let clipboard: Clip[] = [];

export function copyClips(ids: string[]) {
  const p = useEditor.getState().project;
  clipboard = p.clips.filter((c) => ids.includes(c.id)).map((c) => JSON.parse(JSON.stringify(c)));
  if (clipboard.length) toast(`${clipboard.length} clip(s) copié(s)`);
}

export function pasteClips() {
  if (!clipboard.length) return;
  const t = useEditor.getState().time;
  const minStart = Math.min(...clipboard.map((c) => c.start));
  const ids: string[] = [];
  update((p) => {
    for (const src of clipboard) {
      const c = cloneClip(src);
      c.start = t + (src.start - minStart);
      if (!p.tracks.some((tr) => tr.id === c.trackId)) {
        c.trackId = findTrackFor(p, c.type, c.start, clipEnd(c)).id;
      }
      const tr = p.tracks.find((x) => x.id === c.trackId)!;
      const busy = p.clips.some((x) => x.trackId === tr.id && x.start < clipEnd(c) - EPS && clipEnd(x) > c.start + EPS);
      if (busy) c.trackId = findTrackFor(p, c.type, c.start, clipEnd(c)).id;
      p.clips.push(c);
      ids.push(c.id);
    }
  });
  select(ids);
}

export function duplicateClips(ids: string[]) {
  copyClips(ids);
  const p = useEditor.getState().project;
  const sel = p.clips.filter((c) => ids.includes(c.id));
  if (!sel.length) return;
  useEditor.setState({ time: Math.max(...sel.map(clipEnd)) });
  pasteClips();
}

/** Sépare le son d'une vidéo sur une piste audio. */
export function detachAudio(id: string) {
  const p0 = useEditor.getState().project;
  const c0 = p0.clips.find((c) => c.id === id);
  const a = p0.assets.find((x) => x.id === c0?.assetId);
  if (!c0 || c0.type !== 'video' || !a?.hasAudio) {
    toast("Ce clip n'a pas de son à détacher.");
    return;
  }
  update((p) => {
    const c = p.clips.find((x) => x.id === id)!;
    const audio = makeClip('audio', '', c.start, c.duration, a);
    audio.inPoint = c.inPoint;
    audio.speed = c.speed;
    audio.speedCurve = c.speedCurve ? JSON.parse(JSON.stringify(c.speedCurve)) : null;
    audio.reverse = c.reverse;
    audio.audioFx = { ...c.audioFx };
    const link = c.linkId ?? uid('l_');
    c.linkId = link;
    audio.linkId = link;
    audio.volume = c.volume;
    audio.fadeIn = c.fadeIn;
    audio.fadeOut = c.fadeOut;
    audio.name = `${c.name} (son)`;
    if (c.keyframes.volume) audio.keyframes.volume = JSON.parse(JSON.stringify(c.keyframes.volume));
    audio.trackId = findTrackFor(p, 'audio', c.start, clipEnd(c)).id;
    p.clips.push(audio);
    c.muted = true;
  });
  toast('Son détaché sur une piste audio.');
}

export function setTransition(ids: string[], type: TransitionType, duration = 0.6, params?: Record<string, import('../types').ParamValue>) {
  const p0 = useEditor.getState().project;
  let applied = 0;
  update((p) => {
    for (const id of ids) {
      const c = p.clips.find((x) => x.id === id);
      if (!c) continue;
      const prev = p.clips.find((x) => x.trackId === c.trackId && x.id !== c.id && Math.abs(clipEnd(x) - c.start) < EPS);
      if (!prev && type !== 'none') continue;
      c.transition = type === 'none' ? null : { type, duration, ...(params ? { params } : {}) };
      applied++;
    }
  });
  if (!applied && type !== 'none' && p0.clips.some((c) => ids.includes(c.id))) {
    toast('Les transitions se placent entre deux clips collés sur la même piste. Sélectionne le 2e clip.');
  }
  return applied;
}

// ---------- Images clés ----------

export function toggleKeyframe(id: string, prop: AnimProp | string, localT: number) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c) return;
    const kfs = c.keyframes[prop] ?? [];
    const i = kfs.findIndex((k) => Math.abs(k.t - localT) <= 1 / p.fps / 2 + 1e-6);
    if (i >= 0) {
      const removed = kfs.splice(i, 1)[0];
      if (!kfs.length) {
        delete c.keyframes[prop];
        setBase(c, prop, removed.v);
      } else c.keyframes[prop] = kfs;
    } else {
      const v = getProp(c, prop, localT);
      kfs.push({ t: localT, v, ease: 'ease' });
      kfs.sort((a, b) => a.t - b.t);
      c.keyframes[prop] = kfs;
    }
  });
}

/** Modifie un réglage animable : met à jour l'image clé à l'instant courant s'il y en a, sinon la valeur de base. */
export function setAnimProp(ids: string[], prop: AnimProp | string, value: number, localTimes: Record<string, number>, mergeKey: string) {
  update((p) => {
    for (const c of p.clips) {
      if (!ids.includes(c.id)) continue;
      const kfs = c.keyframes[prop];
      if (kfs && kfs.length) {
        const lt = localTimes[c.id] ?? 0;
        const i = kfs.findIndex((k) => Math.abs(k.t - lt) <= 1 / p.fps / 2 + 1e-6);
        if (i >= 0) kfs[i].v = value;
        else {
          kfs.push({ t: lt, v: value, ease: 'ease' });
          kfs.sort((a, b) => a.t - b.t);
        }
      } else setBase(c, prop, value);
    }
  }, mergeKey);
}

export function clearKeyframes(id: string, prop: AnimProp | string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c || !c.keyframes[prop]) return;
    const v = c.keyframes[prop]![0]?.v ?? getBase(c, prop);
    delete c.keyframes[prop];
    setBase(c, prop, v);
  });
}

// ---------- Marqueurs ----------

export function addMarker(t: number) {
  update((p) => {
    p.markers.push({ id: uid('m_'), t, label: `Repère ${p.markers.length + 1}`, color: '#ffc542' });
  });
}

export function removeMarker(id: string) {
  update((p) => {
    p.markers = p.markers.filter((m) => m.id !== id);
  });
}

// ---------- Vitesse et durée ----------

/** Change la vitesse : la durée du clip s'adapte (un clip 2× plus rapide dure 2× moins longtemps). */
export function setSpeed(ids: string[], speed: number, mergeKey: string) {
  update((p) => {
    for (const c of p.clips) {
      if (!ids.includes(c.id) || (c.type !== 'video' && c.type !== 'audio')) continue;
      const s = Math.min(16, Math.max(0.1, speed));
      const srcLen = sourceSpan(c);
      c.speedCurve = null;
      c.speedCurveName = null;
      let d = srcLen / s;
      const a = p.assets.find((x) => x.id === c.assetId);
      if (a?.duration) d = Math.min(d, (a.duration - c.inPoint) / s);
      const next = p.clips.find((x) => x.trackId === c.trackId && x.id !== c.id && x.start >= clipEnd(c) - EPS);
      // Si le clip s'allonge, on décale ce qui suit sur la piste pour ne rien écraser.
      const grow = d - c.duration;
      if (grow > 0 && next && c.start + d > next.start) {
        for (const x of p.clips) if (x.trackId === c.trackId && x.id !== c.id && x.start >= clipEnd(c) - EPS) x.start += grow;
      }
      const ratio = c.speed / s;
      for (const prop of Object.keys(c.keyframes) as AnimProp[]) c.keyframes[prop]?.forEach((k) => (k.t *= ratio));
      c.speed = s;
      c.duration = Math.max(1 / p.fps, d);
    }
  }, mergeKey);
}

/** Durée d'un clip image / texte / ajustement. */
export function setDuration(ids: string[], duration: number, mergeKey: string) {
  update((p) => {
    for (const c of p.clips) {
      if (!ids.includes(c.id) || c.type === 'video' || c.type === 'audio') continue;
      const d = Math.max(1 / p.fps, duration);
      const next = p.clips
        .filter((x) => x.trackId === c.trackId && x.id !== c.id && x.start >= clipEnd(c) - EPS)
        .sort((a, b) => a.start - b.start)[0];
      c.duration = next ? Math.min(d, next.start - c.start) : d;
    }
  }, mergeKey);
}

export function applyFilter(ids: string[], preset: { id: string; color: Partial<import('../types').ColorParams>; effects?: { vignette?: number; grain?: number } }) {
  update((p) => {
    for (const c of p.clips) {
      if (!ids.includes(c.id) || c.type === 'audio') continue;
      const lutId = c.color.lutId;
      const lutAmount = c.color.lutAmount;
      c.color = { ...defaultColorParams(), ...preset.color, lutId, lutAmount };
      c.effects.vignette = preset.effects?.vignette ?? 0;
      c.effects.grain = preset.effects?.grain ?? 0;
      c.filterName = preset.id === 'none' ? null : preset.id;
    }
  });
}

// ---------- Effets empilables ----------

export function addEffect(ids: string[], type: string) {
  const def = EFFECTS_BY_ID.get(type);
  if (!def) return;
  const targets = useEditor.getState().project.clips.filter((c) => ids.includes(c.id) && c.type !== 'audio');
  if (!targets.length) {
    // Rien de sélectionné : l'effet s'applique à tout via un calque d'ajustement.
    addAdjustmentClip();
    const sel = useEditor.getState().selection;
    updateClips(sel, (c) => {
      c.fx.push({ id: uid('e_'), type, enabled: true, params: defaultEffectParams(def) });
      c.name = def.name;
    });
    toast(`Effet « ${def.name} » ajouté sur un calque d'ajustement (il s'applique à tout ce qui est dessous).`);
    return;
  }
  updateClips(targets.map((c) => c.id), (c) => {
    c.fx.push({ id: uid('e_'), type, enabled: true, params: defaultEffectParams(def) });
  });
  toast(`Effet « ${def.name} » ajouté.`);
}

export function removeEffect(clipId: string, effectId: string) {
  updateClips([clipId], (c) => {
    c.fx = c.fx.filter((e) => e.id !== effectId);
  });
}

export function moveEffect(clipId: string, effectId: string, dir: -1 | 1) {
  updateClips([clipId], (c) => {
    const i = c.fx.findIndex((e) => e.id === effectId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= c.fx.length) return;
    [c.fx[i], c.fx[j]] = [c.fx[j], c.fx[i]];
  });
}

// ---------- Arrêt sur image ----------

/** Fige l'image au curseur pendant `duration` secondes (la suite de la piste est décalée). */
export function freezeFrame(t: number, duration = 2) {
  const s = useEditor.getState();
  const p0 = s.project;
  const cand = p0.clips.filter((c) => c.type === 'video' && c.start <= t + EPS && clipEnd(c) > t + EPS);
  const target = cand.find((c) => s.selection.includes(c.id)) ?? cand.sort((a, b) => {
    return p0.tracks.findIndex((x) => x.id === a.trackId) - p0.tracks.findIndex((x) => x.id === b.trackId);
  })[0];
  if (!target) {
    toast("Place le curseur sur une vidéo pour figer l'image.");
    return;
  }
  let id = '';
  update((p) => {
    const c = p.clips.find((x) => x.id === target.id)!;
    const srcT = Math.max(0, sourceTime(c, t));
    for (const x of p.clips) if (x.trackId === c.trackId && x.id !== c.id && x.start >= t - EPS) x.start += duration;
    if (t > c.start + EPS && t < clipEnd(c) - EPS) {
      const right = cutClip(c, t - c.start);
      right.start = t + duration;
      p.clips.push(right);
    } else if (t <= c.start + EPS) {
      c.start += duration;
    }
    const hold = cloneClip(c);
    hold.start = t;
    hold.duration = duration;
    hold.inPoint = srcT;
    hold.hold = true;
    hold.muted = true;
    hold.reverse = false;
    hold.speedCurve = null;
    hold.linkId = null;
    hold.transition = null;
    hold.anim = { ...hold.anim, inType: 'none', outType: 'none' };
    hold.keyframes = {};
    hold.name = `${c.name} (figé)`;
    p.clips.push(hold);
    id = hold.id;
  });
  select([id]);
  toast('Image figée ajoutée.');
}

// ---------- Analyse audio : temps forts et silences ----------

/** Temps forts (en secondes dans le média) à partir de la forme d'onde. */
export function detectBeatsInPeaks(peaks: number[]): number[] {
  const out: number[] = [];
  const win = PEAKS_PER_SEC;
  let last = -1;
  for (let i = 1; i < peaks.length - 1; i++) {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - win); k < Math.min(peaks.length, i + win); k++) {
      sum += peaks[k];
      n++;
    }
    const avg = sum / Math.max(1, n);
    const v = peaks[i];
    if (v > avg * 1.35 && v > 25 && v >= peaks[i - 1] && v >= peaks[i + 1] && (last < 0 || i - last > win * 0.25)) {
      out.push(i / PEAKS_PER_SEC);
      last = i;
    }
  }
  return out;
}

/** Ajoute un repère sur chaque temps fort d'un clip audio ou vidéo. Renvoie les instants (timeline). */
export function markBeats(clipId: string): number[] {
  const p = useEditor.getState().project;
  const c = p.clips.find((x) => x.id === clipId);
  const peaks = c?.assetId ? useMedia.getState().peaks[c.assetId] : undefined;
  if (!c || !peaks) {
    toast("La forme d'onde de ce clip n'est pas encore prête.");
    return [];
  }
  const times = detectBeatsInPeaks(peaks)
    .filter((s) => s >= c.inPoint && s <= c.inPoint + c.duration * c.speed)
    .map((s) => c.start + (s - c.inPoint) / c.speed);
  update((d) => {
    for (const t of times) d.markers.push({ id: uid('m_'), t, label: 'Temps fort', color: '#3ddc97' });
  });
  toast(`${times.length} temps forts repérés (repères verts).`);
  return times;
}

/** Plages silencieuses d'un clip, en temps de timeline. */
export function findSilences(clipId: string, thresholdDb = -38, minDuration = 0.6): [number, number][] {
  const p = useEditor.getState().project;
  const c = p.clips.find((x) => x.id === clipId);
  const peaks = c?.assetId ? useMedia.getState().peaks[c.assetId] : undefined;
  if (!c || !peaks) return [];
  const thr = Math.pow(10, thresholdDb / 20) * 255;
  const out: [number, number][] = [];
  const i0 = Math.floor(c.inPoint * PEAKS_PER_SEC);
  const i1 = Math.min(peaks.length, Math.ceil((c.inPoint + c.duration * c.speed) * PEAKS_PER_SEC));
  let runStart = -1;
  for (let i = i0; i <= i1; i++) {
    const quiet = i < i1 && (peaks[i] ?? 0) < thr;
    if (quiet && runStart < 0) runStart = i;
    if (!quiet && runStart >= 0) {
      const a = runStart / PEAKS_PER_SEC;
      const b = i / PEAKS_PER_SEC;
      if (b - a >= minDuration) {
        // On garde un peu de marge pour ne pas couper les respirations.
        const pad = 0.12;
        const ta = c.start + (a + pad - c.inPoint) / c.speed;
        const tb = c.start + (b - pad - c.inPoint) / c.speed;
        if (tb - ta > 0.15) out.push([Math.max(c.start, ta), Math.min(clipEnd(c), tb)]);
      }
      runStart = -1;
    }
  }
  return out;
}

/** Coupe les silences d'un clip et referme les trous. */
export function removeSilences(clipId: string, thresholdDb = -38, minDuration = 0.6): number {
  const ranges = findSilences(clipId, thresholdDb, minDuration);
  if (!ranges.length) {
    toast('Aucun silence trouvé avec ces réglages.');
    return 0;
  }
  const trackId = useEditor.getState().project.clips.find((c) => c.id === clipId)?.trackId;
  update((p) => {
    for (const [a, b] of [...ranges].sort((x, y) => y[0] - x[0])) {
      const len = b - a;
      carve(p, trackId!, a, b, new Set());
      for (const x of p.clips) if (x.trackId === trackId && x.start >= b - EPS) x.start -= len;
    }
  });
  const total = ranges.reduce((s, [a, b]) => s + (b - a), 0);
  toast(`${ranges.length} silence(s) supprimé(s) · ${total.toFixed(1)} s gagnées.`);
  return ranges.length;
}

// ---------- Courbes de vitesse et lecture à l'envers ----------

export const SPEED_CURVES: { id: string; name: string; points: SpeedPoint[] }[] = [
  { id: 'hero', name: 'Héros', points: [{ x: 0, v: 1 }, { x: 0.35, v: 1.3 }, { x: 0.45, v: 0.2 }, { x: 0.65, v: 0.2 }, { x: 0.75, v: 1.3 }, { x: 1, v: 1 }] },
  { id: 'montage', name: 'Montage', points: [{ x: 0, v: 2.5 }, { x: 0.35, v: 2.5 }, { x: 0.45, v: 0.5 }, { x: 0.6, v: 0.5 }, { x: 0.7, v: 2.5 }, { x: 1, v: 2.5 }] },
  { id: 'bullet', name: 'Balle (bullet time)', points: [{ x: 0, v: 1.5 }, { x: 0.4, v: 1.5 }, { x: 0.5, v: 0.1 }, { x: 0.6, v: 1.5 }, { x: 1, v: 1.5 }] },
  { id: 'jump', name: 'Saut', points: [{ x: 0, v: 0.6 }, { x: 0.42, v: 0.6 }, { x: 0.5, v: 4 }, { x: 0.58, v: 0.6 }, { x: 1, v: 0.6 }] },
  { id: 'flash-in', name: 'Accélération', points: [{ x: 0, v: 0.5 }, { x: 1, v: 4 }] },
  { id: 'flash-out', name: 'Ralentissement', points: [{ x: 0, v: 4 }, { x: 1, v: 0.5 }] },
  { id: 'pulse', name: 'Pulsation', points: [{ x: 0, v: 1 }, { x: 0.2, v: 3 }, { x: 0.4, v: 0.5 }, { x: 0.6, v: 3 }, { x: 0.8, v: 0.5 }, { x: 1, v: 1 }] },
  { id: 'dramatic', name: 'Dramatique', points: [{ x: 0, v: 1 }, { x: 0.6, v: 1 }, { x: 0.75, v: 0.25 }, { x: 1, v: 0.25 }] },
];

/** Applique une courbe de vitesse (ou null pour revenir à une vitesse constante). La portion de média reste la même. */
export function setSpeedCurve(ids: string[], points: SpeedPoint[] | null, name: string | null) {
  update((p) => {
    for (const c of p.clips) {
      if (!ids.includes(c.id) || (c.type !== 'video' && c.type !== 'audio') || c.hold) continue;
      const span = sourceSpan(c);
      if (points && points.length >= 2) {
        const pts = [...points].sort((a, b) => a.x - b.x).map((q) => ({ x: Math.min(1, Math.max(0, q.x)), v: Math.min(16, Math.max(0.05, q.v)) }));
        c.speedCurve = pts;
        c.speedCurveName = name;
        c.duration = Math.max(1 / p.fps, span / curveAverage(pts));
      } else {
        c.speedCurve = null;
        c.speedCurveName = null;
        c.duration = Math.max(1 / p.fps, span / c.speed);
      }
      for (const x of p.clips) {
        // Pas d'écrasement : on repousse ce qui suit sur la piste si le clip s'allonge.
        if (x.id === c.id || x.trackId !== c.trackId) continue;
        const prevEnd = clipEnd(c);
        if (x.start < prevEnd && x.start > c.start) x.start = prevEnd;
      }
    }
    compactMain(p);
  });
}

export function setReverse(ids: string[], reverse: boolean) {
  updateClips(ids, (c) => {
    if (c.type === 'video' || c.type === 'audio') c.reverse = reverse;
  });
  if (reverse) toast("Lecture à l'envers activée. L'aperçu est moins fluide, l'export sera parfait.");
}

// ---------- Volume harmonisé et atténuation automatique ----------

/** Règle le volume des clips pour atteindre un niveau moyen commun (≈ -14 LUFS, la norme YouTube). */
export async function normalizeClips(ids: string[], targetDb = -16) {
  const { measureLoudness } = await import('../export/exporter');
  const p = useEditor.getState().project;
  const gains: Record<string, number> = {};
  for (const id of ids) {
    const l = await measureLoudness(p, id);
    if (l === null) continue;
    gains[id] = Math.min(4, Math.max(0.05, Math.pow(10, (targetDb - l) / 20)));
  }
  const n = Object.keys(gains).length;
  if (!n) {
    toast("Impossible de mesurer le son de ces clips.", 'error');
    return 0;
  }
  updateClips(Object.keys(gains), (c) => {
    delete c.keyframes.volume;
    c.volume = gains[c.id];
  });
  toast(`Volume harmonisé sur ${n} clip(s).`);
  return n;
}

/** Plages où quelqu'un parle (tous les clips sonores sauf ceux exclus), en temps de timeline. */
export function speechRanges(exclude: string[]): [number, number][] {
  const p = useEditor.getState().project;
  const withAudio = new Set(p.assets.filter((a) => a.hasAudio).map((a) => a.id));
  const ranges: [number, number][] = [];
  for (const c of p.clips) {
    if (exclude.includes(c.id) || c.muted || !c.assetId || !withAudio.has(c.assetId)) continue;
    if (c.type !== 'video' && c.type !== 'audio') continue;
    const track = p.tracks.find((t) => t.id === c.trackId);
    if (track?.muted) continue;
    const silences = findSilences(c.id, -40, 0.4);
    let cur = c.start;
    for (const [a, b] of silences) {
      if (a > cur + 0.05) ranges.push([cur, a]);
      cur = b;
    }
    if (clipEnd(c) > cur + 0.05) ranges.push([cur, clipEnd(c)]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1] + 0.6) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

/** Baisse automatiquement la musique quand quelqu'un parle (images clés de volume). */
export function duckMusic(musicIds: string[], depthDb = 12) {
  const p0 = useEditor.getState().project;
  const music = p0.clips.filter((c) => musicIds.includes(c.id) && (c.type === 'audio' || c.type === 'video'));
  if (!music.length) {
    toast('Sélectionne le clip de musique à atténuer.');
    return 0;
  }
  const speech = speechRanges(musicIds);
  if (!speech.length) {
    toast('Aucune voix détectée dans les autres clips.');
    return 0;
  }
  const k = Math.pow(10, -depthDb / 20);
  update((p) => {
    for (const c of p.clips) {
      if (!musicIds.includes(c.id)) continue;
      const base = c.keyframes.volume?.length ? c.keyframes.volume[0].v : c.volume;
      const low = base * k;
      const pts: { t: number; v: number }[] = [];
      for (const [a, b] of speech) {
        const la = a - c.start;
        const lb = b - c.start;
        if (lb < 0 || la > c.duration) continue;
        pts.push({ t: la - 0.3, v: base }, { t: la, v: low }, { t: lb, v: low }, { t: lb + 0.5, v: base });
      }
      const kfs = pts
        .map((q) => ({ t: Math.min(c.duration, Math.max(0, q.t)), v: q.v, ease: 'ease' as const }))
        .sort((a, b) => a.t - b.t)
        .filter((q, i, arr) => i === 0 || q.t - arr[i - 1].t > 0.02);
      if (kfs.length) {
        c.keyframes.volume = kfs;
        c.volume = base;
      }
    }
  });
  toast(`Musique atténuée pendant ${speech.length} passage(s) parlé(s).`);
  return speech.length;
}

// ---------- Liens, groupes, mode magnétique ----------

export function unlinkClips(ids: string[]) {
  updateClips(ids, (c) => void (c.linkId = null));
  toast('Clips déliés.');
}

export function groupClips(ids: string[]) {
  if (ids.length < 2) {
    toast('Sélectionne au moins deux clips (Maj + clic) pour les grouper.');
    return;
  }
  const g = uid('g_');
  updateClips(ids, (c) => void (c.groupId = g));
  toast(`${ids.length} clips groupés.`);
}

export function ungroupClips(ids: string[]) {
  updateClips(ids, (c) => void (c.groupId = null));
  toast('Groupe défait.');
}

export function toggleMagnetic() {
  const on = !useEditor.getState().project.magnetic;
  update((p) => {
    p.magnetic = on;
    compactMain(p);
  });
  toast(on ? 'Mode magnétique : la piste principale se referme toute seule.' : 'Mode magnétique désactivé.');
}

// ---------- Harmonisation des couleurs ----------

/** Rapproche les couleurs des clips de celles d'un plan de référence (transfert moyenne / contraste par canal). */
export async function matchColor(ids: string[], refId: string) {
  const { clipColorStats } = await import('../export/exporter');
  const p = useEditor.getState().project;
  const ref = await clipColorStats(p, refId);
  if (!ref) return;
  const results: Record<string, { gain: [number, number, number]; offset: [number, number, number] }> = {};
  for (const id of ids) {
    if (id === refId) continue;
    const st = await clipColorStats(p, id);
    if (!st) continue;
    const gain = st.std.map((sd, k) => Math.min(2, Math.max(0.5, ref.std[k] / Math.max(1e-3, sd)))) as [number, number, number];
    const offset = st.mean.map((m, k) => ref.mean[k] - m * gain[k]) as [number, number, number];
    results[id] = { gain, offset };
  }
  updateClips(Object.keys(results), (c) => {
    c.color.match = results[c.id];
    c.filterName = null;
  });
  toast('Couleurs harmonisées avec le plan de référence.');
}

// ---------- Filtres visage ----------

/** Applique (ou retire avec null) un effet visage sur les clips vidéo / photo. */
export function setFaceLens(ids: string[], lens: string | null) {
  const s = useEditor.getState();
  const targets = s.project.clips.filter((c) => ids.includes(c.id) && (c.type === 'video' || c.type === 'image') && !c.placeholder).map((c) => c.id);
  if (!targets.length) {
    toast('Sélectionne d\'abord une vidéo ou une photo avec un visage.');
    return false;
  }
  updateClips(targets, (c) => {
    c.face = { ...(c.face ?? defaultFace()), lens };
  });
  return true;
}

export function setFaceValues(ids: string[], values: Partial<FaceFx>, mergeKey?: string) {
  updateClips(ids, (c) => {
    if (c.type !== 'video' && c.type !== 'image') return;
    c.face = { ...(c.face ?? defaultFace()), ...values };
  }, mergeKey);
}

export function removeFace(ids: string[]) {
  updateClips(ids, (c) => {
    c.face = null;
    for (const k of Object.keys(c.keyframes)) if (k.startsWith('face.')) delete c.keyframes[k];
  });
}

// ---------- Vidéos 360° ----------

export function setVr(ids: string[], values: Partial<Vr360> | null, mergeKey?: string) {
  updateClips(ids, (c) => {
    if (c.type !== 'video' && c.type !== 'image') return;
    if (!values) {
      c.vr = null;
      for (const k of Object.keys(c.keyframes)) if (k.startsWith('vr.')) delete c.keyframes[k];
      return;
    }
    c.vr = { ...(c.vr ?? defaultVr()), ...values };
    if (c.vr.enabled) c.fit = 'fill';
  }, mergeKey);
}

/** Pose (ou remplace) une image clé de cadrage 360° à l'instant local lt, avec les valeurs données. */
export function setVrKeyframe(id: string, lt: number, view: Partial<Record<'yaw' | 'pitch' | 'roll' | 'fov' | 'planet', number>>, mergeKey?: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c || !c.vr) return;
    for (const [k, v] of Object.entries(view)) {
      if (v == null) continue;
      const path = 'vr.' + k;
      const kfs = c.keyframes[path] ?? [];
      const i = kfs.findIndex((x) => Math.abs(x.t - lt) <= 1 / p.fps / 2 + 1e-6);
      if (i >= 0) kfs[i].v = v;
      else {
        kfs.push({ t: lt, v, ease: 'ease' });
        kfs.sort((a, b) => a.t - b.t);
      }
      c.keyframes[path] = kfs;
    }
  }, mergeKey);
}

/** Supprime les images clés de cadrage entre deux instants locaux (avant un enregistrement en direct). */
export function clearVrKeyframes(id: string, from: number, to: number, mergeKey?: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c) return;
    for (const k of ['yaw', 'pitch', 'roll', 'fov', 'planet']) {
      const path = 'vr.' + k;
      const kfs = c.keyframes[path];
      if (!kfs) continue;
      c.keyframes[path] = kfs.filter((x) => x.t < from - 1e-6 || x.t > to + 1e-6);
      if (!c.keyframes[path]!.length) delete c.keyframes[path];
    }
  }, mergeKey);
}

// ---------- Cases à remplir (modèles) ----------

/** Remplace une case vide de modèle par un média, en gardant effets, transitions et animations. */
export function fillPlaceholder(clipId: string, assetId: string) {
  const s = useEditor.getState();
  const asset = s.project.assets.find((a) => a.id === assetId);
  if (!asset || (asset.kind !== 'video' && asset.kind !== 'image')) return false;
  update((p) => {
    const c = p.clips.find((x) => x.id === clipId);
    if (!c) return;
    c.type = asset.kind === 'image' ? 'image' : 'video';
    c.assetId = asset.id;
    c.name = asset.name;
    c.fit = asset.is360 ? 'fill' : 'cover';
    c.vr = asset.is360 ? defaultVr(asset.dualFisheye) : null;
    // Pour une vidéo plus longue que la case, on prend un passage vers le début (après la première seconde).
    c.inPoint = asset.kind === 'video' ? Math.max(0, Math.min(1, asset.duration - c.duration * c.speed)) : 0;
    if (asset.kind === 'video' && asset.duration < c.duration * c.speed) c.speed = Math.max(0.25, asset.duration / c.duration);
    c.placeholder = null;
  });
  return true;
}

/** Remplit toutes les cases vides dans l'ordre avec les médias donnés (ou ceux de la médiathèque pas encore utilisés). */
export function fillAllPlaceholders(assetIds?: string[]) {
  const s = useEditor.getState();
  const p = s.project;
  const slots = p.clips.filter((c) => c.placeholder).sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  if (!slots.length) return 0;
  const used = new Set(p.clips.map((c) => c.assetId).filter(Boolean));
  let pool = (assetIds ?? p.assets.filter((a) => (a.kind === 'video' || a.kind === 'image') && !used.has(a.id)).map((a) => a.id)).filter((id) => p.assets.some((a) => a.id === id && (a.kind === 'video' || a.kind === 'image')));
  if (!pool.length && !assetIds) pool = p.assets.filter((a) => a.kind === 'video' || a.kind === 'image').map((a) => a.id);
  if (!pool.length) return 0;
  beginBatch();
  try {
    slots.forEach((c, i) => {
      if (assetIds && i >= pool.length) return;
      fillPlaceholder(c.id, pool[i % pool.length]);
    });
  } finally {
    endBatch();
  }
  return Math.min(slots.length, assetIds ? pool.length : slots.length);
}
