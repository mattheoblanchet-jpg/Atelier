// Opérations de montage : ajouter, déplacer, couper, rogner, supprimer, transitions, images clés…

import type { Draft } from 'immer';
import type {
  AnimProp,
  Asset,
  Clip,
  ClipType,
  Project,
  TextStyle,
  Track,
  TrackKind,
  TransitionType,
} from '../types';
import { defaultColor as defaultColorParams, makeClip, makeTrack, uid } from './defaults';
import { select, toast, update, useEditor } from './store';
import { baseValue, clipEnd, EPS, getProp, projectDuration } from '../engine/timeline';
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

function shiftKeyframes(c: C, delta: number) {
  for (const prop of Object.keys(c.keyframes) as AnimProp[]) {
    const kfs = c.keyframes[prop];
    if (kfs) for (const k of kfs) k.t += delta;
  }
}

function cloneClip(c: Clip | C): Clip {
  const copy = JSON.parse(JSON.stringify(c)) as Clip;
  copy.id = uid('c_');
  return copy;
}

/** Libère la plage [start, end[ d'une piste : les clips qui s'y trouvent sont rognés, coupés ou supprimés. */
function carve(p: P, trackId: string, start: number, end: number, exclude: Set<string>) {
  const additions: Clip[] = [];
  p.clips = p.clips.filter((c) => {
    if (c.trackId !== trackId || exclude.has(c.id)) return true;
    const cs = c.start;
    const ce = clipEnd(c);
    if (ce <= start + EPS || cs >= end - EPS) return true;
    if (cs >= start - EPS && ce <= end + EPS) return false;
    if (cs < start && ce > end) {
      const right = cloneClip(c);
      const cut = end - cs;
      right.start = end;
      right.inPoint = c.inPoint + cut * c.speed;
      right.duration = ce - end;
      right.transition = null;
      right.fadeIn = 0;
      right.anim.inType = 'none';
      for (const prop of Object.keys(right.keyframes) as AnimProp[]) {
        right.keyframes[prop]?.forEach((k) => (k.t -= cut));
      }
      additions.push(right);
      c.duration = start - cs;
      c.fadeOut = 0;
      c.anim.outType = 'none';
      return true;
    }
    if (cs < start) {
      c.duration = start - cs;
      return true;
    }
    const cut = end - cs;
    c.start = end;
    c.inPoint += cut * c.speed;
    c.duration = ce - end;
    c.transition = null;
    shiftKeyframes(c, -cut);
    return true;
  });
  p.clips.push(...additions);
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

/** Déplace des clips (glisser-déposer). Écrase ce qui se trouve à l'arrivée. */
export function moveClips(moves: { id: string; start: number; trackId: string }[]) {
  update((p) => {
    const ids = new Set(moves.map((m) => m.id));
    for (const m of moves) {
      const c = p.clips.find((x) => x.id === m.id);
      if (!c) continue;
      const tr = p.tracks.find((t) => t.id === m.trackId);
      if (tr && trackAccepts(tr, c.type) && !tr.locked) c.trackId = m.trackId;
      c.start = Math.max(0, m.start);
    }
    for (const m of moves) {
      const c = p.clips.find((x) => x.id === m.id);
      if (c) carve(p, c.trackId, c.start, clipEnd(c), ids);
    }
  });
}

/** Rogne un bord de clip. `edge` = 'start' ou 'end', `t` = nouvelle position sur la timeline. */
export function trimClip(id: string, edge: 'start' | 'end', t: number, mergeKey: string) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c) return;
    const f = 1 / p.fps;
    const isMedia = c.type === 'video' || c.type === 'audio';
    const neighbours = p.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id);
    if (edge === 'start') {
      const end = clipEnd(c);
      const prevEnd = Math.max(0, ...neighbours.filter((x) => clipEnd(x) <= c.start + EPS).map(clipEnd));
      let ns = Math.min(Math.max(t, prevEnd), end - f);
      if (isMedia) ns = Math.max(ns, c.start - c.inPoint / c.speed);
      const delta = ns - c.start;
      c.inPoint = Math.max(0, c.inPoint + delta * c.speed);
      c.start = ns;
      c.duration = end - ns;
      shiftKeyframes(c, -delta);
    } else {
      const nextStart = Math.min(Infinity, ...neighbours.filter((x) => x.start >= clipEnd(c) - EPS).map((x) => x.start));
      let ne = Math.max(t, c.start + f);
      ne = Math.min(ne, nextStart);
      if (isMedia) {
        const a = p.assets.find((x) => x.id === c.assetId);
        if (a?.duration) ne = Math.min(ne, c.start + (a.duration - c.inPoint) / c.speed);
      }
      c.duration = Math.max(f, ne - c.start);
    }
  }, mergeKey);
}

