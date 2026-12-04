// Import des fichiers : détection du type, durée, dimensions, vignette et forme d'onde.

import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { Asset, AssetKind } from '../types';
import { uid } from '../state/defaults';
import { PEAKS_PER_SEC, registerFile, setPeaks, setStatus, setThumb, useMedia } from './registry';
import { saveFile, saveMeta } from '../persist/db';
import { registerFontFile } from './fonts';
import { looks360 } from '../engine/vr360';
import { toast } from '../state/store';

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|mts|m2ts|hevc|insv|360|lrv)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|aif|aiff|caf|weba)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|insp)$/i;
/** Fichiers bruts Insta360 (deux objectifs fisheye côte à côte). */
const RAW_360 = /\.ins[vp]$/i;

export function detectKind(f: File): AssetKind | null {
  if (/\.cube$/i.test(f.name)) return 'lut';
  if (/\.(ttf|otf|woff2?)$/i.test(f.name) || f.type.startsWith('font/')) return 'font';
  if (f.type.startsWith('video/') || VIDEO_EXT.test(f.name)) return 'video';
  if (f.type.startsWith('audio/') || AUDIO_EXT.test(f.name)) return 'audio';
  if (f.type.startsWith('image/') || IMAGE_EXT.test(f.name)) return 'image';
  return null;
}

/** Lit durée et dimensions par le lecteur du navigateur. Ne bloque jamais plus de quelques secondes
 * (sur iPad, Safari peut ne rien charger tant qu'on n'a pas touché l'écran). */
function loadMediaElement(url: string, kind: 'video' | 'audio', timeoutMs = 8000): Promise<HTMLVideoElement | HTMLAudioElement> {
  return new Promise((resolve, reject) => {
    const el = kind === 'video' ? document.createElement('video') : new Audio();
    el.preload = 'metadata';
    el.muted = true;
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
      el.setAttribute('playsinline', '');
    }
    let settled = false;
    const timer = setTimeout(() => fail('délai dépassé'), timeoutMs);
    function ok() {
      if (settled || el.readyState < 1) return;
      settled = true;
      clearTimeout(timer);
      resolve(el);
    }
    function fail(why: string) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeAttribute('src');
      reject(new Error(why));
    }
    el.addEventListener('loadedmetadata', ok);
    el.addEventListener('loadeddata', ok);
    el.addEventListener('durationchange', ok);
    el.addEventListener('error', () => fail('lecture impossible'), { once: true });
    el.src = url;
    el.load();
  });
}

function seek(el: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const to = setTimeout(resolve, 4000);
    el.addEventListener(
      'seeked',
      () => {
        clearTimeout(to);
        resolve();
      },
      { once: true },
    );
    el.currentTime = t;
  });
}

function thumbFrom(src: CanvasImageSource, w: number, h: number): string {
  const tw = 240;
  const th = Math.max(1, Math.round((tw * h) / Math.max(1, w)));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0, tw, th);
  return c.toDataURL('image/jpeg', 0.72);
}

/** Ouvre une photo ; si le décodeur rapide échoue (certains formats sur iPad), passe par une balise image. */
async function decodeImage(file: File, url: string): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> {
  try {
    const bm = await createImageBitmap(file);
    return { source: bm, width: bm.width, height: bm.height, close: () => bm.close() };
  } catch {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('photo illisible (format non pris en charge)');
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  }
}

async function probeWithMediabunny(file: File, thumbAt?: number) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const duration = await input.computeDuration();
    const canDecode = video ? await video.canDecode().catch(() => false) : false;
    let thumb: string | undefined;
    // Vignette décodée directement (quand le lecteur du navigateur n'a pas pu la fournir).
    if (video && canDecode && thumbAt !== undefined) {
      try {
        const sink = new CanvasSink(video, { width: 240, poolSize: 1 });
        const wc = await sink.getCanvas(Math.min(thumbAt, Math.max(0, duration - 0.05)));
        if (wc) thumb = thumbFrom(wc.canvas as CanvasImageSource, wc.canvas.width, wc.canvas.height);
      } catch {
        /* pas de vignette */
      }
    }
    return {
      duration,
      width: video ? await video.getDisplayWidth() : 0,
      height: video ? await video.getDisplayHeight() : 0,
      hasAudio: !!audio,
      hasVideo: !!video,
      canDecode,
      thumb,
    };
  } finally {
    input.dispose();
  }
}

/** Calcule la forme d'onde (en arrière-plan). */
export async function computePeaks(id: string, file: File) {
  const buckets: number[] = [];
  const push = (data: Float32Array[], sampleRate: number, start: number) => {
    const per = sampleRate / PEAKS_PER_SEC;
    const n = data[0].length;
    for (let i = 0; i < n; i++) {
      const b = Math.floor((start * sampleRate + i) / per);
      let v = 0;
      for (const ch of data) v = Math.max(v, Math.abs(ch[i]));
      if (b >= 0) buckets[b] = Math.max(buckets[b] ?? 0, v);
    }
  };
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return;
      if (!(await track.canDecode())) throw new Error('decode');
      const sink = new AudioBufferSink(track);
      for await (const { buffer, timestamp } of sink.buffers()) {
        const chans = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
        push(chans, buffer.sampleRate, timestamp);
      }
    } finally {
      input.dispose();
    }
  } catch {
    // Repli : décodage par le navigateur, seulement pour les petits fichiers
    // (sur iPad, décoder d'un bloc une grosse vidéo peut saturer la mémoire et recharger la page).
    if (file.size > 80 * 1024 * 1024) return;
    try {
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i));
      push(chans, buf.sampleRate, 0);
    } catch {
      return;
    }
  }
  const peaks = Array.from(buckets, (v) => Math.round(Math.min(1, v ?? 0) * 255));
  setPeaks(id, peaks);
  saveMeta(id, { peaks });
}

