// Suivi du visage (MediaPipe Face Landmarker, licence Apache 2.0, calculé dans le navigateur) :
// 478 points par visage + expressions (bouche ouverte, clin d'œil, sourire…), jusqu'à 3 visages.

import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { bumpMedia } from '../media/registry';
import { files } from './vision';

const base = (p: string) => new URL(p, document.baseURI).href;

export interface FaceData {
  /** Points du visage à plat [x0, y0, x1, y1…], en fraction de l'image source. */
  pts: Float32Array;
  /** Expressions 0..1. */
  jaw: number;
  blinkA: number;
  blinkB: number;
  smile: number;
  brow: number;
  pucker: number;
}

let lmP: Promise<FaceLandmarker> | null = null;
let lm: FaceLandmarker | null = null;
let failed = false;

export const faceModelReady = () => !!lm;
export const faceModelFailed = () => failed;

export function faceLandmarker(): Promise<FaceLandmarker> {
  if (!lmP) {
    lmP = (async () => {
      const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
      const fs = await files();
      const make = (delegate: 'GPU' | 'CPU') =>
        FaceLandmarker.createFromOptions(fs, {
          baseOptions: { modelAssetPath: base('models/face_landmarker.task'), delegate },
          runningMode: 'IMAGE',
          numFaces: 3,
          minFaceDetectionConfidence: 0.45,
          minFacePresenceConfidence: 0.45,
          outputFaceBlendshapes: true,
        });
      const l = await make('GPU').catch(() => make('CPU'));
      lm = l;
      failed = false;
      bumpMedia();
      return l;
    })();
    lmP.catch((e) => {
      console.warn('Suivi du visage indisponible', e);
      failed = true;
      lmP = null;
    });
  }
  return lmP;
}

interface Track {
  stamp: number;
  faces: FaceData[];
  /** Dernier instant où un visage a été vu (pour éviter le clignotement si une image est ratée). */
  seen: number;
}

const tracks = new Map<string, Track>();

const BS: Record<string, keyof Omit<FaceData, 'pts'>> = {
  jawOpen: 'jaw', eyeBlinkLeft: 'blinkB', eyeBlinkRight: 'blinkA', mouthSmileLeft: 'smile', mouthSmileRight: 'smile', browInnerUp: 'brow', mouthPucker: 'pucker',
};

function centerX(f: FaceData) {
  return f.pts[168 * 2];
}

/** Lissage entre deux images : réactif quand le visage bouge vite, très stable quand il bouge peu. */
function smoothFaces(prev: FaceData[], next: FaceData[]): FaceData[] {
  return next.map((n) => {
    let best: FaceData | null = null;
    let bd = 0.08;
    for (const p of prev) {
      const d = Math.hypot(centerX(p) - centerX(n), p.pts[337] - n.pts[337]);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) return n;
    let move = 0;
    for (const i of [1, 33, 263, 152, 10]) move += Math.hypot(n.pts[i * 2] - best.pts[i * 2], n.pts[i * 2 + 1] - best.pts[i * 2 + 1]);
    move /= 5;
    const a = Math.min(1, 0.3 + move * 60);
    const pts = new Float32Array(n.pts.length);
    for (let i = 0; i < pts.length; i++) pts[i] = best.pts[i] + (n.pts[i] - best.pts[i]) * a;
    const m = (k: keyof Omit<FaceData, 'pts'>) => best![k] + (n[k] - best![k]) * 0.6;
    return { pts, jaw: m('jaw'), blinkA: m('blinkA'), blinkB: m('blinkB'), smile: m('smile'), brow: m('brow'), pucker: m('pucker') };
  });
}

/**
 * Visages présents dans l'image `source` (null si le modèle se charge encore).
 * `key` identifie le clip, `stamp` l'instant de l'image dans la vidéo : une même image n'est analysée qu'une fois,
 * et des images successives sont lissées entre elles (aperçu comme export).
 */
export function detectFaces(key: string, stamp: number, source: TexImageSource, cacheable = true): FaceData[] | null {
  if (!lm) {
    if (!failed) faceLandmarker().catch(() => undefined);
    return null;
  }
  const tr = tracks.get(key);
  if (tr && cacheable && Math.abs(tr.stamp - stamp) < 1e-4) return tr.faces;
  let faces: FaceData[] = [];
  try {
    const r = lm.detect(source as never);
    faces = r.faceLandmarks.map((pts, i) => {
      const flat = new Float32Array(pts.length * 2);
      pts.forEach((p, j) => {
        flat[j * 2] = p.x;
        flat[j * 2 + 1] = p.y;
      });
      const f: FaceData = { pts: flat, jaw: 0, blinkA: 0, blinkB: 0, smile: 0, brow: 0, pucker: 0 };
      for (const c of r.faceBlendshapes?.[i]?.categories ?? []) {
        const k = BS[c.categoryName];
        if (!k) continue;
        f[k] = k === 'smile' ? Math.max(f.smile, c.score) : c.score;
      }
      return f;
    });
    faces.sort((a, b) => centerX(a) - centerX(b));
  } catch (e) {
    console.warn('Détection du visage impossible', e);
    return tr?.faces ?? [];
  }
  const dt = tr ? stamp - tr.stamp : Infinity;
  const sequential = dt > 0 && dt <= 0.15;
  if (sequential && tr) {
    if (!faces.length && tr.faces.length && stamp - tr.seen < 0.2) faces = tr.faces;
    else if (faces.length && tr.faces.length) faces = smoothFaces(tr.faces, faces);
  }
  const seen = faces.length ? stamp : tr?.seen ?? -1;
  if (cacheable) tracks.set(key, { stamp, faces, seen });
  return faces;
}

export function forgetFaces(key: string) {
  tracks.delete(key);
}
