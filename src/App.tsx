import { useEffect, useRef, useState } from 'react';
import { TopBar } from './ui/TopBar';
import { LeftPanel } from './ui/LeftPanel';
import { Preview } from './ui/Preview';
import { Inspector } from './ui/Inspector';
import { Timeline } from './ui/Timeline';
import { ExportDialog } from './ui/ExportDialog';
import { AssistantPanel } from './ui/AssistantPanel';
import { redo, undo, useEditor } from './state/store';
import { addMarker, copyClips, deleteClips, duplicateClips, freezeFrame, groupClips, pasteClips, splitAt, startDrawing, stopDrawing, ungroupClips } from './state/actions';
import { actionFor } from './state/shortcuts';
import { ShortcutsDialog } from './ui/ShortcutsDialog';
import { SoundStudio } from './ui/SoundStudio';
import { Tour } from './ui/Tour';
import { setLayout, useLayout } from './state/layout';
import { busy, desktopReady, markKeyHandled } from './desktop';

function useViewport() {
  const [v, setV] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setV({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return v;
}

function useMediaQuery(q: string) {
  const [m, setM] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}
import { player } from './engine/player';
import { projectDuration } from './engine/timeline';
import { boot, filesFromDrop, importFiles, needsPermission, reconnectMedia } from './persist/session';
import { useMedia } from './media/registry';
import { isDesktopApp } from './platform';

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  if (tag === 'TEXTAREA' || t.isContentEditable) return true;
  if (tag === 'INPUT') {
    const type = (t as HTMLInputElement).type;
    return !['range', 'checkbox', 'color', 'button'].includes(type);
  }
  return tag === 'SELECT';
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || useEditor.getState().shortcutsOpen) return;
      const action = actionFor(e);
      if (!action) return;
      const s = useEditor.getState();
      const fps = s.project.fps;
      e.preventDefault();
      markKeyHandled(action);
      switch (action) {
        case 'play': player.toggle(); break;
        case 'split': splitAt(s.time, s.selection); break;
        case 'delete': deleteClips(s.selection); break;
        case 'rippleDelete': deleteClips(s.selection, true); break;
        case 'undo': undo(); break;
        case 'redo': redo(); break;
        case 'copy': copyClips(s.selection); break;
        case 'paste': pasteClips(); break;
        case 'duplicate': duplicateClips(s.selection); break;
        case 'selectAll': useEditor.setState({ selection: s.project.clips.map((c) => c.id) }); break;
        case 'deselect':
          if (s.drawing) stopDrawing();
          else useEditor.setState({ selection: [], trackPick: null });
          break;
        case 'draw': if (s.drawing) stopDrawing(); else startDrawing(); break;
        case 'frameBack': player.seek(s.time - 1 / fps); break;
        case 'frameFwd': player.seek(s.time + 1 / fps); break;
        case 'secBack': player.seek(s.time - 1); break;
        case 'secFwd': player.seek(s.time + 1); break;
        case 'home': player.seek(0); break;
        case 'end': player.seek(projectDuration(s.project)); break;
        case 'marker': addMarker(s.time); break;
        case 'snapping': useEditor.setState({ snapping: !s.snapping }); break;
        case 'freeze': freezeFrame(s.time); break;
        case 'zoomIn': useEditor.setState({ zoom: Math.min(800, s.zoom * 1.25) }); break;
        case 'zoomOut': useEditor.setState({ zoom: Math.max(2, s.zoom / 1.25) }); break;
        case 'group': groupClips(s.selection); break;
        case 'ungroup': ungroupClips(s.selection); break;
        case 'export': useEditor.setState({ exportOpen: true }); break;
        case 'assistant': useEditor.setState({ assistantOpen: !s.assistantOpen }); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const exportOpen = useEditor((s) => s.exportOpen);
  const assistantOpen = useEditor((s) => s.assistantOpen);
  const shortcutsOpen = useEditor((s) => s.shortcutsOpen);
  const studioOpen = useEditor((s) => !!s.studio);
  const toast = useEditor((s) => s.toast);
  const job = useEditor((s) => s.job);
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const layout = useLayout((s) => s.layout);
  const leftOpen = useLayout((s) => s.leftOpen);
  const rightOpen = useLayout((s) => s.rightOpen);
  const viewport = useViewport();
  const coarse = useMediaQuery('(pointer: coarse)');
  const touch = layout.touch === 'on' || (layout.touch === 'auto' && coarse);
  // Écran étroit (iPad en portrait, petite fenêtre) : les panneaux deviennent des tiroirs.
  const compact = viewport.w < 1100;
  useMedia((s) => s.status);
  useShortcuts();

  useEffect(() => {
    boot().then(() => {
      setReady(true);
      desktopReady();
      try {
        if (!localStorage.getItem('atelier.tour.done')) useEditor.setState({ tourStep: 0 });
      } catch {
        /* rien */
      }
    });
    const warn = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().exportOpen || busy.export) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current++;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  };
  const onDrop = async (e: React.DragEvent) => {
    dragDepth.current = 0;
    setDragging(false);
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    await importFiles(await filesFromDrop(e.dataTransfer));
  };

  // Redimensionnement des panneaux (souris ou doigt).
  const dragSize = (e: React.PointerEvent, axis: 'x' | 'y', get: () => number, set: (v: number) => void, dir: 1 | -1, min: number, max: number) => {
    e.preventDefault();
    const p0 = axis === 'x' ? e.clientX : e.clientY;
    const v0 = get();
    const move = (ev: PointerEvent) => set(Math.min(max, Math.max(min, v0 + dir * ((axis === 'x' ? ev.clientX : ev.clientY) - p0))));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const L = layout;
  const tlH = L.showTimeline ? Math.min(L.timelineH, Math.max(150, viewport.h - 220)) : 0;
  // Ordre des panneaux : bibliothèque et réglages peuvent échanger leurs côtés.
  const firstIsLibrary = L.inspectorSide === 'right';
  const showFirst = compact ? false : firstIsLibrary ? L.showLeft : L.showRight;
  const showSecond = compact ? false : firstIsLibrary ? L.showRight : L.showLeft;
  const wFirst = firstIsLibrary ? L.leftW : L.rightW;
  const wSecond = firstIsLibrary ? L.rightW : L.leftW;
  const cols = [showFirst ? `${wFirst}px` : '', 'minmax(0, 1fr)', showSecond ? `${wSecond}px` : ''].filter(Boolean).join(' ');
  const maxSide = Math.max(240, viewport.w * 0.42);
  const library = (
    <div className={`panel-slot ${compact ? 'drawer left-drawer' : ''} ${compact && leftOpen ? 'open' : ''}`}>
      <LeftPanel />
      {!compact && (
        <div className={`col-resizer ${firstIsLibrary ? 'at-right' : 'at-left'}`}
          onPointerDown={(e) => dragSize(e, 'x', () => L.leftW, (v) => setLayout({ leftW: v }), firstIsLibrary ? 1 : -1, 240, maxSide)} />
      )}
    </div>
  );
  const inspector = (
    <div className={`panel-slot ${compact ? 'drawer right-drawer' : ''} ${compact && rightOpen ? 'open' : ''}`}>
      <Inspector />
      {!compact && (
        <div className={`col-resizer ${firstIsLibrary ? 'at-left' : 'at-right'}`}
          onPointerDown={(e) => dragSize(e, 'x', () => L.rightW, (v) => setLayout({ rightW: v }), firstIsLibrary ? -1 : 1, 260, maxSide)} />
      )}
    </div>
  );

  return (
    <div
      className={`app ${touch ? 'touch' : ''} ${compact ? 'compact' : ''}`}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={onDrop}
      style={{
        gridTemplateRows: L.showTimeline ? `48px minmax(0, 1fr) 6px ${tlH}px` : '48px minmax(0, 1fr)',
        ['--accent' as string]: L.accent,
        ['--accent-2' as string]: L.accent,
        ['--accent-soft' as string]: L.accent + '24',
      }}
    >
      <TopBar />
      <div className="workspace" style={{ gridTemplateColumns: cols }}>
        {compact ? library : showFirst ? (firstIsLibrary ? library : inspector) : null}
        <Preview />
        {compact ? inspector : showSecond ? (firstIsLibrary ? inspector : library) : null}
        {compact && (leftOpen || rightOpen) && <div className="drawer-back" onClick={() => useLayout.setState({ leftOpen: false, rightOpen: false })} />}
        {assistantOpen && <AssistantPanel />}
      </div>
      {L.showTimeline && (
        <div className="resizer" title="Glisser pour redimensionner"
          onPointerDown={(e) => dragSize(e, 'y', () => tlH, (v) => setLayout({ timelineH: v }), -1, 150, viewport.h - 200)} />
      )}
      {L.showTimeline && <Timeline />}
      {ready && needsPermission() && (
        <div className="banner">
          Pour retrouver tes médias, {isDesktopApp ? 'Atelier a besoin de ton autorisation' : 'ton navigateur demande ton autorisation'}.
          <button className="btn primary" onClick={reconnectMedia}>Autoriser l'accès</button>
        </div>
      )}
      {dragging && (
        <div className="drop-overlay">
          <div>Dépose tes fichiers pour les importer</div>
        </div>
      )}
      {exportOpen && <ExportDialog />}
      {shortcutsOpen && <ShortcutsDialog />}
      {studioOpen && <SoundStudio />}
      <Tour />
      {toast && <div className={`toast ${toast.kind}`}>{toast.text}</div>}
      {job && (
        <div className="job">
          <span>{job.label}…</span>
          <div className="progress"><div className="progress-bar" style={{ width: `${Math.round(job.p * 100)}%` }} /></div>
          <strong>{Math.round(job.p * 100)} %</strong>
        </div>
      )}
    </div>
  );
}
