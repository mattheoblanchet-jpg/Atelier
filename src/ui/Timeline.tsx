// Timeline multipiste : déplacer, rogner, couper, glisser-déposer, zoom, aimantation, repères.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Eye, EyeOff, Flag, Group, Lock, Magnet, Maximize, Plus, Rows3, Scissors, Snowflake, Trash2, Ungroup, Unlink, Unlock, Volume2, VolumeX, X,
} from 'lucide-react';
import type { Asset, Clip, Project, Track } from '../types';
import { endMerge, select, update, useEditor } from '../state/store';
import {
  addAssetClip, fillPlaceholder, addMarker, addTrack, deleteClips, detachAudio, duplicateClips, freezeFrame, groupClips, moveClips, removeMarker, removeTrack,
  slipClip, toggleMagnetic, ungroupClips, unlinkClips, withLinked,
  splitAt, trackAccepts, trimClip, updateTrack,
} from '../state/actions';
import { clipEnd, fmtTime, projectDuration } from '../engine/timeline';
import { PEAKS_PER_SEC, useMedia } from '../media/registry';
import { player } from '../engine/player';
import { filesFromDrop, importFiles } from '../persist/session';
import { SFX_BY_ID } from '../media/sfx';
import { addSfxToTimeline } from './SoundsTab';
import { addMySound } from '../persist/sounds';
import { TRACK_SCALE, useLayout } from '../state/layout';
import { isPalm, touchIsStylus } from './pen';

const HEADER_W = 132;
const RULER_H = 28;
const trackHeight = (t: Track, isMain: boolean, k = 1) => Math.round((t.kind === 'audio' ? 54 : isMain ? 78 : 64) * k);

type Drag =
  | { mode: 'move'; ids: string[]; anchor: string; x0: number; orig: Record<string, { start: number; trackId: string }>; moved: boolean }
  | { mode: 'trim'; id: string; edge: 'start' | 'end'; key: string }
  | { mode: 'scrub' }
  | { mode: 'slip'; id: string; x0: number; in0: number; key: string }
  | { mode: 'marquee'; x0: number; y0: number; x1: number; y1: number; add: string[] }
  | { mode: 'tap'; x0: number; y0: number };

// ---------- Forme d'onde ----------

const Waveform = memo(function Waveform(props: { peaks: number[]; from: number; to: number; width: number; height: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.min(6000, Math.round(props.width * dpr)));
    const h = Math.max(1, Math.round(props.height * dpr));
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = props.color;
    const span = props.to - props.from;
    for (let x = 0; x < w; x++) {
      const t0 = props.from + (span * x) / w;
      const t1 = props.from + (span * (x + 1)) / w;
      const i0 = Math.floor(t0 * PEAKS_PER_SEC);
      const i1 = Math.max(i0 + 1, Math.floor(t1 * PEAKS_PER_SEC));
      let v = 0;
      for (let i = i0; i < i1 && i < props.peaks.length; i++) v = Math.max(v, props.peaks[i] ?? 0);
      const bh = Math.max(1, (v / 255) * h * 0.95);
      ctx.fillRect(x, (h - bh) / 2, 1, bh);
    }
  }, [props.peaks, props.from, props.to, props.width, props.height, props.color]);
  return <canvas ref={ref} className="wave" style={{ width: props.width, height: props.height }} />;
});

// ---------- Clip ----------

