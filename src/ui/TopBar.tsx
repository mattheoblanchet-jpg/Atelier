// Barre du haut : projets, annuler/rétablir, format, export.

import { useEffect, useState } from 'react';
import { ChevronDown, CircleHelp, PanelLeft, PanelRight, Download, FolderInput, FolderOpen, Keyboard, Link2, Plus, Redo2, Save, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { exportProjectFile, importProjectFile, relinkByName } from '../persist/projectFile';
import { LayoutMenu } from './LayoutMenu';
import { useLayout } from '../state/layout';
import { runJob, toast } from '../state/store';
import { redo, undo, update, useEditor, endMerge } from '../state/store';
import { listProjects, type ProjectSummary } from '../persist/db';
import { newProject, openProject, removeProject, saveNow } from '../persist/session';
import { fmtTime } from '../engine/timeline';
import { RATIOS } from '../state/defaults';

export function TopBar() {
  const name = useEditor((s) => s.project.name);
  const pid = useEditor((s) => s.project.id);
  const w = useEditor((s) => s.project.width);
  const h = useEditor((s) => s.project.height);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const assistantOpen = useEditor((s) => s.assistantOpen);
  const [menu, setMenu] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const ratio = RATIOS.find((r) => Math.abs(r.w / r.h - w / h) < 0.01);

  useEffect(() => {
    if (!menu) return;
    saveNow().then(listProjects).then(setProjects);
  }, [menu]);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">▶</span>
        <span className="lbl">Atelier</span>
      </div>
      <div className="project-menu">
        <button className="btn ghost" onClick={() => setMenu(!menu)} title="Mes projets">
          <FolderOpen size={16} /> <span className="lbl">Projets</span> <ChevronDown size={14} />
        </button>
        {menu && (
          <>
            <div className="menu-back" onClick={() => setMenu(false)} />
            <div className="menu">
              <button className="menu-item primary" onClick={() => { setMenu(false); newProject(); }}>
                <Plus size={15} /> Nouveau projet
              </button>
              <button className="menu-item" onClick={() => { setMenu(false); saveFileDialog(true); }}>
                <Save size={15} /> Enregistrer en fichier, avec les médias (.atelier)
              </button>
              <button className="menu-item" onClick={() => { setMenu(false); saveFileDialog(false); }}>
                <Save size={15} /> Enregistrer en fichier léger, sans les médias
              </button>
              <button className="menu-item" onClick={() => { setMenu(false); openFileDialog(); }}>
                <FolderInput size={15} /> Ouvrir un fichier .atelier
              </button>
              <button className="menu-item" onClick={() => { setMenu(false); relinkDialog(); }}>
                <Link2 size={15} /> Retrouver mes médias manquants
              </button>
              <div className="menu-sep" />
              {projects.map((p) => (
                <div key={p.id} className={`menu-project ${p.id === pid ? 'current' : ''}`} onClick={() => { setMenu(false); openProject(p.id); }}>
                  <div className="mp-thumb">{p.thumb && <img src={p.thumb} alt="" />}</div>
                  <div className="mp-meta">
                    <span>{p.name}</span>
                    <span className="muted">{fmtTime(p.duration)} · {new Date(p.updatedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <button
                    className="icon-btn danger"
                    title="Supprimer le projet"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (confirm(`Supprimer « ${p.name} » ? Cette action est définitive.`)) {
                        await removeProject(p.id);
                        setProjects(await listProjects());
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <input
        className="project-name"
        value={name}
        onChange={(e) => update((p) => void (p.name = e.target.value), 'project-name')}
        onBlur={endMerge}
        title="Nom du projet"
      />
      <div className="grow" />
      <span className="chip static" title="Format du projet (modifiable dans le panneau de droite quand rien n'est sélectionné)">
        {ratio?.id ?? `${w}×${h}`} · {Math.min(w, h)}p
      </span>
      <span className="compact-only">
        <button className="btn ghost" title="Bibliothèque" aria-label="Bibliothèque" onClick={() => useLayout.setState((s) => ({ leftOpen: !s.leftOpen, rightOpen: false }))}>
          <PanelLeft size={16} /> <span className="lbl">Bibliothèque</span>
        </button>
        <button className="btn ghost" title="Réglages" aria-label="Réglages" onClick={() => useLayout.setState((s) => ({ rightOpen: !s.rightOpen, leftOpen: false }))}>
          <PanelRight size={16} /> <span className="lbl">Réglages</span>
        </button>
      </span>
      <LayoutMenu />
      <button className="icon-btn" title="Raccourcis clavier" onClick={() => useEditor.setState({ shortcutsOpen: true })}>
        <Keyboard size={17} />
      </button>
      <button className="icon-btn" title="Visite guidée" onClick={() => useEditor.setState({ tourStep: 0 })}>
        <CircleHelp size={17} />
      </button>
      <button className="icon-btn" title="Annuler (Ctrl/Cmd+Z)" disabled={!canUndo} onClick={undo}>
        <Undo2 size={18} />
      </button>
      <button className="icon-btn" title="Rétablir (Ctrl/Cmd+Maj+Z)" disabled={!canRedo} onClick={redo}>
        <Redo2 size={18} />
      </button>
      <button className={`btn ai-btn ${assistantOpen ? 'active' : ''}`} onClick={() => useEditor.setState({ assistantOpen: !assistantOpen })} title="Assistant IA" aria-label="Assistant IA">
        <Sparkles size={16} /> <span className="lbl">Assistant IA</span>
      </button>
      <button className="btn primary" title="Exporter" aria-label="Exporter" onClick={() => useEditor.setState({ exportOpen: true })}>
        <Download size={16} /> <span className="lbl">Exporter</span>
      </button>
    </header>
  );
}

async function saveFileDialog(withMedia: boolean) {
  const p = useEditor.getState().project;
  const blob = await runJob(withMedia ? 'Préparation du fichier projet' : 'Fichier projet', (pr) => exportProjectFile(withMedia, pr));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(p.name || 'projet').replace(/[\\/:*?"<>|]+/g, '-')}.atelier`;
  a.click();
  toast('Fichier projet enregistré dans tes téléchargements.');
}

function openFileDialog() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.atelier,.zip';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) runJob('Ouverture du projet', () => importProjectFile(f));
  };
  input.click();
}

function relinkDialog() {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.onchange = async () => {
    const n = await relinkByName(Array.from(input.files ?? []));
    toast(n ? `${n} média(s) retrouvé(s).` : 'Aucun fichier ne correspond aux médias manquants (même nom attendu).', n ? 'info' : 'error');
  };
  input.click();
}
