// La bibliothèque de bruitages : chaque son est une « recette » de synthèse (aucun fichier enregistré).
// Les sons d'animaux et de voix sont stylisés : pour des enregistrements réels, voir la recherche Freesound.

import {
  SR, drums as D, gen as G, modal as M, note as N, play, pluck as P, scatter as S, tone as T,
  type ChainOpts, type Curve, type Env, type K,
} from './kit';

export interface SfxDef {
  id: string;
  name: string;
  cat: string;
  duration: number;
  tags: string;
  synth: (k: K) => void;
}

type R = [id: string, name: string, dur: number, tags: string, synth: (k: K) => void];

export const SFX_CATEGORIES: { id: string; icon: string }[] = [];
export const SFX: SfxDef[] = [];

function cat(name: string, icon: string, items: R[]) {
  SFX_CATEGORIES.push({ id: name, icon });
  for (const [id, n, duration, tags, synth] of items) SFX.push({ id, name: n, cat: name, duration, tags, synth });
}

// ---------- Briques réutilisées ----------

const wood = (k: K, t: number, f: number, g = 0.6, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, 0.1, 0.5], [2.57, 0.05, 0.25], [4.1, 0.03, 0.12]], g });
const metal = (k: K, t: number, f: number, d: number, g = 0.5, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, d, 0.4], [2.76, d * 0.8, 0.3], [5.4, d * 0.6, 0.2], [8.93, d * 0.4, 0.12], [13.3, d * 0.3, 0.08]], g });
const glass = (k: K, t: number, f: number, d: number, g = 0.4, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, d, 0.5], [2.32, d * 0.7, 0.25], [4.25, d * 0.5, 0.15], [6.63, d * 0.3, 0.08]], g });
const bell = (k: K, t: number, f: number, d: number, g = 0.5, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[0.5, d, 0.25], [1, d * 0.8, 0.5], [1.2, d * 0.6, 0.25], [1.5, d * 0.5, 0.2], [2, d * 0.45, 0.2], [2.5, d * 0.3, 0.1], [3, d * 0.25, 0.08], [4.2, d * 0.15, 0.05]], g });
const chime = (k: K, t: number, f: number, d = 1.2, g = 0.4, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, d, 0.5], [2.4, d * 0.5, 0.15], [3, d * 0.35, 0.1]], g });
const marimba = (k: K, t: number, f: number, d = 0.6, g = 0.5, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, d, 0.6], [4, d * 0.25, 0.12], [9.9, d * 0.08, 0.04]], g });
const xylo = (k: K, t: number, f: number, g = 0.5, o: ChainOpts = {}) => {
  M(k, { ...o, t, f, parts: [[1, 0.45, 0.5], [3, 0.12, 0.15], [6.2, 0.05, 0.06]], g });
  T(k, { t, d: 0.01, w: 'noise', bp: 3000, g: g * 0.2 });
};
const mbox = (k: K, t: number, f: number, d = 1.5, g = 0.4, o: ChainOpts = {}) =>
  M(k, { ...o, t, f, parts: [[1, d, 0.5], [4.1, d * 0.3, 0.12], [8.6, d * 0.12, 0.05]], g });
const piano = (k: K, t: number, f: number, d = 2, g = 0.5, o: ChainOpts = {}) => {
  M(k, { ...o, t, f, parts: [[1, d, 0.5], [2, d * 0.6, 0.3], [3, d * 0.4, 0.15], [4, d * 0.3, 0.08], [5, d * 0.2, 0.05], [6, d * 0.15, 0.03]], g });
  T(k, { t, d: 0.03, w: 'noise', lp: 2000, g: g * 0.08 });
};
const epiano = (k: K, t: number, f: number, d = 2, g = 0.4, o: ChainOpts = {}) =>
  T(k, { ...o, t, d, f, fm: [1, 0.25], g, e: 'exp', a: 0.003 });
const brass = (k: K, t: number, f: number, d: number, g = 0.25, o: Partial<Parameters<typeof T>[1]> = {}) =>
  T(k, { ...o, t, d, w: 'sawtooth', f, det: 6, lp: [f * 1.5, f * 6, f * 3.5], q: 0.8, a: 0.04, e: o.e ?? 'flat', g });
const strings = (k: K, t: number, f: number, d: number, g = 0.15, o: ChainOpts = {}) =>
  T(k, { ...o, t, d, w: 'sawtooth', f, det: 12, vib: [5.5, 0.08], lp: 3500, e: o.e ?? 'pad', a: Math.min(0.3, d * 0.3), g });
const chirp = (k: K, t: number, f0: number, f1: number, d: number, g = 0.3, pan = 0) => {
  T(k, { t, d, f: [f0, f1], e: [0, 1, 0.6, 0], g, pan });
  T(k, { t, d, f: [f0 * 2, f1 * 2], e: [0, 1, 0.6, 0], g: g * 0.12, pan });
};
const whoosh = (k: K, t: number, d: number, f0: number, f1: number, g = 0.9, q = 1.4, pan: Curve = [-0.7, 0.7]) =>
  T(k, { t, d, w: 'noise', bp: [f0, f1, f0 * 1.5], q, e: [0, 0.5, 1, 0.35, 0], g, pan });
const thud = (k: K, t: number, g = 0.9, f = 100) => {
  T(k, { t, d: 0.35, f: [f, f * 0.45], g });
  T(k, { t, d: 0.15, w: 'noise', lp: 500, g: g * 0.5 });
};
const click = (k: K, t: number, f = 3000, g = 0.6) => T(k, { t, d: 0.015, w: 'noise', bp: f, q: 2, g, a: 0.0005 });
const boom = (k: K, t: number, g = 1, rev = 0.3) => {
  T(k, { t, d: 2, f: [80, 28], g, rev });
  T(k, { t, d: 0.6, w: 'brown', lp: [1500, 100], g: g * 0.6, rev });
  T(k, { t, d: 0.04, w: 'noise', lp: 4000, g: g * 0.5 });
};
const clap1 = (k: K, t: number, g = 0.3) =>
  T(k, { t, d: k.r(0.02, 0.06), w: 'noise', bp: k.r(800, 2400), q: k.r(0.8, 2), g: k.r(g * 0.5, g * 1.3), a: 0.001, pan: k.r(-0.8, 0.8) });

const VOWELS: Record<string, [number, number, number]> = {
  a: [800, 1200, 2800], e: [500, 1700, 2500], i: [300, 2200, 3000], o: [500, 850, 2600], u: [320, 750, 2400], m: [250, 1000, 2200],
};
const cv = (a: number[]): Curve => (a.length === 1 ? a[0] : a);
function voice(k: K, o: { t: number; d: number; f: Curve; v: string; g?: number; vib?: [number, number]; pan?: number; rev?: number; e?: Env; a?: number; dist?: number }) {
  const vs = o.v.split('');
  const fm = [0, 1, 2].map((j) => cv(vs.map((v) => VOWELS[v][j])));
  T(k, {
    t: o.t, d: o.d, w: 'sawtooth', f: o.f, vib: o.vib ?? [5, 0.12], dist: o.dist,
    fmts: [[fm[0], 5, 3], [fm[1], 7, 2], [fm[2], 9, 0.8]],
    g: o.g ?? 0.2, e: o.e ?? [0, 1, 1, 0.7, 0], a: o.a, pan: o.pan, rev: o.rev,
  });
}
function step(k: K, t: number, surface: 'hard' | 'wood' | 'grass' | 'gravel' | 'snow' | 'heels', g = 0.6) {
  const p = k.r(-0.15, 0.15);
  switch (surface) {
    case 'hard':
      T(k, { t, d: 0.09, f: [k.r(90, 110), 50], g: g * 0.8, pan: p });
      T(k, { t: t + 0.01, d: 0.06, w: 'noise', bp: k.r(1500, 2500), q: 0.8, g: g * 0.5, pan: p });
      break;
    case 'wood':
      wood(k, t, k.r(140, 180), g * 0.8, { pan: p });
      T(k, { t: t + 0.01, d: 0.05, w: 'noise', bp: 1200, g: g * 0.4, pan: p });
      break;
    case 'grass':
      T(k, { t, d: 0.18, w: 'noise', bp: k.r(2500, 4000), q: 0.6, a: 0.03, e: 'lin', g: g * 0.5, pan: p });
      break;
    case 'gravel':
      S(k, t, 0.16, 90, (tt) => T(k, { t: tt, d: 0.012, w: 'noise', bp: k.r(1500, 5000), q: 1.5, g: k.r(0.1, 0.4) * g, pan: p }));
      T(k, { t, d: 0.08, f: [90, 50], g: g * 0.4 });
      break;
    case 'snow':
      S(k, t, 0.2, 70, (tt) => T(k, { t: tt, d: 0.02, w: 'noise', lp: 2500, bp: k.r(600, 1500), q: 1, g: k.r(0.15, 0.4) * g, pan: p }));
      break;
    case 'heels':
      T(k, { t, d: 0.04, w: 'noise', bp: 3000, q: 2, g, pan: p });
      M(k, { t, f: k.r(1700, 1900), parts: [[1, 0.06, 0.4], [2.3, 0.03, 0.1]], g: g * 0.5, pan: p });
      break;
  }
}
function heartbeat(k: K, t: number, g = 0.9, rev = 0) {
  T(k, { t, d: 0.16, f: [70, 40], g, rev });
  T(k, { t: t + 0.22, d: 0.2, f: [60, 35], g: g * 0.8, rev });
}
function breath(k: K, t: number, inD: number, outD: number, f = 1, g = 0.3, rev = 0) {
  T(k, { t, d: inD, w: 'noise', bp: [900 * f, 1500 * f], q: 0.7, e: 'pad', g, rev });
  T(k, { t: t + inD + 0.15, d: outD, w: 'noise', bp: [1300 * f, 700 * f], q: 0.7, e: 'pad', g: g * 1.1, rev });
}
function cricket(k: K, t0: number, d: number, f = 4600, g = 0.2, pan = 0.2, period = 0.9) {
  for (let t = t0; t < t0 + d - 0.2; t += period * k.r(0.9, 1.1)) T(k, { t, d: 0.18, f, trem: [32, 1], e: 'flat', g, pan });
}
function birdPhrase(k: K, t0: number, g = 0.3, pan = 0, base = 3000) {
  const n = 3 + Math.floor(k.rnd() * 6);
  let t = t0;
  for (let j = 0; j < n; j++) {
    chirp(k, t, k.r(base * 0.9, base * 1.4), k.r(base * 1.1, base * 1.8), k.r(0.04, 0.12), g, pan);
    t += k.r(0.08, 0.2);
  }
  if (k.rnd() < 0.5) T(k, { t, d: k.r(0.2, 0.5), f: base * 1.25, vib: [k.r(25, 40), 2], e: [0, 1, 0.5, 0], g: g * 0.6, pan });
}
function crowd(k: K, t: number, d: number, g = 0.5, voices = 14, vowels = ['a', 'o', 'e'], fMin = 160, fMax = 380, env: Env = [0, 1, 0.9, 0.7, 0]) {
  T(k, { t, d, w: 'pink', bp: 1200, q: 0.5, e: env, g, trem: [3, 0.3] });
  for (let i = 0; i < voices; i++) {
    const f = k.r(fMin, fMax);
    const st = t + k.r(0, d * 0.15);
    voice(k, { t: st, d: k.r(d * 0.5, d * 0.95), f: [f, f * k.r(1.05, 1.2), f * k.r(0.85, 1)], v: k.pick(vowels), g: g * 0.08, vib: [k.r(4, 7), 0.3], pan: k.r(-0.9, 0.9) });
  }
}
/** Une personne qui parle (syllabes, intonation, voyelles qui changent) : une seule voix pour toute la durée. */
function speaker(k: K, t0: number, d: number, g: number, pan: number, fLo = 100, fHi = 240, syl = 5) {
  const ns = Math.max(4, Math.round(d * syl));
  const f: number[] = [];
  const f1: number[] = [];
  const f2: number[] = [];
  const f3: number[] = [];
  const e: number[] = [0];
  let base = k.r(fLo, fHi);
  for (let i = 0; i < ns; i++) {
    base = Math.min(fHi, Math.max(fLo, base * k.r(0.88, 1.12)));
    f.push(base);
    const v = VOWELS[k.pick(['a', 'e', 'i', 'o', 'u'])];
    f1.push(v[0]);
    f2.push(v[1]);
    f3.push(v[2]);
    e.push(k.rnd() < 0.2 ? 0 : k.r(0.4, 1), 0.05);
  }
  e.push(0);
  T(k, { t: t0, d, w: 'sawtooth', f, vib: [5, 0.05], fmts: [[f1, 5, 3], [f2, 7, 2], [f3, 9, 0.8]], e, g, pan, lp: 3500 });
}
function murmur(k: K, t0: number, d: number, people = 6, g = 0.05, fLo = 100, fHi = 240) {
  T(k, { t: t0, d, w: 'pink', bp: 500, q: 0.6, e: 'pad', a: 0.8, g: g * 3 });
  for (let i = 0; i < people; i++) speaker(k, t0, d, g * k.r(0.5, 1), k.r(-0.9, 0.9), fLo, fHi, k.r(4, 6));
}
function laugh(k: K, t: number, n: number, f0: number, g = 0.2, pan = 0) {
  let tt = t;
  for (let j = 0; j < n; j++) {
    const f = f0 * (1 - j * 0.025) * k.r(0.97, 1.05);
    T(k, { t: tt, d: 0.05, w: 'noise', bp: 1600, q: 1, g: g * 0.35, pan });
    voice(k, { t: tt + 0.03, d: 0.11, f: [f * 1.08, f], v: 'a', g, pan, e: [0, 1, 0.5, 0] });
    tt += k.r(0.16, 0.22);
  }
}
function engine(k: K, o: { t?: number; d: number; f: Curve; lp: Curve; g?: number; e?: Env; pan?: Curve; dist?: number }) {
  T(k, { t: o.t, d: o.d, w: 'sawtooth', f: o.f, lp: o.lp, dist: o.dist ?? 0.35, e: o.e ?? 'pad', g: o.g ?? 0.5, pan: o.pan });
  T(k, { t: o.t, d: o.d, w: 'square', f: typeof o.f === 'number' ? o.f / 2 : o.f.map((x) => x / 2), lp: 300, e: o.e ?? 'pad', g: (o.g ?? 0.5) * 0.4, pan: o.pan });
}
function creak(k: K, t: number, d: number, g = 0.4, rev = 0, base = 50) {
  let phase = 0;
  let env = 0;
  const r = () => k.rnd();
  const wob1 = k.r(0.5, 1.5);
  const wob2 = k.r(2, 4);
  G(k, {
    t, d, g, rev, e: [0, 1, 1, 0.8, 0], a: 0.05,
    fmts: [[800, 8, 1], [1600, 10, 0.6], [2600, 12, 0.3]],
    fn: (_i, time) => {
      const f = base + base * 1.2 * (0.5 + 0.5 * Math.sin(time * wob1 * 6.283)) + base * 0.4 * Math.sin(time * wob2 * 6.283) + (r() - 0.5) * 8;
      phase += f / 44100;
      if (phase >= 1) {
        phase -= 1;
        env = 1;
      }
      env *= 0.985;
      return env * (r() * 0.4 + 0.6);
    },
  });
}
/** Bruit « échantillonné-bloqué » façon console 8 bits. */
function noise8(k: K, t: number, d: number, g = 0.5, hold0 = 4, hold1 = 60) {
  let v = 0;
  let c = 0;
  const n = d * 44100;
  G(k, {
    t, d, g, e: 'exp', a: 0.001,
    fn: (i, _t, r) => {
      const hold = hold0 + (hold1 - hold0) * (i / n);
      if (c++ >= hold) {
        c = 0;
        v = r() > 0.5 ? 1 : -1;
      }
      return v;
    },
  });
}
/** Gouttes calculées directement (beaucoup plus rapide que des centaines d'oscillateurs). */
function fastDrops(k: K, t0: number, d: number, rate: Curve, lo: number, hi: number, g: number, pan = 0, len = 0.02) {
  const n = Math.ceil(d * SR);
  const data = new Float32Array(n);
  S(k, 0, d, rate, (t) => {
    const i0 = Math.floor(t * SR);
    const f0 = k.r(lo, hi);
    const f1 = f0 * k.r(0.4, 0.7);
    const L = Math.floor(len * k.r(0.7, 1.3) * SR);
    const amp = k.r(0.2, 1);
    let ph = 0;
    for (let j = 0; j < L && i0 + j < n; j++) {
      const x = j / L;
      ph += (f0 + (f1 - f0) * x) / SR;
      data[i0 + j] += amp * Math.sin(6.2832 * ph) * Math.exp(-x * 5);
    }
  });
  play(k, data, { t: t0, g, pan, e: 'flat', a: 0.001 });
}
/** Crépitements / clics de bruit calculés directement, filtrés ensemble. */
function fastClicks(k: K, t0: number, d: number, rate: Curve, g: number, o: ChainOpts & { len?: [number, number] } = {}) {
  const n = Math.ceil(d * SR);
  const data = new Float32Array(n);
  const [l0, l1] = o.len ?? [0.002, 0.012];
  S(k, 0, d, rate, (t) => {
    const i0 = Math.floor(t * SR);
    const L = Math.floor(k.r(l0, l1) * SR);
    const amp = k.r(0.15, 1);
    for (let j = 0; j < L && i0 + j < n; j++) data[i0 + j] += amp * (k.rnd() * 2 - 1) * Math.exp((-j / L) * 4);
  });
  play(k, data, { e: 'flat', a: 0.001, ...o, t: t0, g });
}
function rain(k: K, d: number, g = 0.45, drops = 60, lp = 7000) {
  T(k, { d, w: 'pink', lp, hp: 500, e: 'pad', a: 0.6, g });
  T(k, { d, w: 'noise', hp: 6000, e: 'pad', a: 0.6, g: g * 0.12 });
  fastDrops(k, 0, d, drops / 2, 2000, 5000, g * 0.35, -0.6);
  fastDrops(k, 0, d, drops / 2, 2000, 5000, g * 0.35, 0.6);
}
function fire(k: K, d: number, g = 0.4) {
  T(k, { d, w: 'brown', lp: 500, e: 'pad', a: 0.5, g });
  fastClicks(k, 0, d, 14, 0.5, { hp: 1200, len: [0.003, 0.02] });
  S(k, 0, d, 1.5, (t) => {
    T(k, { t, d: 0.05, w: 'noise', lp: 2000, g: 0.35 });
    T(k, { t, d: 0.04, f: [300, 120], g: 0.2 });
  });
  T(k, { d, w: 'noise', hp: 5000, e: 'pad', g: g * 0.05 });
}
function waves(k: K, d: number, g = 0.7) {
  for (let t = -1; t < d; t += k.r(3.8, 5)) {
    const p = k.r(-0.5, 0.5);
    T(k, { t: Math.max(0, t), d: 5, w: 'pink', lp: [400, 2500, 600], hp: 100, e: [0, 0.3, 1, 0.5, 0.2, 0], g, pan: [p, -p] });
  }
  T(k, { d, w: 'brown', lp: 300, e: 'pad', a: 0.5, g: 0.25 });
}
function bubbles(k: K, t: number, d: number, rate: Curve = 15, g = 0.25, lo = 250, hi = 600) {
  S(k, t, d, rate, (tt) => T(k, { t: tt, d: k.r(0.03, 0.08), f: [k.r(lo, hi), k.r(hi * 1.2, hi * 2.6)], g: k.r(g * 0.4, g), pan: k.r(-0.6, 0.6) }));
}
function dtmf(k: K, t: number, digit: string, d = 0.1) {
  const rows = [697, 770, 852, 941];
  const cols = [1209, 1336, 1477];
  const keys = '123456789*0#';
  const i = Math.max(0, keys.indexOf(digit));
  T(k, { t, d, f: rows[Math.floor(i / 3)], e: 'flat', g: 0.2 });
  T(k, { t, d, f: cols[i % 3], e: 'flat', g: 0.2 });
}
function siren(k: K, d: number, f: number[], g = 0.3) {
  T(k, { d, w: 'sawtooth', f, flin: true, lp: 2800, e: 'flat', a: 0.05, g });
  T(k, { d, w: 'square', f: f.map((x) => x * 1.002), flin: true, lp: 1800, e: 'flat', a: 0.05, g: g * 0.4 });
}
function honk(k: K, t: number, d: number, fs: number[], g = 0.35, dist = 0.5, bp = 1200) {
  for (const f of fs) T(k, { t, d, w: 'sawtooth', f: [f, f * 0.995], det: 8, bp, q: 0.8, dist, e: 'flat', a: 0.015, g: g / Math.sqrt(fs.length) });
}
const PENTA = [N('C5'), N('D5'), N('E5'), N('G5'), N('A5'), N('C6'), N('D6'), N('E6'), N('G6'), N('A6')];
const chord = (names: string) => names.split(' ').map(N);

// ---------- Catalogue ----------

