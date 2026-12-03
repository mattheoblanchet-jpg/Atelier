// Boîte à rythmes : 16 pas par mesure, plusieurs kits, une ligne de basse.

import { SR, chain, drums, makeKit, tone, type K } from './sfx/kit';
import { finishBuffer } from './sfx';

export const BEAT_INSTRUMENTS = [
  { id: 'kick', label: 'Grosse caisse' },
  { id: 'snare', label: 'Caisse claire' },
  { id: 'clap', label: 'Clap' },
  { id: 'hat', label: 'Charleston' },
  { id: 'openhat', label: 'Charleston ouvert' },
  { id: 'tom', label: 'Tom' },
  { id: 'rim', label: 'Cercle' },
  { id: 'perc', label: 'Percussion' },
  { id: 'crash', label: 'Cymbale' },
] as const;

export type BeatInst = (typeof BEAT_INSTRUMENTS)[number]['id'];

export const BEAT_KITS = [
  { id: 'electro', label: 'Électro (808)' },
  { id: 'acoustic', label: 'Batterie' },
  { id: 'lofi', label: 'Lo-fi' },
  { id: 'chip', label: '8-bit' },
] as const;

export type BeatKit = (typeof BEAT_KITS)[number]['id'];

export interface BeatPattern {
  bpm: number;
  /** Décalage des pas pairs (0..0.6) pour un rythme plus « groovy ». */
  swing: number;
  kit: BeatKit;
  /** Volume (0..1) de chaque pas, 0 = silence. */
  rows: Record<BeatInst, number[]>;
  /** Basse : demi-ton (0..12) au-dessus de la tonique, ou null. */
  bass: (number | null)[];
  /** Tonique de la basse (note MIDI). */
  bassRoot: number;
  bassVolume: number;
}

const empty = () => Array(16).fill(0) as number[];
const steps = (s: string) => s.replace(/\s/g, '').split('').map((c) => (c === 'x' ? 1 : c === 'o' ? 0.55 : 0));

export function emptyBeat(): BeatPattern {
  return {
    bpm: 100, swing: 0, kit: 'electro',
    rows: Object.fromEntries(BEAT_INSTRUMENTS.map((i) => [i.id, empty()])) as Record<BeatInst, number[]>,
    bass: Array(16).fill(null), bassRoot: 36, bassVolume: 0.7,
  };
}

function pattern(bpm: number, kit: BeatKit, rows: Partial<Record<BeatInst, string>>, bass: string | null = null, swing = 0, bassRoot = 36): BeatPattern {
  const p = emptyBeat();
  p.bpm = bpm;
  p.kit = kit;
  p.swing = swing;
  p.bassRoot = bassRoot;
  for (const [k, v] of Object.entries(rows)) p.rows[k as BeatInst] = steps(v!);
  if (bass) p.bass = bass.split(' ').map((x) => (x === '.' ? null : Number(x)));
  return p;
}