const ClipView = memo(function ClipView(props: {
  clip: Clip;
  asset: Asset | undefined;
  zoom: number;
  height: number;
  selected: boolean;
  ghost: { start: number } | null;
  thumb: string | undefined;
  peaks: number[] | undefined;
  missing: boolean;
  onPointerDown: (e: React.PointerEvent, clip: Clip, part: 'body' | 'start' | 'end') => void;
}) {
  const { clip: c, zoom, height, selected, ghost, thumb, peaks, asset } = props;
  const start = ghost ? ghost.start : c.start;
  const width = Math.max(2, c.duration * zoom);
  const kfTimes = useMemo(() => {
    const s = new Set<number>();
    for (const k of Object.values(c.keyframes)) k?.forEach((kf) => s.add(Math.round(kf.t * 1000) / 1000));
    return [...s];
  }, [c.keyframes]);
  const prefs = useLayout((s) => s.layout);
  const showWave = prefs.waveforms && !!peaks && (c.type === 'audio' || (c.type === 'video' && asset?.hasAudio && !c.muted));
  const waveH = c.type === 'audio' ? height - 22 : 18;
  const label =
    c.placeholder ? `＋ ${c.placeholder.label}` :
    c.type === 'text' ? c.text?.content.split('\n')[0] || 'Texte' : c.type === 'drawing' ? `✏️ ${c.name} (${c.drawing?.strokes.length ?? 0} traits)` :
    `${c.vr?.enabled ? '🌐 ' : ''}${c.face?.lens || c.face ? '🙂 ' : ''}${c.name}`;
  return (
    <div
      className={`clip clip-${c.type} ${c.placeholder ? 'clip-slot' : ''} ${selected ? 'selected' : ''} ${ghost ? 'ghost' : ''} ${props.missing ? 'missing' : ''}`}
      style={{ left: start * zoom, width, height: height - 6 }}
      onPointerDown={(e) => props.onPointerDown(e, c, 'body')}
      title={`${label} · ${fmtTime(c.duration)}${c.speed !== 1 ? ` · ×${c.speed}` : ''}`}
    >
      {(c.type === 'video' || c.type === 'image') && thumb && prefs.clipThumbs && (
        <div className="clip-thumbs" style={{ backgroundImage: `url(${thumb})`, bottom: showWave ? waveH : 0 }} />
      )}
      <div className="clip-label">
        {c.speed !== 1 && <span className="badge">×{+c.speed.toFixed(2)}</span>}
        {c.muted && c.type === 'video' && <VolumeX size={11} />}
        <span>{label}</span>
      </div>
      {showWave && (
        <div className="clip-wave" style={{ height: waveH }}>
          <Waveform
            peaks={peaks!}
            from={c.inPoint}
            to={c.inPoint + c.duration * c.speed}
            width={width}
            height={waveH}
            color={c.type === 'audio' ? 'rgba(160,255,200,.85)' : 'rgba(255,255,255,.55)'}
          />
        </div>
      )}
      {c.fadeIn > 0 && <div className="fade-in" style={{ width: Math.min(width, c.fadeIn * zoom) }} />}
      {c.fadeOut > 0 && <div className="fade-out" style={{ width: Math.min(width, c.fadeOut * zoom) }} />}
      {kfTimes.map((t) => (
        <span key={t} className="kf-dot" style={{ left: t * zoom - 4 }} />
      ))}
      {c.transition && <span className="trans-badge" title={`Transition : ${c.transition.type}`}>⟷</span>}
      <div className="trim trim-start" onPointerDown={(e) => props.onPointerDown(e, c, 'start')} />
      <div className="trim trim-end" onPointerDown={(e) => props.onPointerDown(e, c, 'end')} />
    </div>
  );
});

// ---------- Tête de lecture ----------

/** Ligne de survol (souris ou Apple Pencil qui survole l'écran). Au Pencil, survoler la règle fait défiler l'aperçu. */
function HoverLine({ zoom, scroller }: { zoom: number; scroller: React.RefObject<HTMLDivElement | null> }) {
  const [h, setH] = useState<{ t: number; pen: boolean } | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const r = el.getBoundingClientRect();
      if (e.clientX - r.left < HEADER_W) return setH(null);
      const t = Math.max(0, (e.clientX - r.left + el.scrollLeft - HEADER_W) / zoom);
      const pen = e.pointerType === 'pen';
      setH({ t, pen });
      if (pen && (e.target as Element | null)?.closest?.('.ruler-lane') && !useEditor.getState().playing) player.seek(t);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) {
        last = null;
        setH(null);
        return;
      }
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const leave = () => {
      last = null;
      setH(null);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', leave);
    };
  }, [zoom, scroller]);
  if (!h) return null;
  return (
    <div className={`tl-hover ${h.pen ? 'pen' : ''}`} style={{ transform: `translateX(${HEADER_W + h.t * zoom}px)` }}>
      <span>{fmtTime(h.t)}</span>
    </div>
  );
}