cat('Transitions', '💨', [
  ['whoosh', 'Whoosh', 1, 'passage rapide vent swoosh transition', (k) => whoosh(k, 0, k.v(0.9), k.v(300), 3500)],
  ['swoosh', 'Swoosh rapide', 0.45, 'rapide vif swish passage', (k) => whoosh(k, 0, k.v(0.4), 800, k.v(6000), 0.9, 2)],
  ['whoosh-deep', 'Whoosh grave', 1.5, 'cinéma lourd profond passage', (k) => {
    T(k, { d: 1.3, w: 'noise', lp: [150, k.v(1200), 150], e: [0, 0.6, 1, 0.3, 0], g: 0.9, pan: [-0.5, 0.5] });
    T(k, { d: 1.2, f: [70, 45], e: [0, 0.8, 1, 0.2, 0], g: 0.4 });
  }],
  ['whoosh-double', 'Double whoosh', 1, 'deux passages aller retour', (k) => { whoosh(k, 0, 0.45, 500, 4000); whoosh(k, 0.32, 0.55, 400, 3500, 0.9, 1.4, [0.7, -0.7]); }],
  ['swish', "Fouet d'air", 0.3, 'swish léger rapide coup de vent', (k) => T(k, { d: 0.25, w: 'noise', hp: 2500, bp: [3000, k.v(8000), 4000], q: 1, e: [0, 1, 0.3, 0], g: 0.8 })],
  ['reverse-whoosh', 'Aspiration', 1.25, 'inverse reverse aspire whoosh', (k) => {
    T(k, { d: 1.2, w: 'noise', bp: [400, k.v(5000)], q: 1.5, e: 'swell', g: 0.8, pan: [0.6, -0.6] });
    T(k, { d: 1.2, f: [100, 300], e: 'swell', g: 0.15 });
  }],
  ['riser', 'Montée (riser)', 3, 'tension monte suspense build up', (k) => {
    T(k, { d: 2.9, w: 'noise', hp: [200, 8000], e: 'swell', g: 0.5, rev: 0.3 });
    T(k, { d: 2.9, w: 'sawtooth', f: [110, k.v(880)], det: 14, lp: [400, 6000], e: 'swell', g: 0.2, rev: 0.3 });
  }],
  ['riser-long', 'Montée longue (tension)', 6, 'riser tension longue suspense build', (k) => {
    for (let i = 0; i < 4; i++) T(k, { d: 5.9, w: 'sawtooth', f: [55 * 2 ** i, 55 * 2 ** (i + 1)], det: 10, lp: [300, 5000], e: 'swell', g: 0.12, rev: 0.4 });
    T(k, { d: 5.9, w: 'noise', hp: [300, 9000], e: 'swell', g: 0.4, rev: 0.4 });
  }],
  ['downlifter', 'Descente', 2.2, 'downlifter descente chute retombée', (k) => {
    T(k, { d: 2, w: 'noise', lp: [9000, 200], a: 0.05, g: 0.5 });
    T(k, { d: 2, w: 'sawtooth', f: [k.v(880), 80], a: 0.05, g: 0.12 });
  }],
  ['sub-drop', 'Sub drop', 2.5, 'basse grave chute drop boom', (k) => {
    T(k, { d: 2.4, f: [k.v(100), 30], g: 1, hold: 0.3, dist: 0.2 });
    T(k, { d: 0.3, w: 'noise', lp: 400, g: 0.3 });
  }],
  ['whoosh-hit', 'Whoosh + impact', 2.2, 'whoosh impact coup transition', (k) => { whoosh(k, 0, 0.8, 300, 3000, 0.8); boom(k, 0.72, 0.9); }],
  ['zoom-in', 'Zoom avant', 0.8, 'zoom avant rapprochement', (k) => {
    T(k, { d: 0.75, w: 'sawtooth', f: [150, k.v(1400)], lp: [600, 5000], det: 20, e: 'swell', g: 0.3 });
    T(k, { d: 0.75, w: 'noise', bp: [800, 6000], e: 'swell', g: 0.5 });
  }],
  ['zoom-out', 'Zoom arrière', 0.8, 'zoom arrière éloignement', (k) => {
    T(k, { d: 0.75, w: 'sawtooth', f: [k.v(1400), 150], lp: [5000, 600], det: 20, a: 0.02, g: 0.3 });
    T(k, { d: 0.75, w: 'noise', bp: [6000, 800], a: 0.02, g: 0.5 });
  }],
  ['swipe', 'Glissement', 0.25, 'swipe glisser balayage', (k) => T(k, { d: 0.2, w: 'noise', bp: [1500, k.v(4000)], q: 2, e: [0, 1, 0.4, 0], g: 0.8, pan: [-0.5, 0.5] })],
  ['tape-stop', 'Arrêt de cassette', 1, 'tape stop ralenti arrêt musique coupure', (k) => {
    T(k, { d: 0.9, w: 'sawtooth', f: [220, 25], lp: [3000, 200], det: 8, e: [1, 1, 0.8, 0], g: 0.4 });
    T(k, { d: 0.9, w: 'square', f: [110, 12], lp: [1500, 100], e: [1, 1, 0.8, 0], g: 0.25 });
  }],
  ['tape-start', 'Démarrage cassette', 1, 'tape start accélère démarre', (k) => {
    T(k, { d: 0.9, w: 'sawtooth', f: [25, 220], lp: [200, 3000], det: 8, e: [0, 0.8, 1, 1], g: 0.4 });
    T(k, { d: 0.9, w: 'square', f: [12, 110], lp: [100, 1500], e: [0, 0.8, 1, 1], g: 0.25 });
  }],
  ['rewind', 'Rembobinage', 1.5, 'rewind retour arrière vinyle cassette', (k) => {
    S(k, 0, 1.4, 14, (t) => T(k, { t, d: 0.08, w: 'sawtooth', f: [k.r(400, 900), k.r(1500, 3000)], lp: 4000, g: 0.15 }));
    T(k, { d: 1.4, w: 'noise', bp: [1000, 3000], e: 'flat', trem: [14, 0.8], g: 0.25 });
  }],
  ['glitch', 'Glitch', 0.8, 'bug numérique erreur parasites', (k) => {
    S(k, 0, 0.75, 16, (t) => T(k, { t, d: k.r(0.02, 0.06), w: 'square', f: k.r(80, 1200), e: 'flat', crush: 3, g: 0.2 }));
    S(k, 0, 0.75, 6, (t) => T(k, { t, d: k.r(0.02, 0.05), w: 'noise', e: 'flat', g: 0.3, crush: 2 }));
  }],
  ['reverse-cymbal', 'Cymbale inversée', 2.5, 'reverse cymbal montée inverse', (k) => {
    T(k, { d: 2.4, w: 'noise', hp: [3000, 6000], lp: 14000, e: 'swell', g: 0.5 });
    T(k, { d: 2.4, f: 2200, w: 'square', hp: 4000, trem: [30, 0.5], e: 'swell', g: 0.06 });
  }],
  ['flash', 'Flash lumineux', 1, 'flash photo lumière éclair blanc', (k) => {
    T(k, { d: 0.5, f: [800, 6000], e: 'swell', g: 0.2 });
    T(k, { t: 0.5, d: 0.5, w: 'noise', hp: 3000, g: 0.6 });
    T(k, { t: 0.5, d: 0.4, f: 3000, g: 0.1 });
  }],
  ['transition-boom', 'Transition cinématique', 2.8, 'cinéma bande annonce montée boom', (k) => {
    T(k, { d: 1.25, w: 'noise', hp: [500, 6000], e: 'swell', g: 0.5 });
    T(k, { d: 1.25, w: 'sawtooth', f: [60, 240], det: 15, lp: [300, 3000], e: 'swell', g: 0.15 });
    k.revSize = 2.5;
    boom(k, 1.25, 1, 0.5);
  }],
  ['stutter', 'Bégaiement (stutter)', 0.7, 'stutter répétition hachée', (k) => {
    [0, 0.12, 0.22, 0.3, 0.36, 0.41, 0.45, 0.48, 0.5].forEach((t, i) => T(k, { t, d: 0.04, w: 'noise', bp: 1500 + i * 300, q: 1.5, e: 'flat', g: 0.6 }));
  }],
  ['shimmer-transition', 'Scintillement de transition', 1.6, 'brillant magique transition douce', (k) => {
    PENTA.slice(3).forEach((f, i) => T(k, { t: i * 0.06, d: 0.9, f: f * 2, g: 0.08, rev: 0.5, pan: (i % 2 ? 1 : -1) * 0.5 }));
    T(k, { d: 1.2, w: 'noise', hp: 6000, e: [0, 1, 0.3, 0], g: 0.15 });
  }],
]);

cat('Impacts', '💥', [
  ['impact', 'Impact', 1.6, 'coup choc frappe', (k) => {
    T(k, { d: 1.5, f: [k.v(120), 35], g: 0.95, a: 0.005, rev: 0.2 });
    T(k, { d: 0.5, w: 'noise', lp: [3000, 200], a: 0.003, g: 0.7 });
  }],
  ['boom', 'Boum grave', 2.2, 'boom basse explosion grave', (k) => {
    T(k, { d: 2.1, f: [k.v(80), 28], g: 1, a: 0.01 });
    T(k, { d: 0.6, w: 'triangle', f: [160, 40], g: 0.3, a: 0.01 });
  }],
  ['punch', 'Coup de poing', 0.45, 'baston combat frappe', (k) => {
    T(k, { d: 0.3, f: [k.v(180), 50], g: 0.9, a: 0.002 });
    T(k, { d: 0.15, w: 'noise', bp: [1500, 600], g: 0.8, a: 0.002, q: 1 });
  }],
  ['punch-heavy', 'Coup de poing puissant', 0.8, 'baston combat frappe fort', (k) => {
    T(k, { d: 0.5, f: [150, 45], g: 1, dist: 0.3 });
    T(k, { d: 0.2, w: 'noise', bp: [1200, 400], g: 0.9 });
    T(k, { d: 0.3, w: 'noise', lp: 300, g: 0.5 });
  }],
  ['kick-hit', 'Coup de pied', 0.7, 'baston combat pied', (k) => {
    T(k, { d: 0.15, w: 'noise', hp: 2000, bp: [2000, 6000], e: [0, 1, 0], g: 0.5 });
    T(k, { t: 0.12, d: 0.35, f: [160, 50], g: 0.9 });
    T(k, { t: 0.12, d: 0.12, w: 'noise', bp: 1000, g: 0.7 });
  }],
  ['slap', 'Gifle', 0.45, 'claque baffe', (k) => {
    T(k, { d: 0.12, w: 'noise', bp: k.v(2500), q: 0.8, g: 1, a: 0.001 });
    T(k, { d: 0.06, f: [500, 250], g: 0.3 });
    T(k, { d: 0.2, w: 'noise', hp: 4000, g: 0.2, rev: 0.15 });
  }],
  ['thud', 'Bruit sourd', 0.5, 'chute lourd sourd thud', (k) => thud(k, 0, 1, k.v(100))],
  ['trailer-hit', 'Impact bande-annonce', 4, 'trailer cinéma épique coup', (k) => {
    k.revSize = 3.5;
    T(k, { d: 3.5, f: [55, 28], g: 1, hold: 0.2, dist: 0.2 });
    T(k, { d: 1.5, w: 'noise', lp: [5000, 80], g: 0.8, rev: 0.7 });
    metal(k, 0, k.v(110), 3, 0.35, { rev: 0.6 });
    T(k, { d: 2, w: 'sawtooth', f: 55, det: 15, lp: [800, 100], g: 0.3 });
  }],
  ['braam', 'Braam', 3.5, 'cinéma cuivres grave inception bande annonce', (k) => {
    for (const f of chord('A1 E2 A2 C3')) T(k, { d: 3.2, w: 'sawtooth', f: k.v(f, 0.01), det: 12, lp: [200, 1400, 400], e: [0, 1, 0.9, 0.7, 0], a: 0.04, g: 0.25, dist: 0.35, rev: 0.4 });
    T(k, { d: 3, f: 55, e: [0, 1, 0.8, 0], g: 0.5 });
  }],
  ['metal-hit', 'Impact métallique', 2.5, 'métal frappe tôle', (k) => { metal(k, 0, k.v(310), 2.2, 0.6); click(k, 0, 2500, 0.5); }],
  ['wood-hit', 'Coup sur bois', 0.5, 'bois frappe toc', (k) => { wood(k, 0, k.v(420), 0.8); click(k, 0, 1500, 0.4); }],
  ['glass-break', 'Verre brisé', 2, 'casse vitre bris éclats', (k) => {
    T(k, { d: 0.35, w: 'noise', hp: 2500, g: 0.9, a: 0.001 });
    S(k, 0.02, 1.2, [80, 10], (t) => glass(k, t, k.r(2500, 6000), k.r(0.1, 0.5), k.r(0.05, 0.2), { pan: k.r(-0.7, 0.7) }));
    T(k, { d: 0.8, w: 'noise', bp: 5000, g: 0.2, rev: 0.2 });
  }],
  ['explosion', 'Explosion', 4, 'boum déflagration bombe', (k) => {
    k.revSize = 3;
    T(k, { d: 3.8, w: 'brown', lp: [3000, 150], g: 1, a: 0.003, rev: 0.4 });
    T(k, { d: 2.5, f: [k.v(60), 22], g: 0.8 });
    T(k, { d: 0.6, w: 'noise', lp: [6000, 500], g: 0.7, a: 0.001 });
    S(k, 0.05, 2, [40, 2], (t) => T(k, { t, d: 0.02, w: 'noise', bp: k.r(500, 3000), g: k.r(0.05, 0.25), pan: k.r(-0.8, 0.8) }));
  }],
  ['explosion-far', 'Explosion lointaine', 4, 'boum loin distance', (k) => {
    k.revSize = 3;
    T(k, { d: 3.5, w: 'brown', lp: [800, 100], g: 0.9, a: 0.02, rev: 0.6 });
    T(k, { d: 3, f: [45, 20], g: 0.6, a: 0.02 });
  }],
  ['body-fall', 'Chute (corps)', 0.8, 'tombe chute sol', (k) => {
    thud(k, 0, 1);
    T(k, { d: 0.25, w: 'noise', bp: 1200, a: 0.02, g: 0.3 });
    thud(k, 0.15, 0.5, 80);
  }],
  ['whip', 'Coup de fouet', 0.6, 'fouet claquement', (k) => {
    T(k, { d: 0.25, w: 'noise', bp: [500, 3000], e: [0, 0.6, 1], g: 0.4 });
    T(k, { t: 0.25, d: 0.03, w: 'noise', hp: 3000, g: 1, a: 0.001 });
    T(k, { t: 0.25, d: 0.05, f: [4000, 900], g: 0.3 });
  }],
  ['hammer', 'Coup de marteau', 1.2, 'marteau clou métal', (k) => { metal(k, 0, k.v(520), 1, 0.45); thud(k, 0, 0.6, 150); }],
  ['808-hit', 'Impact basse 808', 2, 'basse 808 grave', (k) => D.kick808(k, 0, { decay: 1.8, g: 1 })],
  ['stomp', 'Pas de géant', 1.8, 'stomp géant écrase lourd', (k) => {
    T(k, { d: 1.6, f: [70, 30], g: 1, rev: 0.5 });
    T(k, { d: 0.6, w: 'brown', lp: 300, g: 0.6, rev: 0.4 });
  }],
  ['sword-draw', 'Épée qui sort du fourreau', 1.4, 'épée lame métal dégainer', (k) => {
    T(k, { d: 0.6, w: 'noise', bp: [2000, 6000], q: 4, e: 'lin', a: 0.3, g: 0.4 });
    metal(k, 0.55, k.v(1200), 0.8, 0.3);
  }],
  ['sword-clash', "Choc d'épées", 1.5, 'épée lame combat métal', (k) => {
    metal(k, 0, k.v(800), 1.2, 0.6);
    metal(k, 0, k.v(1130), 1, 0.4);
    T(k, { d: 0.08, w: 'noise', hp: 3000, g: 0.7 });
  }],
  ['gunshot', 'Coup de feu (film)', 2, 'tir pistolet arme film', (k) => {
    k.revSize = 2;
    T(k, { d: 0.25, w: 'noise', lp: [8000, 1000], g: 1, a: 0.0005, rev: 0.5 });
    T(k, { d: 0.15, f: [k.v(300), 60], g: 0.8 });
    T(k, { d: 1.5, w: 'brown', lp: 600, g: 0.4, rev: 0.5 });
  }],
]);

cat('Cartoon', '🤪', [
  ['boing', 'Boing', 1, 'ressort rebond drôle', (k) => {
    T(k, { d: 0.9, w: 'triangle', f: [k.v(180), 520], vib: [16, 1.8], trem: [16, 0.6], g: 0.6 });
    T(k, { d: 0.9, f: [90, 260], vib: [16, 1.8], g: 0.3 });
  }],
  ['spring', 'Ressort', 0.8, 'ressort vibration drôle', (k) => T(k, { d: 0.7, f: k.v(380), vib: [24, 3], fm: [1.41, 1.5], g: 0.5 })],
  ['slide-up', 'Sifflet montant', 0.9, 'coulisse monte flûte', (k) => T(k, { d: 0.8, f: [500, k.v(2000)], vib: [6, 0.3], e: 'flat', a: 0.05, g: 0.45 })],
  ['slide-down', 'Sifflet descendant', 0.9, 'coulisse descend flûte', (k) => T(k, { d: 0.8, f: [k.v(2000), 450], vib: [6, 0.3], e: 'flat', a: 0.05, g: 0.45 })],
  ['bomb-fall', 'Bombe qui tombe', 3.2, 'chute sifflement bombe', (k) => {
    T(k, { d: 2.2, f: [k.v(2600), 500], vib: [5, 0.15], e: [0, 0.6, 0.8, 1, 1, 0], g: 0.4 });
    T(k, { t: 2.2, d: 0.9, w: 'brown', lp: [2000, 150], g: 0.9 });
    T(k, { t: 2.2, d: 0.9, f: [60, 25], g: 0.6 });
  }],
  ['bonk', 'Bonk', 0.4, 'tête coup drôle', (k) => { wood(k, 0, k.v(280), 0.7); T(k, { d: 0.2, f: [320, 110], g: 0.5 }); }],
  ['zip', 'Zip (fuite)', 0.3, 'fuite rapide partir dash', (k) => {
    T(k, { d: 0.2, f: [300, k.v(2400)], e: [0, 1, 0.8, 0], g: 0.4 });
    T(k, { d: 0.2, w: 'noise', bp: [1000, 6000], g: 0.3 });
  }],
  ['cartoon-run', 'Course cartoon', 1.4, 'courir pas rapides drôle', (k) => {
    for (let i = 0; i < 14; i++) wood(k, i * 0.085, i % 2 ? 700 : 560, 0.5, { pan: i % 2 ? 0.3 : -0.3 });
  }],
  ['pop-bubble', 'Pop bulle', 0.15, 'pop bulle éclate', (k) => T(k, { d: 0.07, f: [k.v(600), 1800], g: 0.8 })],
  ['squeak', 'Couinement (jouet)', 0.45, 'jouet couine canard caoutchouc', (k) => T(k, { d: 0.4, w: 'square', f: [900, k.v(1300), 1000], bp: 2200, q: 3, vib: [30, 0.7], e: [0, 1, 1, 0.8, 0], a: 0.02, g: 0.35 })],
  ['clown-horn', 'Klaxon de clown', 0.9, 'pouet pouet clown cirque', (k) => {
    for (const t of [0, 0.45]) honk(k, t, 0.35, [k.v(330, 0.05), 415], 0.5, 0.5, 1000);
  }],
  ['splat', 'Splat', 0.55, 'écrasé gluant tarte', (k) => {
    T(k, { d: 0.3, w: 'noise', lp: [2500, 300], g: 0.9, a: 0.002 });
    T(k, { d: 0.2, f: [180, 60], g: 0.6 });
    T(k, { t: 0.05, d: 0.2, w: 'noise', bp: [600, 1800], q: 3, g: 0.3 });
  }],
  ['wobble', 'Tremblote', 1.2, 'tremble flageole wobble', (k) => {
    T(k, { d: 1.1, f: k.v(220), vib: [9, 2], trem: [9, 0.8], e: 'flat', g: 0.45 });
    T(k, { d: 1.1, w: 'triangle', f: 110, vib: [9, 2], e: 'flat', g: 0.2 });
  }],
  ['gloup', 'Glouglou', 1.1, 'bulles eau boire', (k) => S(k, 0, 1, 10, (t) => T(k, { t, d: 0.06, f: [k.r(250, 400), k.r(700, 1100)], g: 0.4 }))],
  ['xylo-up', 'Xylophone montant', 1.2, 'gamme monte joyeux', (k) => chord('C5 D5 E5 G5 A5 C6 D6 E6').forEach((f, i) => xylo(k, i * 0.07, f, 0.45))],
  ['xylo-down', 'Xylophone descendant', 1.2, 'gamme descend', (k) => chord('E6 D6 C6 A5 G5 E5 D5 C5').forEach((f, i) => xylo(k, i * 0.07, f, 0.45))],
  ['poof', 'Pouf (disparition)', 0.9, 'fumée disparaît nuage', (k) => {
    T(k, { d: 0.6, w: 'noise', bp: [1500, 300], q: 1, e: [0, 1, 0.5, 0.2, 0], g: 0.7, rev: 0.3 });
    T(k, { d: 0.3, f: [900, 200], g: 0.2 });
  }],
  ['dizzy', 'Oiseaux qui tournent (sonné)', 1.6, 'sonné étourdi assommé', (k) => {
    [0, 0.15, 0.4, 0.55, 0.8, 0.95, 1.2].forEach((t, i) => T(k, { t, d: 0.09, f: [2500, 3500], vib: [20, 0.5], g: 0.3, pan: i % 2 ? 0.6 : -0.6, rev: 0.2 }));
  }],
  ['gulp', 'Gloups', 0.6, 'avaler peur gorge', (k) => {
    for (const t of [0, 0.28]) {
      T(k, { t, d: 0.14, f: [380, 140], g: 0.6 });
      T(k, { t, d: 0.1, w: 'noise', lp: 600, g: 0.2 });
    }
  }],
  ['tiptoe', 'Sur la pointe des pieds', 2.2, 'discret pizzicato furtif', (k) => {
    chord('E4 G4 E4 G4 B4 G4').forEach((f, i) => P(k, { t: i * 0.35, f, d: 0.5, damp: 0.99, bright: 0.5, g: 0.5 }));
  }],
  ['cartoon-fall', 'Chute cartoon', 2.4, 'tombe sifflement chute', (k) => {
    T(k, { d: 1.5, f: [k.v(1800), 300], vib: [6, 0.3], e: 'flat', g: 0.4 });
    thud(k, 1.6, 1, 90);
  }],
  ['banana', 'Glissade (peau de banane)', 1.4, 'glisse dérape tombe', (k) => {
    T(k, { d: 0.8, f: [800, 1600, 300], vib: [8, 0.3], g: 0.35 });
    thud(k, 0.9, 1);
  }],
  ['twang', 'Boing élastique', 0.8, 'élastique corde twang', (k) => {
    P(k, { f: k.v(110), d: 0.7, damp: 0.997, bright: 0.9, g: 0.6 });
    T(k, { d: 0.6, w: 'triangle', f: [130, 110], vib: [6, 0.5], g: 0.3 });
  }],
  ['sneak', 'Démarche furtive', 2.4, 'espion furtif discret basson', (k) => {
    chord('E3 F#3 G3 G#3 A3').forEach((f, i) => T(k, { t: i * 0.45, d: 0.2, w: 'square', f, lp: 900, e: 'flat', g: 0.25 }));
  }],
]);

