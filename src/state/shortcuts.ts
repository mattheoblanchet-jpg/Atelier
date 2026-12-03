// Raccourcis clavier personnalisables (gardés dans ce navigateur).

import { create } from 'zustand';

export interface ShortcutDef {
  id: string;
  label: string;
  defaults: string[];
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'play', label: 'Lecture / pause', defaults: ['Space'] },
  { id: 'split', label: 'Couper au curseur', defaults: ['S', 'Mod+B'] },
  { id: 'delete', label: 'Supprimer', defaults: ['Delete', 'Backspace'] },
  { id: 'rippleDelete', label: 'Supprimer sans laisser de trou', defaults: ['Shift+Delete', 'Shift+Backspace'] },
  { id: 'undo', label: 'Annuler', defaults: ['Mod+Z'] },
  { id: 'redo', label: 'Rétablir', defaults: ['Shift+Mod+Z', 'Mod+Y'] },
  { id: 'copy', label: 'Copier', defaults: ['Mod+C'] },
  { id: 'paste', label: 'Coller', defaults: ['Mod+V'] },
  { id: 'duplicate', label: 'Dupliquer', defaults: ['Mod+D'] },
  { id: 'selectAll', label: 'Tout sélectionner', defaults: ['Mod+A'] },
  { id: 'deselect', label: 'Désélectionner', defaults: ['Escape'] },
  { id: 'frameBack', label: 'Image précédente', defaults: ['ArrowLeft'] },
  { id: 'frameFwd', label: 'Image suivante', defaults: ['ArrowRight'] },
  { id: 'secBack', label: 'Reculer d’une seconde', defaults: ['Shift+ArrowLeft'] },
  { id: 'secFwd', label: 'Avancer d’une seconde', defaults: ['Shift+ArrowRight'] },
  { id: 'home', label: 'Aller au début', defaults: ['Home'] },
  { id: 'end', label: 'Aller à la fin', defaults: ['End'] },
  { id: 'marker', label: 'Ajouter un repère', defaults: ['M'] },
  { id: 'snapping', label: 'Aimantation', defaults: ['N'] },
  { id: 'freeze', label: 'Arrêt sur image', defaults: ['F'] },
  { id: 'draw', label: 'Dessiner (Apple Pencil)', defaults: ['D'] },
  { id: 'zoomIn', label: 'Zoom avant (timeline)', defaults: ['+', '='] },
  { id: 'zoomOut', label: 'Zoom arrière (timeline)', defaults: ['-'] },
  { id: 'group', label: 'Grouper', defaults: ['Mod+G'] },
  { id: 'ungroup', label: 'Dégrouper', defaults: ['Shift+Mod+G'] },
  { id: 'export', label: 'Exporter', defaults: ['Mod+E'] },
  { id: 'assistant', label: 'Assistant IA', defaults: ['Mod+K'] },
];

const KEY = 'atelier.shortcuts';

function load(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export const useShortcutMap = create<{ custom: Record<string, string[]> }>(() => ({ custom: load() }));

export const bindingsFor = (id: string) => useShortcutMap.getState().custom[id] ?? SHORTCUTS.find((s) => s.id === id)?.defaults ?? [];

export function setBinding(id: string, combos: string[] | null) {
  const custom = { ...useShortcutMap.getState().custom };
  if (combos) custom[id] = combos;
  else delete custom[id];
  useShortcutMap.setState({ custom });
  try {
    localStorage.setItem(KEY, JSON.stringify(custom));
  } catch {
    /* rien */
  }
}

/** « Shift+Mod+Z », « Space », « ArrowLeft »… à partir d'un événement clavier. */
export function comboOf(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.shiftKey && e.key.length > 1) parts.push('Shift');
  else if (e.shiftKey && /^[a-z]$/i.test(e.key)) parts.push('Shift');
  if (e.metaKey || e.ctrlKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  let k = e.key;
  if (k === ' ') k = 'Space';
  else if (k.length === 1) k = k.toUpperCase();
  parts.push(k);
  return parts.join('+');
}

export function actionFor(e: KeyboardEvent): string | null {
  const combo = comboOf(e);
  for (const s of SHORTCUTS) if (bindingsFor(s.id).includes(combo)) return s.id;
  return null;
}

export const prettyCombo = (c: string) =>
  c.replace('Mod', navigator.platform.includes('Mac') ? '⌘' : 'Ctrl').replace('Shift', 'Maj').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('Space', 'Espace').replace('Delete', 'Suppr').replace('Backspace', '⌫').replace('Escape', 'Échap').replace('Home', 'Début').replace('End', 'Fin');