export const BEAT_PRESETS: { id: string; name: string; make: () => BeatPattern }[] = [
  { id: 'hiphop', name: 'Hip-hop', make: () => pattern(90, 'electro', { kick: 'x... ..x. x... ....', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.xo' }, '0 . . . . . 0 . 3 . . . . . 5 .', 0.15) },
  { id: 'pop', name: 'Pop', make: () => pattern(110, 'acoustic', { kick: 'x... x... x... x...', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.x.', crash: 'x... .... .... ....' }, '0 . 0 . 5 . 5 . 7 . 7 . 3 . 5 .') },
  { id: 'house', name: 'House', make: () => pattern(124, 'electro', { kick: 'x... x... x... x...', clap: '.... x... .... x...', openhat: '..x. ..x. ..x. ..x.', hat: 'x.x. x.x. x.x. x.x.' }, '. . 0 . . . 0 . . . 0 . . . 7 .', 0, 41) },
  { id: 'trap', name: 'Trap', make: () => pattern(140, 'electro', { kick: 'x... .... ..x. ....', snare: '.... .... x... ....', hat: 'xxxx x.xx xxxx xxxx', perc: '.... ..o. .... .o..' }, '0 . . . . . . . 0 . . . . . 3 .', 0) },
  { id: 'rock', name: 'Rock', make: () => pattern(120, 'acoustic', { kick: 'x... ..x. x.x. ....', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.x.', crash: 'x... .... .... ....' }, '0 . 0 . 0 . 0 . 5 . 5 . 7 . 7 .') },
  { id: 'reggaeton', name: 'Reggaeton', make: () => pattern(95, 'electro', { kick: 'x... x... x... x...', snare: '...x ..x. ...x ..x.', hat: 'x.x. x.x. x.x. x.x.' }, '0 . . 0 . . 0 . 5 . . 5 . . 3 .') },
  { id: 'lofi', name: 'Lo-fi', make: () => pattern(80, 'lofi', { kick: 'x... ...x ..x. ....', snare: '.... x... .... x..o', hat: 'x.o. x.o. x.o. x.o.', rim: '.... .... ...o ....' }, '0 . . . 3 . . . 5 . . . 3 . . .', 0.25, 38) },
  { id: 'chip', name: 'Jeu vidéo', make: () => pattern(150, 'chip', { kick: 'x... x... x... x...', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. xxxx' }, '0 . 12 . 0 . 12 . 5 . 17 . 7 . 19 .', 0, 45) },
  { id: 'funk', name: 'Funk', make: () => pattern(105, 'acoustic', { kick: 'x..x ..x. .x.. x...', snare: '.... x..o .o.. x...', hat: 'xxxx xxxx xxxx xxxx' }, '0 . . 0 . . 7 . 10 . . 0 . 3 5 .', 0.1) },
  { id: 'empty', name: 'Vide', make: () => emptyBeat() },
];

const midiHz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function hit(k: K, kit: BeatKit, inst: BeatInst, t: number, vel: number, dest: AudioNode) {
  const g = vel;
  const o = { dest, g: undefined as number | undefined };
  switch (inst) {
    case 'kick':
      if (kit === 'electro') drums.kick808(k, t, { ...o, g: 0.95 * g, decay: 0.6 });
      else if (kit === 'chip') tone(k, { t, d: 0.18, w: 'square', f: [200, 50], g: 0.5 * g, dest, crush: 4 });
      else drums.kick(k, t, { ...o, g: 0.95 * g, tune: kit === 'lofi' ? 0.85 : 1 });
      break;
    case 'snare':
      if (kit === 'chip') tone(k, { t, d: 0.12, w: 'noise', g: 0.4 * g, dest, crush: 3 });
      else drums.snare(k, t, { ...o, g: 0.7 * g, tune: kit === 'electro' ? 1.1 : kit === 'lofi' ? 0.85 : 1 });
      break;
    case 'clap':
      drums.clap(k, t, { ...o, g: 0.7 * g });
      break;
    case 'hat':
      if (kit === 'chip') tone(k, { t, d: 0.03, w: 'noise', hp: 6000, g: 0.25 * g, dest, crush: 3 });
      else drums.hat(k, t, { ...o, g: 0.3 * g });
      break;
    case 'openhat':
      drums.hat(k, t, { ...o, g: 0.3 * g, open: true });
      break;
    case 'tom':
      drums.tom(k, t, { ...o, g: 0.7 * g });
      break;
    case 'rim':
      drums.rim(k, t, { ...o, g: 0.5 * g });
      break;
    case 'perc':
      if (kit === 'chip') tone(k, { t, d: 0.08, w: 'square', f: 1200, g: 0.2 * g, dest });
      else drums.conga(k, t, { ...o, g: 0.6 * g });
      break;
    case 'crash':
      drums.crash(k, t, { ...o, g: 0.4 * g });
      break;
  }
}

/** Calcule `bars` mesures du rythme. */
export async function renderBeat(p: BeatPattern, bars = 1, tail = true): Promise<AudioBuffer> {
  const step = 60 / p.bpm / 4;
  const len = bars * 16 * step + (tail ? 1 : 0);
  const ctx = new OfflineAudioContext(2, Math.ceil(len * SR), SR);
  const k = makeKit(ctx, len, 7);
  const bus =
    p.kit === 'lofi'
      ? chain(k, { lp: 3200, crush: 9, e: [1, 1], g: 0.9 }, 0, len)
      : p.kit === 'chip'
        ? chain(k, { crush: 5, e: [1, 1], g: 0.9 }, 0, len)
        : chain(k, { e: [1, 1], g: 0.9 }, 0, len);
  for (let b = 0; b < bars; b++) {
    for (let i = 0; i < 16; i++) {
      const t = (b * 16 + i) * step + (i % 2 ? p.swing * step * 0.5 : 0);
      for (const inst of BEAT_INSTRUMENTS) {
        const v = p.rows[inst.id][i];
        if (v > 0) hit(k, p.kit, inst.id, t, v, bus);
      }
      const n = p.bass[i];
      if (n !== null && n !== undefined && p.bassVolume > 0) {
        let dur = step;
        for (let j = i + 1; j < 16 && p.bass[j] === null; j++) dur += step;
        const f = midiHz(p.bassRoot + n);
        const w = p.kit === 'chip' ? 'triangle' : 'sawtooth';
        tone(k, { t, d: Math.min(dur, step * 4) * 0.95, w, f, lp: p.kit === 'chip' ? undefined : [900, 300], e: 'flat', a: 0.005, g: 0.35 * p.bassVolume, dest: bus });
        tone(k, { t, d: Math.min(dur, step * 4) * 0.95, f: f / 2, e: 'flat', a: 0.005, g: 0.3 * p.bassVolume, dest: bus });
      }
    }
  }
  if (p.kit === 'lofi') {
    // Craquements de vinyle.
    for (let t = 0; t < len; t += 0.05 + Math.random() * 0.3) tone(k, { t, d: 0.003, w: 'noise', hp: 1500, g: Math.random() * 0.08, dest: bus });
  }
  const buf = await ctx.startRendering();
  return finishBuffer(buf, 0.85);
}

export const beatStepDuration = (p: BeatPattern) => 60 / p.bpm / 4;