cat('Comédie & mèmes', '😂', [
  ['rimshot', 'Ba-dum-tss', 1.5, 'blague batterie chute drôle', (k) => {
    D.tom(k, 0, { tune: 1.3 });
    D.tom(k, 0.16, { tune: 0.9 });
    D.kick(k, 0.32, { g: 0.6 });
    D.crash(k, 0.32, { g: 0.35, decay: 0.6 });
  }],
  ['sad-trombone', 'Trombone triste', 3.4, 'raté échec wah wah perdant', (k) => {
    chord('D4 C#4 C4 B3').forEach((f, i) => {
      const last = i === 3;
      T(k, { t: i * 0.55, d: last ? 1.6 : 0.5, w: 'sawtooth', f: k.v(f, 0.01), det: 6, bp: [500, 1400, 700], q: 1.5, e: 'flat', a: 0.04, g: 0.5, vib: last ? [5, 0.4] : undefined });
    });
  }],
  ['drumroll', 'Roulement de tambour', 3.4, 'suspense annonce révélation', (k) => {
    for (let t = 0; t < 2.6; t += 1 / 22) D.snare(k, t, { g: 0.25 + 0.45 * (t / 2.6), decay: 0.5 });
    D.crash(k, 2.65, { g: 0.5 });
    D.kick(k, 2.65);
  }],
  ['crickets', 'Criquets (silence gênant)', 3.5, 'gênant silence malaise awkward', (k) => {
    cricket(k, 0, 3.5, k.v(4600), 0.25, 0.2);
    cricket(k, 0.45, 3, 4200, 0.12, -0.4, 1.1);
  }],
  ['air-horn', 'Klaxon de fête (corne)', 2, 'corne fête stade airhorn', (k) => {
    for (const [t, d] of [[0, 0.18], [0.25, 0.18], [0.5, 1.1]]) honk(k, t, d, [k.v(470, 0.03), 590, 705], 0.5, 0.6, 1300);
  }],
  ['tada', 'Ta-da !', 2, 'tadaa révélation magie victoire', (k) => {
    for (const f of chord('C4 E4 G4 C5')) { brass(k, 0, f, 0.18, 0.12); brass(k, 0.2, f, 1.6, 0.12, { vib: [5, 0.1], rev: 0.3 }); }
    D.crash(k, 0.2, { g: 0.25 });
  }],
  ['dun-dun', 'Dun dun duuun', 3.6, 'dramatique choc révélation', (k) => {
    k.revSize = 2.5;
    for (const [t, d, root] of [[0, 0.3, 'G2'], [0.4, 0.3, 'G2'], [0.8, 2.6, 'Eb2']] as [number, number, string][]) {
      const f = N(root);
      for (const m of [1, 2, 3, 4]) brass(k, t, f * m, d, 0.12, { rev: 0.4 });
      strings(k, t, f * 2, d, 0.1, { rev: 0.4 });
    }
    D.timpani(k, 0.8, { tune: 0.9 });
  }],
  ['meme-boom', 'Boum dramatique (mème)', 3, 'mème boom dramatique choc', (k) => {
    k.revSize = 2.8;
    T(k, { d: 2.5, f: [80, 38], g: 1, hold: 0.1, dist: 0.25, rev: 0.5 });
    T(k, { d: 1.2, w: 'brown', lp: [1500, 100], g: 0.6, rev: 0.5 });
    T(k, { d: 0.05, w: 'noise', lp: 4000, g: 0.5 });
  }],
  ['censor', 'Bip de censure', 0.7, 'censure bip gros mot', (k) => T(k, { d: 0.6, f: 1000, e: 'flat', a: 0.005, g: 0.45 })],
  ['scratch', 'Disque rayé', 0.75, 'scratch vinyle arrêt', (k) => {
    T(k, { d: 0.3, w: 'noise', bp: [400, 2400], q: 4, g: 0.8, a: 0.01 });
    T(k, { t: 0.3, d: 0.35, w: 'noise', bp: [2400, 300], q: 4, g: 0.8, a: 0.01 });
    T(k, { d: 0.65, w: 'sawtooth', f: [200, 900, 150], lp: 2500, g: 0.15 });
  }],
  ['dj-scratch', 'Scratch DJ', 0.8, 'dj scratch platine wiki', (k) => {
    T(k, { d: 0.7, w: 'sawtooth', f: [200, 900, 200, 900, 300], lp: 3000, bp: [600, 2500, 600, 2500, 800], q: 3, e: 'flat', g: 0.4 });
    T(k, { d: 0.7, w: 'noise', bp: [800, 3000, 800, 3000, 900], q: 3, e: 'flat', g: 0.3 });
  }],
  ['choir', 'Chœur céleste « aaah »', 3.2, 'ange paradis révélation lumière', (k) => {
    k.revSize = 3;
    for (const f of chord('C4 E4 G4 C5')) voice(k, { t: 0, d: 3, f: k.v(f, 0.005), v: 'a', g: 0.18, vib: [5, 0.15], e: 'pad', rev: 0.6 });
    T(k, { d: 3, w: 'noise', hp: 6000, e: 'pad', g: 0.03, rev: 0.5 });
  }],
  ['orch-hit', "Coup d'orchestre", 1.6, 'orchestre stab hit', (k) => {
    for (const f of chord('C3 G3 C4 E4 G4')) T(k, { d: 1, w: 'sawtooth', f, det: 12, lp: [6000, 1200], g: 0.2, rev: 0.4 });
    T(k, { d: 0.15, w: 'noise', bp: 1500, g: 0.5 });
    D.timpani(k, 0, { tune: 1.2 });
  }],
  ['fart', 'Prout', 1, 'pet drôle gag', (k) => {
    T(k, { d: 0.8, w: 'sawtooth', f: [k.v(95, 0.2), 75, 105, 65], vib: [23, 1.5], lp: 700, dist: 0.4, e: [0, 1, 0.8, 1, 0.6, 0], trem: [k.r(18, 26), 0.7], g: 0.5 });
    T(k, { d: 0.8, w: 'brown', lp: 300, e: [0, 1, 0.6, 0], g: 0.3 });
  }],
  ['party-blower', 'Langue de belle-mère', 1.2, 'fête anniversaire sifflet', (k) => {
    T(k, { d: 1, w: 'sawtooth', f: [380, k.v(420), 400], bp: 1500, q: 1, dist: 0.4, vib: [7, 0.3], e: [0, 1, 1, 1, 0.8, 0], g: 0.3 });
    T(k, { d: 1, w: 'noise', hp: 2000, e: 'flat', g: 0.05 });
  }],
  ['kazoo', 'Kazoo rigolo', 1.6, 'kazoo drôle fête', (k) => {
    chord('C4 E4 G4 C5').forEach((f, i) => T(k, { t: i * 0.3, d: i === 3 ? 0.6 : 0.26, w: 'sawtooth', f, fmts: [[700, 4, 2], [1400, 5, 1], [2500, 6, 0.5]], dist: 0.5, vib: [6, 0.2], e: 'flat', g: 0.3 }));
  }],
  ['mystery', 'Mystère (énigme)', 2.6, 'énigme mystérieux question', (k) => {
    chord('C5 Eb5 Gb5 A5 C6').forEach((f, i) => chime(k, i * 0.25, f, 1.4, 0.3, { rev: 0.5 }));
  }],
  ['mic-drop', 'Micro qui tombe', 1.6, 'mic drop fin chute micro', (k) => {
    T(k, { d: 0.4, f: [90, 40], g: 0.9 });
    T(k, { d: 0.2, w: 'noise', lp: 1500, g: 0.6 });
    T(k, { t: 0.1, d: 1.3, f: 2600, e: 'swell', g: 0.08 });
    thud(k, 0.25, 0.4, 120);
  }],
  ['laugh-crowd', 'Rires (foule, stylisés)', 3.5, 'rire public sitcom marrant', (k) => {
    for (let i = 0; i < 9; i++) laugh(k, k.r(0, 0.6), 7 + Math.floor(k.rnd() * 6), k.r(160, 360), 0.12, k.r(-0.8, 0.8));
    T(k, { d: 3.4, w: 'pink', bp: 1000, q: 0.6, e: [0, 1, 0.8, 0.4, 0], g: 0.15 });
  }],
  ['laugh', 'Rire (stylisé)', 1.8, 'rire ha ha marrant', (k) => laugh(k, 0, 7, k.v(220), 0.25)],
  ['awkward', 'Moment gênant (vent)', 3, 'gênant silence vide boule paille', (k) => {
    T(k, { d: 3, w: 'pink', bp: [500, 800, 400], q: 0.8, e: 'pad', g: 0.5 });
    cricket(k, 0.8, 2, 4500, 0.1, 0.4, 1);
  }],
  ['ding-correct', 'Ding (bonne réponse)', 1.2, 'quiz bonne réponse correct', (k) => { chime(k, 0, N('E6'), 1, 0.4); chime(k, 0.12, N('A6'), 1, 0.35); }],
]);

cat('Interface & tech', '📱', [
  ['pop', 'Pop', 0.2, 'apparition bulle bouton', (k) => T(k, { d: 0.12, f: [k.v(900), 220], a: 0.003, g: 0.8 })],
  ['click', 'Clic', 0.1, 'bouton clic souris', (k) => T(k, { d: 0.04, w: 'noise', hp: k.v(2000), a: 0.001, g: 0.7 })],
  ['ding', 'Ding', 1.4, 'cloche notification', (k) => {
    T(k, { d: 1.3, f: k.v(1320), g: 0.5 });
    T(k, { d: 0.7, f: k.v(1320) * 2, g: 0.15 });
  }],
  ['notification', 'Notification', 0.6, 'alerte message téléphone', (k) => {
    T(k, { d: 0.25, f: k.v(880), a: 0.005, g: 0.5 });
    T(k, { t: 0.12, d: 0.4, f: k.v(1320), a: 0.005, g: 0.5 });
  }],
  ['success', 'Réussite', 0.9, 'gagné validé bravo', (k) => [523, 659, 784, 1047].forEach((f, i) => T(k, { t: i * 0.09, d: 0.4, w: 'triangle', f: k.v(f, 0.02), g: 0.4 }))],
  ['fail', 'Raté', 1.2, 'perdu échec', (k) => [392, 370, 349, 330].forEach((f, i) => T(k, { t: i * 0.25, d: 0.35, w: 'sawtooth', f: [f, f * 0.97], a: 0.01, g: 0.18 }))],
  ['error', 'Erreur', 0.5, 'erreur refus non', (k) => T(k, { d: 0.45, w: 'square', f: [k.v(140), 130], lp: 2000, g: 0.25 })],
  ['tap', 'Toucher (tap)', 0.1, 'tap écran tactile', (k) => { T(k, { d: 0.03, f: [k.v(1800), 1200], g: 0.5 }); click(k, 0, 3000, 0.2); }],
  ['toggle', 'Interrupteur on/off', 0.2, 'bouton bascule switch', (k) => { click(k, 0, 2500); click(k, 0.07, 3200, 0.4); }],
  ['msg-sent', 'Message envoyé', 0.5, 'envoi sms message', (k) => {
    T(k, { d: 0.18, f: [600, k.v(1600)], e: [0, 1, 0.4, 0], g: 0.4 });
    T(k, { d: 0.15, w: 'noise', bp: [1000, 5000], g: 0.15 });
  }],
  ['msg-received', 'Message reçu', 0.7, 'réception sms message', (k) => { marimba(k, 0, N('F5'), 0.35, 0.5); marimba(k, 0.1, N('C6'), 0.45, 0.5); }],
  ['keyboard', 'Clavier', 2.2, 'taper ordinateur écrire', (k) => S(k, 0, 2, 9, (t) => {
    T(k, { t, d: 0.025, w: 'noise', bp: k.r(1800, 3200), q: 2, g: k.r(0.3, 0.6) });
    T(k, { t, d: 0.02, f: k.r(300, 500), g: 0.1 });
  })],
  ['mouse', 'Clic de souris', 0.2, 'souris ordinateur', (k) => { click(k, 0, 4000, 0.6); click(k, 0.08, 3000, 0.4); }],
  ['screenshot', "Capture d'écran", 0.4, 'capture photo écran', (k) => {
    T(k, { d: 0.05, w: 'noise', bp: 3000, q: 2, g: 0.9 });
    T(k, { t: 0.1, d: 0.08, w: 'noise', bp: 2000, q: 2, g: 0.8 });
  }],
  ['beep', 'Bip', 0.3, 'bip son court', (k) => T(k, { d: 0.2, f: k.v(1000), e: 'flat', g: 0.4 })],
  ['loading', 'Chargement', 1.6, 'progression attente', (k) => { for (let i = 0; i < 8; i++) T(k, { t: i * 0.18, d: 0.08, f: 600 * 1.1 ** i, e: 'flat', g: 0.3 }); }],
  ['power-on', 'Allumage', 1.5, 'démarrage on allumer', (k) => {
    T(k, { d: 0.6, f: [80, 800], e: 'swell', g: 0.3 });
    for (const f of chord('E5 B5 E6')) chime(k, 0.55, f, 0.9, 0.2);
    T(k, { d: 0.6, w: 'noise', hp: 3000, e: 'swell', g: 0.1 });
  }],
  ['power-off', 'Extinction', 1.2, 'éteindre off arrêt', (k) => {
    T(k, { d: 0.8, f: [900, 60], e: [1, 0.8, 0.4, 0], g: 0.35 });
    T(k, { d: 0.6, w: 'square', f: [200, 20], lp: 600, g: 0.1 });
  }],
  ['low-battery', 'Batterie faible', 0.9, 'batterie alerte', (k) => {
    T(k, { d: 0.2, w: 'triangle', f: 1200, e: 'flat', g: 0.4 });
    T(k, { t: 0.25, d: 0.25, w: 'triangle', f: 900, e: 'flat', g: 0.4 });
  }],
  ['like', "J'aime (cœur)", 0.6, 'like cœur réseau social', (k) => {
    T(k, { d: 0.06, f: [500, 1300], g: 0.6 });
    T(k, { t: 0.05, d: 0.4, f: 2600, g: 0.1 });
    T(k, { t: 0.1, d: 0.3, f: 3900, g: 0.06 });
  }],
  ['sub-bell', 'Cloche (abonne-toi)', 1.6, 'abonnement cloche notification youtube', (k) => {
    for (const t of [0, 0.15]) M(k, { t, f: k.v(1760), parts: [[1, 1.2, 0.4], [2.76, 0.8, 0.2], [5.4, 0.5, 0.1]], g: 0.5 });
  }],
  ['lock', 'Verrouillage', 0.3, 'verrou fermer cadenas', (k) => { click(k, 0, 2000); T(k, { d: 0.06, f: [300, 150], g: 0.4 }); click(k, 0.06, 2600, 0.4); }],
  ['unlock', 'Déverrouillage', 0.3, 'ouvrir déverrouiller', (k) => { click(k, 0, 3000, 0.5); T(k, { t: 0.05, d: 0.06, f: [400, 700], g: 0.3 }); }],
  ['scan-beep', 'Bip scanner', 0.3, 'caisse code barre supermarché', (k) => T(k, { d: 0.12, f: k.v(2900), e: 'flat', g: 0.35 })],
  ['haptic', 'Vibration courte', 0.35, 'vibreur haptique', (k) => { T(k, { d: 0.08, f: 160, e: 'flat', g: 0.6 }); T(k, { t: 0.14, d: 0.08, f: 160, e: 'flat', g: 0.6 }); }],
  ['popup', "Fenêtre qui s'ouvre", 0.35, 'popup apparition interface', (k) => {
    T(k, { d: 0.12, f: [400, 900], g: 0.4 });
    T(k, { t: 0.08, d: 0.15, w: 'triangle', f: 1300, g: 0.2 });
  }],
  ['upload', 'Envoi terminé', 0.9, 'upload envoi fini', (k) => {
    chord('C5 E5 G5 C6').forEach((f, i) => T(k, { t: i * 0.06, d: 0.3, f, g: 0.3 }));
    T(k, { t: 0.25, d: 0.5, f: 4200, g: 0.05, rev: 0.3 });
  }],
  ['focus', 'Mise au point', 0.4, 'appareil photo autofocus', (k) => { T(k, { d: 0.06, f: 2800, e: 'flat', g: 0.3 }); T(k, { t: 0.12, d: 0.06, f: 2800, e: 'flat', g: 0.3 }); }],
  ['counter', 'Compteur qui défile', 1.6, 'chiffres score compteur', (k) => {
    let t = 0;
    let dt = 0.03;
    while (t < 1.4) { click(k, t, 3500, 0.4); T(k, { t, d: 0.02, f: 1800, g: 0.1 }); t += dt; dt *= 1.06; }
  }],
  ['text-blips', "Texte qui s'écrit (bips)", 1.6, 'texte dialogue bips jeu', (k) => S(k, 0, 1.5, 14, (t) => T(k, { t, d: 0.03, w: 'square', f: k.r(600, 900), lp: 3000, e: 'flat', g: 0.12 }))],
  ['modem', 'Modem 56k', 4.5, 'internet connexion rétro années 90', (k) => {
    '0145782369'.split('').forEach((d, i) => dtmf(k, i * 0.12, d, 0.08));
    T(k, { t: 1.3, d: 0.6, f: 2100, e: 'flat', g: 0.25 });
    T(k, { t: 2, d: 0.8, w: 'square', f: [980, 1180, 980, 1650, 1850], lp: 3000, e: 'flat', g: 0.12 });
    T(k, { t: 2.8, d: 1.6, w: 'noise', bp: 1800, q: 0.7, e: 'flat', trem: [9, 0.6], g: 0.3 });
  }],
  ['startup', 'Démarrage ordinateur', 2.5, 'ordinateur boot démarrage accord', (k) => {
    for (const f of chord('C4 G4 C5 E5 G5')) T(k, { d: 2.4, f, det: 6, e: [0, 1, 0.7, 0.3, 0], a: 0.02, g: 0.1, rev: 0.5 });
  }],
  ['trash', 'Mise à la corbeille', 0.6, 'supprimer froisser corbeille', (k) => S(k, 0, 0.45, 50, (t) => T(k, { t, d: k.r(0.005, 0.03), w: 'noise', bp: k.r(1500, 6000), q: 1, g: k.r(0.1, 0.5) }))],
]);

cat('Jeu vidéo 8-bit', '👾', [
  ['coin', 'Pièce', 0.5, 'pièce bonus gain argent', (k) => {
    T(k, { d: 0.08, w: 'square', f: k.v(988, 0.03), e: 'flat', g: 0.25 });
    T(k, { t: 0.08, d: 0.35, w: 'square', f: k.v(1319, 0.03), g: 0.25 });
  }],
  ['laser', 'Laser', 0.4, 'tir laser pew', (k) => T(k, { d: 0.35, w: 'sawtooth', f: [k.v(2000), 150], a: 0.002, g: 0.3 })],
  ['jump', 'Saut', 0.35, 'sauter jump', (k) => T(k, { d: 0.3, w: 'square', f: [k.v(300), 900], a: 0.002, g: 0.25 })],
  ['powerup', 'Bonus (power-up)', 1, 'power up amélioration bonus', (k) => {
    chord('C5 E5 G5 C6 E6 G6 C7').forEach((f, i) => T(k, { t: i * 0.06, d: 0.07, w: 'square', f, e: 'flat', g: 0.2, crush: 5 }));
    T(k, { t: 0.42, d: 0.4, w: 'square', f: N('C7'), vib: [12, 0.3], g: 0.15 });
  }],
  ['1up', 'Vie en plus', 0.9, 'vie supplémentaire 1up', (k) => chord('E5 G5 E6 C6 D6 G6').forEach((f, i) => T(k, { t: i * 0.1, d: 0.1, w: 'square', f, e: 'flat', g: 0.2 }))],
  ['explosion-8bit', 'Explosion 8-bit', 1, 'explosion rétro jeu', (k) => noise8(k, 0, 0.95, 0.6, 3, 80)],
  ['hit-8bit', 'Coup 8-bit', 0.3, 'touché dégât rétro', (k) => { T(k, { d: 0.15, w: 'square', f: [400, 80], g: 0.3, crush: 4 }); noise8(k, 0, 0.12, 0.3, 4, 20); }],
  ['game-over', 'Game over', 2.4, 'perdu fin partie', (k) => {
    chord('G4 F#4 F4 E4').forEach((f, i) => T(k, { t: i * 0.3, d: 0.28, w: 'square', f, e: 'flat', g: 0.2 }));
    T(k, { t: 1.2, d: 1.1, w: 'square', f: N('C4'), vib: [6, 0.4], e: 'flat', g: 0.2 });
    T(k, { t: 1.2, d: 1.1, w: 'triangle', f: N('C3'), e: 'flat', g: 0.3 });
  }],
  ['level-up', 'Niveau supérieur', 1.4, 'level up niveau gagné', (k) => {
    chord('C5 E5 G5 C6').forEach((f, i) => T(k, { t: i * 0.07, d: 0.07, w: 'square', f, e: 'flat', g: 0.2 }));
    for (const f of chord('G5 C6 E6')) T(k, { t: 0.35, d: 0.9, w: 'square', f, e: 'flat', g: 0.12, vib: [6, 0.15] });
    T(k, { t: 0.35, d: 0.9, w: 'triangle', f: N('C4'), e: 'flat', g: 0.3 });
  }],
  ['menu-select', 'Sélection menu', 0.15, 'menu curseur choix', (k) => { T(k, { d: 0.05, w: 'square', f: 880, e: 'flat', g: 0.2 }); T(k, { t: 0.05, d: 0.05, w: 'square', f: 1320, e: 'flat', g: 0.2 }); }],
  ['menu-confirm', 'Validation', 0.3, 'valider ok confirmer', (k) => { T(k, { d: 0.07, w: 'square', f: 660, e: 'flat', g: 0.2 }); T(k, { t: 0.08, d: 0.15, w: 'square', f: 990, e: 'flat', g: 0.2 }); }],
  ['menu-back', 'Retour', 0.3, 'annuler retour menu', (k) => { T(k, { d: 0.07, w: 'square', f: 990, e: 'flat', g: 0.2 }); T(k, { t: 0.08, d: 0.12, w: 'square', f: 660, e: 'flat', g: 0.2 }); }],
  ['shoot', 'Tir 8-bit', 0.3, 'tirer pistolet rétro', (k) => { noise8(k, 0, 0.2, 0.4, 2, 30); T(k, { d: 0.2, w: 'square', f: [1200, 200], g: 0.25 }); }],
  ['pickup', 'Ramasser un objet', 0.3, 'objet item ramasser', (k) => { T(k, { d: 0.1, w: 'square', f: [600, 1200], flin: true, e: 'flat', g: 0.2 }); T(k, { t: 0.1, d: 0.12, w: 'square', f: 1500, e: 'flat', g: 0.2 }); }],
  ['death', 'Perdu (8-bit)', 1.3, 'mort perdu vie', (k) => T(k, { d: 1.2, w: 'square', f: [800, 100], vib: [12, 1], e: 'lin', a: 0.01, crush: 4, g: 0.3 })],
  ['warp', 'Téléportation 8-bit', 1, 'warp tuyau téléport', (k) => { for (let i = 0; i < 20; i++) T(k, { t: i * 0.045, d: 0.045, w: 'square', f: 300 * 2 ** ((i % 10) / 5), e: 'flat', g: 0.15 }); }],
  ['damage', 'Dégâts', 0.4, 'aïe blessé touché', (k) => { T(k, { d: 0.3, w: 'square', f: [300, 150, 300, 120], crush: 3, e: 'flat', g: 0.25 }); noise8(k, 0, 0.2, 0.2, 6, 30); }],
  ['boss', 'Alerte boss', 2, 'danger boss alerte', (k) => T(k, { d: 1.8, w: 'square', f: [600, 300, 600, 300, 600, 300], flin: true, lp: 2500, crush: 4, e: 'flat', g: 0.25 })],
  ['coins-many', 'Pluie de pièces', 1.6, 'jackpot pièces argent', (k) => S(k, 0, 1.3, 10, (t) => { const f = k.r(900, 1100); T(k, { t, d: 0.06, w: 'square', f, e: 'flat', g: 0.12 }); T(k, { t: t + 0.06, d: 0.2, w: 'square', f: f * 1.335, g: 0.12 }); })],
  ['victory-8bit', 'Victoire 8-bit', 2.2, 'gagné victoire rétro', (k) => {
    ([[0, 'G4', 0.12], [0.13, 'C5', 0.12], [0.26, 'E5', 0.12], [0.39, 'G5', 0.25], [0.66, 'E5', 0.12], [0.8, 'G5', 1]] as [number, string, number][]).forEach(([t, n, d]) => T(k, { t, d, w: 'square', f: N(n), e: 'flat', g: 0.2, vib: d > 0.5 ? [6, 0.2] : undefined }));
    ([[0, 'C3'], [0.39, 'G3'], [0.8, 'C4']] as [number, string][]).forEach(([t, n]) => T(k, { t, d: 0.38, w: 'triangle', f: N(n), e: 'flat', g: 0.3 }));
  }],
  ['blip', 'Bip 8-bit', 0.1, 'bip court rétro', (k) => T(k, { d: 0.06, w: 'square', f: k.v(1200), e: 'flat', g: 0.2 })],
  ['secret', 'Secret découvert', 1.3, 'trouvé secret mystère', (k) => chord('G5 F#5 D#5 A4 G#4 E5 G#5 C6').forEach((f, i) => T(k, { t: i * 0.12, d: 0.12, w: 'square', f, e: 'flat', g: 0.18, echo: [0.18, 0.3, 0.3] }))],
  ['charge-8bit', 'Charge 8-bit', 1.2, 'charger énergie rétro', (k) => T(k, { d: 1.1, w: 'square', f: [100, 1200], vib: [20, 0.5], crush: 5, e: 'flat', g: 0.2 })],
]);

