// Mémoire de l'assistant : préférences de l'utilisateur, gardées dans ce navigateur.

import { create } from 'zustand';

const KEY = 'atelier.ai.memory';

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const useMemory = create<{ notes: string[] }>(() => ({ notes: read() }));

function save(notes: string[]) {
  useMemory.setState({ notes });
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    /* stockage indisponible : la mémoire ne durera que cette session */
  }
}

export function addMemory(note: string) {
  const n = note.trim();
  if (!n) return;
  const notes = useMemory.getState().notes;
  if (!notes.includes(n)) save([...notes, n].slice(-50));
}

export const removeMemory = (i: number) => save(useMemory.getState().notes.filter((_, k) => k !== i));
export const clearMemory = () => save([]);
