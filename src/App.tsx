import { useEffect, useRef, useState } from 'react';
import { TopBar } from './ui/TopBar';
import { LeftPanel } from './ui/LeftPanel';
import { Preview } from './ui/Preview';
import { Inspector } from './ui/Inspector';
import { Timeline } from './ui/Timeline';
import { ExportDialog } from './ui/ExportDialog';
import { AssistantPanel } from './ui/AssistantPanel';
import { redo, undo, useEditor } from './state/store';
import { addMarker, copyClips, deleteClips, duplicateClips, freezeFrame, groupClips, pasteClips, splitAt, ungroupClips } from './state/actions';
import { actionFor } from './state/shortcuts';
import { ShortcutsDialog } from './ui/ShortcutsDialog';
import { Tour } from './ui/Tour';
import { player } from './engine/player';
import { projectDuration } from './engine/timeline';
import { boot, filesFromDrop, importFiles, needsPermission, reconnectMedia } from './persist/session';
import { useMedia } from './media/registry';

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
        case 'deselect': useEditor.setState({ selection: [], trackPick: null }); break;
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
  const toast = useEditor((s) => s.toast);
  const job = useEditor((s) => s.job);
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tlHeight, setTlHeight] = useState(() => Math.round(window.innerHeight * 0.36));
  const dragDepth = useRef(0);
  useMedia((s) => s.status);
  useShortcuts();

  useEffect(() => {
    boot().then(() => {
      setReady(true);
      try {
        if (!localStorage.getItem('atelier.tour.done')) useEditor.setState({ tourStep: 0 });
      } catch {
        /* rien */
      }
    });
    const warn = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().exportOpen) e.preventDefault();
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

  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY;
    const h0 = tlHeight;
    const move = (ev: PointerEvent) => setTlHeight(Math.min(window.innerHeight - 260, Math.max(160, h0 - (ev.clientY - y0))));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div
      className="app"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={onDrop}
      style={{ gridTemplateRows: `48px minmax(0, 1fr) 6px ${tlHeight}px` }}
    >
      <TopBar />
      <div className="workspace">
        <LeftPanel />
        <Preview />
        <Inspector />
        {assistantOpen && <AssistantPanel />}
      </div>
      <div className="resizer" onPointerDown={startResize} title="Glisser pour redimensionner" />
      <Timeline />
      {ready && needsPermission() && (
        <div className="banner">
          Pour retrouver tes médias, ton navigateur demande ton autorisation.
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