export interface Incoming {
  file: File;
  handle?: FileSystemFileHandle;
}

export async function importOne({ file: original, handle }: Incoming): Promise<{ asset: Asset } | { error: string }> {
  const kind = detectKind(original);
  if (!kind) return { error: 'format non reconnu' };
  // Les fichiers Insta360 sont des MP4 / JPEG avec une autre extension : on aide le navigateur à les lire.
  const raw360 = RAW_360.test(original.name);
  const file = raw360 && !original.type ? new File([original], original.name, { type: kind === 'video' ? 'video/mp4' : 'image/jpeg' }) : original;
  const id = uid('a_');
  const asset: Asset = {
    id,
    name: file.name.replace(/\.[^.]+$/, ''),
    kind,
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: kind === 'audio',
    size: file.size,
    mime: file.type,
  };
  registerFile(id, file);
  setStatus(id, 'loading');
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'video') {
      let el: HTMLVideoElement | null = null;
      try {
        el = (await loadMediaElement(url, 'video')) as HTMLVideoElement;
        asset.duration = el.duration;
        asset.width = el.videoWidth;
        asset.height = el.videoHeight;
      } catch {
        el = null;
      }
      let decodable = false;
      let mbThumb: string | undefined;
      try {
        const info = await probeWithMediabunny(file, el && el.videoWidth ? undefined : 1);
        asset.hasAudio = info.hasAudio;
        decodable = info.canDecode;
        mbThumb = info.thumb;
        if (!asset.duration || !isFinite(asset.duration)) asset.duration = info.duration;
        if (!asset.width) {
          asset.width = info.width;
          asset.height = info.height;
        }
      } catch {
        asset.hasAudio = true;
      }
      let thumb = mbThumb;
      if (!thumb && el && el.videoWidth) {
        await seek(el, Math.min(1, asset.duration * 0.1));
        thumb = thumbFrom(el, asset.width, asset.height);
      }
      if (thumb) {
        setThumb(id, thumb);
        saveMeta(id, { thumb });
      }
      // Illisible seulement si ni le lecteur du navigateur ni le décodeur ne savent l'ouvrir.
      if (!el && !decodable) setStatus(id, 'unsupported');
      if (asset.hasAudio) computePeaks(id, file);
    } else if (kind === 'audio') {
      try {
        const el = await loadMediaElement(url, 'audio');
        asset.duration = el.duration;
      } catch {
        const info = await probeWithMediabunny(file);
        asset.duration = info.duration;
      }
      computePeaks(id, file);
    } else if (kind === 'font') {
      await registerFontFile(asset.name, file);
    } else if (kind === 'image') {
      const img = await decodeImage(file, url);
      asset.width = img.width;
      asset.height = img.height;
      const thumb = thumbFrom(img.source, img.width, img.height);
      img.close();
      setThumb(id, thumb);
      saveMeta(id, { thumb });
    }
    if (kind === 'video' || kind === 'audio') {
      if (!asset.duration || !isFinite(asset.duration)) throw new Error('impossible de lire sa durée (fichier abîmé ou format non pris en charge)');
    }
    if ((kind === 'video' || kind === 'image') && asset.width) {
      if (looks360(asset.width, asset.height) || (raw360 && Math.abs(asset.width / asset.height - 2) < 0.05)) {
        asset.is360 = true;
        asset.dualFisheye = raw360;
        toast(raw360
          ? `« ${asset.name} » : fichier brut Insta360 détecté (mode approximatif). Pour un rendu parfait, exporte-le en vidéo 360° depuis l'appli Insta360.`
          : `🌐 « ${asset.name} » est une ${kind === 'video' ? 'vidéo' : 'photo'} 360° : ajoute-la puis fais glisser l'aperçu pour choisir le cadrage.`);
      } else if (raw360) {
        toast(`« ${asset.name} » : ce fichier Insta360 ne contient qu'un objectif. Exporte-le en vidéo 360° depuis l'appli Insta360 puis importe le MP4.`);
      }
    }
  } catch (e) {
    console.warn('Import impossible', file.name, e);
    URL.revokeObjectURL(url);
    return { error: (e as Error)?.message || 'lecture impossible' };
  }
  URL.revokeObjectURL(url);
  setStatus(id, useMediaStatus(id) === 'unsupported' ? 'unsupported' : 'ok');
  // Copie dans la mémoire d'Atelier en arrière-plan : le média est utilisable tout de suite,
  // même si la copie d'une grosse vidéo prend un moment.
  void saveFile(id, file, handle).then((saved) => {
    if (!saved) {
      toast(
        `« ${asset.name} » est utilisable, mais n'a pas pu être gardé en mémoire (espace plein ?). Après avoir fermé Atelier, il faudra le réimporter.`,
        'error',
      );
    }
  });
  return { asset };
}

const useMediaStatus = (id: string) => useMedia.getState().status[id];
