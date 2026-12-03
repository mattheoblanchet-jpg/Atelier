// Export de la vidéo finale : rendu image par image (WebGL) + mixage audio (Web Audio),
// encodage matériel via WebCodecs et multiplexage MP4/WebM avec Mediabunny.

import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  StreamTarget,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type AudioCodec,
  type VideoCodec,
  type WrappedCanvas,
} from 'mediabunny';
import type { Clip, Project } from '../types';
import { Compositor } from '../engine/compositor';
import { FrameRenderer } from '../engine/frame';
import { audioGain, audioWindows, isGLTransition, projectDuration, sourceSpan, sourceTime, speedAt, trackWindows, type AudioWindow } from '../engine/timeline';
import { buildChain, ensureWorklets, isNeutral, reverseBuffer, timeStretch } from '../engine/audioChain';
import { loadTransitions } from '../engine/gltransitions';
import { segmenter } from '../ai/vision';
import { faceLandmarker } from '../ai/face';
import { faceActive } from '../engine/face';
import { ensureFonts } from '../engine/text';
import { getBitmap, getFile, getLut } from '../media/registry';

export type ExportQuality = 'low' | 'medium' | 'high' | 'very-high';

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  quality: ExportQuality;
  format: 'mp4' | 'webm';
  /** Codec vidéo imposé (sinon le meilleur disponible). */
  videoCodec?: VideoCodec;
  /** Débit vidéo en bits/s (sinon déduit de la qualité). */
  bitrate?: number;
  range?: [number, number];
  saveHandle?: FileSystemFileHandle;
  signal: AbortSignal;
  onProgress: (fraction: number, label: string) => void;
}

export interface ExportResult {
  blob: Blob | null;
  mime: string;
  extension: string;
  videoCodec: string;
  audioCodec: string | null;
}

const QUALITY = { low: QUALITY_LOW, medium: QUALITY_MEDIUM, high: QUALITY_HIGH, 'very-high': QUALITY_VERY_HIGH };
const SAMPLE_RATE = 48000;

export const CODECS_FOR: Record<'mp4' | 'webm', VideoCodec[]> = { mp4: ['avc', 'hevc', 'av1', 'vp9'], webm: ['vp9', 'av1', 'vp8'] };

export async function pickCodecs(format: 'mp4' | 'webm', width: number, height: number, preferred?: VideoCodec) {
  const videoList: VideoCodec[] = preferred ? [preferred] : CODECS_FOR[format];
  const audioList: AudioCodec[] = format === 'mp4' ? ['aac', 'opus'] : ['opus'];
  const video = await getFirstEncodableVideoCodec(videoList, { width, height });
  const audio = await getFirstEncodableAudioCodec(audioList, { numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  return { video, audio };
}

// ---------- Lecture des images sources ----------

interface FrameProvider {
  clip: Clip;
  from: number;
  to: number;
  current: { source: TexImageSource; w: number; h: number } | null;
  advance(t: number): Promise<void>;
  close(): void;
}

async function mediabunnyProvider(clip: Clip, file: File, times: number[], from: number, to: number): Promise<FrameProvider | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) {
    input.dispose();
    return null;
  }
  const sink = new CanvasSink(track, { poolSize: 3 });
  const it = sink.canvasesAtTimestamps(times);
  const p: FrameProvider = {
    clip,
    from,
    to,
    current: null,
    async advance() {
      const r = await it.next();
      const wc = (r.done ? null : r.value) as WrappedCanvas | null;
      if (wc) p.current = { source: wc.canvas as TexImageSource, w: wc.canvas.width, h: wc.canvas.height };
    },
    close() {
      it.return(undefined).catch(() => undefined);
      input.dispose();
    },
  };
  return p;
}

