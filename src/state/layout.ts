// Disposition de l'écran de montage : panneaux visibles, tailles, côté des réglages, taille des pistes,
// couleur d'accent… Gardée dans ce navigateur (chaque appareil peut avoir la sienne : PC, iPad).

import { create } from 'zustand';
import type { LeftTab } from './store';

export interface Layout {
  showLeft: boolean;
  showRight: boolean;
  showTimeline: boolean;
  leftW: number;
  rightW: number;
  timelineH: number;
  inspectorSide: 'right' | 'left';
  trackSize: 'compact' | 'normal' | 'large';
  clipThumbs: boolean;
  waveforms: boolean;
  scopesPinned: boolean;
  accent: string;
  hiddenTabs: LeftTab[];
  /** Commandes agrandies pour le doigt (automatique sur tablette). */
  touch: 'auto' | 'on' | 'off';
  previewBg: 'dark' | 'grey' | 'checker';
}

export const DEFAULT_LAYOUT: Layout = {
  showLeft: true,
  showRight: true,
  showTimeline: true,
  leftW: 320,
  rightW: 340,
  timelineH: 300,
  inspectorSide: 'right',
  trackSize: 'normal',
  clipThumbs: true,
  waveforms: true,
  scopesPinned: false,
  accent: '#ff5a5f',
  hiddenTabs: [],
  touch: 'auto',
  previewBg: 'dark',
};

export const LAYOUT_PRESETS: { id: string; name: string; description: string; layout: Partial<Layout> }[] = [
  { id: 'edit', name: 'Montage', description: 'Tout est visible : bibliothèque, aperçu, réglages, timeline.', layout: { showLeft: true, showRight: true, showTimeline: true, leftW: 320, rightW: 340, timelineH: 300, trackSize: 'normal', scopesPinned: false } },
  { id: 'color', name: 'Couleur', description: 'Grand aperçu avec les scopes, réglages élargis, petite timeline.', layout: { showLeft: false, showRight: true, showTimeline: true, rightW: 400, timelineH: 190, trackSize: 'compact', scopesPinned: true } },
  { id: 'audio', name: 'Son', description: 'Grande timeline avec de grandes formes d’onde.', layout: { showLeft: true, showRight: true, showTimeline: true, leftW: 300, rightW: 320, timelineH: 460, trackSize: 'large', waveforms: true, scopesPinned: false } },
  { id: 'timeline', name: 'Timeline', description: 'Pour couper vite : timeline géante, aperçu réduit.', layout: { showLeft: false, showRight: false, showTimeline: true, timelineH: 560, trackSize: 'large', scopesPinned: false } },
  { id: 'focus', name: 'Aperçu', description: 'L’image en grand, le reste discret.', layout: { showLeft: false, showRight: false, showTimeline: true, timelineH: 170, trackSize: 'compact', scopesPinned: false } },
];

const KEY = 'atelier.layout';
const SAVED_KEY = 'atelier.layouts';

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

function readSaved(): { name: string; layout: Layout }[] {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export const useLayout = create<{ layout: Layout; saved: { name: string; layout: Layout }[]; leftOpen: boolean; rightOpen: boolean }>(() => ({
  layout: read(KEY, DEFAULT_LAYOUT),
  saved: readSaved(),
  // Tiroirs en mode écran étroit (iPad en portrait…).
  leftOpen: false,
  rightOpen: false,
}));

function persist() {
  const s = useLayout.getState();
  try {
    localStorage.setItem(KEY, JSON.stringify(s.layout));
    localStorage.setItem(SAVED_KEY, JSON.stringify(s.saved));
  } catch {
    /* stockage indisponible */
  }
}

export function setLayout(patch: Partial<Layout>) {
  useLayout.setState((s) => ({ layout: { ...s.layout, ...patch } }));
  persist();
}

export function applyPreset(id: string) {
  const p = LAYOUT_PRESETS.find((x) => x.id === id);
  if (p) setLayout(p.layout);
}

export function saveLayout(name: string) {
  const n = name.trim() || `Ma disposition ${useLayout.getState().saved.length + 1}`;
  useLayout.setState((s) => ({ saved: [...s.saved.filter((x) => x.name !== n), { name: n, layout: { ...s.layout } }] }));
  persist();
}

export function deleteLayout(name: string) {
  useLayout.setState((s) => ({ saved: s.saved.filter((x) => x.name !== name) }));
  persist();
}

export function loadLayout(name: string) {
  const l = useLayout.getState().saved.find((x) => x.name === name);
  if (l) setLayout(l.layout);
}

export const resetLayout = () => setLayout(DEFAULT_LAYOUT);

export const TRACK_SCALE = { compact: 0.72, normal: 1, large: 1.45 };
