// Sous-titres automatiques : reconnaissance vocale Whisper exécutée dans le navigateur
// (transformers.js). Le modèle est téléchargé une fois depuis Hugging Face puis gardé en cache.

import type { Clip, Project, TextStyle } from '../types';
import { decodeRangeForClip } from '../export/exporter';
import { clipEnd } from '../engine/timeline';
import { defaultAnim, makeClip, makeTrack, uid } from '../state/defaults';
import { update, useEditor } from '../state/store';

export const WHISPER_MODELS = [
  { id: 'Xenova/whisper-tiny', label: 'Rapide (≈ 40 Mo)' },
  { id: 'Xenova/whisper-base', label: 'Équilibré (≈ 80 Mo, recommandé)' },
  { id: 'Xenova/whisper-small', label: 'Précis (≈ 250 Mo, plus lent)' },
];

export const LANGUAGES = [
  { id: 'french', label: 'Français' },
  { id: 'english', label: 'Anglais' },
  { id: 'spanish', label: 'Espagnol' },
  { id: 'german', label: 'Allemand' },
  { id: 'italian', label: 'Italien' },
  { id: 'portuguese', label: 'Portugais' },
  { id: 'auto', label: 'Détection automatique' },
];

export interface CaptionStyle {
  id: string;
  name: string;
  style: Partial<TextStyle>;
  karaoke?: boolean;
}

export const CAPTION_STYLES: CaptionStyle[] = [
  { id: 'classic', name: 'Classique', style: { fontFamily: 'Inter', fontSize: 52, bold: true, color: '#ffffff', strokeWidth: 3, strokeColor: '#000000', shadow: 0.3 } },
  { id: 'tiktok', name: 'Jaune TikTok', style: { fontFamily: 'Montserrat', fontSize: 62, bold: true, color: '#ffe14d', strokeWidth: 5, strokeColor: '#000000', uppercase: true, shadow: 0 } },
  { id: 'box', name: 'Encadré', style: { fontFamily: 'Inter', fontSize: 48, bold: true, color: '#ffffff', bgColor: '#000000', bgOpacity: 0.7, bgRadius: 10, shadow: 0 } },
  { id: 'karaoke', name: 'Mot par mot', style: { fontFamily: 'Poppins', fontSize: 60, bold: true, color: '#ffffff', strokeWidth: 4, strokeColor: '#000000', shadow: 0.2 }, karaoke: true },
  { id: 'minimal', name: 'Minimal', style: { fontFamily: 'Montserrat', fontSize: 44, bold: false, color: '#ffffff', shadow: 0.8, shadowColor: '#000000' } },
  { id: 'bold', name: 'Gros impact', style: { fontFamily: 'Anton', fontSize: 84, bold: false, color: '#ffffff', strokeWidth: 6, strokeColor: '#000000', uppercase: true }, karaoke: true },
];

export interface Word {
  text: string;
  start: number;
  end: number;
}

type Transcriber = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;

const cache = new Map<string, Promise<Transcriber>>();

async function getTranscriber(model: string, onProgress: (f: number, label: string) => void): Promise<Transcriber> {
  let p = cache.get(model);
  if (!p) {
    p = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      const files = new Map<string, number>();
      const progress_callback = (info: { status: string; file?: string; progress?: number }) => {
        if (info.status === 'progress' && info.file) {
          files.set(info.file, info.progress ?? 0);
          const avg = [...files.values()].reduce((a, b) => a + b, 0) / files.size;
          onProgress(avg / 100, 'Téléchargement du modèle de reconnaissance vocale (une seule fois)…');
        }
      };
      const make = (device: 'webgpu' | 'wasm') =>
        pipeline('automatic-speech-recognition', model, { device, dtype: device === 'webgpu' ? 'fp32' : 'q8', progress_callback } as never);
      try {
        return (await (hasGpu ? make('webgpu') : make('wasm'))) as unknown as Transcriber;
      } catch {
        return (await make('wasm')) as unknown as Transcriber;
      }
    })();
    cache.set(model, p);
    p.catch(() => cache.delete(model));
  }
  return p;
}

/** Son du clip, en mono 16 kHz (format attendu par Whisper). */
async function audio16k(p: Project, c: Clip): Promise<Float32Array | null> {
  const buf = await decodeRangeForClip(p, c);
  if (!buf) return null;
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * 16000)), 16000);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}