/** Repli lent mais universel : un élément <video> que l'on positionne image par image. */
async function elementProvider(clip: Clip, file: File, from: number, to: number): Promise<FrameProvider> {
  const url = URL.createObjectURL(file);
  const el = document.createElement('video');
  el.muted = true;
  el.preload = 'auto';
  el.src = url;
  await new Promise<void>((res, rej) => {
    el.onloadeddata = () => res();
    el.onerror = () => rej(new Error(`Lecture impossible : ${clip.name}`));
  });
  const p: FrameProvider = {
    clip,
    from,
    to,
    current: null,
    async advance(t: number) {
      const target = Math.min(Math.max(0, sourceTime(clip, t)), Math.max(0, el.duration - 0.001));
      if (Math.abs(el.currentTime - target) > 1e-4) {
        await new Promise<void>((res) => {
          const to = setTimeout(res, 3000);
          el.addEventListener('seeked', () => (clearTimeout(to), res()), { once: true });
          el.currentTime = target;
        });
      }
      p.current = { source: el, w: el.videoWidth, h: el.videoHeight };
    },
    close() {
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
    },
  };
  return p;
}

// ---------- Mixage audio ----------

const decodedCache = new Map<string, AudioBuffer>();

async function decodeRange(file: File, assetId: string, from: number, to: number): Promise<AudioBuffer | null> {
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return null;
      if (!(await track.canDecode())) throw new Error('decode');
      const sr = await track.getSampleRate();
      const ch = Math.min(2, await track.getNumberOfChannels());
      const length = Math.max(1, Math.ceil((to - from) * sr));
      const out = new AudioBuffer({ length, numberOfChannels: ch, sampleRate: sr });
      const sink = new AudioBufferSink(track);
      for await (const { buffer, timestamp } of sink.buffers(from, to)) {
        const offset = Math.round((timestamp - from) * sr);
        for (let c = 0; c < ch; c++) {
          const src = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
          const skip = Math.max(0, -offset);
          const dst = Math.max(0, offset);
          const n = Math.min(src.length - skip, length - dst);
          if (n > 0) out.copyToChannel(src.subarray(skip, skip + n), c, dst);
        }
      }
      return out;
    } finally {
      input.dispose();
    }
  } catch {
    // Repli : décodage complet par le navigateur, puis découpe.
    let full = decodedCache.get(assetId);
    if (!full) {
      const ctx = new OfflineAudioContext(2, 1, SAMPLE_RATE);
      full = await ctx.decodeAudioData(await file.arrayBuffer());
      decodedCache.set(assetId, full);
    }
    const sr = full.sampleRate;
    const s0 = Math.floor(from * sr);
    const s1 = Math.min(full.length, Math.ceil(to * sr));
    if (s1 <= s0) return null;
    const out = new AudioBuffer({ length: s1 - s0, numberOfChannels: full.numberOfChannels, sampleRate: sr });
    for (let c = 0; c < full.numberOfChannels; c++) out.copyToChannel(full.getChannelData(c).subarray(s0, s1), c);
    return out;
  }
}