export function splitAt(t: number, ids?: string[]) {
  const s = useEditor.getState();
  const targets = s.project.clips.filter(
    (c) =>
      c.start + EPS < t &&
      clipEnd(c) - EPS > t &&
      (ids && ids.length ? ids.includes(c.id) : !s.project.tracks.find((tr) => tr.id === c.trackId)?.locked),
  );
  if (!targets.length) {
    toast('Place le curseur sur un clip pour le couper.');
    return;
  }
  const newSel: string[] = [];
  update((p) => {
    for (const tc of targets) {
      const c = p.clips.find((x) => x.id === tc.id)!;
      const cut = t - c.start;
      const right = cloneClip(c);
      right.start = t;
      right.duration = c.duration - cut;
      right.inPoint = c.inPoint + cut * c.speed;
      right.transition = null;
      right.fadeIn = 0;
      right.anim.inType = 'none';
      for (const prop of Object.keys(right.keyframes) as AnimProp[]) right.keyframes[prop]?.forEach((k) => (k.t -= cut));
      c.duration = cut;
      c.fadeOut = 0;
      c.anim.outType = 'none';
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

export function toggleKeyframe(id: string, prop: AnimProp, localT: number) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c) return;
    const kfs = c.keyframes[prop] ?? [];
    const i = kfs.findIndex((k) => Math.abs(k.t - localT) <= 1 / p.fps / 2 + 1e-6);
    if (i >= 0) {
      const removed = kfs.splice(i, 1)[0];
      if (!kfs.length) {
        delete c.keyframes[prop];
        if (prop === 'volume') c.volume = removed.v;
        else c.transform[prop] = removed.v;
      } else c.keyframes[prop] = kfs;
    } else {
      const v = getProp(c, prop, localT);
      kfs.push({ t: localT, v, ease: 'ease' });
      kfs.sort((a, b) => a.t - b.t);
      c.keyframes[prop] = kfs;
    }
  });
}

/** Modifie une propriété animable : met à jour l'image clé à l'instant courant s'il y en a, sinon la valeur de base. */
export function setAnimProp(ids: string[], prop: AnimProp, value: number, localTimes: Record<string, number>, mergeKey: string) {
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
      } else if (prop === 'volume') c.volume = value;
      else c.transform[prop] = value;
    }
  }, mergeKey);
}

export function clearKeyframes(id: string, prop: AnimProp) {
  update((p) => {
    const c = p.clips.find((x) => x.id === id);
    if (!c || !c.keyframes[prop]) return;
    const v = baseValue(c, prop);
    delete c.keyframes[prop];
    if (prop === 'volume') c.volume = v;
    else c.transform[prop] = v;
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
      const srcLen = c.duration * c.speed;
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
    const srcT = c.hold ? c.inPoint : c.inPoint + (t - c.start) * c.speed;
    for (const x of p.clips) if (x.trackId === c.trackId && x.id !== c.id && x.start >= t - EPS) x.start += duration;
    if (t > c.start + EPS && t < clipEnd(c) - EPS) {
      const right = cloneClip(c);
      const cut = t - c.start;
      right.start = t + duration;
      right.duration = c.duration - cut;
      right.inPoint = c.inPoint + cut * c.speed;
      right.transition = null;
      right.anim.inType = 'none';
      for (const prop of Object.keys(right.keyframes) as AnimProp[]) right.keyframes[prop]?.forEach((k) => (k.t -= cut));
      c.duration = cut;
      c.anim.outType = 'none';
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
