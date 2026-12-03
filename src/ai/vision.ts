// IA d'image exécutée dans le navigateur (MediaPipe, licence Apache 2.0) :
// détourage d'une personne sans fond vert, et détection de visages pour le recadrage automatique.

import type { FaceDetector, ImageSegmenter } from '@mediapipe/tasks-vision';
import { bumpMedia } from '../media/registry';

const base = (p: string) => new URL(p, document.baseURI).href;

let fileset: Promise<unknown> | null = null;
export async function files() {
  const { FilesetResolver } = await import('@mediapipe/tasks-vision');
  fileset ??= FilesetResolver.forVisionTasks(base('mediapipe'));
  return fileset as ReturnType<typeof FilesetResolver.forVisionTasks>;
}

let segP: Promise<ImageSegmenter> | null = null;
let seg: ImageSegmenter | null = null;

export function segmenter(): Promise<ImageSegmenter> {
  if (!segP) {
    segP = (async () => {
      const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const fs = await files();
      const make = (delegate: 'GPU' | 'CPU') =>
        ImageSegmenter.createFromOptions(fs, {
          baseOptions: { modelAssetPath: base('models/selfie_segmenter.tflite'), delegate },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      const s = await make('GPU').catch(() => make('CPU'));
      seg = s;
      bumpMedia();
      return s;
    })();
    segP.catch(() => (segP = null));
  }
  return segP;
}

/** Masque de la personne (0 = fond, 255 = personne) ou null si le modèle n'est pas encore prêt. */
export function personMask(source: TexImageSource): { data: Uint8Array; w: number; h: number } | null {
  if (!seg) {
    segmenter().catch(() => undefined);
    return null;
  }
  try {
    const r = seg.segment(source as never);
    const m = r.confidenceMasks?.[0];
    if (!m) {
      r.close();
      return null;
    }
    const f = m.getAsFloat32Array();
    const data = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) data[i] = Math.round(Math.min(1, Math.max(0, f[i])) * 255);
    const out = { data, w: m.width, h: m.height };
    r.close();
    return out;
  } catch (e) {
    console.warn('Détourage impossible', e);
    return null;
  }
}

let faceP: Promise<FaceDetector> | null = null;

export function faceDetector(): Promise<FaceDetector> {
  if (!faceP) {
    faceP = (async () => {
      const { FaceDetector } = await import('@mediapipe/tasks-vision');
      const fs = await files();
      const make = (delegate: 'GPU' | 'CPU') =>
        FaceDetector.createFromOptions(fs, {
          baseOptions: { modelAssetPath: base('models/blaze_face_short_range.tflite'), delegate },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.5,
        });
      return make('GPU').catch(() => make('CPU'));
    })();
    faceP.catch(() => (faceP = null));
  }
  return faceP;
}