export async function mixAudio(
  p: Project,
  rangeStart: number,
  rangeEnd: number,
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
): Promise<AudioBuffer | null> {
  const hasAudio = new Set(p.assets.filter((a) => a.hasAudio).map((a) => a.id));
  const windows: AudioWindow[] = audioWindows(p, (id) => hasAudio.has(id)).filter(
    (w) => w.to > rangeStart && w.from < rangeEnd && !w.clip.muted && !w.track.muted && !w.clip.hold,
  );
  if (!windows.length) return null;
  const length = Math.max(1, Math.ceil((rangeEnd - rangeStart) * SAMPLE_RATE));
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);
  const worklets = await ensureWorklets(ctx);
  let done = 0;
  for (const w of windows) {
    if (signal?.aborted) throw new DOMException('Annulé', 'AbortError');
    const c = w.clip;
    const asset = p.assets.find((a) => a.id === c.assetId);
    const file = c.assetId ? getFile(c.assetId) : null;
    if (!asset || !file) continue;
    const tFrom = Math.max(w.from, rangeStart);
    const tTo = Math.min(w.to, rangeEnd);
    if (tTo <= tFrom) continue;
    const s0 = sourceTime(c, tFrom);
    const s1 = sourceTime(c, tTo);
    const srcFrom = Math.max(0, Math.min(s0, s1));
    const srcTo = Math.min(asset.duration, Math.max(s0, s1));
    if (srcTo <= srcFrom) continue;
    let buf = await decodeRange(file, asset.id, srcFrom, srcTo);
    if (!buf) continue;
    // Le son peut commencer après tFrom si le début du média est dépassé (fenêtre de transition).
    let startAt = tFrom;
    if (!c.reverse && s0 < 0) startAt = tFrom + (0 - s0) / Math.max(0.01, speedAt(c, tFrom - c.start));
    if (c.reverse) buf = reverseBuffer(buf);
    const node = ctx.createBufferSource();
    const curve = c.speedCurve && c.speedCurve.length >= 2;
    if (curve) {
      // Rampe de vitesse : la hauteur suit la vitesse (comme une platine).
      node.buffer = buf;
      const n = Math.max(2, Math.ceil((tTo - startAt) * 50));
      const rates = new Float32Array(n);
      for (let i = 0; i < n; i++) rates[i] = speedAt(c, startAt - c.start + ((tTo - startAt) * i) / (n - 1));
      node.playbackRate.setValueCurveAtTime(rates, startAt - rangeStart, tTo - startAt);
    } else if (Math.abs(c.speed - 1) > 1e-3) {
      // Vitesse constante : on étire le son pour garder la hauteur de la voix.
      node.buffer = timeStretch(buf, c.speed);
    } else node.buffer = buf;
    const gain = ctx.createGain();
    const span = tTo - tFrom;
    const n = Math.max(2, Math.ceil(span * 100));
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = audioGain(w, w.track, tFrom + (span * i) / (n - 1));
    gain.gain.setValueCurveAtTime(g, tFrom - rangeStart, span);
    if (isNeutral(c.audioFx)) node.connect(gain);
    else {
      const chain = buildChain(ctx, c.audioFx, worklets);
      node.connect(chain.input);
      chain.output.connect(gain);
    }
    gain.connect(ctx.destination);
    node.start(startAt - rangeStart);
    node.stop(tTo - rangeStart + 0.05);
    onProgress?.(++done / windows.length);
  }
  return ctx.startRendering();
}

/** Son du média couvert par un clip (dans l'ordre du fichier source). */
export async function decodeRangeForClip(p: Project, c: Clip): Promise<AudioBuffer | null> {
  const asset = p.assets.find((a) => a.id === c.assetId);
  const file = c.assetId ? getFile(c.assetId) : null;
  if (!asset || !file) return null;
  const a = Math.max(0, c.inPoint);
  const b = Math.min(asset.duration, c.inPoint + sourceSpan(c));
  if (b <= a) return null;
  return decodeRange(file, asset.id, a, b);
}

/** Mesure le volume moyen (dBFS) d'un clip pour la normalisation. */
export async function measureLoudness(p: Project, clipId: string): Promise<number | null> {
  const c = p.clips.find((x) => x.id === clipId);
  const asset = p.assets.find((a) => a.id === c?.assetId);
  const file = c?.assetId ? getFile(c.assetId) : null;
  if (!c || !asset || !file) return null;
  const a = Math.max(0, Math.min(sourceTime(c, c.start), sourceTime(c, c.start + c.duration)));
  const b = Math.min(asset.duration, Math.max(sourceTime(c, c.start), sourceTime(c, c.start + c.duration)));
  const buf = await decodeRange(file, asset.id, a, Math.min(b, a + 600));
  if (!buf) return null;
  const block = Math.round(buf.sampleRate * 0.4);
  const energies: number[] = [];
  for (let i = 0; i + block <= buf.length; i += block) {
    let e = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let k = i; k < i + block; k++) e += d[k] * d[k];
    }
    energies.push(e / (block * buf.numberOfChannels));
  }
  // Ignore les silences (comme la norme LUFS) : blocs à plus de 20 dB sous la moyenne.
  const mean = energies.reduce((x, y) => x + y, 0) / Math.max(1, energies.length);
  const kept = energies.filter((e) => e > mean * 0.01 && e > 1e-7);
  if (!kept.length) return null;
  const avg = kept.reduce((x, y) => x + y, 0) / kept.length;
  return 10 * Math.log10(avg);
}

