// Analyse du mouvement dans une vidéo (calculs faits sur l'ordinateur) :
// stabilisation, suivi d'un objet, recadrage automatique sur le visage.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { Clip, Keyframe, Project } from '../types';
import { getFile } from '../media/registry';
import { sourceTime } from '../engine/timeline';
import { toast, update, useEditor } from '../state/store';
import { faceDetector } from './vision';

type Progress = (f: number) => void;

/** Parcourt les images d'un clip à `fps` images/s, réduites à `width` pixels de large. */
async function* clipFrames(c: Clip, fps: number, width: number, fromLocal = 0) {
  const file = c.assetId ? getFile(c.assetId) : null;
  if (!file) throw new Error('Fichier vidéo introuvable.');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('Vidéo illisible par le navigateur.');
    const sink = new CanvasSink(track, { width, poolSize: 2 });
    const locals: number[] = [];
    for (let lt = fromLocal; lt < c.duration; lt += 1 / fps) locals.push(lt);
    const times = locals.map((lt) => Math.max(0, sourceTime(c, c.start + lt)));
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      if (wc) yield { lt: locals[i], canvas: wc.canvas as HTMLCanvasElement | OffscreenCanvas, n: locals.length, i };
      i++;
    }
  } finally {
    input.dispose();
  }
}

const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true })!;

function gray(src: HTMLCanvasElement | OffscreenCanvas): { d: Float32Array; w: number; h: number } {
  work.width = src.width;
  work.height = src.height;
  wctx.drawImage(src as CanvasImageSource, 0, 0);
  const px = wctx.getImageData(0, 0, src.width, src.height).data;
  const d = new Float32Array(src.width * src.height);
  for (let i = 0; i < d.length; i++) d[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return { d, w: src.width, h: src.height };
}

/** Décalage global (u, v) entre deux images : le contenu de `a` se retrouve en (x+u, y+v) dans `b`. */
function globalShift(a: Float32Array, b: Float32Array, w: number, h: number, R = 10) {
  const m = R + 2;
  let best = Infinity;
  let bu = 0;
  let bv = 0;
  for (let v = -R; v <= R; v++) {
    for (let u = -R; u <= R; u++) {
      let s = 0;
      for (let y = m; y < h - m; y += 2) {
        const ra = y * w;
        const rb = (y + v) * w + u;
        for (let x = m; x < w - m; x += 2) s += Math.abs(a[ra + x] - b[rb + x]);
      }
      if (s < best) {
        best = s;
        bu = u;
        bv = v;
      }
    }
  }
  return [bu, bv];
}

const smooth = (arr: number[], win: number) =>
  arr.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let k = Math.max(0, i - win); k <= Math.min(arr.length - 1, i + win); k++) {
      s += arr[k];
      n++;
    }
    return s / n;
  });

/** Stabilise un clip : mesure le tremblement de la caméra et le compense (avec un léger zoom). */
export async function stabilizeClip(clipId: string, strength = 1, onProgress?: Progress) {
  const c = useEditor.getState().project.clips.find((x) => x.id === clipId);
  if (!c || c.type !== 'video') return;
  const fps = 15;
  const W = 160;
  let prev: Float32Array | null = null;
  let h = 90;
  const px = [0];
  const py = [0];
  for await (const f of clipFrames(c, fps, W)) {
    const g = gray(f.canvas);
    h = g.h;
    if (prev) {
      const [u, v] = globalShift(prev, g.d, g.w, g.h);
      px.push(px[px.length - 1] + u);
      py.push(py[py.length - 1] + v);
    }
    prev = g.d;
    onProgress?.((f.i + 1) / f.n);
  }
  const win = Math.round(fps * (0.5 + strength));
  const sx = smooth(px, win);
  const sy = smooth(py, win);
  const dx = px.map((p, i) => (p - sx[i]) / W);
  const dy = py.map((p, i) => (p - sy[i]) / h);
  const maxCorr = Math.max(0.01, ...dx.map(Math.abs), ...dy.map(Math.abs));
  const zoom = Math.min(1.25, 1 + maxCorr * 2.2);
  update((p) => {
    const x = p.clips.find((k) => k.id === clipId);
    if (x) x.motion = { fps, dx, dy, zoom };
  });
  toast(`Clip stabilisé (zoom ${Math.round((zoom - 1) * 100)} % pour cacher les bords).`);
}

export function removeStabilization(clipId: string) {
  update((p) => {
    const x = p.clips.find((k) => k.id === clipId);
    if (x) x.motion = null;
  });
}

/** Taille affichée d'un clip dans l'image, en fraction de la largeur / hauteur du projet. */
function displayed(p: Project, c: Clip) {
  const a = p.assets.find((x) => x.id === c.assetId);
  const sw = a?.width || p.width;
  const sh = a?.height || p.height;
  if (c.fit === 'fill') return { fw: c.transform.scale, fh: c.transform.scale };
  const k = c.fit === 'cover' ? Math.max(p.width / sw, p.height / sh) : Math.min(p.width / sw, p.height / sh);
  return { fw: (sw * k * c.transform.scale) / p.width, fh: (sh * k * c.transform.scale) / p.height };
}

/**
 * Suit un point de la vidéo à partir de l'instant local `fromLocal` et fait suivre ce point au clip `followerId`
 * (texte, sticker, image) grâce à des images clés.
 */