function Playhead({ zoom, scroller }: { zoom: number; scroller: React.RefObject<HTMLDivElement | null> }) {
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const x = HEADER_W + time * zoom;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !playing) return;
    const left = el.scrollLeft;
    const right = left + el.clientWidth;
    if (x > right - 40 || x < left + HEADER_W) el.scrollLeft = x - HEADER_W - 40;
  }, [x, playing, scroller]);
  return (
    <div className="playhead" style={{ transform: `translateX(${x}px)` }}>
      <div className="playhead-knob" />
    </div>
  );
}

function TimeReadout({ fps, duration }: { fps: number; duration: number }) {
  const time = useEditor((s) => s.time);
  return (
    <span className="tl-time">
      {fmtTime(time, fps, true)} / {fmtTime(duration, fps, true)}
    </span>
  );
}

// ---------- Règle ----------

const STEPS = [1 / 30, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

function Ruler({ zoom, scrollLeft, viewW, width }: { zoom: number; scrollLeft: number; viewW: number; width: number }) {
  const step = STEPS.find((s) => s * zoom >= 70) ?? 600;
  const minor = step / 5;
  const t0 = Math.max(0, Math.floor((scrollLeft - HEADER_W) / zoom / step) * step);
  const t1 = (scrollLeft + viewW) / zoom;
  const ticks: React.ReactNode[] = [];
  for (let t = t0; t <= t1 + step; t += minor) {
    const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ticks.push(
      <div key={t.toFixed(4)} className={`tick ${isMajor ? 'major' : ''}`} style={{ left: t * zoom }}>
        {isMajor && <span>{step < 1 ? fmtTime(t, 30, true) : fmtTime(t)}</span>}
      </div>,
    );
  }
  return (
    <div className="ruler" style={{ width }}>
      {ticks}
    </div>
  );
}

// ---------- Timeline ----------

export function Timeline() {
  const project = useEditor((s) => s.project);
  const zoom = useEditor((s) => s.zoom);
  const selection = useEditor((s) => s.selection);
  const snapping = useEditor((s) => s.snapping);
  const thumbs = useMedia((s) => s.thumbs);
  const peaks = useMedia((s) => s.peaks);
  const status = useMedia((s) => s.status);
  const scroller = useRef<HTMLDivElement>(null);
  const lanes = useRef(new Map<string, HTMLDivElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [ghosts, setGhosts] = useState<Record<string, { start: number; trackId: string }>>({});
  const [scroll, setScroll] = useState({ left: 0, w: 1000 });
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<{ trackId: string; t: number } | null>(null);
  const longPress = useRef(0);
  const touchDragging = useRef(false);

  const duration = projectDuration(project);
  const contentW = Math.max((duration + 30) * zoom, scroll.w - HEADER_W + 200);
  const mainVideoId = [...project.tracks].reverse().find((t) => t.kind === 'video')?.id;
  const assets = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScroll({ left: el.scrollLeft, w: el.clientWidth }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const timeAt = useCallback(
    (clientX: number) => {
      const el = scroller.current!;
      const r = el.getBoundingClientRect();
      return Math.max(0, (clientX - r.left + el.scrollLeft - HEADER_W) / zoom);
    },
    [zoom],
  );

  const trackAt = (clientY: number): Track | null => {
    for (const t of project.tracks) {
      const el = lanes.current.get(t.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY < r.bottom) return t;
    }
    return null;
  };

  const snapTargets = useCallback(
    (exclude: Set<string>) => {
      const s = useEditor.getState();
      const pts = [0, s.time, ...s.project.markers.map((m) => m.t)];
      for (const c of s.project.clips) {
        if (exclude.has(c.id)) continue;
        pts.push(c.start, clipEnd(c));
      }
      return pts;
    },
    [],
  );

  const snap = (t: number, targets: number[]): { t: number; hit: number | null } => {
    if (!useEditor.getState().snapping) return { t, hit: null };
    const tol = 8 / zoom;
    let best: number | null = null;
    for (const p of targets) if (Math.abs(p - t) < tol && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p;
    return best === null ? { t, hit: null } : { t: best, hit: best };
  };

  const onClipDown = (e: React.PointerEvent, clip: Clip, part: 'body' | 'start' | 'end') => {
    if (isPalm(e)) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    const track = project.tracks.find((t) => t.id === clip.trackId);
    let sel = selection;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      sel = selection.includes(clip.id) ? selection.filter((x) => x !== clip.id) : [...selection, clip.id];
      select(sel);
      return;
    }
    if (!selection.includes(clip.id)) {
      sel = withLinked(project, [clip.id]);
      select(sel);
    }
    if (track?.locked) return;
    if (e.pointerType === 'touch' && part === 'body') {
      // Au doigt : un glissement fait défiler la timeline, un appui long attrape le clip.
      const target = e.currentTarget as HTMLElement;
      const pointerId = e.pointerId;
      const x0 = e.clientX;
      clearTimeout(longPress.current);
      longPress.current = window.setTimeout(() => {
        touchDragging.current = true;
        try {
          target.setPointerCapture(pointerId);
        } catch {
          /* doigt déjà levé */
        }
        navigator.vibrate?.(12);
        const ids = sel.filter((id) => project.clips.some((c) => c.id === id));
        const orig: Record<string, { start: number; trackId: string }> = {};
        for (const id of ids) {
          const c = project.clips.find((x) => x.id === id)!;
          orig[id] = { start: c.start, trackId: c.trackId };
        }
        setDrag({ mode: 'move', ids, anchor: clip.id, x0, orig, moved: false });
      }, 320);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (part === 'body' && e.altKey && (clip.type === 'video' || clip.type === 'audio')) {
      setDrag({ mode: 'slip', id: clip.id, x0: e.clientX, in0: clip.inPoint, key: `slip-${clip.id}-${Date.now()}` });
      return;
    }
    if (part === 'body') {
      const ids = sel.filter((id) => {
        const c = project.clips.find((x) => x.id === id);
        return c && !project.tracks.find((t) => t.id === c.trackId)?.locked;
      });
      const orig: Record<string, { start: number; trackId: string }> = {};
      for (const id of ids) {
        const c = project.clips.find((x) => x.id === id)!;
        orig[id] = { start: c.start, trackId: c.trackId };
      }
      setDrag({ mode: 'move', ids, anchor: clip.id, x0: e.clientX, orig, moved: false });
    } else {
      setDrag({ mode: 'trim', id: clip.id, edge: part, key: `trim-${clip.id}-${Date.now()}` });
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.mode === 'tap') return;
    if (drag.mode === 'scrub') {
      player.seek(timeAt(e.clientX));
      return;
    }
    if (drag.mode === 'slip') {
      const c = project.clips.find((x) => x.id === drag.id);
      if (!c) return;
      const delta = -((e.clientX - drag.x0) / zoom) * c.speed;
      slipClip(drag.id, drag.in0 + delta - c.inPoint, drag.key);
      return;
    }
    if (drag.mode === 'marquee') {
      const next = { ...drag, x1: e.clientX, y1: e.clientY };
      setDrag(next);
      const t0 = timeAt(Math.min(next.x0, next.x1));
      const t1 = timeAt(Math.max(next.x0, next.x1));
      const y0 = Math.min(next.y0, next.y1);
      const y1 = Math.max(next.y0, next.y1);
      const tracks = project.tracks.filter((t) => {
        const r = lanes.current.get(t.id)?.getBoundingClientRect();
        return r && r.bottom > y0 && r.top < y1;
      }).map((t) => t.id);
      const hits = project.clips.filter((c) => tracks.includes(c.trackId) && c.start < t1 && clipEnd(c) > t0).map((c) => c.id);
      select([...new Set([...drag.add, ...hits])]);
      return;
    }
    if (drag.mode === 'trim') {
      const raw = timeAt(e.clientX);
      const { t, hit } = snap(raw, snapTargets(new Set([drag.id])));
      setSnapLine(hit);
      trimClip(drag.id, drag.edge, t, drag.key);
      return;
    }
    const dxPx = e.clientX - drag.x0;
    const anchor = drag.orig[drag.anchor];
    const overTrack = trackAt(e.clientY);
    if (!drag.moved && Math.abs(dxPx) < 4 && (!overTrack || overTrack.id === anchor.trackId)) return;
    let dt = dxPx / zoom;
    const anchorClip = project.clips.find((c) => c.id === drag.anchor)!;
    const targets = snapTargets(new Set(drag.ids));
    const s1 = snap(anchor.start + dt, targets);
    const s2 = snap(anchor.start + dt + anchorClip.duration, targets);
    let hit: number | null = null;
    if (s1.hit !== null && (s2.hit === null || Math.abs(s1.t - (anchor.start + dt)) <= Math.abs(s2.t - (anchor.start + dt + anchorClip.duration)))) {
      dt = s1.t - anchor.start;
      hit = s1.hit;
    } else if (s2.hit !== null) {
      dt = s2.t - anchorClip.duration - anchor.start;
      hit = s2.hit;
    }
    const minStart = Math.min(...drag.ids.map((id) => drag.orig[id].start));
    if (minStart + dt < 0) dt = -minStart;
    // Changement de piste : même décalage d'index pour tous les clips déplacés.
    const fromIdx = project.tracks.findIndex((t) => t.id === anchor.trackId);
    const toIdx = overTrack ? project.tracks.findIndex((t) => t.id === overTrack.id) : fromIdx;
    const delta = toIdx - fromIdx;
    const g: Record<string, { start: number; trackId: string }> = {};
    let ok = true;
    for (const id of drag.ids) {
      const o = drag.orig[id];
      const c = project.clips.find((x) => x.id === id)!;
      const ti = project.tracks.findIndex((t) => t.id === o.trackId) + delta;
      const tr = project.tracks[ti];
      if (!tr || !trackAccepts(tr, c.type) || tr.locked) ok = false;
      g[id] = { start: o.start + dt, trackId: tr?.id ?? o.trackId };
    }
    if (!ok) for (const id of drag.ids) g[id].trackId = drag.orig[id].trackId;
    setSnapLine(hit);
    setGhosts(g);
    if (!drag.moved) setDrag({ ...drag, moved: true });
  };

  const onCancel = () => {
    clearTimeout(longPress.current);
    touchDragging.current = false;
    setDrag(null);
    setGhosts({});
    setSnapLine(null);
  };

  const onUp = () => {
    clearTimeout(longPress.current);
    touchDragging.current = false;
    if (drag?.mode === 'tap') player.seek(timeAt(drag.x0));
    if (drag?.mode === 'move' && drag.moved && Object.keys(ghosts).length) {
      moveClips(Object.entries(ghosts).map(([id, g]) => ({ id, ...g })));
    } else if (drag?.mode === 'move' && !drag.moved && selection.length > 1) {
      select([drag.anchor]);
    }
    if (drag?.mode === 'trim' || drag?.mode === 'slip') endMerge();
    if (drag?.mode === 'marquee' && Math.abs(drag.x1 - drag.x0) < 4 && Math.abs(drag.y1 - drag.y0) < 4) {
      player.seek(timeAt(drag.x0));
    }
    setDrag(null);
    setGhosts({});
    setSnapLine(null);
  };

  const onLaneDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || isPalm(e)) return;
    if (!e.shiftKey) select([]);
    if (e.pointerType === 'touch') {
      // Au doigt : toucher = placer le curseur, glisser = faire défiler.
      setDrag({ mode: 'tap', x0: e.clientX, y0: e.clientY });
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ mode: 'marquee', x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.shiftKey ? selection : [] });
  };

  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    player.seek(timeAt(e.clientX));
    setDrag({ mode: 'scrub' });
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const el = scroller.current!;
    const t = timeAt(e.clientX);
    const nz = Math.min(800, Math.max(2, zoom * Math.exp(-e.deltaY * 0.002)));
    useEditor.setState({ zoom: nz });
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      el.scrollLeft = t * nz + HEADER_W - (e.clientX - r.left);
    });
  };

  // Le zoom au pavé tactile (ctrl+molette) doit pouvoir bloquer le zoom de la page.
  // Au doigt : pincer pour zoomer, et pas de défilement pendant qu'on déplace un clip.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const block = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    let pinch: { d0: number; z0: number; t: number; x: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        clearTimeout(longPress.current);
        const r = el.getBoundingClientRect();
        const x = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const z = useEditor.getState().zoom;
        pinch = { d0: dist(e.touches), z0: z, x, t: Math.max(0, (x - r.left + el.scrollLeft - HEADER_W) / z) };
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      // Le Pencil agit comme une souris : il déplace les clips au lieu de faire défiler.
      if (touchDragging.current || touchIsStylus(e)) {
        e.preventDefault();
        return;
      }
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const nz = Math.min(800, Math.max(2, (pinch.z0 * dist(e.touches)) / pinch.d0));
        useEditor.setState({ zoom: nz });
        const r = el.getBoundingClientRect();
        el.scrollLeft = pinch.t * nz + HEADER_W - (pinch.x - r.left);
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener('wheel', block, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    return () => {
      el.removeEventListener('wheel', block);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const onDragOver = (e: React.DragEvent, track: Track) => {
    const isAsset = ['application/x-atelier-asset', 'application/x-atelier-sfx', 'application/x-atelier-mysound'].some((t) => e.dataTransfer.types.includes(t));
    const isFile = e.dataTransfer.types.includes('Files');
    if (!isAsset && !isFile) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropHint({ trackId: track.id, t: timeAt(e.clientX) });
  };

  const onDrop = async (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    e.stopPropagation();
    setDropHint(null);
    const raw = timeAt(e.clientX);
    const { t } = snap(raw, snapTargets(new Set()));
    // Case vide d'un modèle sous le pointeur : le média la remplace (effets et transitions gardés).
    const slotAt = (time: number) => useEditor.getState().project.clips.find((c) => c.placeholder && c.trackId === track.id && time >= c.start && time < clipEnd(c));
    const assetId = e.dataTransfer.getData('application/x-atelier-asset');
    if (assetId) {
      const slot = slotAt(raw);
      if (slot && fillPlaceholder(slot.id, assetId)) return;
      addAssetClip(assetId, { trackId: track.id, start: t, overwrite: true });
      return;
    }
    // Bruitage de la bibliothèque ou son personnel : on le calcule / charge puis on le pose ici.
    const sfx = e.dataTransfer.getData('application/x-atelier-sfx');
    const mine = e.dataTransfer.getData('application/x-atelier-mysound');
    if (sfx || mine) {
      const audioTrack = track.kind === 'audio' ? track.id : undefined;
      if (sfx) {
        const [id, seed] = sfx.split(':');
        const def = SFX_BY_ID.get(id);
        if (def) await addSfxToTimeline(def, Number(seed) || 0, t, audioTrack);
      } else await addMySound(mine, t, audioTrack);
      return;
    }
    const items = await filesFromDrop(e.dataTransfer);
    const added = await importFiles(items);
    let at = t;
    const first = slotAt(raw);
    if (first) {
      // Plusieurs fichiers déposés sur une case : ils remplissent les cases suivantes dans l'ordre.
      const slots = useEditor.getState().project.clips.filter((c) => c.placeholder && c.trackId === track.id && c.start >= first.start).sort((a, b) => a.start - b.start);
      const media = added.filter((a) => a.kind === 'video' || a.kind === 'image');
      media.forEach((a, i) => slots[i] && fillPlaceholder(slots[i].id, a.id));
      if (media.length) return;
    }
    for (const a of added) {
      if (a.kind === 'lut') continue;
      addAssetClip(a.id, { trackId: track.id, start: at, overwrite: true });
      at += a.kind === 'image' ? 4 : a.duration;
    }
  };

  const fit = () => {
    const el = scroller.current;
    if (!el || duration <= 0) return;
    useEditor.setState({ zoom: Math.max(2, (el.clientWidth - HEADER_W - 40) / duration) });
    el.scrollLeft = 0;
  };

  const sel = project.clips.filter((c) => selection.includes(c.id));

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button className="tool" title="Couper au curseur (S)" onClick={() => splitAt(useEditor.getState().time, selection)}>
          <Scissors size={16} />
        </button>
        <button className="tool" title="Supprimer (Suppr) · Maj+Suppr pour refermer le trou" disabled={!sel.length} onClick={() => deleteClips(selection)}>
          <Trash2 size={16} />
        </button>
        <button className="tool" title="Dupliquer (Ctrl/Cmd+D)" disabled={!sel.length} onClick={() => duplicateClips(selection)}>
          <Copy size={16} />
        </button>
        <button
          className="tool"
          title="Détacher le son de la vidéo"
          disabled={sel.length !== 1 || sel[0].type !== 'video'}
          onClick={() => detachAudio(sel[0].id)}
        >
          <Unlink size={16} />
        </button>
        <button className="tool" title="Arrêt sur image au curseur (F)" onClick={() => freezeFrame(useEditor.getState().time)}>
          <Snowflake size={16} />
        </button>
        <span className="sep" />
        <button className="tool" title="Ajouter un repère (M)" onClick={() => addMarker(useEditor.getState().time)}>
          <Flag size={16} />
        </button>
        <button className={`tool ${project.magnetic ? 'active' : ''}`} title="Piste principale magnétique : les trous se referment tout seuls" onClick={toggleMagnetic}>
          <Rows3 size={16} />
        </button>
        <button className="tool" title="Grouper la sélection (Ctrl/Cmd+G)" disabled={sel.length < 2} onClick={() => groupClips(selection)}>
          <Group size={16} />
        </button>
        <button className="tool" title="Dégrouper / délier" disabled={!sel.some((c) => c.groupId || c.linkId)} onClick={() => { ungroupClips(selection); unlinkClips(selection); }}>
          <Ungroup size={16} />
        </button>
        <button
          className={`tool ${snapping ? 'active' : ''}`}
          title="Aimantation (N)"
          onClick={() => useEditor.setState({ snapping: !snapping })}
        >
          <Magnet size={16} />
        </button>
        <span className="sep" />
        <button className="tool text" onClick={() => addTrack('video')} title="Ajouter une piste vidéo">
          <Plus size={14} /> Vidéo
        </button>
        <button className="tool text" onClick={() => addTrack('audio')} title="Ajouter une piste audio">
          <Plus size={14} /> Audio
        </button>
        <div className="grow" />
        <TimeReadout fps={project.fps} duration={duration} />
        <button className="tool" title="Tout afficher" onClick={fit}>
          <Maximize size={15} />
        </button>
        <input
          className="zoom"
          type="range"
          min={Math.log(2)}
          max={Math.log(800)}
          step={0.01}
          value={Math.log(zoom)}
          style={{ '--pct': `${((Math.log(zoom) - Math.log(2)) / (Math.log(800) - Math.log(2))) * 100}%` } as React.CSSProperties}
          onChange={(e) => useEditor.setState({ zoom: Math.exp(parseFloat(e.target.value)) })}
          title="Zoom (Ctrl/Cmd + molette)"
        />
      </div>
      <div
        className="tl-scroll"
        ref={scroller}
        onScroll={(e) => setScroll({ left: e.currentTarget.scrollLeft, w: e.currentTarget.clientWidth })}
        onWheel={onWheel}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        <div className="tl-inner" style={{ width: HEADER_W + contentW }}>
          <div className="ruler-row" style={{ height: RULER_H }}>
            <div className="corner" style={{ width: HEADER_W }} />
            <div className="ruler-lane" onPointerDown={onRulerDown}>
              <Ruler zoom={zoom} scrollLeft={scroll.left} viewW={scroll.w} width={contentW} />
              {project.markers.map((m) => (
                <div key={m.id} className="marker" style={{ left: m.t * zoom }} title={`${m.label} — double-clic pour supprimer`}
                  onDoubleClick={() => removeMarker(m.id)} onPointerDown={(e) => { e.stopPropagation(); player.seek(m.t); }}>
                  <Flag size={11} fill={m.color} color={m.color} />
                </div>
              ))}
            </div>
          </div>
          {project.tracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              project={project}
              isMain={track.id === mainVideoId}
              zoom={zoom}
              selection={selection}
              ghosts={ghosts}
              assets={assets}
              thumbs={thumbs}
              peaks={peaks}
              status={status}
              dropHint={dropHint?.trackId === track.id ? dropHint.t : null}
              laneRef={(el) => (el ? lanes.current.set(track.id, el) : lanes.current.delete(track.id))}
              onClipDown={onClipDown}
              onLaneDown={onLaneDown}
              onDragOver={(e) => onDragOver(e, track)}
              onDragLeave={() => setDropHint(null)}
              onDrop={(e) => onDrop(e, track)}
            />
          ))}
          {snapLine !== null && <div className="snap-line" style={{ left: HEADER_W + snapLine * zoom }} />}
          {drag?.mode === 'marquee' && (Math.abs(drag.x1 - drag.x0) > 3 || Math.abs(drag.y1 - drag.y0) > 3) && <Marquee d={drag} scroller={scroller} />}
          <Playhead zoom={zoom} scroller={scroller} />
          <HoverLine zoom={zoom} scroller={scroller} />
        </div>
      </div>
    </div>
  );
}