// ---------- Export ----------

export async function exportVideo(project: Project, opts: ExportOptions): Promise<ExportResult> {
  const { width, height, fps, signal, onProgress } = opts;
  const p = project;
  const rangeStart = opts.range?.[0] ?? 0;
  const rangeEnd = opts.range?.[1] ?? projectDuration(p);
  const duration = rangeEnd - rangeStart;
  if (duration <= 0) throw new Error('La timeline est vide.');
  const total = Math.max(1, Math.round(duration * fps));

  const codecs = await pickCodecs(opts.format, width, height, opts.videoCodec);
  if (!codecs.video) {
    throw new Error(
      opts.format === 'mp4'
        ? `Ce navigateur ne sait pas encoder ${opts.videoCodec ? 'ce codec' : 'de MP4'} en ${width}×${height}. Essaie un autre codec, une résolution plus basse, ou Chrome/Safari à jour.`
        : `Ce navigateur ne sait pas encoder ${opts.videoCodec ? 'ce codec' : 'de WebM'} en ${width}×${height}. Essaie le format MP4.`,
    );
  }

  onProgress(0, 'Préparation…');
  if (p.clips.some((c) => isGLTransition(c.transition?.type))) await loadTransitions();
  if (p.clips.some((c) => c.segment?.enabled)) {
    onProgress(0, 'Chargement du détourage IA…');
    await segmenter();
  }
  if (p.clips.some((c) => faceActive(c.face))) {
    onProgress(0, 'Chargement du suivi du visage…');
    await faceLandmarker();
  }
  await ensureFonts(p.clips.filter((c) => c.text).map((c) => c.text!));
  for (const a of p.assets) {
    if (a.kind === 'image') await getBitmap(a.id).catch(() => null);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const comp = new Compositor(canvas);
  const frames = new FrameRenderer(comp);
  for (const a of p.assets) {
    if (a.kind !== 'lut') continue;
    const lut = await getLut(a.id).catch(() => null);
    if (lut) comp.setLut(a.id, lut.size, lut.data);
  }

  // Audio d'abord (rapide), puis vidéo.
  let mixed: AudioBuffer | null = null;
  if (codecs.audio) {
    onProgress(0, 'Mixage du son…');
    mixed = await mixAudio(p, rangeStart, rangeEnd, (f) => onProgress(f * 0.05, 'Mixage du son…'), signal);
  }

  let writable: FileSystemWritableFileStream | null = null;
  const target = opts.saveHandle
    ? new StreamTarget((writable = await opts.saveHandle.createWritable()) as unknown as WritableStream)
    : new BufferTarget();
  const format =
    opts.format === 'mp4'
      ? new Mp4OutputFormat({ fastStart: opts.saveHandle ? false : 'in-memory' })
      : new WebMOutputFormat();
  const output = new Output({ format, target });
  const videoSource = new CanvasSource(canvas, {
    codec: codecs.video,
    bitrate: opts.bitrate ?? QUALITY[opts.quality],
    keyFrameInterval: 2,
  });
  output.addVideoTrack(videoSource, { frameRate: fps });
  let audioSource: AudioBufferSource | null = null;
  if (mixed && codecs.audio) {
    audioSource = new AudioBufferSource({ codec: codecs.audio, bitrate: QUALITY_HIGH });
    output.addAudioTrack(audioSource);
  }
  await output.start();

  // Fournisseurs d'images pour chaque clip vidéo visible.
  const pending: { clip: Clip; from: number; to: number; times: number[] }[] = [];
  for (const track of p.tracks) {
    if (track.kind !== 'video' || track.hidden) continue;
    for (const w of trackWindows(p, track)) {
      if (w.clip.type !== 'video' || !w.clip.assetId) continue;
      if (w.to <= rangeStart || w.from >= rangeEnd) continue;
      const asset = p.assets.find((a) => a.id === w.clip.assetId);
      const maxT = Math.max(0, (asset?.duration ?? Infinity) - 0.001);
      const times: number[] = [];
      for (let i = 0; i < total; i++) {
        const t = rangeStart + i / fps;
        if (t >= w.from && t < w.to) times.push(Math.min(maxT, Math.max(0, sourceTime(w.clip, t))));
      }
      if (times.length) pending.push({ clip: w.clip, from: w.from, to: w.to, times });
    }
  }
  const live = new Map<string, FrameProvider>();
  const started = new Set<string>();

  let audioPos = 0;
  const audioChunk = SAMPLE_RATE;
  const feedAudio = async (until: number) => {
    if (!mixed || !audioSource) return;
    const limit = Math.min(mixed.length, Math.ceil(until * SAMPLE_RATE));
    while (audioPos < limit) {
      const n = Math.min(audioChunk, mixed.length - audioPos);
      const chunk = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
      for (let c = 0; c < 2; c++) chunk.copyToChannel(mixed.getChannelData(c).subarray(audioPos, audioPos + n), c);
      await audioSource.add(chunk);
      audioPos += n;
    }
  };

  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Annulé', 'AbortError');
      const t = rangeStart + i / fps;
      // Ouvre / ferme les décodeurs au fil de la timeline.
      for (const pe of pending) {
        if (!started.has(pe.clip.id) && t >= pe.from && t < pe.to) {
          started.add(pe.clip.id);
          const file = getFile(pe.clip.assetId!);
          if (!file) continue;
          const prov =
            (await mediabunnyProvider(pe.clip, file, pe.times, pe.from, pe.to).catch(() => null)) ??
            (await elementProvider(pe.clip, file, pe.from, pe.to));
          live.set(pe.clip.id, prov);
        }
      }
      for (const [id, prov] of live) {
        if (t >= prov.to) {
          prov.close();
          live.delete(id);
        } else if (t >= prov.from) await prov.advance(t);
      }
      frames.render(p, t, (layer) => live.get(layer.clip.id)?.current ?? null);
      await feedAudio((i + 1) / fps + 1);
      await videoSource.add(i / fps, 1 / fps);
      if (i % 5 === 0) onProgress(0.05 + 0.93 * (i / total), `Image ${i + 1} / ${total}`);
    }
    await feedAudio(Infinity);
    onProgress(0.99, 'Finalisation…');
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    await writable?.abort?.().catch(() => undefined);
    throw e;
  } finally {
    for (const prov of live.values()) prov.close();
    frames.dispose();
    comp.dispose();
  }

  const mime = opts.format === 'mp4' ? 'video/mp4' : 'video/webm';
  const blob = target instanceof BufferTarget && target.buffer ? new Blob([target.buffer], { type: mime }) : null;
  onProgress(1, 'Terminé !');
  return { blob, mime, extension: opts.format, videoCodec: codecs.video, audioCodec: audioSource ? codecs.audio : null };
}

