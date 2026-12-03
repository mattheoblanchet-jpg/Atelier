// Fenêtre d'aperçu : rendu WebGL en direct, transport, et déplacement direct des éléments.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronFirst, ChevronLast, Maximize2, Pause, PenLine, Play, StepBack, StepForward } from 'lucide-react';
import { runJob, useEditor, endMerge } from '../state/store';
import { screenToSource, trackPoint } from '../ai/motion';
import { player } from '../engine/player';
import { fmtTime, getProp, projectDuration } from '../engine/timeline';
import { setAnimProp, startDrawing } from '../state/actions';
import { DrawingBar, DrawingOverlay } from './DrawingOverlay';
import { isPalm } from './pen';
import { Scopes } from './Scopes';
import { useVr, vrClipFor, vrDragMove, vrDragStart, vrPinch, vrWheel, Vr360Hud, type VrDrag } from './Vr360';
import { setLayout, useLayout } from '../state/layout';

export function Preview() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const project = useEditor((s) => s.project);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const [box, setBox] = useState({ w: 640, h: 360 });
  const [quality, setQuality] = useState<'full' | 'half'>('full');
  const [scopesLocal, setScopes] = useState(false);
  const pinned = useLayout((s) => s.layout.scopesPinned);
  const previewBg = useLayout((s) => s.layout.previewBg);
  const scopes = scopesLocal || pinned;
  const drag = useRef<{ x0: number; y0: number; key: string; orig: Record<string, { x: number; y: number }> } | null>(null);
  // Doigts posés sur l'aperçu (pincer pour zoomer / tourner un élément).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; a0: number; key: string; orig: Record<string, { s: number; r: number }> } | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    player.attach(canvas.current);
    return () => player.detach();
  }, []);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const ar = project.width / project.height;
      let w = r.width - 16;
      let h = w / ar;
      if (h > r.height - 16) {
        h = r.height - 16;
        w = h * ar;
      }
      setBox({ w: Math.max(50, Math.floor(w)), h: Math.max(50, Math.floor(h)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.width, project.height]);

  useEffect(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1) * (quality === 'half' ? 0.5 : 1);
    const k = Math.min(1, (box.w * dpr) / project.width);
    player.resize(Math.max(2, Math.round(project.width * k)), Math.max(2, Math.round(project.height * k)));
  }, [box, project.width, project.height, quality]);

  const movable = project.clips.filter((c) => selection.includes(c.id) && c.type !== 'audio' && c.type !== 'adjust');

  const trackPick = useEditor((s) => s.trackPick);
  const drawing = useEditor((s) => !!s.drawing);
  const vrMove = useVr((s) => s.move);
  const vrHudClip = vrClipFor(selection, project.clips, false);
  const vrClip = vrClipFor(selection, project.clips, vrMove);
  const vrDrag = useRef<VrDrag | null>(null);

  const onDown = (e: React.PointerEvent) => {
    if (isPalm(e)) return;
    if (trackPick) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const s = useEditor.getState();
      const c = s.project.clips.find((x) => x.id === trackPick.clipId);
      useEditor.setState({ trackPick: null });
      if (!c) return;
      const pt = screenToSource(s.project, c, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      const from = Math.max(0, s.time - c.start);
      runJob('Suivi de mouvement', (pr) => trackPoint(c.id, pt, from, trackPick.followerId, pr));
      return;
    }
    if (vrClip) {
      // Vidéo 360° : glisser = regarder autour, pincer = zoomer.
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.current.size === 1) vrDrag.current = vrDragStart(vrClip, e.clientX, e.clientY);
      return;
    }
    if (!movable.length) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const t = useEditor.getState().time;
      const orig: Record<string, { s: number; r: number }> = {};
      for (const c of movable) orig[c.id] = { s: getProp(c, 'scale', t - c.start), r: getProp(c, 'rotation', t - c.start) };
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y), a0: Math.atan2(b.y - a.y, b.x - a.x), key: 'pinch-' + Date.now(), orig };
      drag.current = null;
      return;
    }
    const t = useEditor.getState().time;
    const orig: Record<string, { x: number; y: number }> = {};
    for (const c of movable) orig[c.id] = { x: getProp(c, 'x', t - c.start), y: getProp(c, 'y', t - c.start) };
    drag.current = { x0: e.clientX, y0: e.clientY, key: 'drag-preview-' + Date.now(), orig };
  };

  const onMove = (e: React.PointerEvent) => {
    if (isPalm(e) && !pointers.current.has(e.pointerId)) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const vd = vrDrag.current;
    if (vd) {
      if (pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        vrPinch(vd, Math.hypot(a.x - b.x, a.y - b.y), Math.atan2(b.y - a.y, b.x - a.x));
      } else if (!vd.pinch && pointers.current.has(e.pointerId)) vrDragMove(vd, e.clientX, e.clientY, Math.min(box.w, box.h));
      return;
    }
    const pz = pinch.current;
    if (pz && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const k = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pz.d0);
      const da = ((Math.atan2(b.y - a.y, b.x - a.x) - pz.a0) * 180) / Math.PI;
      const t = useEditor.getState().time;
      const local: Record<string, number> = {};
      for (const c of movable) local[c.id] = t - c.start;
      for (const c of movable) {
        const o = pz.orig[c.id];
        if (!o) continue;
        setAnimProp([c.id], 'scale', Math.max(0.05, Math.min(10, o.s * k)), local, pz.key);
        setAnimProp([c.id], 'rotation', Math.round(o.r + da), local, pz.key);
      }
      return;
    }
    const d = drag.current;
    if (!d) return;
    const t = useEditor.getState().time;
    const dx = (e.clientX - d.x0) / box.w;
    const dy = (e.clientY - d.y0) / box.h;
    const local: Record<string, number> = {};
    for (const c of movable) local[c.id] = t - c.start;
    for (const c of movable) {
      const snapC = (v: number) => (Math.abs(v) < 0.012 ? 0 : v);
      setAnimProp([c.id], 'x', snapC(d.orig[c.id].x + dx), local, d.key + 'x');
      setAnimProp([c.id], 'y', snapC(d.orig[c.id].y + dy), local, d.key + 'x');
    }
  };

  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) vrDrag.current = null;
    drag.current = null;
    endMerge();
  };

  const onWheel = (e: React.WheelEvent) => {
    if (vrClip) {
      vrWheel(vrClip, e.deltaY);
      return;
    }
    if (!movable.length) return;
    const t = useEditor.getState().time;
    const local: Record<string, number> = {};
    for (const c of movable) local[c.id] = t - c.start;
    for (const c of movable) {
      const s = getProp(c, 'scale', t - c.start);
      setAnimProp([c.id], 'scale', Math.max(0.05, Math.min(10, s * Math.exp(-e.deltaY * 0.0015))), local, 'wheel-scale-' + c.id);
    }
  };

  const duration = projectDuration(project);

  return (
    <div className="preview">
      {drawing && <DrawingBar />}
      <div className={`preview-stage bg-${previewBg} ${drawing ? 'drawing' : ''}`} ref={wrap}>
        <div className="canvas-frame" style={{ width: box.w, height: box.h }}>
          <canvas
            ref={canvas}
            style={{ width: box.w, height: box.h, cursor: trackPick ? 'crosshair' : vrClip ? 'grab' : movable.length ? 'move' : 'default', touchAction: 'none' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onWheel={onWheel}
            onDoubleClick={() => canvas.current?.requestFullscreen?.()}
          />
          {drawing && <DrawingOverlay width={box.w} height={box.h} />}
          {vrHudClip && !drawing && <Vr360Hud clip={vrHudClip} />}
          {player.error && <div className="preview-error">{player.error}</div>}
          {scopes && <Scopes source={() => canvas.current} onClose={() => { setScopes(false); if (pinned) setLayout({ scopesPinned: false }); }} />}
          {trackPick && <div className="pick-hint">Clique sur l'objet à suivre · <button className="btn ghost" onClick={() => useEditor.setState({ trackPick: null })}>Annuler</button></div>}
          {!project.clips.length && !drawing && (
            <div className="preview-empty">
              <strong>Glisse tes vidéos ici</strong>
              <span>ou clique sur « Importer » à gauche</span>
            </div>
          )}
        </div>
      </div>
      <div className="transport">
        <div className="transport-left">
          <TimeCode fps={project.fps} />
          <span className="muted"> / {fmtTime(duration, project.fps, true)}</span>
        </div>
        <div className="transport-mid">
          <button className="icon-btn" title="Début (Début)" onClick={() => player.seek(0)}>
            <ChevronFirst size={18} />
          </button>
          <button className="icon-btn" title="Image précédente (←)" onClick={() => player.seek(useEditor.getState().time - 1 / project.fps)}>
            <StepBack size={18} />
          </button>
          <button className="play-btn" title="Lecture / pause (Espace)" onClick={() => player.toggle()}>
            {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <button className="icon-btn" title="Image suivante (→)" onClick={() => player.seek(useEditor.getState().time + 1 / project.fps)}>
            <StepForward size={18} />
          </button>
          <button className="icon-btn" title="Fin (Fin)" onClick={() => player.seek(duration)}>
            <ChevronLast size={18} />
          </button>
        </div>
        <div className="transport-right">
          <VuMeter />
          <button className={`chip draw-chip ${drawing ? 'active' : ''}`} title="Dessiner sur la vidéo (Apple Pencil, stylet, doigt ou souris)" onClick={() => (drawing ? useEditor.setState({ drawing: null }) : startDrawing())}>
            <PenLine size={13} /> Dessin
          </button>
          <button className={`chip ${scopes ? 'active' : ''}`} title="Mesures de l'image (forme d'onde, histogramme, vecteurscope)" onClick={() => setScopes(!scopes)}>
            Scopes
          </button>
          <button
            className="chip"
            title="Qualité de l'aperçu (n'affecte pas l'export)"
            onClick={() => setQuality(quality === 'full' ? 'half' : 'full')}
          >
            {quality === 'full' ? 'Aperçu HD' : 'Aperçu rapide'}
          </button>
          <button className="icon-btn" title="Plein écran" onClick={() => canvas.current?.requestFullscreen?.()}>
            <Maximize2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function TimeCode({ fps }: { fps: number }) {
  const t = useEditor((s) => s.time);
  return <span className="timecode">{fmtTime(t, fps, true)}</span>;
}

function VuMeter() {
  const playing = useEditor((s) => s.playing);
  const l = useRef<HTMLSpanElement>(null);
  const r = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const hold = [-90, -90];
    const loop = () => {
      const lv = player.levels();
      [l, r].forEach((ref, i) => {
        hold[i] = Math.max(lv[i], hold[i] - 1.2);
        const pctW = Math.max(0, Math.min(100, ((hold[i] + 60) / 60) * 100));
        if (ref.current) {
          ref.current.style.width = pctW + '%';
          ref.current.style.backgroundSize = `${(100 / Math.max(pctW, 1)) * 60}px 100%`;
        }
      });
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  return (
    <div className="vu" title="Niveau sonore (gauche / droite). Rouge = trop fort.">
      <div className="vu-bar"><span ref={l} /></div>
      <div className="vu-bar"><span ref={r} /></div>
    </div>
  );
}