cat('Humains', '🙋', [
  ['applause', 'Applaudissements', 5, 'bravo public foule clap', (k) => {
    S(k, 0, 4.8, [30, 90, 90, 60, 15], (t) => clap1(k, t, 0.35));
    T(k, { d: 4.8, w: 'pink', bp: 1500, q: 0.8, e: [0, 0.6, 0.6, 0.4, 0], g: 0.25, rev: 0.25 });
  }],
  ['applause-short', 'Applaudissements courts', 2.5, 'bravo clap court', (k) => {
    S(k, 0, 2.3, [60, 70, 30, 5], (t) => clap1(k, t, 0.35));
    T(k, { d: 2.3, w: 'pink', bp: 1500, q: 0.8, e: [0, 0.6, 0.3, 0], g: 0.2, rev: 0.2 });
  }],
  ['clap-slow', 'Applaudissement lent (ironique)', 4, 'ironique lent bravo seul', (k) => { for (let i = 0; i < 5; i++) T(k, { t: i * 0.8, d: 0.06, w: 'noise', bp: k.v(1400), q: 1.2, g: 0.7, rev: 0.35 }); }],
  ['cheer', 'Foule qui acclame', 5, 'acclamation joie public stade', (k) => {
    crowd(k, 0, 4.9, 0.5);
    S(k, 0.2, 3.5, 25, (t) => clap1(k, t, 0.2));
    T(k, { t: 0.8, d: 0.5, f: [1800, 2600, 2400], g: 0.08, pan: 0.5 });
  }],
  ['crowd-ooh', 'Foule « oooh »', 3, 'oh foule surprise', (k) => crowd(k, 0, 2.9, 0.4, 16, ['ou'], 150, 300, [0, 1, 0.8, 0])],
  ['crowd-aww', 'Foule attendrie « ooh »', 3, 'aww mignon attendri', (k) => {
    T(k, { d: 2.8, w: 'pink', bp: 900, q: 0.6, e: [0, 1, 0.6, 0], g: 0.3 });
    for (let i = 0; i < 16; i++) { const f = k.r(200, 400); voice(k, { t: k.r(0, 0.2), d: k.r(1.8, 2.7), f: [f * 1.1, f * 0.85], v: 'ao', g: 0.035, pan: k.r(-0.9, 0.9) }); }
  }],
  ['crowd-boo', 'Foule qui hue', 3, 'hou huer public mécontent', (k) => {
    T(k, { d: 2.9, w: 'pink', bp: 600, q: 0.6, e: [0, 1, 0.9, 0], g: 0.3 });
    for (let i = 0; i < 16; i++) { const f = k.r(110, 200); voice(k, { t: k.r(0, 0.3), d: k.r(2, 2.6), f: [f, f * 0.85], v: 'u', g: 0.04, pan: k.r(-0.9, 0.9) }); }
  }],
  ['crowd-murmur', 'Murmure de foule', 6, 'brouhaha gens discussion', (k) => murmur(k, 0, 6, 8, 0.06)],
  ['snap', 'Claquement de doigts', 0.35, 'doigts claquer snap', (k) => {
    T(k, { d: 0.03, w: 'noise', bp: k.v(2200), q: 1.5, g: 0.9, a: 0.0005, rev: 0.1 });
    T(k, { d: 0.02, f: [1500, 900], g: 0.3 });
  }],
  ['whistle-flirt', 'Sifflement admiratif', 1.2, 'siffler drague admiration', (k) => {
    T(k, { d: 0.35, f: [1200, k.v(2600)], e: [0, 1, 1, 0], g: 0.3 });
    T(k, { t: 0.45, d: 0.65, f: [1400, 2800, 1300], e: [0, 1, 1, 0.8, 0], g: 0.3 });
    T(k, { d: 1.1, w: 'noise', bp: 2500, q: 6, e: 'flat', g: 0.03 });
  }],
  ['whistle-call', "Sifflet d'appel (doigts)", 1, 'siffler appeler doigts', (k) => {
    T(k, { d: 0.8, f: [2200, k.v(2900), 2800], e: 'flat', a: 0.03, g: 0.35 });
    T(k, { d: 0.8, w: 'noise', bp: 2800, q: 5, e: 'flat', g: 0.05 });
  }],
  ['footsteps', 'Pas (sol dur)', 3, 'marcher pas trottoir', (k) => { for (let i = 0; i < 6; i++) step(k, i * 0.5 + k.r(0, 0.03), 'hard'); }],
  ['footsteps-wood', 'Pas sur parquet', 3, 'marcher plancher bois maison', (k) => { for (let i = 0; i < 6; i++) step(k, i * 0.5 + k.r(0, 0.03), 'wood'); }],
  ['footsteps-grass', "Pas dans l'herbe", 3, 'marcher herbe jardin', (k) => { for (let i = 0; i < 6; i++) step(k, i * 0.5 + k.r(0, 0.04), 'grass'); }],
  ['footsteps-gravel', 'Pas sur gravier', 3, 'marcher cailloux gravier', (k) => { for (let i = 0; i < 6; i++) step(k, i * 0.5 + k.r(0, 0.04), 'gravel'); }],
  ['footsteps-snow', 'Pas dans la neige', 3, 'marcher neige hiver', (k) => { for (let i = 0; i < 5; i++) step(k, i * 0.58 + k.r(0, 0.04), 'snow'); }],
  ['heels', 'Talons', 2.6, 'talons chaussures marcher', (k) => { for (let i = 0; i < 6; i++) step(k, i * 0.42, 'heels'); }],
  ['running', 'Course (pas rapides)', 2.5, 'courir course pressé', (k) => { for (let i = 0; i < 9; i++) step(k, i * 0.27, 'hard', 0.5); }],
  ['heartbeat', 'Battement de cœur', 1.6, 'cœur stress émotion', (k) => { heartbeat(k, 0); heartbeat(k, 0.9); }],
  ['heartbeat-fast', "Cœur qui s'emballe", 3.2, 'cœur stress peur rapide', (k) => { let t = 0; let p = 0.8; while (t < 2.9) { heartbeat(k, t, 0.9); t += p; p = Math.max(0.35, p * 0.85); } }],
  ['breath', 'Respiration', 3, 'souffle respirer', (k) => breath(k, 0, 1.2, 1.4)],
  ['kiss', 'Bisou', 0.4, 'bisou baiser smack', (k) => { T(k, { d: 0.05, f: [1800, 3200], g: 0.3 }); click(k, 0.04, 3000, 0.5); }],
  ['shh', 'Chut', 1.4, 'chut silence', (k) => T(k, { d: 1.2, w: 'noise', hp: 2000, bp: 3500, q: 1, e: 'pad', g: 0.4 })],
  ['gasp', 'Inspiration surprise', 0.7, 'surpris oh choc souffle', (k) => {
    T(k, { d: 0.35, w: 'noise', bp: [800, 2000], q: 0.8, e: [0, 1, 0.8, 0], g: 0.35 });
    voice(k, { t: 0.05, d: 0.25, f: [k.v(300), 340], v: 'a', g: 0.08 });
  }],
  ['kids-yay', 'Enfants « ouais ! »', 1.6, 'enfants joie hourra', (k) => {
    for (let i = 0; i < 10; i++) { const f = k.r(330, 520); voice(k, { t: k.r(0, 0.15), d: k.r(0.8, 1.3), f: [f, f * 1.25, f * 1.1], v: 'eai', g: 0.05, pan: k.r(-0.9, 0.9) }); }
    T(k, { d: 1.2, w: 'pink', bp: 2000, q: 0.6, e: [0, 1, 0.5, 0], g: 0.15 });
  }],
  ['hum-tune', 'Fredonnement « hmm »', 2, 'fredonner hum réfléchir', (k) => {
    ([[0, 'G3', 0.4], [0.45, 'B3', 0.4], [0.9, 'A3', 0.9]] as [number, string, number][]).forEach(([t, n, d]) => voice(k, { t, d, f: N(n), v: 'm', g: 0.3, e: 'pad' }));
  }],
]);

cat('Animaux', '🐾', [
  ['bird', 'Oiseau qui chante', 2, 'oiseau chant printemps', (k) => { birdPhrase(k, 0, 0.3, 0, k.v(3000)); birdPhrase(k, 1, 0.25, 0, k.v(3000)); }],
  ['birds', 'Oiseaux (forêt)', 8, 'oiseaux forêt nature matin', (k) => {
    S(k, 0, 7.2, 0.9, (t) => birdPhrase(k, t, k.r(0.1, 0.3), k.r(-0.9, 0.9), k.r(2200, 4200)));
    T(k, { d: 8, w: 'pink', bp: 700, q: 0.6, e: 'pad', a: 1, g: 0.08 });
  }],
  ['cuckoo', 'Coucou', 2.2, 'coucou horloge oiseau', (k) => {
    for (const t0 of [0, 1]) { T(k, { t: t0, d: 0.25, w: 'triangle', f: k.v(N('E5'), 0.02), lp: 1500, e: 'flat', a: 0.02, g: 0.4 }); T(k, { t: t0 + 0.3, d: 0.4, w: 'triangle', f: N('C5'), lp: 1500, e: 'flat', a: 0.02, g: 0.4 }); }
  }],
  ['owl', 'Hibou', 2.6, 'hibou chouette nuit', (k) => {
    ([[0, 0.35], [0.7, 0.2], [0.95, 0.2], [1.3, 0.7]] as [number, number][]).forEach(([t, d]) => T(k, { t, d, f: [k.v(380), 400, 360], lp: 800, e: 'pad', g: 0.4, rev: 0.3 }));
  }],
  ['crow', 'Corbeau', 1.8, 'corbeau croasser', (k) => {
    for (const t of [0, 0.55, 1.1]) T(k, { t, d: 0.3, w: 'sawtooth', f: [k.v(700), 760, 600], fmts: [[1200, 5, 2], [2400, 6, 1]], dist: 0.3, trem: [60, 0.5], g: 0.4 });
  }],
  ['seagull', 'Mouette', 2.6, 'mouette goéland mer plage', (k) => {
    ([[0, 0.45], [0.55, 0.3], [0.95, 0.2], [1.2, 0.2], [1.45, 0.25]] as [number, number][]).forEach(([t, d]) => T(k, { t, d, w: 'sawtooth', f: [k.v(900), 1400, 1100], fmts: [[1500, 4, 2], [3000, 5, 0.8]], e: [0, 1, 1, 0.6, 0], g: 0.3 }));
  }],
  ['chick', 'Poussin', 1.5, 'poussin piou bébé oiseau', (k) => S(k, 0, 1.4, 5, (t) => T(k, { t, d: 0.1, f: [3200, k.r(4000, 4500), 3600], g: 0.3 }))],
  ['cricket', 'Grillon', 4, 'grillon nuit été', (k) => cricket(k, 0, 4, k.v(4600), 0.25)],
  ['frog', 'Grenouille', 2.2, 'grenouille crapaud mare', (k) => {
    for (const t of [0, 0.3, 1.2, 1.5]) T(k, { t, d: 0.25, w: 'sawtooth', f: [k.v(140), 180, 150], trem: [45, 0.9], fmts: [[400, 3, 2], [1100, 4, 1]], g: 0.5 });
  }],
  ['cat', 'Chat (miaou)', 1.2, 'chat miaou', (k) => T(k, {
    d: 1, w: 'sawtooth', f: [k.v(420), 680, 560, 420], vib: [6, 0.2], a: 0.05, e: [0, 1, 1, 0.8, 0], g: 0.4,
    fmts: [[[300, 900, 700, 400], 4, 3], [[2000, 1500, 1000, 800], 5, 2], [[3000, 2800, 2600, 2500], 6, 0.8]],
  })],
  ['kitten', 'Chaton', 0.9, 'chaton petit chat mignon', (k) => T(k, {
    d: 0.6, w: 'sawtooth', f: [k.v(700), 1100, 900], vib: [7, 0.2], a: 0.03, e: [0, 1, 1, 0], g: 0.35,
    fmts: [[[500, 1200, 800], 4, 3], [[2500, 2000, 1500], 5, 2]],
  })],
  ['purr', 'Ronronnement', 3, 'chat ronron câlin', (k) => {
    T(k, { d: 3, w: 'brown', lp: 300, trem: [25, 0.9], e: [0, 1, 0.5, 1, 0.5, 1, 0], g: 0.7 });
    T(k, { d: 3, w: 'sawtooth', f: 25, lp: 200, e: [0, 1, 0.5, 1, 0.5, 1, 0], g: 0.3 });
  }],
  ['dog', 'Chien (aboiement)', 1.2, 'chien ouaf aboyer', (k) => {
    for (const t of [0, 0.32]) {
      const f = k.v(480);
      T(k, { t, d: 0.16, w: 'sawtooth', f: [f * 1.3, f, f * 0.8], fmts: [[[700, 900, 600], 3, 3], [[1500, 1300, 1200], 4, 1.5]], dist: 0.4, g: 0.5, a: 0.005 });
      T(k, { t, d: 0.1, w: 'noise', bp: 1000, g: 0.25 });
    }
  }],
  ['big-dog', 'Gros chien', 1.4, 'gros chien grave aboyer', (k) => {
    for (const t of [0, 0.42]) {
      const f = k.v(240);
      T(k, { t, d: 0.24, w: 'sawtooth', f: [f * 1.3, f, f * 0.75], fmts: [[[500, 700, 450], 3, 3], [[1100, 1000, 900], 4, 1.5]], dist: 0.5, g: 0.55 });
      T(k, { t, d: 0.15, w: 'noise', bp: 700, g: 0.3 });
    }
  }],
  ['small-dog', 'Petit chien (jappement)', 1.2, 'petit chien japper', (k) => {
    for (const t of [0, 0.22, 0.44]) T(k, { t, d: 0.1, w: 'sawtooth', f: [k.v(1000), 800], fmts: [[1100, 3, 3], [2400, 4, 1.5]], dist: 0.3, g: 0.45 });
  }],
  ['wolf', 'Loup (hurlement)', 4, 'loup hurler nuit lune', (k) => {
    k.revSize = 3;
    T(k, { d: 3.6, w: 'sawtooth', f: [k.v(350), 700, 720, 650, 450], vib: [5, 0.3], fmts: [[[400, 800, 800, 600], 5, 3], [[1000, 1300, 1200, 900], 6, 1.2]], e: 'pad', g: 0.4, rev: 0.5 });
    T(k, { d: 3.6, f: [350, 700, 720, 650, 450], vib: [5, 0.3], e: 'pad', g: 0.1, rev: 0.5 });
  }],
  ['cow', 'Vache (meuh)', 2.2, 'vache meuh ferme', (k) => T(k, {
    d: 2, w: 'sawtooth', f: [k.v(110), 130, 125, 95], vib: [4, 0.2], a: 0.2, e: 'pad', g: 0.5,
    fmts: [[[250, 600, 600, 350], 3, 3], [[800, 1000, 900, 700], 4, 1.5]],
  })],
  ['sheep', 'Mouton (bêê)', 1.3, 'mouton bêler ferme', (k) => T(k, { d: 1.1, w: 'sawtooth', f: [k.v(420), 400], vib: [7, 0.8], trem: [7, 0.5], fmts: [[600, 4, 3], [1800, 5, 2], [2600, 6, 1]], e: [0, 1, 1, 0.8, 0], g: 0.4 })],
  ['duck', 'Canard (coin-coin)', 1.2, 'canard coin', (k) => {
    for (const t of [0, 0.25, 0.55]) T(k, { t, d: 0.15, w: 'sawtooth', f: [k.v(320), 280], fmts: [[1100, 6, 3], [2200, 8, 1.5]], dist: 0.3, trem: [80, 0.4], g: 0.4 });
  }],
  ['pig', 'Cochon (groin)', 1, 'cochon groin ferme', (k) => {
    for (const t of [0, 0.3]) {
      T(k, { t, d: 0.2, w: 'sawtooth', f: [k.v(260), 200], fmts: [[600, 5, 3], [1300, 6, 1.5]], dist: 0.3, g: 0.4 });
      T(k, { t, d: 0.2, w: 'noise', bp: 900, trem: [40, 0.8], g: 0.25 });
    }
  }],
  ['horse', 'Cheval (galop)', 3, 'cheval galop sabots', (k) => {
    for (let t = 0; t < 2.8; t += 0.5) for (const o of [0, 0.1, 0.2]) { wood(k, t + o, k.r(380, 450), 0.6); T(k, { t: t + o, d: 0.04, w: 'noise', lp: 1500, g: 0.3 }); }
  }],
  ['neigh', 'Hennissement', 1.8, 'cheval hennir', (k) => T(k, { d: 1.5, w: 'sawtooth', f: [k.v(600), 1200, 900, 700, 500], vib: [12, 1.2], trem: [11, 0.6], fmts: [[800, 3, 3], [1800, 4, 1.5]], e: [0, 1, 1, 0.8, 0.5, 0], g: 0.35 })],
  ['bee', 'Abeille', 3, 'abeille bourdon insecte', (k) => T(k, { d: 2.8, w: 'sawtooth', f: [k.v(220), 235, 215, 225], vib: [3, 0.3], trem: [12, 0.3], lp: 1600, e: 'pad', g: 0.25, pan: [-0.8, 0.3, -0.2, 0.8] })],
  ['mosquito', 'Moustique', 3, 'moustique insecte agaçant', (k) => T(k, { d: 2.8, w: 'sawtooth', f: [k.v(580), 620, 560, 600], vib: [5, 0.4], hp: 400, bp: 1200, q: 1, e: 'pad', trem: [20, 0.2], g: 0.2, pan: [0.8, -0.5, 0.6, -0.8] })],
  ['rooster', 'Coq (cocorico)', 2.6, 'coq cocorico matin ferme', (k) => {
    ([[0, 0.18, [500, 700]], [0.22, 0.18, [700, 800]], [0.45, 0.2, [800, 900]], [0.7, 1.1, [900, 1000, 950, 700]]] as [number, number, number[]][]).forEach(([t, d, f]) =>
      T(k, { t, d, w: 'sawtooth', f: f.map((x) => k.v(x, 0.02)), fmts: [[1000, 4, 3], [2000, 5, 1.5]], dist: 0.3, vib: [8, 0.3], e: [0, 1, 1, 0.7, 0], g: 0.35 }));
  }],
  ['lion', 'Rugissement (lion)', 3, 'lion fauve rugir', (k) => {
    T(k, { d: 2.6, w: 'sawtooth', f: [k.v(90), 140, 120, 80], dist: 0.5, fmts: [[[400, 700, 600, 400], 2, 3], [[1100, 1300, 1000], 3, 1.5]], trem: [30, 0.3], e: [0, 0.6, 1, 0.8, 0.4, 0], g: 0.5, rev: 0.3 });
    T(k, { d: 2.6, w: 'brown', lp: [600, 1200, 500], e: [0, 0.6, 1, 0.8, 0.4, 0], g: 0.4 });
  }],
  ['elephant', 'Barrissement (éléphant)', 2, 'éléphant trompe', (k) => T(k, { d: 1.6, w: 'sawtooth', f: [k.v(500), 750, 700, 550], dist: 0.6, bp: 1500, q: 1.5, vib: [6, 0.5], e: [0, 1, 1, 0.6, 0], g: 0.35 })],
  ['monkey', 'Singe', 2, 'singe ouh ah jungle', (k) => {
    for (let i = 0; i < 7; i++) { const f = 500 + i * 60; voice(k, { t: i * 0.2, d: 0.16, f: [f, f * 1.4], v: i < 3 ? 'u' : 'a', g: 0.25, dist: 0.3 }); }
  }],
  ['snake', 'Serpent (sifflement)', 2, 'serpent siffler ssss', (k) => T(k, { d: 1.8, w: 'noise', hp: 4000, bp: 6000, q: 1, e: [0, 1, 1, 0.9, 0], trem: [5, 0.2], g: 0.35 })],
  ['whale', 'Baleine', 5, 'baleine océan chant', (k) => {
    k.revSize = 3.5;
    T(k, { d: 4.5, f: [k.v(200), 450, 380, 250], vib: [2, 0.5], lp: 1500, e: 'pad', g: 0.4, rev: 0.8, echo: [0.4, 0.4, 0.3] });
    T(k, { d: 4.5, w: 'sawtooth', f: [200, 450, 380, 250], vib: [2, 0.5], lp: 1000, e: 'pad', g: 0.05, rev: 0.8 });
  }],
  ['dolphin', 'Dauphin', 1.8, 'dauphin mer clics', (k) => {
    S(k, 0, 0.6, 40, (t) => click(k, t, 5000, 0.3));
    T(k, { t: 0.6, d: 0.6, f: [k.v(5000), 9000, 6000], vib: [15, 1], g: 0.2 });
    T(k, { t: 1.25, d: 0.4, f: [6000, 8500], vib: [15, 1], g: 0.2 });
  }],
  ['mouse-squeak', 'Souris', 0.8, 'souris couiner rongeur', (k) => { for (const t of [0, 0.25, 0.45]) T(k, { t, d: 0.15, f: [k.v(4500), 5200, 4300], vib: [40, 1], g: 0.25 }); }],
  ['goat', 'Chèvre', 1.4, 'chèvre bêler ferme', (k) => T(k, { d: 1.2, w: 'sawtooth', f: [k.v(600), 560, 520], vib: [9, 1.2], trem: [9, 0.7], fmts: [[700, 4, 3], [1900, 5, 2]], e: [0, 1, 1, 0.7, 0], g: 0.4 })],
]);

