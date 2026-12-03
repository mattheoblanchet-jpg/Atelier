// Vidéos 360° : vues prêtes à l'emploi et cadrage « en direct » (pendant la lecture ou au gyroscope).

import type { Vr360 } from '../types';

export type ViewParams = Pick<Vr360, 'yaw' | 'pitch' | 'roll' | 'fov' | 'planet'>;

export const VR_PROPS = ['yaw', 'pitch', 'roll', 'fov', 'planet'] as const;

export const VR_PRESETS: { id: string; name: string; icon: string; help: string; view: Partial<ViewParams> }[] = [
  { id: 'normal', name: 'Vue normale', icon: '🎥', help: 'Comme une caméra classique', view: { pitch: 0, roll: 0, fov: 80, planet: 0 } },
  { id: 'wide', name: 'Grand angle', icon: '↔️', help: 'Champ très large, façon GoPro', view: { pitch: 0, roll: 0, fov: 125, planet: 0.35 } },
  { id: 'planet', name: 'Petite planète', icon: '🪐', help: 'Le sol devient une petite planète', view: { pitch: -90, roll: 0, fov: 280, planet: 1 } },
  { id: 'rabbit', name: 'Terrier de lapin', icon: '🕳️', help: 'Le ciel au centre, tout tourne autour', view: { pitch: 90, roll: 0, fov: 280, planet: 1 } },
  { id: 'crystal', name: 'Boule de cristal', icon: '🔮', help: 'Effet fisheye arrondi', view: { pitch: 0, roll: 0, fov: 230, planet: 1 } },
  { id: 'selfie', name: 'Perche invisible', icon: '🤳', help: 'Regarde vers toi, légèrement d’en haut', view: { pitch: -20, roll: 0, fov: 95, planet: 0.2 } },
];

const live = new Map<string, ViewParams>();

/** Vue en cours de manipulation (enregistrement du cadrage) : prioritaire sur les images clés, aperçu seulement. */
export const liveView = (clipId: string) => live.get(clipId) ?? null;
export const setLiveView = (clipId: string, v: ViewParams | null) => (v ? live.set(clipId, v) : live.delete(clipId));

/** Ramène un angle près d'un autre (évite que la caméra fasse un tour complet entre deux images clés). */
export function unwrapNear(angle: number, ref: number) {
  let a = angle;
  while (a - ref > 180) a -= 360;
  while (a - ref < -180) a += 360;
  return a;
}

/** Une image 2:1 assez grande est très probablement une vidéo 360° équirectangulaire. */
export const looks360 = (w: number, h: number) => w >= 1920 && Math.abs(w / h - 2) < 0.02;
