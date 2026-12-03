// « Mes sons » : les sons que tu crées (synthé, enregistrements retouchés, rythmes) ou télécharges,
// rangés dans le navigateur et disponibles dans tous tes projets.

import { create } from 'zustand';
import { delIn, getAllIn, getIn, putIn } from './db';
import { importFiles } from './session';
import { addAssetClip } from '../state/actions';
import { useEditor, toast } from '../state/store';

export type MySoundKind = 'synth' | 'recording' | 'beat' | 'online' | 'edit';

export interface MySound {
  id: string;
  name: string;
  kind: MySoundKind;
  createdAt: number;
  duration: number;
  blob: Blob;
  /** Réglages qui ont servi à le créer (pour le rouvrir dans le studio). */
  recipe?: unknown;
  /** Crédit à citer (sons Freesound sous licence CC BY). */
  credit?: string;
}

export type MySoundInfo = Omit<MySound, 'blob'>;

export const useMySounds = create<{ list: MySoundInfo[]; loaded: boolean }>(() => ({ list: [], loaded: false }));

export async function refreshMySounds() {
  try {
    const all = await getAllIn<MySound>('sounds');
    useMySounds.setState({ list: all.map(({ blob: _b, ...rest }) => rest).sort((a, b) => b.createdAt - a.createdAt), loaded: true });
  } catch {
    useMySounds.setState({ loaded: true });
  }
}

export async function saveMySound(s: Omit<MySound, 'id' | 'createdAt'> & { id?: string }) {
  const rec: MySound = { ...s, id: s.id ?? crypto.randomUUID(), createdAt: Date.now() };
  await putIn('sounds', rec.id, rec);
  await refreshMySounds();
  toast(`« ${rec.name} » rangé dans Mes sons.`);
  return rec;
}

export const getMySound = (id: string) => getIn<MySound>('sounds', id);

export async function deleteMySound(id: string) {
  await delIn('sounds', id);
  await refreshMySounds();
}

export async function renameMySound(id: string, name: string) {
  const s = await getMySound(id);
  if (!s) return;
  await putIn('sounds', id, { ...s, name });
  await refreshMySounds();
}

/** Importe un son dans le projet et le place sur la timeline (au curseur par défaut). */
export async function addSoundBlob(blob: Blob, name: string, at?: number, trackId?: string) {
  const ext = blob.type.includes('mpeg') ? 'mp3' : blob.type.includes('ogg') ? 'ogg' : blob.type.includes('webm') ? 'webm' : blob.type.includes('mp4') ? 'm4a' : 'wav';
  const file = new File([blob], `${name.replace(/[\\/:*?"<>|]+/g, '-')}.${ext}`, { type: blob.type || 'audio/wav' });
  const [asset] = await importFiles([{ file }]);
  if (asset) addAssetClip(asset.id, { start: at ?? useEditor.getState().time, trackId, overwrite: trackId ? true : undefined });
  return asset;
}

export async function addMySound(id: string, at?: number, trackId?: string) {
  const s = await getMySound(id);
  if (!s) return;
  return addSoundBlob(s.blob, s.name, at, trackId);
}
