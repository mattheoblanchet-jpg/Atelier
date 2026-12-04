// État global de l'éditeur, avec historique annuler / rétablir.

import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type { Project } from '../types';
import { makeProject } from './defaults';

export type LeftTab = 'media' | 'audio' | 'sfx' | 'text' | 'stickers' | 'face' | 'effects' | 'filters' | 'transitions' | 'templates';

export type StudioTab = 'synth' | 'edit' | 'beat';
/** Son à ouvrir dans le studio (pour le retoucher). */
export type StudioSource = { kind: 'sfx'; id: string; seed: number } | { kind: 'mine'; id: string } | { kind: 'asset'; assetId: string };

interface EditorState {
  project: Project;
  past: Project[];
  future: Project[];
  mergeKey: string | null;
  mergeAt: number;
  selection: string[];
  time: number;
  playing: boolean;
  /** Pixels par seconde dans la timeline. */
  zoom: number;
  snapping: boolean;
  leftTab: LeftTab;
  toast: { id: number; text: string; kind: 'info' | 'error' } | null;
  exportOpen: boolean;
  assistantOpen: boolean;
  /** Choix du point à suivre dans l'aperçu (suivi de mouvement). */
  trackPick: { clipId: string; followerId: string } | null;
  shortcutsOpen: boolean;
  /** Étape de la visite guidée (null = fermée). */
  tourStep: number | null;
  /** Tâche longue en cours (analyse IA…) affichée en bas de l'écran. */
  job: { label: string; p: number } | null;
  /** Regroupement en cours : toutes les modifications forment une seule étape d'historique. */
  batch: { pushed: boolean } | null;
  /** Studio de création de sons (null = fermé). */
  studio: { tab: StudioTab; source?: StudioSource } | null;
  /** Mode dessin dans l'aperçu (stylet / doigt / souris) : clip de dessin en cours d'édition. */
  drawing: { clipId: string | null } | null;
}

export const useEditor = create<EditorState>(() => ({
  project: makeProject(),
  past: [],
  future: [],
  mergeKey: null,
  mergeAt: 0,
  selection: [],
  time: 0,
  playing: false,
  zoom: 60,
  snapping: true,
  leftTab: 'media',
  toast: null,
  exportOpen: false,
  assistantOpen: false,
  trackPick: null,
  shortcutsOpen: false,
  tourStep: null,
  job: null,
  batch: null,
  studio: null,
  drawing: null,
}));

const HISTORY_MAX = 200;

/**
 * Modifie le projet. `mergeKey` regroupe les modifications rapides successives
 * (glisser un curseur, déplacer un clip) en une seule étape d'historique.
 */
export function update(fn: (p: Draft<Project>) => void, mergeKey?: string) {
  const s = useEditor.getState();
  const next = produce(s.project, (d) => {
    fn(d);
    d.updatedAt = Date.now();
  });
  if (next === s.project) return;
  const now = performance.now();
  const merge = (s.batch?.pushed ?? false) || (mergeKey != null && mergeKey === s.mergeKey && now - s.mergeAt < 1500);
  useEditor.setState({
    project: next,
    past: merge ? s.past : [...s.past.slice(-HISTORY_MAX + 1), s.project],
    future: [],
    mergeKey: mergeKey ?? null,
    mergeAt: now,
    batch: s.batch ? { pushed: true } : null,
  });
}

/** Démarre un regroupement : un seul « Annuler » défera tout ce qui suit jusqu'à endBatch(). */
export const beginBatch = () => useEditor.setState({ batch: { pushed: false }, mergeKey: null });
/** Termine le regroupement. Renvoie true si quelque chose a été modifié. */
export function endBatch(): boolean {
  const pushed = useEditor.getState().batch?.pushed ?? false;
  useEditor.setState({ batch: null, mergeKey: null });
  return pushed;
}

/** Termine un regroupement en cours : la prochaine modification créera une nouvelle étape. */
export const endMerge = () => useEditor.setState({ mergeKey: null });

export function undo() {
  const s = useEditor.getState();
  const prev = s.past[s.past.length - 1];
  if (!prev) return;
  useEditor.setState({
    project: prev,
    past: s.past.slice(0, -1),
    future: [s.project, ...s.future],
    mergeKey: null,
    selection: s.selection.filter((id) => prev.clips.some((c) => c.id === id)),
  });
}

export function redo() {
  const s = useEditor.getState();
  const next = s.future[0];
  if (!next) return;
  useEditor.setState({
    project: next,
    past: [...s.past, s.project],
    future: s.future.slice(1),
    mergeKey: null,
    selection: s.selection.filter((id) => next.clips.some((c) => c.id === id)),
  });
}

export function loadProject(p: Project) {
  useEditor.setState({ project: p, past: [], future: [], selection: [], time: 0, playing: false, mergeKey: null });
}

let toastId = 0;
export function toast(text: string, kind: 'info' | 'error' = 'info') {
  const id = ++toastId;
  useEditor.setState({ toast: { id, text, kind } });
  setTimeout(() => {
    if (useEditor.getState().toast?.id === id) useEditor.setState({ toast: null });
  }, Math.max(kind === 'error' ? 6000 : 3000, text.length * 60)); // les longs messages restent plus longtemps
}

export const select = (ids: string[]) => useEditor.setState({ selection: ids });

/** Lance une tâche longue avec une barre de progression. */
export async function runJob<T>(label: string, fn: (progress: (f: number) => void) => Promise<T>): Promise<T | undefined> {
  useEditor.setState({ job: { label, p: 0 } });
  try {
    return await fn((f) => useEditor.setState({ job: { label, p: f } }));
  } catch (e) {
    console.error(e);
    toast(`${label} : ${(e as Error).message || e}`, 'error');
    return undefined;
  } finally {
    useEditor.setState({ job: null });
  }
}