cat('Nature & météo', '🌧️', [
  ['wind', 'Vent', 5, 'vent souffle air', (k) => {
    T(k, { d: 5, w: 'pink', bp: [500, k.v(900), 400, 700], q: 0.8, e: 'pad', trem: [0.3, 0.4], g: 0.6 });
    T(k, { d: 5, w: 'noise', hp: 3000, bp: 5000, q: 2, e: 'pad', g: 0.05 });
  }],
  ['storm-wind', 'Vent de tempête', 6, 'tempête rafales ouragan', (k) => {
    T(k, { d: 6, w: 'noise', bp: [400, 1200, 600, 1500, 500], q: 1.2, e: 'pad', g: 0.6 });
    T(k, { d: 6, w: 'noise', bp: [800, 2000, 900, 2500, 1200], q: 6, e: 'pad', g: 0.2 });
    T(k, { d: 6, w: 'brown', lp: 200, e: 'pad', g: 0.4 });
  }],
  ['rain', 'Pluie', 8, 'pluie averse eau', (k) => rain(k, 8)],
  ['rain-heavy', 'Grosse pluie', 8, 'averse déluge pluie forte', (k) => { rain(k, 8, 0.6, 140, 9000); T(k, { d: 8, w: 'brown', lp: 400, e: 'pad', g: 0.3 }); }],
  ['rain-window', 'Pluie sur la vitre', 8, 'pluie fenêtre vitre cosy', (k) => {
    T(k, { d: 8, w: 'pink', lp: 2500, hp: 300, e: 'pad', a: 0.6, g: 0.25 });
    fastClicks(k, 0, 8, 18, 0.2, { bp: 4500, q: 1.5, pan: -0.5, len: [0.004, 0.012] });
    fastClicks(k, 0, 8, 18, 0.2, { bp: 4500, q: 1.5, pan: 0.5, len: [0.004, 0.012] });
  }],
  ['thunder', 'Tonnerre', 6, 'orage foudre éclair', (k) => {
    k.revSize = 3;
    T(k, { t: 0.1, d: 0.25, w: 'noise', hp: 1500, lp: 6000, a: 0.005, g: 0.7 });
    T(k, { d: 5.5, w: 'brown', lp: [800, 300, 150], e: [0, 1, 0.7, 0.9, 0.5, 0.6, 0.3, 0.1, 0], a: 0.05, g: 1, rev: 0.6 });
    S(k, 0.1, 0.8, 30, (t) => T(k, { t, d: 0.03, w: 'noise', bp: k.r(500, 3000), g: k.r(0.1, 0.4) }));
  }],
  ['thunder-far', 'Tonnerre lointain', 6, 'orage loin grondement', (k) => {
    k.revSize = 3;
    T(k, { d: 5.8, w: 'brown', lp: [300, 200, 120], e: [0, 0.6, 1, 0.7, 0.8, 0.4, 0.2, 0], g: 1, rev: 0.7 });
  }],
  ['storm', 'Orage', 10, 'orage pluie tonnerre', (k) => {
    rain(k, 10, 0.5, 110, 8000);
    T(k, { t: 3, d: 6, w: 'brown', lp: [900, 300, 150], e: [0, 1, 0.7, 0.9, 0.5, 0.3, 0], a: 0.03, g: 1, rev: 0.5 });
    T(k, { t: 3, d: 0.25, w: 'noise', hp: 1500, g: 0.6 });
  }],
  ['waves', 'Vagues', 10, 'mer océan plage vagues', (k) => waves(k, 10)],
  ['stream', 'Ruisseau', 8, 'ruisseau eau courante source', (k) => {
    T(k, { d: 8, w: 'pink', bp: 1500, q: 0.5, e: 'pad', a: 0.5, g: 0.2 });
    fastDrops(k, 0, 8, 20, 500, 1500, 0.12, -0.4, 0.04);
    fastDrops(k, 0, 8, 20, 500, 1500, 0.12, 0.4, 0.04);
  }],
  ['river', 'Rivière', 8, 'rivière fleuve eau', (k) => {
    T(k, { d: 8, w: 'pink', lp: 2500, e: 'pad', a: 0.5, g: 0.5 });
    T(k, { d: 8, w: 'brown', lp: 500, e: 'pad', a: 0.5, g: 0.3 });
    fastDrops(k, 0, 8, 30, 400, 1200, 0.1, -0.4, 0.04);
    fastDrops(k, 0, 8, 30, 400, 1200, 0.1, 0.4, 0.04);
  }],
  ['waterfall', 'Cascade', 8, 'cascade chute eau', (k) => {
    T(k, { d: 8, w: 'noise', lp: 5000, hp: 200, e: 'pad', a: 0.5, g: 0.5 });
    T(k, { d: 8, w: 'pink', lp: 1500, e: 'pad', a: 0.5, g: 0.4 });
  }],
  ['fire', 'Feu de camp', 8, 'feu bois crépite camp', (k) => fire(k, 8)],
  ['drop', "Goutte d'eau", 0.5, 'goutte eau plic', (k) => T(k, { d: 0.08, f: [k.v(700), 1900], a: 0.001, g: 0.6, rev: 0.2 })],
  ['drip', 'Robinet qui goutte', 4, 'robinet goutte fuite', (k) => { for (let t = 0; t < 3.8; t += k.r(0.8, 1)) T(k, { t, d: 0.08, f: [k.r(650, 750), 1900], a: 0.001, g: 0.6, rev: 0.3 }); }],
  ['splash', 'Plouf', 1.5, 'plouf eau tomber piscine', (k) => {
    T(k, { d: 0.5, w: 'noise', lp: [3000, 600], a: 0.005, g: 0.8 });
    T(k, { d: 0.3, w: 'noise', bp: 1500, q: 1, g: 0.4 });
    bubbles(k, 0.1, 1, 25, 0.12, 300, 700);
  }],
  ['big-splash', 'Gros plongeon', 2.5, 'plongeon piscine bombe eau', (k) => {
    T(k, { d: 1.2, w: 'noise', lp: [2500, 300], a: 0.005, g: 1 });
    T(k, { d: 0.5, f: [120, 50], g: 0.6 });
    bubbles(k, 0.2, 2, [40, 5], 0.12, 200, 500);
  }],
  ['bubbles', 'Bulles', 2, 'bulles eau', (k) => bubbles(k, 0, 1.9, 15, 0.3)],
  ['underwater', "Sous l'eau", 8, 'sous marin plongée eau', (k) => {
    T(k, { d: 8, w: 'brown', lp: 400, e: 'pad', a: 0.8, trem: [0.2, 0.3], g: 0.6 });
    bubbles(k, 0, 8, 2, 0.15, 150, 400);
    T(k, { d: 8, f: 60, e: 'pad', g: 0.08 });
  }],
  ['earthquake', 'Tremblement de terre', 6, 'séisme grondement sol', (k) => {
    T(k, { d: 6, w: 'brown', lp: [120, 250, 120], trem: [8, 0.6], e: 'pad', g: 1 });
    S(k, 0.5, 5, 6, (t) => T(k, { t, d: 0.1, w: 'noise', lp: 1200, g: k.r(0.1, 0.3) }));
    creak(k, 1.5, 2, 0.15, 0, 30);
  }],
  ['leaves', 'Bruissement de feuilles', 4, 'feuilles arbre vent automne', (k) => {
    T(k, { d: 4, w: 'noise', bp: 3500, q: 0.5, e: 'pad', trem: [k.r(0.5, 1.5), 0.7], g: 0.25 });
    S(k, 0, 4, 30, (t) => T(k, { t, d: 0.02, w: 'noise', bp: k.r(2000, 6000), g: k.r(0.05, 0.15) }));
  }],
  ['ice-crack', 'Glace qui craque', 2, 'glace craquer lac gelé', (k) => S(k, 0, 1.8, 4, (t) => {
    T(k, { t, d: 0.02, w: 'noise', hp: 2000, g: 0.6 });
    T(k, { t, d: 0.3, f: [k.r(700, 1200), k.r(150, 300)], g: 0.3, rev: 0.4 });
  })],
  ['hail', 'Grêle', 6, 'grêle grêlons orage', (k) => {
    T(k, { d: 6, w: 'pink', lp: 4000, hp: 400, e: 'pad', g: 0.25 });
    fastClicks(k, 0, 6, 40, 0.3, { hp: 3000, pan: -0.5, len: [0.004, 0.01] });
    fastClicks(k, 0, 6, 40, 0.3, { hp: 3000, pan: 0.5, len: [0.004, 0.01] });
  }],
]);

cat('Ville & transports', '🚗', [
  ['car-horn', 'Klaxon de voiture', 1, 'klaxon voiture tut', (k) => honk(k, 0, 0.7, [k.v(420, 0.03), 520], 0.4, 0.4, 2000)],
  ['car-horn-double', 'Klaxon double (tut tut)', 1, 'klaxon tut tut', (k) => { for (const t of [0, 0.3]) honk(k, t, 0.2, [k.v(420, 0.03), 520], 0.4, 0.4, 2000); }],
  ['old-horn', 'Klaxon ancien (aouga)', 1.3, 'vieux klaxon aouga rétro', (k) => {
    for (const t of [0, 0.62]) T(k, { t, d: 0.55, w: 'sawtooth', f: [180, 360, 340], lp: [800, 2500], dist: 0.5, e: 'flat', a: 0.03, g: 0.35 });
  }],
  ['car-pass', 'Voiture qui passe', 4, 'voiture passe route trafic', (k) => {
    engine(k, { d: 4, f: [k.v(95), 92, 70, 66], lp: [400, 1200, 400], e: [0, 0.2, 1, 0.2, 0], pan: [-1, -0.6, 0.6, 1] });
    T(k, { d: 4, w: 'brown', lp: [300, 900, 300], e: [0, 0.2, 1, 0.2, 0], g: 0.6, pan: [-1, -0.6, 0.6, 1] });
    T(k, { d: 4, w: 'noise', bp: [600, 1200, 500], e: [0, 0.2, 1, 0.2, 0], g: 0.2, pan: [-1, -0.6, 0.6, 1] });
  }],
  ['engine-idle', 'Moteur au ralenti', 4, 'moteur voiture ralenti', (k) => {
    T(k, { d: 4, w: 'sawtooth', f: k.v(32), lp: 300, dist: 0.4, e: 'pad', trem: [16, 0.5], g: 0.6 });
    T(k, { d: 4, w: 'square', f: 64, lp: 250, e: 'pad', g: 0.2 });
  }],
  ['car-start', 'Démarrage de voiture', 4, 'démarrer moteur clé', (k) => {
    T(k, { d: 1, w: 'sawtooth', f: 18, lp: 600, trem: [12, 0.9], e: 'flat', g: 0.4 });
    engine(k, { t: 1, d: 3, f: [30, 60, 35, 33], lp: [400, 1200, 400], e: [0, 1, 1, 0.8, 0.8, 0] });
  }],
  ['car-rev', 'Moteur qui rugit', 3, 'accélération vroum moteur', (k) => engine(k, { d: 2.8, f: [35, k.v(140), 120], lp: [500, 3000, 2000], dist: 0.5, e: [0, 1, 1, 1, 0], g: 0.45 })],
  ['motorbike', 'Moto qui passe', 4, 'moto deux roues passe', (k) => engine(k, { d: 4, f: [k.v(130), 125, 90, 85], lp: [800, 3000, 800], dist: 0.5, e: [0, 0.2, 1, 0.2, 0], pan: [-1, -0.5, 0.5, 1] })],
  ['race-car', 'Voiture de course', 3, 'course formule bolide', (k) => engine(k, { d: 3, f: [k.v(400), 380, 250, 230], lp: [2000, 6000, 2000], dist: 0.4, e: [0, 0.2, 1, 0.2, 0], pan: [-1, -0.5, 0.5, 1], g: 0.4 })],
  ['tires', 'Crissement de pneus', 2, 'freinage pneus dérapage', (k) => {
    T(k, { d: 1.6, w: 'sawtooth', f: [k.v(1400), 1300, 1200], vib: [20, 0.4], bp: 2000, q: 3, dist: 0.3, e: [0, 1, 1, 0.8, 0], g: 0.25 });
    T(k, { d: 1.6, w: 'noise', bp: 2500, q: 2, e: [0, 1, 1, 0.8, 0], g: 0.3 });
  }],
  ['car-crash', 'Accident de voiture', 3.2, 'crash collision accident', (k) => {
    T(k, { d: 0.8, w: 'sawtooth', f: [1400, 1250], vib: [20, 0.4], bp: 2000, q: 3, dist: 0.3, e: 'flat', g: 0.25 });
    boom(k, 0.8, 0.9, 0.3);
    metal(k, 0.8, 180, 1.5, 0.4);
    metal(k, 0.85, 260, 1.2, 0.3);
    S(k, 0.82, 1, [60, 5], (t) => glass(k, t, k.r(2500, 6000), k.r(0.1, 0.4), k.r(0.05, 0.15)));
  }],
  ['police', 'Sirène de police (US)', 4, 'police sirène urgence', (k) => siren(k, 4, [700, 1500, 700, 1500, 700])],
  ['siren-yelp', 'Sirène rapide', 3, 'sirène yelp urgence police', (k) => siren(k, 3, Array.from({ length: 25 }, (_, i) => (i % 2 ? 1500 : 700)))],
  ['siren-fr', 'Sirène pin-pon', 4, 'pompiers ambulance pin pon france', (k) => {
    for (let i = 0; i < 8; i++) { const f = i % 2 ? 587 : 440; T(k, { t: i * 0.5, d: 0.5, w: 'sawtooth', f, lp: 2200, e: 'flat', a: 0.02, rel: 0.01, g: 0.3 }); T(k, { t: i * 0.5, d: 0.5, w: 'square', f: f * 1.003, lp: 1500, e: 'flat', a: 0.02, rel: 0.01, g: 0.12 }); }
  }],
  ['train-horn', 'Klaxon de train', 3, 'train corne sifflet', (k) => {
    for (const f of [311, 370, 466]) T(k, { d: 2.4, w: 'sawtooth', f: k.v(f, 0.01), det: 8, lp: 2000, dist: 0.3, e: [0, 1, 1, 0.9, 0], a: 0.05, g: 0.25, rev: 0.4 });
  }],
  ['train', 'Train sur les rails', 6, 'train rails tchou wagon', (k) => {
    T(k, { d: 6, w: 'brown', lp: 300, e: 'pad', a: 0.5, g: 0.6 });
    T(k, { d: 6, w: 'noise', bp: 2000, q: 0.5, e: 'pad', trem: [8, 0.4], g: 0.1 });
    for (let t = 0.3; t < 5.8; t += 1.1) { thud(k, t, 0.6, 120); thud(k, t + 0.14, 0.6, 110); metal(k, t, 600, 0.2, 0.08); }
  }],
  ['plane', 'Avion qui passe', 8, 'avion ciel passe', (k) => {
    T(k, { d: 8, w: 'noise', lp: [800, 3000, 800], hp: 100, e: [0, 0.3, 1, 0.4, 0], g: 0.7, pan: [-1, 1] });
    T(k, { d: 8, f: [3200, 3000, 2600], e: [0, 0.3, 1, 0.4, 0], g: 0.03, pan: [-1, 1] });
    T(k, { d: 8, w: 'brown', lp: 200, e: [0, 0.3, 1, 0.4, 0], g: 0.4 });
  }],
  ['jet', 'Avion de chasse', 5, 'jet avion chasse rapide', (k) => {
    T(k, { d: 5, w: 'noise', lp: [1000, 8000, 1500], e: [0, 0.2, 1, 0.3, 0], g: 0.8, pan: [-1, 1] });
    T(k, { d: 5, w: 'sawtooth', f: [3000, 2800, 1500], lp: 5000, e: [0, 0.2, 1, 0.3, 0], g: 0.05, pan: [-1, 1] });
  }],
  ['helicopter', 'Hélicoptère', 5, 'hélico rotor', (k) => {
    T(k, { d: 5, w: 'noise', lp: 700, trem: [k.v(16), 0.9], e: 'pad', g: 0.8 });
    T(k, { d: 5, w: 'brown', lp: 200, trem: [16, 0.9], e: 'pad', g: 0.6 });
    T(k, { d: 5, w: 'sawtooth', f: 1100, hp: 800, e: 'pad', g: 0.02 });
  }],
  ['bike-bell', 'Sonnette de vélo', 1.2, 'vélo dring sonnette', (k) => { for (const t of [0, 0.12, 0.45, 0.57]) M(k, { t, f: k.v(2600), parts: [[1, 0.6, 0.4], [1.48, 0.5, 0.25], [2.31, 0.3, 0.15]], g: 0.4 }); }],
  ['reverse-beep', 'Bip de recul (camion)', 3, 'camion marche arrière bip', (k) => { for (let t = 0; t < 2.8; t += 0.8) T(k, { t, d: 0.4, f: 1100, e: 'flat', g: 0.4 }); }],
  ['air-brake', 'Freins pneumatiques', 1.2, 'bus camion pssht frein', (k) => T(k, { d: 1, w: 'noise', hp: 2000, bp: 4000, q: 0.7, e: [0, 1, 0.8, 0.4, 0], a: 0.005, g: 0.5 })],
  ['elevator', 'Ascenseur (ding)', 1.5, 'ascenseur arrivée étage', (k) => chime(k, 0, k.v(N('E6'), 0.02), 1.3, 0.5)],
  ['subway', 'Métro (signal et portes)', 3, 'métro rame portes signal', (k) => {
    chord('G5 E5 C5').forEach((f, i) => chime(k, i * 0.35, f, 1, 0.35));
    T(k, { t: 1.4, d: 1, w: 'noise', hp: 2000, bp: 3500, e: [0, 1, 0.6, 0], g: 0.4 });
    thud(k, 2.3, 0.5, 120);
  }],
  ['crosswalk', 'Feu piéton (bips)', 3, 'passage piéton feu bips', (k) => { for (let t = 0; t < 2.9; t += 0.15) T(k, { t, d: 0.03, w: 'square', f: 900, lp: 2000, e: 'flat', g: 0.15 }); }],
  ['boat-horn', 'Corne de bateau', 4, 'bateau paquebot port', (k) => {
    k.revSize = 3;
    T(k, { d: 3.5, w: 'sawtooth', f: k.v(90), det: 6, lp: 600, dist: 0.3, e: 'pad', a: 0.1, g: 0.5, rev: 0.6 });
    T(k, { d: 3.5, w: 'sawtooth', f: 180, lp: 900, e: 'pad', a: 0.1, g: 0.2, rev: 0.6 });
  }],
  ['skateboard', 'Skate qui roule', 3, 'skate roulettes', (k) => {
    T(k, { d: 3, w: 'brown', lp: 400, e: 'pad', trem: [k.r(6, 9), 0.2], g: 0.5 });
    for (let t = 0.4; t < 2.6; t += 0.6) click(k, t, 1200, 0.4);
    wood(k, 2.7, 300, 0.6);
  }],
  ['bus-door', 'Portes de bus', 1.6, 'bus portes ouverture pssht', (k) => {
    T(k, { d: 0.6, w: 'noise', hp: 2500, e: [0, 1, 0.5, 0], g: 0.5 });
    T(k, { t: 0.4, d: 0.9, w: 'sawtooth', f: 90, lp: 400, e: 'flat', g: 0.2 });
    thud(k, 1.3, 0.5, 120);
  }],
]);

