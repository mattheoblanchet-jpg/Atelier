import { useEffect, useRef, useState } from 'react';
import { TopBar } from './ui/TopBar';
import { LeftPanel } from './ui/LeftPanel';
import { Preview } from './ui/Preview';
import { Inspector } from './ui/Inspector';
import { Timeline } from './ui/Timeline';
import { ExportDialog } from './ui/ExportDialog';
import { AssistantPanel } from './ui/AssistantPanel';
import { redo, undo, useEditor } from './state/store';
import { addMarker, copyClips, deleteClips, duplicateClips, freezeFrame, pasteClips, splitAt } from './state/actions';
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
      if (isTyping(e)) return;
      const s = useEditor.getState();
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const fps = s.project.fps;
      if (key === ' ') {
        e.preventDefault();
        player.toggle();
      } else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && key === 'c') copyClips(s.selection);
      else if (mod && key === 'v') pasteClips();
      else if (mod && key === 'd') {
        e.preventDefault();
        duplicateClips(s.selection);
      } else if (mod && key === 'e') {
        e.preventDefault();
        useEditor.setState({ exportOpen: true });
      } else if (mod && key === 'a') {
        e.preventDefault();
        useEditor.setState({ selection: s.project.clips.map((c) => c.id) });
      } else if (mod && key === 'b') {
        e.preventDefault();
        splitAt(s.time, s.selection);
      } else if (key === 's' && !mod) splitAt(s.time, s.selection);
      else if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        deleteClips(s.selection, e.shiftKey);
      } else if (key === 'arrowleft') {
        e.preventDefault();
        player.seek(s.time - (e.shiftKey ? 1 : 1 / fps));
      } else if (key === 'arrowright') {
        e.preventDefault();
        player.seek(s.time + (e.shiftKey ? 1 : 1 / fps));
      } else if (key === 'home') player.seek(0);
      else if (key === 'end') player.seek(projectDuration(s.project));
      else if (key === 'm' && !mod) addMarker(s.time);
      else if (key === 'f' && !mod) freezeFrame(s.time);
      else if (key === 'n' && !mod) useEditor.setState({ snapping: !s.snapping });
      else if ((key === '+' || key === '=') && !mod) useEditor.setState({ zoom: Math.min(800, s.zoom * 1.25) });
      else if (key === '-' && !mod) useEditor.setState({ zoom: Math.max(2, s.zoom / 1.25) });
      else if (key === 'escape') useEditor.setState({ selection: [] });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const exportOpen = useEditor((s) => s.exportOpen);
  const assistantOpen = useEditor((s) => s.assistantOpen);
  const toast = useEditor((s) => s.toast);
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tlHeight, setTlHeight] = useState(() => Math.round(window.innerHeight * 0.36));
  const dragDepth = useRef(0);
  useMedia((s) => s.status);
  useShortcuts();

  useEffect(() => {
    boot().then(() => setReady(true));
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
      {toast && <div className={`toast ${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