// ---------- Export du son seul (WAV) ----------

export function encodeWav(buf: AudioBuffer): Blob {
  const ch = Math.min(2, buf.numberOfChannels);
  const n = buf.length;
  const bytes = 44 + n * ch * 2;
  const out = new DataView(new ArrayBuffer(bytes));
  const str = (o: number, t: string) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, bytes - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

export async function exportAudioWav(project: Project, range: [number, number], signal: AbortSignal, onProgress: (f: number) => void): Promise<Blob> {
  const mixed = await mixAudio(project, range[0], range[1], onProgress, signal);
  if (!mixed) throw new Error("Il n'y a pas de son dans cette partie du montage.");
  return encodeWav(mixed);
}

// ---------- Export d'une image fixe (PNG) ----------

export async function exportFrame(project: Project, t: number, width: number, height: number): Promise<Blob> {
  const p = project;
  if (p.clips.some((c) => isGLTransition(c.transition?.type))) await loadTransitions();
  if (p.clips.some((c) => c.segment?.enabled)) {
    await segmenter();
  }
  if (p.clips.some((c) => faceActive(c.face))) await faceLandmarker();
  await ensureFonts(p.clips.filter((c) => c.text).map((c) => c.text!));
  for (const a of p.assets) if (a.kind === 'image') await getBitmap(a.id).catch(() => null);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const comp = new Compositor(canvas);
  const frames = new FrameRenderer(comp);
  for (const a of p.assets) {
    if (a.kind !== 'lut') continue;
    const lut = await getLut(a.id).catch(() => null);
    if (lut) comp.setLut(a.id, lut.size, lut.data);
  }
  const sources = new Map<string, { source: TexImageSource; w: number; h: number }>();
  const inputs: Input[] = [];
  try {
    for (const track of p.tracks) {
      if (track.kind !== 'video' || track.hidden) continue;
      for (const w of trackWindows(p, track)) {
        if (w.clip.type !== 'video' || !w.clip.assetId || t < w.from || t >= w.to) continue;
        const file = getFile(w.clip.assetId);
        if (!file) continue;
        const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
        inputs.push(input);
        const vt = await input.getPrimaryVideoTrack();
        if (!vt || !(await vt.canDecode())) continue;
        const wc = await new CanvasSink(vt).getCanvas(Math.max(0, sourceTime(w.clip, t)));
        if (wc) sources.set(w.clip.id, { source: wc.canvas as TexImageSource, w: wc.canvas.width, h: wc.canvas.height });
      }
    }
    frames.render(p, t, (layer) => sources.get(layer.clip.id) ?? null);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Capture impossible'))), 'image/png'));
  } finally {
    inputs.forEach((i) => i.dispose());
    frames.dispose();
    comp.dispose();
  }
}

/** Statistiques de couleur (moyenne, écart-type par canal) d'un plan, sans son étalonnage. */
export async function clipColorStats(project: Project, clipId: string): Promise<{ mean: number[]; std: number[] } | null> {
  const c = project.clips.find((x) => x.id === clipId);
  if (!c) return null;
  const neutral = { ...c, color: { ...c.color, exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, hue: 0, fade: 0, splitAmount: 0, lutId: null, match: null, wheels: { lift: { x: 0, y: 0, l: 0 }, gamma: { x: 0, y: 0, l: 0 }, gain: { x: 0, y: 0, l: 0 } }, curves: { master: [[0, 0], [1, 1]] as [number, number][], r: [[0, 0], [1, 1]] as [number, number][], g: [[0, 0], [1, 1]] as [number, number][], b: [[0, 0], [1, 1]] as [number, number][] } },
    fx: [], effects: { blur: 0, vignette: 0, grain: 0, sharpen: 0 }, fit: 'cover' as const, transform: { ...c.transform, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    anim: { ...c.anim, inType: 'none' as const, outType: 'none' as const, loopType: 'none' as const }, transition: null, mask: { ...c.mask, type: 'none' as const }, keyframes: {} };
  const temp: Project = { ...project, background: '#000000', clips: [{ ...neutral, start: 0 }], tracks: project.tracks };
  const blob = await exportFrame(temp, Math.min(c.duration / 2, 2), 320, Math.max(2, Math.round((320 * project.height) / project.width / 2) * 2));
  const bm = await createImageBitmap(blob);
  const cv = document.createElement('canvas');
  cv.width = bm.width;
  cv.height = bm.height;
  const g = cv.getContext('2d')!;
  g.drawImage(bm, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  const sum = [0, 0, 0];
  const sq = [0, 0, 0];
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) {
    const v = d[i + k] / 255;
    sum[k] += v;
    sq[k] += v * v;
  }
  const mean = sum.map((x) => x / n);
  const std = sq.map((x, k) => Math.sqrt(Math.max(1e-6, x / n - mean[k] * mean[k])));
  return { mean, std };
}