cat('Maison & objets', '🏠', [
  ['knock', 'Toc toc à la porte', 1.2, 'frapper porte toc', (k) => {
    for (const t of [0, 0.2, 0.4]) { wood(k, t, k.v(180), 0.8); T(k, { t, d: 0.04, w: 'noise', lp: 1200, g: 0.4 }); T(k, { t, d: 0.08, f: [140, 90], g: 0.4 }); }
  }],
  ['door-creak', 'Porte qui grince', 2.5, 'grincement porte vieille', (k) => creak(k, 0, 2.4, 0.5, 0.1, k.v(50))],
  ['door-close', 'Porte qui se ferme', 1.2, 'fermer porte', (k) => { thud(k, 0, 0.9, 90); click(k, 0.03, 2500, 0.5); }],
  ['door-slam', 'Porte qui claque', 1.5, 'claquer porte colère', (k) => {
    T(k, { d: 0.5, f: [100, 45], g: 1, rev: 0.3 });
    T(k, { d: 0.3, w: 'noise', lp: 1500, g: 0.8, rev: 0.3 });
    S(k, 0.05, 0.3, 30, (t) => click(k, t, 1800, 0.15));
  }],
  ['door-open', "Porte qui s'ouvre", 1.4, 'ouvrir porte poignée', (k) => { click(k, 0, 2200, 0.6); click(k, 0.12, 1800, 0.5); creak(k, 0.2, 1.1, 0.25, 0.1, 60); }],
  ['keys', 'Trousseau de clés', 1.5, 'clés trousseau métal', (k) => S(k, 0, 1.2, [40, 10], (t) => M(k, { t, f: k.r(2500, 6000), parts: [[1, 0.15, 0.3], [2.7, 0.1, 0.15], [5.1, 0.06, 0.08]], g: k.r(0.05, 0.2), pan: k.r(-0.5, 0.5) }))],
  ['glass-clink', 'Verres qui trinquent', 2, 'trinquer santé verres apéro', (k) => { glass(k, 0, k.v(2400), 1.5, 0.5); glass(k, 0.008, 2650, 1.3, 0.4); }],
  ['pour', "Verser de l'eau", 3, 'verser eau verre boisson', (k) => {
    T(k, { d: 2.8, w: 'noise', bp: [500, 1400], q: 3, e: 'pad', g: 0.3 });
    S(k, 0, 2.8, 30, (t, _i, x) => T(k, { t, d: 0.04, f: [k.r(300, 600) * (1 + x), k.r(800, 1200) * (1 + x)], g: 0.08 }));
  }],
  ['clock', 'Horloge (tic-tac)', 4, 'horloge tic tac temps', (k) => { for (let i = 0; i < 8; i++) M(k, { t: i * 0.5, f: i % 2 ? 2200 : 2600, parts: [[1, 0.03, 0.5], [2.3, 0.02, 0.2]], g: 0.5 }); }],
  ['alarm-clock', 'Réveil qui sonne', 3, 'réveil matin sonnerie', (k) => {
    for (const t0 of [0, 1.1, 2.2]) for (let t = t0; t < t0 + 0.8; t += 1 / 22) M(k, { t, f: 2000, parts: [[1, 0.08, 0.3], [2.6, 0.05, 0.15]], g: 0.3 });
  }],
  ['microwave', 'Micro-ondes (fin)', 2, 'micro ondes bip cuisine', (k) => {
    T(k, { d: 0.6, w: 'sawtooth', f: 60, lp: 200, e: 'flat', g: 0.3 });
    for (const t of [0.7, 1.05, 1.4]) T(k, { t, d: 0.25, f: 2000, e: 'flat', g: 0.3 });
  }],
  ['kettle', 'Bouilloire qui siffle', 4, 'bouilloire thé eau chaude', (k) => {
    T(k, { d: 3.8, f: [1600, 2200, 2300], vib: [6, 0.1], e: [0, 0.3, 1, 1, 1, 0], g: 0.3 });
    T(k, { d: 3.8, w: 'noise', bp: [2000, 2300], q: 8, e: [0, 0.3, 1, 1, 0], g: 0.1 });
    T(k, { d: 3.8, w: 'brown', lp: 300, e: 'pad', g: 0.2 });
  }],
  ['zipper', 'Fermeture éclair', 1, 'zip fermeture vêtement sac', (k) => {
    let t = 0;
    while (t < 0.8) { const x = t / 0.8; T(k, { t, d: 0.006, w: 'noise', bp: 3000, q: 2, g: 0.3 }); T(k, { t, d: 0.004, w: 'square', f: k.r(1000, 1500), g: 0.05 }); t += 1 / (60 + 80 * x); }
  }],
  ['paper', 'Papier froissé', 2, 'papier froisser boule', (k) => S(k, 0, 1.8, [60, 30], (t) => T(k, { t, d: k.r(0.005, 0.03), w: 'noise', bp: k.r(1500, 6000), q: k.r(0.5, 2), g: k.r(0.1, 0.5) }))],
  ['page', 'Page qui tourne', 0.8, 'livre page tourner', (k) => {
    T(k, { d: 0.5, w: 'noise', bp: [1500, 3500, 2000], q: 0.6, e: [0, 0.4, 1, 0.3, 0], g: 0.5, pan: [-0.3, 0.3] });
    T(k, { t: 0.45, d: 0.05, w: 'noise', lp: 2000, g: 0.4 });
  }],
  ['pen-click', 'Stylo (clic)', 0.3, 'stylo bic clic', (k) => { click(k, 0, 4000, 0.6); click(k, 0.08, 3200, 0.4); }],
  ['shutter', 'Appareil photo', 0.35, 'photo déclencheur', (k) => {
    T(k, { d: 0.05, w: 'noise', bp: 3000, q: 2, a: 0.001, g: 0.9 });
    T(k, { t: 0.12, d: 0.08, w: 'noise', bp: 2000, q: 2, a: 0.001, g: 0.8 });
  }],
  ['camera-film', 'Appareil argentique', 1, 'pellicule rétro photo avance', (k) => {
    T(k, { d: 0.05, w: 'noise', bp: 3000, q: 2, g: 0.9 });
    T(k, { t: 0.1, d: 0.06, w: 'noise', bp: 2000, q: 2, g: 0.7 });
    for (let i = 0; i < 12; i++) click(k, 0.3 + i * 0.04, 2500, 0.3);
  }],
  ['typewriter', 'Machine à écrire', 1.8, 'taper texte rétro', (k) => {
    for (let i = 0; i < 9; i++) { T(k, { t: i * 0.13 + (i % 3) * 0.02, d: 0.04, w: 'noise', bp: 2500, q: 3, a: 0.001, g: 0.7 }); thud(k, i * 0.13 + (i % 3) * 0.02, 0.2, 200); }
    M(k, { t: 1.25, f: 2093, parts: [[1, 0.5, 0.4], [2.7, 0.3, 0.1]], g: 0.4 });
  }],
  ['scissors', 'Ciseaux', 0.7, 'couper ciseaux', (k) => { for (const t of [0, 0.3]) { T(k, { t, d: 0.05, w: 'noise', hp: 4000, bp: 6000, q: 2, g: 0.5 }); M(k, { t, f: 3200, parts: [[1, 0.08, 0.2], [2.4, 0.05, 0.1]], g: 0.3 }); } }],
  ['can-open', "Canette qu'on ouvre", 1, 'canette soda ouvrir pschitt', (k) => {
    T(k, { d: 0.01, w: 'noise', bp: 2500, g: 0.8 });
    M(k, { f: 1800, parts: [[1, 0.06, 0.3]], g: 0.3 });
    T(k, { t: 0.02, d: 0.7, w: 'noise', hp: 3000, bp: 5000, q: 0.6, g: 0.5 });
  }],
  ['champagne', 'Bouchon de champagne', 2, 'champagne fête bouchon', (k) => {
    T(k, { d: 0.05, f: [900, 250], g: 0.8 });
    T(k, { d: 0.03, w: 'noise', bp: 1500, g: 0.7 });
    fastClicks(k, 0.1, 1.8, [150, 20], 0.2, { hp: 5000, len: [0.002, 0.005] });
    T(k, { t: 0.1, d: 1.8, w: 'noise', hp: 6000, g: 0.1 });
  }],
  ['coin-drop', 'Pièce qui tombe', 1.5, 'pièce tombe sol monnaie', (k) => {
    [0, 0.25, 0.42, 0.54, 0.63, 0.69, 0.73, 0.76, 0.78].forEach((t, i) => M(k, { t, f: k.v(4000, 0.05), parts: [[1, 0.3, 0.3], [2.4, 0.2, 0.15], [4.1, 0.1, 0.08]], g: 0.4 * 0.85 ** i }));
    S(k, 0.8, 0.5, [60, 120], (t, _i, x) => click(k, t, 4000, 0.1 * (1 - x)));
  }],
  ['coins', 'Poignée de pièces', 1.4, 'monnaie argent pièces', (k) => S(k, 0, 1, [60, 10], (t) => M(k, { t, f: k.r(3000, 6000), parts: [[1, 0.25, 0.3], [2.4, 0.15, 0.12]], g: k.r(0.05, 0.2), pan: k.r(-0.6, 0.6) }))],
  ['drawer', 'Tiroir', 1.2, 'tiroir meuble ouvrir', (k) => { T(k, { d: 0.6, w: 'noise', bp: 700, q: 0.8, e: [0, 1, 1, 0.6, 0], trem: [30, 0.3], g: 0.4 }); thud(k, 0.6, 0.6, 130); }],
  ['switch', 'Interrupteur', 0.3, 'lumière interrupteur', (k) => { T(k, { d: 0.015, w: 'noise', bp: 3500, q: 3, g: 0.8 }); M(k, { f: 2200, parts: [[1, 0.04, 0.3]], g: 0.3 }); }],
  ['flush', "Chasse d'eau", 5, 'toilettes wc chasse', (k) => {
    T(k, { d: 4.5, w: 'noise', bp: [800, 1500, 600], q: 0.6, e: [0, 1, 1, 0.7, 0.4, 0], g: 0.5 });
    bubbles(k, 0.5, 3.5, 20, 0.15, 150, 500);
  }],
  ['doorbell', 'Sonnette (ding-dong)', 2.5, 'sonnette porte visite', (k) => {
    M(k, { f: k.v(N('E5'), 0.02), parts: [[1, 1.5, 0.5], [2, 0.8, 0.2], [3, 0.5, 0.1]], g: 0.5 });
    M(k, { t: 0.6, f: N('C5'), parts: [[1, 1.8, 0.5], [2, 0.9, 0.2], [3, 0.5, 0.1]], g: 0.5 });
  }],
  ['phone-old', 'Téléphone ancien', 3, 'téléphone sonne rétro', (k) => {
    for (const t0 of [0, 1.6]) for (let t = t0; t < t0 + 1; t += 0.05) { M(k, { t, f: 1800, parts: [[1, 0.06, 0.3], [2.4, 0.04, 0.15]], g: 0.25 }); M(k, { t: t + 0.025, f: 2300, parts: [[1, 0.06, 0.3]], g: 0.2 }); }
  }],
  ['phone-ring', 'Sonnerie de portable', 3, 'portable sonnerie appel', (k) => {
    for (const t0 of [0, 1.5]) chord('E5 B5 A5 E6 B5 A5').forEach((f, i) => marimba(k, t0 + i * 0.16, f, 0.4, 0.45));
  }],
  ['vibrate', 'Vibreur', 2, 'téléphone vibre vibreur', (k) => { for (const t of [0, 0.6, 1.2]) T(k, { t, d: 0.4, w: 'sawtooth', f: 140, lp: 400, e: 'flat', trem: [40, 0.3], g: 0.4 }); }],
  ['cash', 'Caisse enregistreuse (ka-ching)', 1.5, 'argent caisse vente kaching', (k) => {
    T(k, { d: 0.15, w: 'noise', bp: 1500, trem: [30, 0.6], g: 0.4 });
    M(k, { t: 0.15, f: 2800, parts: [[1, 1, 0.4], [1.5, 0.8, 0.25], [2.76, 0.5, 0.1]], g: 0.5 });
  }],
  ['stir', 'Cuillère dans une tasse', 2.5, 'café thé tasse remuer', (k) => { for (let t = 0; t < 2.3; t += k.r(0.18, 0.25)) glass(k, t, k.r(3000, 3500), 0.2, 0.15); }],
  ['sizzle', 'Friture (poêle)', 5, 'cuisine cuisson poêle friture', (k) => {
    T(k, { d: 5, w: 'noise', hp: 3000, e: 'pad', g: 0.2 });
    fastClicks(k, 0, 5, 150, 0.25, { hp: 4000, len: [0.002, 0.005] });
  }],
  ['tv-static', 'Neige de télé', 3, 'télé grésillement parasites', (k) => T(k, { d: 3, w: 'noise', hp: 200, lp: 9000, e: 'flat', g: 0.35 })],
  ['radio-tune', 'Recherche de station radio', 3, 'radio poste fréquence', (k) => {
    T(k, { d: 3, w: 'noise', bp: [500, 3000, 1000, 2000], q: 2, e: 'flat', g: 0.3 });
    T(k, { d: 3, f: [800, 3000, 1500, 2200], e: 'flat', g: 0.05 });
  }],
  ['vacuum', 'Aspirateur', 5, 'ménage aspirateur', (k) => {
    T(k, { d: 5, w: 'noise', bp: 1500, q: 0.4, e: 'pad', a: 0.4, g: 0.5 });
    T(k, { d: 5, w: 'sawtooth', f: [200, 450, 450], hp: 300, e: 'pad', a: 0.4, g: 0.05 });
  }],
  ['hairdryer', 'Sèche-cheveux', 4, 'sèche cheveux salle de bain', (k) => {
    T(k, { d: 4, w: 'noise', lp: 3000, e: 'pad', a: 0.2, g: 0.5 });
    T(k, { d: 4, w: 'sawtooth', f: 600, lp: 1500, e: 'pad', a: 0.2, g: 0.04 });
  }],
  ['blender', 'Mixeur', 4, 'mixeur blender cuisine', (k) => {
    T(k, { d: 4, w: 'sawtooth', f: [120, 180, 180], dist: 0.3, lp: 1500, trem: [12, 0.4], e: 'pad', a: 0.3, g: 0.4 });
    T(k, { d: 4, w: 'noise', bp: 2000, e: 'pad', g: 0.2 });
  }],
  ['match', 'Allumette', 2, 'allumette feu frotter', (k) => {
    T(k, { d: 0.15, w: 'noise', bp: [2000, 5000], q: 1, a: 0.02, g: 0.6 });
    T(k, { t: 0.12, d: 0.5, w: 'noise', lp: [3000, 800], g: 0.4 });
    T(k, { t: 0.4, d: 1.5, w: 'noise', lp: 600, e: 'pad', g: 0.15 });
  }],
  ['lighter', 'Briquet', 1.2, 'briquet allumer flamme', (k) => {
    M(k, { f: 3000, parts: [[1, 0.05, 0.3], [2.3, 0.03, 0.2]], g: 0.4 });
    T(k, { d: 0.03, w: 'noise', hp: 3000, g: 0.6 });
    T(k, { t: 0.05, d: 1, w: 'noise', lp: 900, e: 'pad', g: 0.25 });
  }],
  ['book-close', 'Livre qui se ferme', 0.6, 'livre fermer', (k) => { T(k, { d: 0.08, w: 'noise', lp: 1500, g: 0.9 }); T(k, { d: 0.1, f: [120, 70], g: 0.5 }); }],
  ['knife-sharpen', 'Couteau aiguisé', 1.6, 'couteau lame aiguiser cuisine', (k) => {
    for (const t of [0, 0.6]) { T(k, { t, d: 0.45, w: 'noise', bp: [3000, 6000], q: 5, e: 'lin', a: 0.15, g: 0.4 }); metal(k, t + 0.43, 2500, 0.4, 0.15); }
  }],
  ['cup-set', 'Tasse posée', 0.6, 'tasse céramique table', (k) => { M(k, { f: k.v(2800), parts: [[1, 0.15, 0.3], [2.1, 0.08, 0.15]], g: 0.4 }); thud(k, 0, 0.3, 200); }],
  ['bottle-open', 'Décapsuler une bouteille', 1, 'bière bouteille décapsuleur', (k) => { metal(k, 0, 3000, 0.2, 0.3); T(k, { t: 0.02, d: 0.4, w: 'noise', hp: 2500, g: 0.4 }); }],
]);

cat('Horreur & suspense', '👻', [
  ['horror-sting', 'Stinger horreur', 3, 'peur horreur choc frisson', (k) => {
    k.revSize = 2.5;
    for (const n of ['D5', 'Eb5', 'E5', 'F5', 'F#5']) T(k, { d: 2.5, w: 'sawtooth', f: k.v(N(n), 0.01), det: 15, vib: [7, 0.25], trem: [11, 0.4], lp: [8000, 2000], a: 0.01, g: 0.1, dist: 0.2, rev: 0.6 });
    T(k, { d: 1.5, f: [60, 30], g: 0.6 });
  }],
  ['drone', 'Drone sombre', 10, 'sombre angoisse inquiétant fond', (k) => {
    k.revSize = 3;
    T(k, { d: 10, w: 'sawtooth', f: k.v(55), det: 18, lp: [200, 500, 250, 400, 200], e: 'pad', g: 0.3, rev: 0.5 });
    T(k, { d: 10, w: 'sawtooth', f: 58.3, det: 10, lp: 300, e: 'pad', g: 0.2 });
    T(k, { d: 10, w: 'brown', lp: 150, e: 'pad', g: 0.3 });
    T(k, { d: 10, f: 27.5, e: 'pad', g: 0.3 });
  }],
  ['tension', 'Montée angoissante', 6, 'tension angoisse monte suspense', (k) => {
    for (let i = 0; i < 5; i++) T(k, { d: 5.9, w: 'sawtooth', f: [110 * (1 + i * 0.06), 440 * (1 + i * 0.07)], det: 10, lp: [400, 4000], e: 'swell', trem: [k.r(6, 9), 0.3], g: 0.08, rev: 0.5 });
    T(k, { d: 5.9, w: 'noise', hp: [500, 6000], e: 'swell', g: 0.25 });
  }],
  ['jumpscare', 'Jump scare', 2.5, 'sursaut peur cri surprise', (k) => {
    for (const f of [1200, 1300, 1450, 1550]) T(k, { d: 1.5, w: 'sawtooth', f: k.v(f, 0.02), dist: 0.6, a: 0.002, g: 0.15, rev: 0.4 });
    T(k, { d: 0.5, w: 'noise', hp: 1000, a: 0.002, g: 0.6 });
    T(k, { d: 1.5, f: [60, 30], g: 0.7 });
  }],
  ['whispers', 'Murmures fantômes', 6, 'chuchotement fantôme esprit', (k) => {
    k.revSize = 3;
    S(k, 0, 5.5, 3, (t) => T(k, { t, d: k.r(0.3, 0.8), w: 'noise', fmts: [[k.r(500, 900), 5, 2], [k.r(1200, 2400), 6, 1.2]], e: [0, 1, 0.6, 1, 0], trem: [k.r(8, 14), 0.6], g: 0.3, pan: k.r(-1, 1), rev: 0.7 }));
  }],
  ['ghost', 'Gémissement de fantôme', 4, 'fantôme spectre hanté ouuuh', (k) => {
    k.revSize = 3;
    T(k, { d: 3.8, f: [k.v(400), 700, 500, 800, 450], vib: [5, 0.5], e: 'pad', g: 0.35, rev: 0.8 });
    T(k, { d: 3.8, w: 'triangle', f: [800, 1400, 1000, 1600, 900], vib: [5, 0.5], e: 'pad', g: 0.05, rev: 0.8 });
  }],
  ['creepy-musicbox', 'Boîte à musique inquiétante', 6, 'boîte musique horreur enfant', (k) => {
    k.revSize = 2.5;
    let t = 0;
    chord('A5 C6 E6 D6 C6 B5 G#5 A5').forEach((f, i) => { mbox(k, t, f * 2 ** (k.r(-15, 15) / 1200), 1.5, 0.4, { rev: 0.6 }); t += 0.5 + i * 0.05; });
  }],
  ['bell-toll', 'Glas (cloche lugubre)', 7, 'cloche église funèbre minuit', (k) => { k.revSize = 3; for (const t of [0, 3.5]) bell(k, t, k.v(110), 3.5, 0.6, { rev: 0.6 }); }],
  ['scary-heart', 'Cœur angoissant', 5, 'angoisse cœur peur', (k) => {
    for (let t = 0; t < 4.6; t += 0.75) heartbeat(k, t, 0.8, 0.3);
    T(k, { d: 5, w: 'sawtooth', f: 41, det: 15, lp: 200, e: 'pad', g: 0.2 });
  }],
  ['creak-long', 'Grincement sinistre', 4, 'grincement manoir hanté', (k) => { k.revSize = 2.5; creak(k, 0, 3.8, 0.5, 0.5, 35); }],
  ['heavy-steps', 'Pas lourds dans le couloir', 5, 'pas monstre couloir approche', (k) => { k.revSize = 2.5; for (let t = 0; t < 4.6; t += 0.9) { thud(k, t, 0.9, 80); T(k, { t, d: 0.4, w: 'brown', lp: 400, g: 0.3, rev: 0.7 }); } }],
  ['heavy-breath', 'Respiration inquiétante', 4, 'souffle monstre respiration', (k) => { k.revSize = 2.5; breath(k, 0, 1.3, 1.6, 0.6, 0.4, 0.4); }],
  ['suspense-clock', 'Tic-tac suspense', 6, 'compte à rebours tic tac tension', (k) => {
    for (let i = 0; i < 12; i++) { M(k, { t: i * 0.5, f: i % 2 ? 2200 : 2600, parts: [[1, 0.03, 0.5]], g: 0.4, rev: 0.3 }); if (i % 2 === 0) T(k, { t: i * 0.5, d: 0.5, f: 50, g: 0.4 }); }
  }],
  ['strings-shriek', 'Cordes stridentes', 2.5, 'violons stridents horreur coup', (k) => {
    for (const t of [0, 0.35, 0.7, 1.05]) { const f = k.r(2000, 2200); T(k, { t, d: 0.3, w: 'sawtooth', f: [f, f * 0.97], det: 20, vib: [12, 0.4], dist: 0.2, bp: 3000, q: 1, g: 0.25, rev: 0.5 }); }
  }],
  ['dark-hit', 'Impact sombre', 4, 'sombre coup grave horreur', (k) => {
    k.revSize = 3.5;
    boom(k, 0, 1, 0.6);
    for (const n of ['C2', 'C#2', 'G2']) T(k, { d: 3.5, w: 'sawtooth', f: N(n), det: 10, lp: 400, a: 0.01, g: 0.15, rev: 0.6 });
  }],
  ['growl', 'Grognement de monstre', 2.5, 'monstre grogner bête zombie', (k) => {
    T(k, { d: 2.2, w: 'sawtooth', f: [k.v(60), 80, 55], dist: 0.7, fmts: [[[300, 600, 400], 3, 3], [[800, 1100, 700], 4, 1.5]], trem: [30, 0.6], e: [0, 1, 0.8, 1, 0], g: 0.5 });
    T(k, { d: 2.2, w: 'brown', lp: 400, e: [0, 1, 0.8, 1, 0], g: 0.4 });
  }],
  ['haunted-radio', 'Radio hantée', 5, 'radio parasites fantôme voix', (k) => {
    T(k, { d: 5, w: 'noise', bp: 2000, q: 0.5, e: 'flat', trem: [3, 0.6], g: 0.3 });
    S(k, 0.5, 4, 1.5, (t) => T(k, { t, d: 0.4, w: 'sawtooth', f: k.r(150, 300), fmts: [[k.r(400, 900), 5, 2], [k.r(1200, 2000), 6, 1]], e: 'flat', g: 0.15, echo: [0.3, 0.5, 0.4] }));
  }],
  ['ticking-bomb', 'Bombe à retardement', 5, 'bombe compte à rebours bip', (k) => {
    let t = 0;
    let p = 0.5;
    while (t < 4.6) { click(k, t, 3000, 0.4); T(k, { t, d: 0.08, f: 1800, e: 'flat', g: 0.2 }); t += p; p = Math.max(0.1, p * 0.9); }
  }],
]);

cat('Science-fiction', '🚀', [
  ['blaster', 'Blaster (pew)', 0.5, 'pistolet laser pew tir', (k) => {
    T(k, { d: 0.25, w: 'square', f: [k.v(2000), 150], lp: 5000, g: 0.3 });
    T(k, { d: 0.3, w: 'sawtooth', f: [1500, 100], g: 0.2 });
    T(k, { d: 0.05, w: 'noise', hp: 2000, g: 0.3 });
  }],
  ['beam', 'Rayon', 2, 'rayon laser énergie continu', (k) => {
    T(k, { d: 1.8, w: 'sawtooth', f: k.v(300), fm: [2.01, 3], trem: [24, 0.5], lp: 3000, e: 'flat', g: 0.25 });
    T(k, { d: 1.8, f: [1200, 1260], vib: [8, 0.3], e: 'flat', g: 0.1 });
  }],
  ['teleport', 'Téléportation', 2, 'téléporter disparaître apparaître', (k) => {
    T(k, { d: 1.2, f: [300, k.v(3000)], vib: [30, 0.5], e: [0, 1, 0.8, 0], g: 0.2, rev: 0.5 });
    PENTA.forEach((f, i) => T(k, { t: i * 0.05, d: 0.4, f: f * 2, g: 0.05, rev: 0.5 }));
    T(k, { d: 1, w: 'noise', bp: [500, 6000], e: 'swell', g: 0.3 });
  }],
  ['charge', 'Rechargement', 2, 'charger énergie recharge', (k) => {
    T(k, { d: 1.8, w: 'sawtooth', f: [100, k.v(1600)], lp: [400, 6000], vib: [20, 0.5], e: 'swell', g: 0.25 });
    T(k, { d: 1.8, w: 'noise', hp: [1000, 8000], e: 'swell', g: 0.15 });
  }],
  ['power-down', 'Panne de courant', 2, 'panne arrêt coupure électricité', (k) => {
    T(k, { d: 1.8, w: 'sawtooth', f: [k.v(800), 30], lp: [5000, 100], e: [1, 1, 0.6, 0], g: 0.3 });
    T(k, { d: 1.8, w: 'square', f: [400, 15], e: [1, 1, 0.6, 0], g: 0.1 });
  }],
  ['spaceship', 'Vaisseau spatial', 8, 'vaisseau espace moteur', (k) => {
    T(k, { d: 8, w: 'sawtooth', f: k.v(45), det: 15, lp: [300, 500, 300], e: 'pad', g: 0.35, rev: 0.4 });
    T(k, { d: 8, f: 90, trem: [0.5, 0.3], e: 'pad', g: 0.3 });
    T(k, { d: 8, w: 'noise', lp: 600, e: 'pad', g: 0.2 });
    T(k, { d: 8, f: [1200, 1250], vib: [0.3, 0.2], e: 'pad', g: 0.03 });
  }],
  ['spaceship-pass', 'Passage de vaisseau', 4, 'vaisseau passe rapide', (k) => {
    T(k, { d: 4, w: 'sawtooth', f: [k.v(400), 380, 200, 180], det: 20, lp: [1000, 4000, 800], e: [0, 0.3, 1, 0.3, 0], g: 0.3, pan: [-1, 1] });
    T(k, { d: 4, w: 'noise', lp: [800, 5000, 600], e: [0, 0.3, 1, 0.3, 0], g: 0.5, pan: [-1, 1] });
  }],
  ['alien', 'Signal extraterrestre', 3, 'alien ovni message', (k) => { k.revSize = 2.5; S(k, 0, 2.7, 4, (t) => T(k, { t, d: 0.2, f: k.r(400, 1800), vib: [k.r(5, 20), 1], e: 'flat', g: 0.25, rev: 0.4, echo: [0.25, 0.4, 0.3] })); }],
  ['robot', 'Robot (bips)', 1.5, 'robot droïde bips', (k) => { for (let i = 0; i < 16; i++) T(k, { t: i * 0.08, d: 0.05, w: 'square', f: k.pick([440, 660, 880, 1320, 990]), lp: 4000, e: 'flat', g: 0.15 }); }],
  ['servo', 'Servomoteur', 0.8, 'moteur robot bras mécanique', (k) => {
    T(k, { d: 0.7, w: 'sawtooth', f: [200, k.v(500), 450], lp: 2500, bp: 1500, q: 2, e: 'flat', g: 0.2 });
    T(k, { d: 0.7, w: 'square', f: [400, 1000, 900], e: 'flat', g: 0.05 });
  }],
  ['robot-walk', 'Robot qui marche', 3, 'robot marche pas mécanique', (k) => {
    for (const t of [0, 1, 2]) { T(k, { t, d: 0.3, w: 'sawtooth', f: [300, 600], lp: 2000, e: 'flat', g: 0.15 }); metal(k, t + 0.35, 300, 0.4, 0.4); thud(k, t + 0.35, 0.5, 100); }
  }],
  ['scanner', 'Scanner', 3, 'scan analyse balayage', (k) => {
    T(k, { d: 3, f: [800, 2400, 800, 2400, 800], flin: true, e: 'flat', trem: [12, 0.5], g: 0.2 });
    T(k, { d: 3, w: 'noise', hp: 6000, e: 'flat', g: 0.03 });
  }],
  ['force-field', 'Champ de force', 4, 'bouclier énergie champ', (k) => {
    T(k, { d: 4, w: 'sawtooth', f: 120, lp: 800, trem: [7, 0.3], e: 'pad', g: 0.2 });
    T(k, { d: 4, w: 'noise', hp: 5000, trem: [37, 0.6], e: 'pad', g: 0.1 });
    T(k, { d: 4, f: 1800, vib: [5, 0.1], e: 'pad', g: 0.03 });
  }],
  ['hyperspace', 'Saut en hyperespace', 4, 'vitesse lumière saut warp', (k) => {
    T(k, { d: 1.8, w: 'noise', bp: [200, 8000], e: 'swell', g: 0.5 });
    T(k, { d: 1.8, w: 'sawtooth', f: [60, 2000], det: 20, lp: [200, 8000], e: 'swell', g: 0.2 });
    boom(k, 1.8, 0.9, 0.3);
    T(k, { t: 1.8, d: 2, w: 'noise', lp: [6000, 200], g: 0.4 });
  }],
  ['computer', 'Ordinateur (calcul)', 3, 'ordinateur données calcul rétro', (k) => {
    S(k, 0, 2.9, 25, (t) => T(k, { t, d: 0.03, w: 'square', f: k.pick(PENTA) * 2, lp: 5000, e: 'flat', g: 0.08 }));
    T(k, { d: 3, f: 120, e: 'pad', g: 0.05 });
  }],
  ['hologram', 'Hologramme', 3, 'hologramme projection futur', (k) => {
    T(k, { d: 3, f: 2000, det: 25, vib: [6, 0.1], trem: [17, 0.6], e: 'pad', g: 0.1 });
    T(k, { d: 3, f: 3000, det: 15, e: 'pad', g: 0.05 });
    T(k, { d: 3, w: 'noise', hp: 8000, trem: [17, 0.6], e: 'pad', g: 0.03 });
  }],
  ['red-alert', 'Alerte rouge', 3, 'alerte vaisseau danger', (k) => { for (const t of [0, 1, 2]) T(k, { t, d: 0.7, w: 'square', f: [400, 800], flin: true, lp: 2500, e: 'flat', g: 0.25 }); }],
  ['sliding-door', 'Porte coulissante (SF)', 1.2, 'porte automatique vaisseau', (k) => {
    T(k, { d: 0.9, w: 'noise', bp: [800, 2500, 1200], q: 1, e: [0, 1, 0.8, 0], g: 0.5 });
    T(k, { d: 0.8, w: 'sawtooth', f: [150, 300], lp: 1000, g: 0.1 });
    T(k, { d: 0.5, w: 'noise', hp: 4000, g: 0.2 });
  }],
  ['energy-ball', "Boule d'énergie", 2, 'énergie pouvoir magie boule', (k) => {
    T(k, { d: 2, w: 'sawtooth', f: 80, fm: [3.5, 4], lp: [500, 3000, 800], trem: [9, 0.4], e: 'pad', g: 0.25 });
    T(k, { d: 2, f: [600, 900], vib: [9, 1], e: 'pad', g: 0.1 });
  }],
  ['ufo', 'Soucoupe volante', 4, 'ovni soucoupe extraterrestre', (k) => {
    T(k, { d: 4, f: [k.v(600), 900], vib: [7, 4], e: 'pad', g: 0.25 });
    T(k, { d: 4, w: 'sawtooth', f: 300, vib: [7, 4], lp: 1500, e: 'pad', g: 0.05 });
  }],
  ['glitch-digital', 'Erreur numérique', 1.5, 'bug corruption numérique', (k) => {
    S(k, 0, 1.4, 20, (t) => T(k, { t, d: k.r(0.01, 0.08), w: k.pick(['square', 'sawtooth'] as const), f: k.r(100, 3000), crush: 2, e: 'flat', g: 0.15 }));
    noise8(k, 0.6, 0.3, 0.3, 10, 2);
  }],
]);