export async function trackPoint(clipId: string, point: { x: number; y: number }, fromLocal: number, followerId: string, onProgress?: Progress) {
  const p = useEditor.getState().project;
  const c = p.clips.find((x) => x.id === clipId);
  const follower = p.clips.find((x) => x.id === followerId);
  if (!c || !follower) return;
  const fps = 15;
  const W = 320;
  const T = 12;
  const S = 18;
  let tpl: Float32Array | null = null;
  let cx = 0;
  let cy = 0;
  const path: { lt: number; x: number; y: number }[] = [];
  for await (const f of clipFrames(c, fps, W, fromLocal)) {
    const g = gray(f.canvas);
    if (!tpl) {
      cx = Math.round(point.x * g.w);
      cy = Math.round(point.y * g.h);
    } else {
      let best = Infinity;
      let bx = cx;
      let by = cy;
      for (let v = -S; v <= S; v++) {
        for (let u = -S; u <= S; u++) {
          const x0 = cx + u;
          const y0 = cy + v;
          if (x0 - T < 0 || y0 - T < 0 || x0 + T >= g.w || y0 + T >= g.h) continue;
          let s = 0;
          let k = 0;
          for (let y = -T; y < T; y++) {
            const row = (y0 + y) * g.w + x0;
            for (let x = -T; x < T; x++) s += Math.abs(g.d[row + x] - tpl[k++]);
            if (s > best) break;
          }
          if (s < best) {
            best = s;
            bx = x0;
            by = y0;
          }
        }
      }
      cx = bx;
      cy = by;
    }
    const nt = new Float32Array(4 * T * T);
    let k = 0;
    for (let y = -T; y < T; y++) for (let x = -T; x < T; x++) nt[k++] = g.d[Math.min(g.h - 1, Math.max(0, cy + y)) * g.w + Math.min(g.w - 1, Math.max(0, cx + x))];
    tpl = tpl ? tpl.map((v, i) => v * 0.6 + nt[i] * 0.4) : nt;
    path.push({ lt: f.lt, x: cx / g.w, y: cy / g.h });
    onProgress?.((f.i + 1) / f.n);
  }
  const { fw, fh } = displayed(p, c);
  update((d) => {
    const fl = d.clips.find((x) => x.id === followerId);
    if (!fl) return;
    const kx: Keyframe[] = [];
    const ky: Keyframe[] = [];
    path.forEach((q, i) => {
      if (i % 2 && i !== path.length - 1) return;
      const t = c.start + q.lt - fl.start;
      if (t < 0 || t > fl.duration) return;
      kx.push({ t, v: c.transform.x + (q.x - 0.5) * fw, ease: 'linear' });
      ky.push({ t, v: c.transform.y + (q.y - 0.5) * fh, ease: 'linear' });
    });
    if (kx.length) {
      fl.keyframes.x = kx;
      fl.keyframes.y = ky;
    }
  });
  toast(`Suivi terminé : « ${follower.name} » suit le point choisi.`);
}

/** Recadre automatiquement un clip (souvent en vertical) pour garder le visage au centre. */
export async function autoReframe(clipId: string, onProgress?: Progress) {
  const p = useEditor.getState().project;
  const c = p.clips.find((x) => x.id === clipId);
  if (!c || c.type !== 'video') return;
  const det = await faceDetector();
  const fps = 2;
  const pts: { lt: number; x: number; y: number }[] = [];
  let last = { x: 0.5, y: 0.45 };
  let found = 0;
  for await (const f of clipFrames(c, fps, 480)) {
    const r = det.detect(f.canvas as never);
    const faces = (r.detections ?? []).map((d) => d.boundingBox).filter(Boolean) as { originX: number; originY: number; width: number; height: number }[];
    if (faces.length) {
      const b = faces.sort((a, z) => z.width * z.height - a.width * a.height)[0];
      last = { x: (b.originX + b.width / 2) / f.canvas.width, y: (b.originY + b.height / 2) / f.canvas.height };
      found++;
    }
    pts.push({ lt: f.lt, ...last });
    onProgress?.((f.i + 1) / f.n);
  }
  if (!found) {
    toast('Aucun visage détecté : le cadrage reste centré.', 'error');
    return;
  }
  const xs = smooth(pts.map((q) => q.x), 1);
  const ys = smooth(pts.map((q) => q.y), 1);
  update((d) => {
    const x = d.clips.find((k) => k.id === clipId);
    if (!x) return;
    x.fit = 'cover';
    x.transform.scale = 1;
    const { fw, fh } = displayed(d as Project, x);
    const mx = Math.max(0, (fw - 1) / 2);
    const my = Math.max(0, (fh - 1) / 2);
    x.keyframes.x = pts.map((q, i) => ({ t: q.lt, v: Math.max(-mx, Math.min(mx, -(xs[i] - 0.5) * fw)), ease: 'ease' as const }));
    x.keyframes.y = pts.map((q, i) => ({ t: q.lt, v: Math.max(-my, Math.min(my, -(ys[i] - 0.45) * fh)), ease: 'ease' as const }));
  });
  toast(`Recadrage automatique : visage suivi sur ${found} image(s) analysée(s).`);
}

/** Convertit un clic dans l'aperçu (fractions 0..1 de l'image) en position dans la vidéo source (0..1). */
export function screenToSource(p: Project, c: Clip, sx: number, sy: number) {
  const { fw, fh } = displayed(p, c);
  const x = (sx - 0.5 - c.transform.x) / fw + 0.5;
  const y = (sy - 0.5 - c.transform.y) / fh + 0.5;
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
}
