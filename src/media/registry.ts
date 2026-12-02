// Registre des médias en mémoire (fichiers, URL, images décodées, LUT, vignettes, formes d'onde).
// Rien ici n'est dans l'historique annuler/rétablir.

import { create } from 'zustand';
import { parseCube, type Lut } from './lut';

export type MediaStatus = 'ok' | 'loading' | 'missing' | 'needs-permission' | 'unsupported';

interface MediaState {
  thumbs: Record<string, string>;
  peaks: Record<string, number[]>;
  status: Record<string, MediaStatus>;
  /** Incrémenté quand une ressource asynchrone (image, police, LUT) devient prête. */
  version: number;
}

export const useMedia = create<MediaState>(() => ({ thumbs: {}, peaks: {}, status: {}, version: 0 }));

export const bumpMedia = () => useMedia.setState((s) => ({ version: s.version + 1 }));

export const setThumb = (id: string, url: string) => useMedia.setState((s) => ({ thumbs: { ...s.thumbs, [id]: url } }));
export const setPeaks = (id: string, peaks: number[]) => useMedia.setState((s) => ({ peaks: { ...s.peaks, [id]: peaks } }));
export const setStatus = (id: string, st: MediaStatus) =>
  useMedia.setState((s) => ({ status: { ...s.status, [id]: st } }));

/** Résolution de la forme d'onde : nombre de pics par seconde. */
export const PEAKS_PER_SEC = 40;

const files = new Map<string, File>();
const urls = new Map<string, string>();
const bitmaps = new Map<string, ImageBitmap>();
const bitmapLoading = new Set<string>();
const luts = new Map<string, Lut>();
const lutLoading = new Set<string>();

export function registerFile(id: string, file: File) {
  files.set(id, file);
  const old = urls.get(id);
  if (old) URL.revokeObjectURL(old);
  urls.delete(id);
  bitmaps.delete(id);
  luts.delete(id);
  setStatus(id, 'ok');
}

export const getFile = (id: string) => files.get(id) ?? null;
export const hasFile = (id: string) => files.has(id);

export function urlFor(id: string): string | null {
  const f = files.get(id);
  if (!f) return null;
  let u = urls.get(id);
  if (!u) {
    u = URL.createObjectURL(f);
    urls.set(id, u);
  }
  return u;
}

export function forgetFile(id: string) {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
  files.delete(id);
  bitmaps.get(id)?.close();
  bitmaps.delete(id);
  luts.delete(id);
}

/** Image décodée, ou null si pas encore prête (le chargement est alors lancé). */
export function getBitmapSync(id: string): ImageBitmap | null {
  const b = bitmaps.get(id);
  if (b) return b;
  const f = files.get(id);
  if (f && !bitmapLoading.has(id)) {
    bitmapLoading.add(id);
    createImageBitmap(f)
      .then((bm) => {
        bitmaps.set(id, bm);
        bumpMedia();
      })
      .catch(() => setStatus(id, 'unsupported'))
      .finally(() => bitmapLoading.delete(id));
  }
  return null;
}

export async function getBitmap(id: string): Promise<ImageBitmap | null> {
  const b = bitmaps.get(id);
  if (b) return b;
  const f = files.get(id);
  if (!f) return null;
  const bm = await createImageBitmap(f);
  bitmaps.set(id, bm);
  return bm;
}

export function getLutSync(id: string): Lut | null {
  const l = luts.get(id);
  if (l) return l;
  const f = files.get(id);
  if (f && !lutLoading.has(id)) {
    lutLoading.add(id);
    f.text()
      .then((txt) => {
        luts.set(id, parseCube(txt));
        bumpMedia();
      })
      .catch(() => setStatus(id, 'unsupported'))
      .finally(() => lutLoading.delete(id));
  }
  return null;
}

export async function getLut(id: string): Promise<Lut | null> {
  const l = luts.get(id);
  if (l) return l;
  const f = files.get(id);
  if (!f) return null;
  const lut = parseCube(await f.text());
  luts.set(id, lut);
  return lut;
}