cat('Magie', '✨', [
  ['magic', 'Magie', 1.8, 'magique sort baguette', (k) => {
    [1568, 2093, 2637, 3136, 2637, 3520].forEach((f, i) => T(k, { t: i * 0.07, d: 0.9, f: k.v(f, 0.02), g: 0.18, rev: 0.3 }));
    T(k, { d: 1.5, w: 'noise', hp: [6000, 9000], a: 0.2, g: 0.12 });
  }],
  ['fairy', 'Poussière de fée', 3, 'fée scintillement paillettes', (k) => {
    k.revSize = 2.5;
    S(k, 0, 2.5, [30, 10], (t) => T(k, { t, d: k.r(0.1, 0.4), f: k.r(2500, 6000), g: k.r(0.04, 0.12), pan: k.r(-1, 1), rev: 0.6 }));
    T(k, { d: 2.5, w: 'noise', hp: 7000, e: [0, 1, 0], g: 0.05 });
  }],
  ['spell', 'Sortilège', 2.5, 'sort lancer magie', (k) => {
    whoosh(k, 0, 0.6, 400, 4000, 0.6);
    PENTA.forEach((f, i) => chime(k, 0.3 + i * 0.05, f * 2, 0.8, 0.12, { rev: 0.5 }));
    T(k, { t: 0.3, d: 1.8, w: 'noise', hp: 8000, e: 'pad', g: 0.06, rev: 0.4 });
  }],
  ['heal', 'Guérison', 3, 'soin guérir vie bonus', (k) => {
    k.revSize = 2.5;
    for (const f of chord('C4 E4 G4 B4')) T(k, { d: 2.8, w: 'sawtooth', f, det: 10, lp: 1500, e: 'pad', g: 0.06, rev: 0.6 });
    chord('C6 E6 G6 B6 C7').forEach((f, i) => chime(k, 0.4 + i * 0.12, f, 1, 0.12, { rev: 0.6 }));
  }],
  ['chimes', 'Carillon à vent', 5, 'carillon vent tubes zen', (k) => S(k, 0, 4.5, 4, (t) => M(k, { t, f: k.pick(PENTA.slice(5)), parts: [[1, 2.5, 0.3], [2.76, 1.5, 0.1], [5.4, 1, 0.05]], g: k.r(0.1, 0.3), pan: k.r(-0.8, 0.8), rev: 0.4 }))],
  ['harp', 'Glissando de harpe', 2.5, 'harpe rêve souvenir flashback', (k) => {
    const sc = chord('C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 B5 C6');
    sc.forEach((f, i) => P(k, { t: i * 0.045, f, d: 1.5, damp: 0.997, bright: 0.6, g: 0.3, pan: (i / sc.length) * 1.4 - 0.7, rev: 0.4 }));
  }],
  ['harp-down', 'Glissando de harpe descendant', 2.5, 'harpe descend rêve', (k) => {
    const sc = chord('C6 B5 A5 G5 F5 E5 D5 C5 B4 A4 G4 F4 E4 D4 C4');
    sc.forEach((f, i) => P(k, { t: i * 0.045, f, d: 1.5, damp: 0.997, bright: 0.6, g: 0.3, pan: 0.7 - (i / sc.length) * 1.4, rev: 0.4 }));
  }],
  ['portal', 'Portail magique', 5, 'portail vortex dimension', (k) => {
    T(k, { d: 5, w: 'noise', bp: [400, 1200, 400, 1200, 400], q: 4, e: 'pad', g: 0.4, rev: 0.5 });
    T(k, { d: 5, w: 'sawtooth', f: 65, det: 20, lp: 400, e: 'pad', g: 0.25 });
    T(k, { d: 5, f: [1200, 1800], vib: [3, 1], e: 'pad', g: 0.05, rev: 0.5 });
  }],
  ['transform', 'Transformation', 3, 'transformer métamorphose', (k) => {
    T(k, { d: 2, w: 'noise', bp: [300, 6000], e: 'swell', g: 0.4 });
    T(k, { d: 2, f: [200, 1600], vib: [15, 0.5], e: 'swell', g: 0.15 });
    for (const f of chord('C5 E5 G5 C6')) chime(k, 2, f, 1, 0.2, { rev: 0.5 });
  }],
  ['twinkle', 'Scintillement', 1, 'brillance étoile éclat', (k) => { T(k, { d: 0.4, f: k.v(3500), vib: [20, 0.3], g: 0.2, rev: 0.5 }); T(k, { t: 0.1, d: 0.3, f: 5250, g: 0.1, rev: 0.5 }); }],
  ['appear', 'Apparition', 2.2, 'apparaître surgir', (k) => {
    T(k, { d: 1, w: 'noise', hp: [3000, 8000], e: 'swell', g: 0.4 });
    for (const f of chord('E5 G#5 B5 E6')) chime(k, 1, f, 1, 0.2, { rev: 0.5 });
  }],
  ['vanish', 'Disparition magique', 2, 'disparaître évaporer', (k) => {
    for (const f of chord('E6 B5 G#5 E5')) chime(k, 0, f, 0.8, 0.15, { rev: 0.5 });
    T(k, { t: 0.2, d: 1, w: 'noise', hp: [8000, 2000], e: [0, 1, 0.3, 0], g: 0.3, rev: 0.4 });
  }],
  ['potion', 'Potion', 2.5, 'potion chaudron bulles sorcière', (k) => {
    bubbles(k, 0, 2.2, 12, 0.25, 150, 400);
    S(k, 0.3, 2, 6, (t) => T(k, { t, d: 0.3, f: k.r(2500, 5000), g: 0.06, rev: 0.5 }));
  }],
  ['wand', 'Coup de baguette', 1.2, 'baguette magique tchiing', (k) => {
    T(k, { d: 0.2, w: 'noise', hp: 3000, bp: [3000, 9000], e: [0, 1, 0.2, 0], g: 0.5 });
    chord('C7 G6 E6 C6').forEach((f, i) => T(k, { t: 0.15 + i * 0.04, d: 0.6, f, g: 0.12, rev: 0.4 }));
  }],
  ['enchant', 'Enchantement', 3, 'enchanté rêve conte de fées', (k) => {
    k.revSize = 2.5;
    for (let i = 0; i < 10; i++) chime(k, i * 0.22, k.pick(PENTA) * 2, 1.2, 0.15, { rev: 0.5, echo: [0.33, 0.35, 0.3] });
    T(k, { d: 3, w: 'sawtooth', f: N('C4'), det: 12, lp: 1200, e: 'pad', g: 0.05, rev: 0.5 });
  }],
]);

cat('Sport', '⚽', [
  ['referee', "Sifflet d'arbitre", 1, 'arbitre sifflet faute', (k) => {
    T(k, { d: 0.7, f: k.v(3000), trem: [32, 0.8], vib: [32, 0.3], e: 'flat', g: 0.35 });
    T(k, { d: 0.7, w: 'noise', bp: 3000, q: 3, trem: [32, 0.8], e: 'flat', g: 0.1 });
  }],
  ['referee-end', 'Coup de sifflet final', 2.6, 'fin du match sifflet', (k) => {
    for (const [t, d] of [[0, 0.25], [0.4, 0.25], [0.8, 1.4]]) { T(k, { t, d, f: 3000, trem: [32, 0.8], vib: [32, 0.3], e: 'flat', g: 0.35 }); T(k, { t, d, w: 'noise', bp: 3000, q: 3, trem: [32, 0.8], e: 'flat', g: 0.1 }); }
  }],
  ['ball-bounce', 'Rebond de ballon (basket)', 2, 'basket ballon dribble', (k) => {
    [0, 0.5, 0.85, 1.1, 1.28, 1.4].forEach((t, i) => { const g = 0.9 * 0.8 ** i; T(k, { t, d: 0.12, f: [k.v(160), 110], g }); T(k, { t, d: 0.03, w: 'noise', bp: 900, g: g * 0.6 }); T(k, { t, d: 0.05, f: 700, g: g * 0.06 }); });
  }],
  ['ball-kick', 'Frappe de balle (foot)', 0.7, 'foot ballon tir frappe', (k) => {
    T(k, { d: 0.12, f: [200, 90], g: 0.8 });
    T(k, { d: 0.05, w: 'noise', bp: 1200, g: 0.7 });
    T(k, { t: 0.05, d: 0.5, w: 'noise', bp: [2000, 800], q: 1.5, e: [0, 1, 0], g: 0.2 });
  }],
  ['boxing-bell', 'Cloche de boxe', 3, 'boxe round ring', (k) => { for (const t of [0, 0.25, 0.5]) M(k, { t, f: k.v(1050), parts: [[1, 1.5, 0.5], [2.4, 1, 0.25], [3.6, 0.7, 0.15], [5.1, 0.5, 0.1]], g: 0.5 }); }],
  ['buzzer', 'Buzzer de fin (basket)', 2, 'buzzer fin temps basket', (k) => {
    T(k, { d: 1.6, w: 'sawtooth', f: 240, det: 10, bp: 800, dist: 0.5, e: 'flat', g: 0.35 });
    T(k, { d: 1.6, w: 'square', f: 120, e: 'flat', g: 0.2 });
  }],
  ['net-swish', 'Panier (swish)', 0.6, 'panier basket filet', (k) => T(k, { d: 0.35, w: 'noise', bp: [2500, 5000], q: 1, e: [0, 1, 0.4, 0], g: 0.5 })],
  ['start-pistol', 'Pistolet de départ', 2, 'départ course top', (k) => {
    k.revSize = 2.5;
    T(k, { d: 0.15, w: 'noise', hp: 1000, lp: 8000, a: 0.0005, g: 1, rev: 0.6 });
    T(k, { d: 0.05, f: [400, 100], g: 0.5 });
  }],
  ['stopwatch', 'Chronomètre', 1.5, 'chrono temps course', (k) => { click(k, 0, 3500, 0.7); for (let i = 1; i < 6; i++) M(k, { t: i * 0.25, f: 3500, parts: [[1, 0.02, 0.3]], g: 0.3 }); }],
  ['goal', 'But ! (stade)', 5, 'but foot stade victoire', (k) => {
    crowd(k, 0, 4.9, 0.6, 20, ['o', 'a'], 150, 350, [0, 1, 1, 0.8, 0]);
    honk(k, 0.3, 1.2, [470, 590], 0.25, 0.6, 1300);
  }],
  ['golf', 'Coup de golf', 1.5, 'golf swing balle', (k) => {
    whoosh(k, 0, 0.3, 800, 4000, 0.4);
    T(k, { t: 0.3, d: 0.02, w: 'noise', hp: 2000, g: 0.9 });
    M(k, { t: 0.3, f: 2500, parts: [[1, 0.1, 0.4]], g: 0.4 });
  }],
  ['tennis', 'Coup de raquette (tennis)', 0.6, 'tennis raquette balle', (k) => {
    T(k, { d: 0.05, f: [k.v(500), 300], g: 0.7 });
    T(k, { d: 0.04, w: 'noise', bp: 1500, q: 1, g: 0.6 });
    M(k, { f: 900, parts: [[1, 0.1, 0.2]], g: 0.2 });
  }],
  ['bowling', 'Strike au bowling', 3, 'bowling quilles strike', (k) => {
    T(k, { d: 1.5, w: 'brown', lp: 300, trem: [6, 0.3], e: 'pad', g: 0.6 });
    S(k, 1.5, 0.5, 40, (t) => wood(k, t, k.r(500, 900), k.r(0.3, 0.6), { pan: k.r(-0.6, 0.6) }));
    T(k, { t: 1.5, d: 1, w: 'noise', lp: 2000, g: 0.3 });
  }],
  ['ping-pong', 'Ping-pong', 2.2, 'tennis de table ping pong', (k) => { for (let i = 0; i < 4; i++) { const t = i * 0.45; M(k, { t, f: 3500, parts: [[1, 0.03, 0.4]], g: 0.4, pan: i % 2 ? 0.5 : -0.5 }); M(k, { t: t + 0.22, f: 2600, parts: [[1, 0.04, 0.3]], g: 0.3 }); } }],
  ['crowd-stadium-chant', 'Chant de supporters', 5, 'supporters stade chant foule', (k) => {
    for (let b = 0; b < 4; b++) for (let i = 0; i < 10; i++) { const f = k.r(140, 260); voice(k, { t: b * 1.2 + k.r(0, 0.05), d: 0.9, f: [f, f * 1.12], v: 'o', g: 0.05, pan: k.r(-0.9, 0.9) }); }
    for (let b = 0; b < 4; b++) for (const o of [0, 0.3, 0.6]) clap1(k, b * 1.2 + o, 0.5);
  }],
]);

cat('Musique & jingles', '🎵', [
  ['fanfare', 'Fanfare de victoire', 3, 'victoire fanfare trompette gagné', (k) => {
    ([[0, 'C4', 0.14], [0.15, 'E4', 0.14], [0.3, 'G4', 0.14], [0.45, 'C5', 0.55], [1.02, 'G4', 0.18], [1.22, 'C5', 1.5]] as [number, string, number][]).forEach(([t, n, d]) => { brass(k, t, N(n), d, 0.25, { rev: 0.3 }); brass(k, t, N(n) * 1.5, d, 0.1, { rev: 0.3 }); });
    D.timpani(k, 1.22);
    D.crash(k, 1.22, { g: 0.3 });
  }],
  ['chord-happy', 'Accord joyeux (piano)', 3, 'piano accord majeur joyeux', (k) => chord('C4 E4 G4 C5').forEach((f, i) => piano(k, i * 0.015, f, 2.5, 0.3, { rev: 0.3 }))],
  ['chord-sad', 'Accord triste (piano)', 3, 'piano accord mineur triste émotion', (k) => chord('A3 C4 E4 A4').forEach((f, i) => piano(k, i * 0.02, f, 2.8, 0.3, { rev: 0.4 }))],
  ['chord-epic', 'Accord épique', 5, 'épique orchestre héroïque', (k) => {
    k.revSize = 3;
    for (const f of chord('D2 A2 D3 F#3 A3 D4')) { strings(k, 0, f, 4.8, 0.08, { rev: 0.5 }); brass(k, 0.5, f, 4.2, 0.06, { rev: 0.5, e: 'pad' }); }
    for (let t = 0; t < 1.5; t += 0.06) D.timpani(k, t, { g: 0.1 + t * 0.3, rev: 0 });
    D.crash(k, 1.5, { g: 0.4 });
  }],
  ['chord-suspense', 'Accord de suspense', 4, 'suspense tension mystère', (k) => { for (const f of chord('C3 Eb3 Gb3 A3 C4')) strings(k, 0, f, 3.8, 0.08, { trem: [12, 0.5], rev: 0.5 }); }],
  ['sting-positive', 'Jingle positif', 2, 'jingle positif bonne nouvelle', (k) => {
    chord('C6 E6 G6 C7').forEach((f, i) => chime(k, i * 0.08, f, 1.2, 0.25, { rev: 0.3 }));
    for (const f of chord('C4 E4 G4')) T(k, { d: 1.8, w: 'triangle', f, e: 'pad', g: 0.1, rev: 0.3 });
  }],
  ['sting-negative', 'Jingle négatif', 2, 'jingle négatif mauvaise nouvelle', (k) => {
    chord('E5 C5 A4 F4').forEach((f, i) => chime(k, i * 0.15, f, 1.2, 0.25, { rev: 0.3 }));
    T(k, { d: 1.8, w: 'triangle', f: N('F3'), e: 'pad', g: 0.2 });
  }],
  ['guitar-chord', 'Accord de guitare', 3, 'guitare acoustique accord', (k) => chord('E2 B2 E3 G#3 B3 E4').forEach((f, i) => P(k, { t: i * 0.02, f, d: 2.8, damp: 0.998, bright: 0.65, g: 0.3, rev: 0.15 }))],
  ['guitar-minor', 'Accord de guitare mineur', 3, 'guitare mineur triste', (k) => chord('A2 E3 A3 C4 E4').forEach((f, i) => P(k, { t: i * 0.025, f, d: 2.8, damp: 0.998, bright: 0.6, g: 0.3, rev: 0.15 }))],
  ['bass-drop', 'Drop de basse', 3, 'drop basse electro wobble', (k) => {
    D.kick808(k, 0, { g: 1 });
    T(k, { d: 2.5, w: 'sawtooth', f: 55, lp: [200, 1800, 200, 1800, 200, 1800, 200, 1800, 200], q: 4, dist: 0.3, e: 'flat', g: 0.4 });
    T(k, { d: 2.5, f: 55, e: 'flat', g: 0.4 });
  }],
  ['synth-stab', 'Stab de synthé', 1, 'synthé accord stab electro', (k) => { for (const f of chord('C4 Eb4 G4 Bb4')) T(k, { d: 0.6, w: 'sawtooth', f, det: 15, lp: [5000, 600], g: 0.15, rev: 0.3 }); }],
  ['music-box', 'Boîte à musique', 5, 'boîte musique berceuse douce', (k) => chord('C6 E6 G6 E6 F6 D6 B5 C6').forEach((f, i) => mbox(k, i * 0.45, f, 1.5, 0.4, { rev: 0.4 }))],
  ['jingle-intro', "Jingle d'intro", 3, 'intro logo jingle début', (k) => {
    chord('G5 C6 E6 G6').forEach((f, i) => chime(k, i * 0.15, f, 1.6, 0.3, { rev: 0.4 }));
    for (const f of chord('C4 E4 G4 C5')) T(k, { t: 0.45, d: 2.4, w: 'sawtooth', f, det: 10, lp: 1800, e: 'pad', g: 0.05, rev: 0.4 });
    D.kick(k, 0.45, { g: 0.5 });
  }],
  ['jingle-outro', 'Jingle de fin', 3, 'outro fin générique', (k) => {
    chord('G6 E6 C6 G5').forEach((f, i) => chime(k, i * 0.15, f, 1.4, 0.3, { rev: 0.4 }));
    chord('F4 A4 C5 E5').forEach((f) => piano(k, 0.65, f, 2.2, 0.2, { rev: 0.4 }));
  }],
  ['lofi-intro', 'Intro lo-fi', 4, 'lofi chill vinyle détente', (k) => {
    chord('D4 F4 A4 C5 E5').forEach((f) => epiano(k, 0, f, 2, 0.12, { lp: 2500 }));
    chord('G3 B3 E4 F4 A4').forEach((f) => epiano(k, 2, f, 2, 0.12, { lp: 2500 }));
    fastClicks(k, 0, 4, 8, 0.2, { hp: 2000, len: [0.001, 0.004] });
    T(k, { d: 4, w: 'noise', hp: 4000, e: 'flat', g: 0.02 });
  }],
  ['church-bells', "Cloches d'église", 8, 'église mariage cloches', (k) => {
    k.revSize = 3;
    const ns = chord('C5 G4 E4 C4');
    for (let i = 0; i < 10; i++) bell(k, i * 0.7, ns[i % 4], 3, 0.4, { rev: 0.5, pan: (i % 4) * 0.4 - 0.6 });
  }],
  ['sleigh-bells', 'Grelots (Noël)', 3, 'noël grelots traîneau hiver', (k) => {
    for (let b = 0; b < 12; b++) S(k, b * 0.25, 0.12, 120, (t) => M(k, { t, f: k.r(4000, 7000), parts: [[1, 0.15, 0.2], [1.6, 0.1, 0.1]], g: k.r(0.05, 0.15), pan: k.r(-0.5, 0.5) }));
  }],
  ['organ', "Accord d'orgue", 3, 'orgue église mariage', (k) => {
    k.revSize = 3;
    for (const f of chord('F3 A3 C4 F4')) for (const [m, g] of [[1, 0.1], [2, 0.06], [3, 0.03], [4, 0.03]]) T(k, { d: 2.8, f: f * m, e: 'pad', a: 0.08, g, rev: 0.5 });
  }],
  ['bugle', 'Appel de trompette', 2.5, 'trompette charge appel clairon', (k) => {
    ([[0, 'G4', 0.15], [0.17, 'C5', 0.15], [0.34, 'E5', 0.15], [0.51, 'G5', 0.3], [0.85, 'E5', 0.15], [1.02, 'G5', 1.1]] as [number, string, number][]).forEach(([t, n, d]) => brass(k, t, N(n), d, 0.3, { rev: 0.3, vib: d > 0.5 ? [5, 0.1] : undefined }));
  }],
  ['piano-gliss', 'Glissando de piano', 1.6, 'piano glissando montée', (k) => chord('C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 B5 C6').forEach((f, i) => piano(k, i * 0.03, f, 0.8, 0.15))],
  ['cymbal-swell', 'Montée de cymbale', 3, 'cymbale roulement montée', (k) => {
    for (let t = 0; t < 2.6; t += 0.05) D.ride(k, t, { g: 0.03 + (t / 2.6) * 0.15 });
    D.crash(k, 2.6, { g: 0.4 });
  }],
  ['drum-fill', 'Roulement de toms', 1.6, 'batterie fill toms', (k) => {
    for (let i = 0; i < 8; i++) D.tom(k, i * 0.11, { tune: 1.6 - i * 0.11 });
    D.crash(k, 0.88, { g: 0.4 });
    D.kick(k, 0.88);
  }],
  ['beat', 'Petit rythme (1 mesure)', 2.3, 'rythme beat batterie boucle', (k) => {
    const s = 60 / 110 / 4;
    for (let i = 0; i < 16; i++) {
      const t = i * s;
      if (i % 8 === 0 || i === 10) D.kick(k, t);
      if (i % 8 === 4) D.snare(k, t);
      D.hat(k, t, { g: i % 2 ? 0.15 : 0.25 });
    }
  }],
  ['flashback', 'Flashback (souvenir)', 3, 'souvenir rêve passé flashback', (k) => {
    k.revSize = 3;
    T(k, { d: 1.5, w: 'noise', hp: [2000, 8000], e: 'swell', g: 0.3, rev: 0.5 });
    chord('C5 E5 G5 B5 D6 E6 G6').forEach((f, i) => chime(k, 0.8 + i * 0.07, f, 1.6, 0.12, { rev: 0.7 }));
  }],
]);