function TrackRow(props: {
  track: Track;
  project: Project;
  isMain: boolean;
  zoom: number;
  selection: string[];
  ghosts: Record<string, { start: number; trackId: string }>;
  assets: Map<string, Asset>;
  thumbs: Record<string, string>;
  peaks: Record<string, number[]>;
  status: Record<string, string>;
  dropHint: number | null;
  laneRef: (el: HTMLDivElement | null) => void;
  onClipDown: (e: React.PointerEvent, clip: Clip, part: 'body' | 'start' | 'end') => void;
  onLaneDown: (e: React.PointerEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
}) {
  const { track, project, zoom } = props;
  const k = useLayout((s) => TRACK_SCALE[s.layout.trackSize] * (s.layout.touch === 'on' ? 1.15 : 1));
  const h = trackHeight(track, props.isMain, k);
  const own = project.clips.filter((c) => {
    const g = props.ghosts[c.id];
    return g ? g.trackId === track.id : c.trackId === track.id;
  });
  const canDelete = project.tracks.filter((t) => t.kind === track.kind).length > 1;
  return (
    <div className={`track-row ${track.kind} ${track.locked ? 'locked' : ''} ${track.hidden ? 'hidden-track' : ''}`} style={{ height: h }}>
      <div className="track-head" style={{ width: HEADER_W }}>
        <input
          className="track-name"
          value={track.name}
          onChange={(e) => update((p) => {
            const t = p.tracks.find((x) => x.id === track.id);
            if (t) t.name = e.target.value;
          }, 'rename-' + track.id)}
          onBlur={endMerge}
        />
        <div className="track-btns">
          {track.kind === 'video' && (
            <button className="icon-btn tiny" title={track.hidden ? 'Afficher la piste' : 'Masquer la piste'}
              onClick={() => updateTrack(track.id, (t) => void (t.hidden = !t.hidden))}>
              {track.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          )}
          <button className="icon-btn tiny" title={track.muted ? 'Réactiver le son' : 'Couper le son de la piste'}
            onClick={() => updateTrack(track.id, (t) => void (t.muted = !t.muted))}>
            {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
          <button className="icon-btn tiny" title={track.locked ? 'Déverrouiller' : 'Verrouiller'}
            onClick={() => updateTrack(track.id, (t) => void (t.locked = !t.locked))}>
            {track.locked ? <Lock size={13} /> : <Unlock size={13} />}
          </button>
          {canDelete && (
            <button className="icon-btn tiny danger" title="Supprimer la piste" onClick={() => removeTrack(track.id)}>
              <X size={13} />
            </button>
          )}
        </div>
      </div>
      <div
        className="lane"
        ref={props.laneRef}
        onPointerDown={props.onLaneDown}
        onDragOver={props.onDragOver}
        onDragLeave={props.onDragLeave}
        onDrop={props.onDrop}
      >
        {own.map((c) => (
          <ClipView
            key={c.id}
            clip={c}
            asset={c.assetId ? props.assets.get(c.assetId) : undefined}
            zoom={zoom}
            height={h}
            selected={props.selection.includes(c.id)}
            ghost={props.ghosts[c.id] ? { start: props.ghosts[c.id].start } : null}
            thumb={c.assetId ? props.thumbs[c.assetId] : undefined}
            peaks={c.assetId ? props.peaks[c.assetId] : undefined}
            missing={!!c.assetId && ['missing', 'needs-permission'].includes(props.status[c.assetId])}
            onPointerDown={props.onClipDown}
          />
        ))}
        {props.dropHint !== null && <div className="drop-hint" style={{ left: props.dropHint * zoom }} />}
      </div>
    </div>
  );
}

function Marquee({ d, scroller }: { d: { x0: number; y0: number; x1: number; y1: number }; scroller: React.RefObject<HTMLDivElement | null> }) {
  const el = scroller.current;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const left = Math.min(d.x0, d.x1) - r.left + el.scrollLeft;
  const top = Math.min(d.y0, d.y1) - r.top + el.scrollTop;
  return <div className="marquee" style={{ left, top, width: Math.abs(d.x1 - d.x0), height: Math.abs(d.y1 - d.y0) }} />;
}