/** Transcrit un clip et renvoie les mots avec leurs instants sur la timeline. */
export async function transcribeClip(
  c: Clip,
  opts: { model: string; language: string },
  onProgress: (f: number, label: string) => void,
): Promise<Word[]> {
  const p = useEditor.getState().project;
  const tr = await getTranscriber(opts.model, onProgress);
  onProgress(0, `Extraction du son de « ${c.name} »…`);
  const audio = await audio16k(p, c);
  if (!audio) return [];
  onProgress(0.05, `Écoute de « ${c.name} »…`);
  const base: Record<string, unknown> = { task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 };
  if (opts.language !== 'auto') base.language = opts.language;
  let words: Word[] = [];
  try {
    const out = await tr(audio, { ...base, return_timestamps: 'word' });
    words = (out.chunks ?? []).map((w) => ({ text: w.text.trim(), start: w.timestamp[0], end: w.timestamp[1] ?? w.timestamp[0] + 0.3 }));
  } catch {
    // Repli : horodatage par phrase, réparti ensuite mot par mot.
    const out = await tr(audio, { ...base, return_timestamps: true });
    for (const seg of out.chunks ?? []) {
      const parts = seg.text.trim().split(/\s+/).filter(Boolean);
      const s0 = seg.timestamp[0];
      const s1 = seg.timestamp[1] ?? s0 + parts.length * 0.35;
      const total = parts.reduce((a, w) => a + w.length + 1, 0);
      let acc = 0;
      for (const w of parts) {
        const a = s0 + ((s1 - s0) * acc) / total;
        acc += w.length + 1;
        words.push({ text: w, start: a, end: s0 + ((s1 - s0) * acc) / total });
      }
    }
  }
  // Temps du média -> temps de la timeline (le son commence à c.start, au point d'entrée).
  const k = 1 / Math.max(0.01, c.speed);
  return words
    .filter((w) => w.text)
    .map((w) => ({ text: w.text, start: c.start + w.start * k, end: c.start + w.end * k }))
    .filter((w) => w.start < clipEnd(c) && w.end > c.start);
}

/** Regroupe les mots en sous-titres courts et lisibles. */
export function groupWords(words: Word[], maxChars = 32, maxDur = 3.2): Word[] {
  const out: Word[] = [];
  let cur: Word | null = null;
  for (const w of words) {
    const gap = cur ? w.start - cur.end : 0;
    const tooLong = cur && (cur.text.length + 1 + w.text.length > maxChars || w.end - cur.start > maxDur || gap > 0.7);
    if (!cur || tooLong) {
      if (cur) out.push(cur);
      cur = { ...w };
    } else {
      cur.text += ' ' + w.text;
      cur.end = w.end;
    }
    if (cur && /[.!?…]$/.test(w.text)) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Place les sous-titres sur une piste dédiée « Sous-titres » (remplace les anciens). */
export function placeCaptions(captions: Word[], styleId: string) {
  const cs = CAPTION_STYLES.find((s) => s.id === styleId) ?? CAPTION_STYLES[0];
  update((p) => {
    let track = p.tracks.find((t) => t.kind === 'video' && t.name === 'Sous-titres');
    if (!track) {
      track = makeTrack('video', 0);
      track.name = 'Sous-titres';
      p.tracks.unshift(track);
    }
    const tid = track.id;
    p.clips = p.clips.filter((c) => !(c.trackId === tid && c.role === 'caption'));
    const vertical = p.height > p.width;
    for (let i = 0; i < captions.length; i++) {
      const cap = captions[i];
      const next = captions[i + 1];
      const end = Math.min(cap.end + 0.25, next ? next.start : cap.end + 0.25);
      const c = makeClip('text', tid, cap.start, Math.max(0.3, end - cap.start));
      c.text = { ...c.text!, ...cs.style, content: cap.text };
      c.name = cap.text.slice(0, 40);
      c.role = 'caption';
      c.transform.y = vertical ? 0.18 : 0.36;
      c.anim = cs.karaoke
        ? { ...defaultAnim(), inType: 'words-fade', inDuration: Math.max(0.2, (cap.end - cap.start) * 0.85), outType: 'none' }
        : { ...defaultAnim(), inType: 'fade', inDuration: 0.08, outType: 'fade', outDuration: 0.08 };
      c.id = uid('cap_');
      p.clips.push(c);
    }
  });
}

/** Fichier .srt à partir des sous-titres (ou de tous les textes si aucun sous-titre). */
export function toSrt(p: Project): string {
  let caps = p.clips.filter((c) => c.role === 'caption' && c.text);
  if (!caps.length) caps = p.clips.filter((c) => c.type === 'text' && c.text);
  caps.sort((a, b) => a.start - b.start);
  const ts = (t: number) => {
    const ms = Math.max(0, Math.round(t * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  return caps.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(clipEnd(c))}\n${c.text!.content}\n`).join('\n');
}

/** Chapitres YouTube à partir des repères (à coller dans la description). */
export function youtubeChapters(p: Project): string {
  const ms = [...p.markers].sort((a, b) => a.t - b.t);
  if (!ms.length) return '';
  const fmt = (t: number) => {
    const s = Math.floor(t);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  };
  const lines = ms.map((m) => `${fmt(m.t)} ${m.label}`);
  if (ms[0].t > 0.5) lines.unshift('0:00 Introduction');
  return lines.join('\n');
}