cat('Percussions', '🥁', [
  ['kick', 'Grosse caisse', 0.6, 'kick batterie grosse caisse', (k) => D.kick(k, 0, { tune: k.v(1) })],
  ['kick-808', 'Grosse caisse 808', 1.4, '808 kick basse hip hop', (k) => D.kick808(k, 0, { tune: k.v(1) })],
  ['snare', 'Caisse claire', 0.4, 'snare caisse claire', (k) => D.snare(k, 0, { tune: k.v(1) })],
  ['clap', 'Clap', 0.4, 'clap claquement mains', (k) => D.clap(k, 0, { tune: k.v(1) })],
  ['hat-closed', 'Charleston fermé', 0.15, 'hihat charleston fermé', (k) => D.hat(k, 0, { tune: k.v(1) })],
  ['hat-open', 'Charleston ouvert', 0.6, 'hihat charleston ouvert', (k) => D.hat(k, 0, { open: true, tune: k.v(1) })],
  ['crash', 'Cymbale crash', 2.5, 'cymbale crash', (k) => D.crash(k, 0, { tune: k.v(1) })],
  ['ride', 'Cymbale ride', 1.6, 'cymbale ride', (k) => D.ride(k, 0, { tune: k.v(1) })],
  ['tom-high', 'Tom aigu', 0.6, 'tom aigu batterie', (k) => D.tom(k, 0, { tune: k.v(1.4) })],
  ['tom-low', 'Tom grave', 0.7, 'tom grave basse batterie', (k) => D.tom(k, 0, { tune: k.v(0.75) })],
  ['rim', 'Rimshot (cercle)', 0.2, 'rim cercle side stick', (k) => D.rim(k, 0, { tune: k.v(1) })],
  ['cowbell', 'Cloche à vache', 0.4, 'cowbell cloche', (k) => D.cowbell(k, 0, { tune: k.v(1) })],
  ['shaker', 'Shaker', 0.15, 'shaker maracas', (k) => D.shaker(k, 0, { tune: k.v(1) })],
  ['tambourine', 'Tambourin', 0.4, 'tambourin', (k) => D.tambourine(k, 0, { tune: k.v(1) })],
  ['conga', 'Conga', 0.5, 'conga percussion latine', (k) => D.conga(k, 0, { tune: k.v(1) })],
  ['bongo', 'Bongo', 0.35, 'bongo percussion', (k) => D.bongo(k, 0, { tune: k.v(1) })],
  ['woodblock', 'Wood-block', 0.2, 'woodblock bois', (k) => D.woodblock(k, 0, { tune: k.v(1) })],
  ['clave', 'Claves', 0.2, 'claves bois', (k) => D.clave(k, 0, { tune: k.v(1) })],
  ['triangle', 'Triangle', 2.6, 'triangle ting', (k) => D.triangle(k, 0, { tune: k.v(1) })],
  ['timpani', 'Timbale', 1.8, 'timbale orchestre', (k) => D.timpani(k, 0, { tune: k.v(1) })],
  ['timpani-roll', 'Roulement de timbales', 3, 'timbales roulement orchestre', (k) => { for (let t = 0; t < 2.2; t += 0.05) D.timpani(k, t, { g: 0.1 + (t / 2.2) * 0.4, rev: 0 }); D.timpani(k, 2.2, { g: 0.9 }); }],
  ['gong', 'Gong', 6, 'gong asie zen', (k) => D.gong(k, 0, { tune: k.v(1) })],
]);

cat('Alarmes & signaux', '🚨', [
  ['alarm', 'Alarme', 3, 'alarme alerte danger', (k) => { for (let i = 0; i < 20; i++) T(k, { t: i * 0.15, d: 0.15, w: 'square', f: i % 2 ? 660 : 880, lp: 3000, e: 'flat', rel: 0.01, g: 0.2 }); }],
  ['fire-alarm', 'Alarme incendie', 3, 'incendie alarme feu évacuation', (k) => { for (let t = 0; t < 2.9; t += 1 / 25) M(k, { t, f: 1900, parts: [[1, 0.06, 0.3], [2.4, 0.04, 0.15]], g: 0.25 }); }],
  ['air-raid', "Sirène d'alerte", 6, 'sirène alerte guerre', (k) => {
    k.revSize = 3;
    T(k, { d: 6, w: 'sawtooth', f: [200, 700, 700, 200], lp: 2000, det: 8, e: 'pad', g: 0.3, rev: 0.5 });
    T(k, { d: 6, f: [400, 1400, 1400, 400], e: 'pad', g: 0.1, rev: 0.5 });
  }],
  ['beep-long', 'Bip long', 1, 'bip long tonalité', (k) => T(k, { d: 0.9, f: k.v(1000), e: 'flat', g: 0.4 })],
  ['countdown', 'Compte à rebours (3, 2, 1, top)', 4, 'compte rebours départ', (k) => {
    for (const t of [0, 1, 2]) T(k, { t, d: 0.15, f: 880, e: 'flat', g: 0.4 });
    T(k, { t: 3, d: 0.7, f: 1760, e: 'flat', g: 0.4 });
  }],
  ['timer', 'Minuteur terminé', 3, 'minuteur fin cuisine', (k) => { for (const t0 of [0, 1, 2]) for (let i = 0; i < 4; i++) T(k, { t: t0 + i * 0.12, d: 0.08, f: 2000, e: 'flat', g: 0.3 }); }],
  ['correct', 'Bonne réponse', 1.2, 'quiz correct juste', (k) => { T(k, { d: 0.15, w: 'triangle', f: 880, e: 'flat', g: 0.4 }); T(k, { t: 0.15, d: 0.7, w: 'triangle', f: 1320, g: 0.4 }); chime(k, 0.15, 2640, 0.8, 0.1); }],
  ['wrong', 'Mauvaise réponse', 1.2, 'quiz faux erreur buzzer', (k) => {
    T(k, { d: 0.8, w: 'sawtooth', f: 150, det: 10, dist: 0.4, lp: 1500, e: 'flat', g: 0.35 });
    T(k, { d: 0.8, w: 'square', f: 155, lp: 1500, e: 'flat', g: 0.2 });
  }],
  ['game-buzz', 'Buzz ! (quiz)', 1, 'quiz buzzer jeu télé', (k) => { T(k, { d: 0.5, w: 'square', f: 520, lp: 3000, e: 'flat', g: 0.2 }); T(k, { d: 0.5, w: 'square', f: 780, lp: 3000, e: 'flat', g: 0.15 }); }],
  ['quiz-tick', 'Tic-tac de quiz', 5, 'quiz réflexion temps', (k) => {
    for (let i = 0; i < 10; i++) M(k, { t: i * 0.5, f: i % 2 ? 1800 : 2200, parts: [[1, 0.03, 0.4]], g: 0.4 });
    for (const f of chord('D3 F3 A3')) T(k, { d: 5, w: 'triangle', f, e: 'pad', g: 0.06 });
  }],
  ['sonar', 'Sonar', 4, 'sonar sous-marin ping', (k) => { k.revSize = 2.5; for (const t of [0, 2]) T(k, { t, d: 1.6, f: k.v(1450), a: 0.003, g: 0.5, rev: 0.6, echo: [0.6, 0.45, 0.5] }); }],
  ['radar', 'Radar', 3, 'radar détection', (k) => { for (const t of [0, 1, 2]) T(k, { t, d: 0.3, f: [1000, 1600], g: 0.3, rev: 0.2 }); }],
  ['morse', 'Morse SOS', 3, 'morse sos signal détresse', (k) => {
    let t = 0;
    for (const s of '...---...') { const d = s === '.' ? 0.08 : 0.24; T(k, { t, d, f: 700, e: 'flat', rel: 0.01, g: 0.35 }); t += d + 0.08; }
  }],
  ['dial-tone', 'Tonalité de téléphone', 3, 'tonalité téléphone fixe', (k) => T(k, { d: 3, f: 440, e: 'flat', g: 0.3 })],
  ['busy', 'Occupé', 3, 'occupé téléphone tonalité', (k) => { for (const t of [0, 1, 2]) T(k, { t, d: 0.5, f: 440, e: 'flat', rel: 0.01, g: 0.3 }); }],
  ['dtmf', 'Numérotation (touches)', 2, 'composer numéro téléphone touches', (k) => '0612345'.split('').forEach((d, i) => dtmf(k, i * 0.22, d))],
  ['metal-detector', 'Détecteur de métaux', 3, 'détecteur trésor bips', (k) => {
    let t = 0;
    let p = 0.4;
    let f = 800;
    while (t < 2.8) { T(k, { t, d: 0.06, f, e: 'flat', g: 0.3 }); t += p; p = Math.max(0.06, p * 0.85); f *= 1.04; }
  }],
  ['ecg', 'Moniteur cardiaque', 4, 'hôpital moniteur cœur bip', (k) => { for (let t = 0; t < 3.8; t += 0.8) T(k, { t, d: 0.12, f: 1000, e: 'flat', g: 0.35 }); }],
  ['flatline', 'Moniteur cardiaque (arrêt)', 4, 'hôpital arrêt cardiaque bip continu', (k) => { T(k, { d: 0.12, f: 1000, e: 'flat', g: 0.35 }); T(k, { t: 0.8, d: 0.12, f: 1000, e: 'flat', g: 0.35 }); T(k, { t: 1.6, d: 2.3, f: 1000, e: 'flat', g: 0.35 }); }],
  ['school-bell', "Sonnerie d'école", 3, 'école récré sonnerie cloche', (k) => { for (let t = 0; t < 2.8; t += 1 / 22) M(k, { t, f: 2200, parts: [[1, 0.06, 0.3], [2.7, 0.04, 0.15]], g: 0.25 }); }],
  ['store-chime', 'Carillon de magasin', 2, 'magasin porte entrée bienvenue', (k) => { marimba(k, 0, N('E5'), 0.9, 0.5); marimba(k, 0.35, N('C5'), 1.1, 0.5); }],
  ['announcement', 'Annonce (gare, aéroport)', 3, 'annonce gare aéroport haut-parleur', (k) => { k.revSize = 2.5; chord('C5 F5 A5').forEach((f, i) => chime(k, i * 0.4, f, 1.6, 0.4, { rev: 0.5 })); }],
  ['error-beeps', 'Alarme erreur (bip bip bip)', 1.5, 'erreur bips alerte', (k) => { for (let i = 0; i < 6; i++) T(k, { t: i * 0.12 + (i >= 3 ? 0.3 : 0), d: 0.08, w: 'square', f: 400, lp: 2500, e: 'flat', g: 0.25 }); }],
  ['smoke-detector', 'Détecteur de fumée', 3, 'détecteur fumée alarme', (k) => { for (const t0 of [0, 1.5]) for (let i = 0; i < 3; i++) T(k, { t: t0 + i * 0.4, d: 0.25, f: 3200, e: 'flat', g: 0.3 }); }],
]);

cat('Ambiances', '🌆', [
  ['room-tone', 'Bruit de pièce', 10, 'silence pièce fond calme', (k) => T(k, { d: 10, w: 'pink', lp: 600, hp: 60, e: 'pad', a: 1, g: 0.25 })],
  ['city', 'Ville (circulation)', 10, 'ville rue trafic urbain', (k) => {
    T(k, { d: 10, w: 'brown', lp: 500, e: 'pad', a: 1, g: 0.5 });
    T(k, { d: 10, w: 'pink', bp: 1000, q: 0.3, e: 'pad', a: 1, g: 0.15 });
    for (let i = 0; i < 3; i++) { const t = k.r(0, 6); const p = k.rnd() > 0.5 ? 1 : -1; engine(k, { t, d: 4, f: [90, 88, 68, 65], lp: [300, 900, 300], e: [0, 0.2, 1, 0.2, 0], pan: [-p, p], g: 0.2 }); }
    honk(k, k.r(2, 8), 0.4, [420, 520], 0.08, 0.3, 1500);
  }],
  ['forest', 'Forêt', 10, 'forêt bois nature oiseaux', (k) => {
    T(k, { d: 10, w: 'noise', bp: 3000, q: 0.5, e: 'pad', a: 1, trem: [0.3, 0.6], g: 0.12 });
    S(k, 0, 9, 0.8, (t) => birdPhrase(k, t, k.r(0.08, 0.2), k.r(-0.9, 0.9), k.r(2200, 4200)));
  }],
  ['beach', 'Plage', 10, 'plage mer été vacances', (k) => {
    waves(k, 10, 0.6);
    for (let i = 0; i < 2; i++) T(k, { t: k.r(1, 8), d: 0.45, w: 'sawtooth', f: [900, 1400, 1100], fmts: [[1500, 4, 2], [3000, 5, 0.8]], e: [0, 1, 1, 0.6, 0], g: 0.08, pan: k.r(-0.8, 0.8), rev: 0.3 });
  }],
  ['night', "Nuit d'été", 10, 'nuit été campagne grillons', (k) => {
    cricket(k, 0, 10, 4600, 0.15, 0.4, 0.9);
    cricket(k, 0.3, 9.5, 4200, 0.1, -0.5, 1.2);
    cricket(k, 0.6, 9, 5000, 0.06, 0, 0.7);
    for (const t of [2, 6]) T(k, { t, d: 0.25, w: 'sawtooth', f: [140, 180, 150], trem: [45, 0.9], fmts: [[400, 3, 2], [1100, 4, 1]], g: 0.15 });
    T(k, { d: 10, w: 'pink', bp: 500, q: 0.6, e: 'pad', a: 1, g: 0.08 });
  }],
  ['cafe', 'Café (brouhaha)', 10, 'café restaurant bar brouhaha', (k) => {
    murmur(k, 0, 10, 7, 0.05);
    S(k, 0, 10, 1.2, (t) => glass(k, t, k.r(2500, 4000), 0.3, 0.08, { pan: k.r(-0.8, 0.8) }));
  }],
  ['office', 'Bureau', 10, 'bureau travail open space', (k) => {
    T(k, { d: 10, w: 'pink', lp: 400, e: 'pad', a: 1, g: 0.2 });
    S(k, 0, 10, 0.4, (t0) => S(k, t0, 1.5, 9, (t) => T(k, { t, d: 0.025, w: 'noise', bp: k.r(1800, 3200), q: 2, g: k.r(0.08, 0.15), pan: 0.4 })));
    S(k, 0, 10, 0.5, (t) => click(k, t, 4000, 0.1));
  }],
  ['rain-soft', 'Pluie douce', 10, 'pluie calme cosy détente', (k) => rain(k, 10, 0.35, 40, 5000)],
  ['fireplace', 'Cheminée', 10, 'cheminée feu bois hiver', (k) => fire(k, 10, 0.35)],
  ['space', 'Espace', 10, 'espace cosmos étoiles', (k) => {
    k.revSize = 3;
    T(k, { d: 10, w: 'sawtooth', f: 41, det: 10, lp: 150, e: 'pad', a: 2, g: 0.3 });
    for (const f of [880, 1320, 1760]) T(k, { d: 10, f: k.v(f, 0.01), det: 6, vib: [0.2, 0.1], e: 'pad', a: 3, g: 0.03, rev: 0.6 });
  }],
  ['stadium', 'Stade', 10, 'stade foule match', (k) => {
    T(k, { d: 10, w: 'pink', bp: 1000, q: 0.5, e: 'pad', a: 1, trem: [0.2, 0.4], g: 0.5 });
    murmur(k, 0, 10, 8, 0.05);
    crowd(k, 5, 4.5, 0.35, 10);
  }],
  ['white-noise', 'Bruit blanc', 10, 'bruit blanc dormir concentration', (k) => T(k, { d: 10, w: 'noise', e: 'pad', a: 0.5, g: 0.3 })],
  ['pink-noise', 'Bruit rose', 10, 'bruit rose dormir', (k) => T(k, { d: 10, w: 'pink', e: 'pad', a: 0.5, g: 0.4 })],
  ['brown-noise', 'Bruit brun', 10, 'bruit brun dormir grave', (k) => T(k, { d: 10, w: 'brown', e: 'pad', a: 0.5, g: 0.5 })],
  ['vinyl', 'Crépitement de vinyle', 10, 'vinyle crépitement lofi rétro', (k) => {
    fastClicks(k, 0, 10, 12, 0.5, { hp: 1500, len: [0.001, 0.004] });
    T(k, { d: 10, w: 'noise', hp: 4000, e: 'pad', g: 0.03 });
    T(k, { d: 10, w: 'brown', lp: 100, trem: [0.55, 0.5], e: 'pad', g: 0.15 });
  }],
  ['wind-trees', 'Vent dans les arbres', 10, 'vent arbres feuilles campagne', (k) => {
    T(k, { d: 10, w: 'pink', bp: [400, 800, 500, 900, 400], q: 0.7, e: 'pad', a: 1, g: 0.4 });
    T(k, { d: 10, w: 'noise', bp: 3500, q: 0.5, e: 'pad', a: 1, trem: [0.4, 0.7], g: 0.12 });
  }],
  ['jungle', 'Jungle', 10, 'jungle tropical exotique', (k) => {
    T(k, { d: 10, w: 'pink', bp: 2000, q: 0.4, e: 'pad', a: 1, g: 0.12 });
    S(k, 0, 9, 1.2, (t) => birdPhrase(k, t, k.r(0.1, 0.22), k.r(-0.9, 0.9), k.r(1500, 4000)));
    cricket(k, 0, 10, 6000, 0.05, 0.6, 0.4);
    T(k, { d: 10, w: 'sawtooth', f: 230, vib: [3, 0.3], lp: 1200, e: 'pad', trem: [0.1, 0.8], g: 0.03, pan: -0.5 });
  }],
  ['train-interior', 'Dans le train', 10, 'train voyage wagon intérieur', (k) => {
    T(k, { d: 10, w: 'brown', lp: 250, e: 'pad', a: 1, g: 0.6 });
    T(k, { d: 10, w: 'pink', lp: 1200, e: 'pad', a: 1, g: 0.15 });
    for (let t = 0.5; t < 9.5; t += 1.2) { thud(k, t, 0.4, 110); thud(k, t + 0.15, 0.4, 100); }
  }],
  ['market', 'Marché (foule)', 10, 'marché foule rue gens', (k) => { murmur(k, 0, 10, 10, 0.06); T(k, { d: 10, w: 'brown', lp: 400, e: 'pad', a: 1, g: 0.2 }); }],
  ['neon-hum', 'Bourdonnement électrique', 10, 'néon électrique bourdonnement', (k) => {
    for (const [f, g] of [[50, 0.15], [100, 0.12], [150, 0.06], [200, 0.04]]) T(k, { d: 10, f, e: 'pad', a: 0.5, g });
    T(k, { d: 10, w: 'noise', hp: 6000, e: 'pad', g: 0.02 });
  }],
  ['car-interior', 'Voiture (intérieur)', 10, 'voiture route voyage intérieur', (k) => {
    T(k, { d: 10, w: 'brown', lp: 200, e: 'pad', a: 1, g: 0.7 });
    T(k, { d: 10, w: 'pink', lp: 800, e: 'pad', a: 1, trem: [0.15, 0.2], g: 0.2 });
  }],
  ['plane-cabin', "Cabine d'avion", 10, 'avion cabine vol voyage', (k) => {
    T(k, { d: 10, w: 'pink', lp: 1200, hp: 80, e: 'pad', a: 1, g: 0.5 });
    T(k, { d: 10, w: 'brown', lp: 300, e: 'pad', a: 1, g: 0.3 });
  }],
  ['playground', 'Cour de récré', 10, 'enfants école récréation jeux', (k) => {
    for (let i = 0; i < 7; i++) speaker(k, 0, 10, 0.06, k.r(-0.9, 0.9), 280, 560, k.r(3, 5));
    T(k, { d: 10, w: 'pink', bp: 1500, q: 0.5, e: 'pad', a: 1, g: 0.1, rev: 0.2 });
  }],
]);

export const SFX_BY_ID = new Map(SFX.map((s) => [s.id, s]));
// Les accents sont ignorés dans la recherche (« eglise » trouve « église »).
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const INDEX = SFX.map((s) => ({ s, text: norm(`${s.name} ${s.cat} ${s.tags} ${s.id.replace(/-/g, ' ')}`) }));

/** Recherche par mots-clés : tous les mots doivent apparaître (nom, catégorie, mots-clés). */
export function searchSfx(q: string, limit = 500): SfxDef[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return SFX.slice(0, limit);
  const scored: { s: SfxDef; score: number }[] = [];
  for (const { s, text } of INDEX) {
    const name = norm(s.name);
    let score = 0;
    let all = true;
    for (const w of words) {
      const i = text.indexOf(w);
      if (i < 0) { all = false; break; }
      const inName = name.indexOf(w);
      if (inName >= 0) {
        score += 3;
        // Mot entier et début du nom : plus pertinent.
        if (inName === 0) score += 2;
        if (new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(name)) score += 1;
      } else score += 1;
    }
    if (all) scored.push({ s, score: score - name.length / 200 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}
