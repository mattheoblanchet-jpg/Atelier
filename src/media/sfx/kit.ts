// Boîte à outils de synthèse sonore : tous les bruitages d'Atelier sont fabriqués avec ces briques
// (oscillateurs, bruits, filtres, enveloppes, résonances, cordes pincées…). Aucun échantillon enregistré,
// donc aucun droit d'auteur : chaque son est calculé à la demande, et peut avoir des variantes.

export const SR = 44100;

export type Wave = OscillatorType | 'noise' | 'pink' | 'brown';
/** Valeur fixe, ou suite de valeurs réparties régulièrement sur la durée du son. */
export type Curve = number | number[];
/** Enveloppe de volume : forme prédéfinie, ou suite de niveaux (0..1) répartis sur la durée. */
export type Env = 'exp' | 'lin' | 'flat' | 'pad' | 'swell' | number[];

export interface K {
  ctx: OfflineAudioContext;
  dur: number;
  out: AudioNode;
  seed: number;
  /** Aléa reproductible (0..1) : même graine = même son. */
  rnd(): number;
  r(a: number, b: number): number;
  /** Variation : la version d'origine (graine 0) garde la valeur exacte, les variantes s'en écartent un peu. */
  v(x: number, amt?: number): number;
  pick<T>(arr: T[]): T;
  /** Durée de la réverbération (secondes), à régler avant le premier envoi. */
  revSize: number;
  _rev?: AudioNode;
  _noise: Partial<Record<'noise' | 'pink' | 'brown', AudioBuffer>>;
}

export function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
/** Notes nommées (ex. « A4 », « C#3 ») → fréquence. */
export function note(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) return 440;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return midi(12 * (Number(m[3]) + 1) + base + acc);
}

export function makeKit(ctx: OfflineAudioContext, dur: number, seed: number): K {
  const r1 = rng(seed * 7919 + 17);
  const r2 = rng(seed * 104729 + 3);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -6;
  comp.knee.value = 6;
  comp.ratio.value = 8;
  comp.attack.value = 0.002;
  comp.release.value = 0.15;
  const out = ctx.createGain();
  out.connect(comp).connect(ctx.destination);
  const k: K = {
    ctx,
    dur,
    out,
    seed,
    rnd: r1,
    r: (a, b) => a + (b - a) * r1(),
    v: (x, amt = 0.08) => (seed === 0 ? x : x * (1 + (r2() * 2 - 1) * amt)),
    pick: (arr) => arr[Math.floor(r1() * arr.length) % arr.length],
    revSize: 1.8,
    _noise: {},
  };
  return k;
}

// ---------- Automatisation ----------

export function setCurve(p: AudioParam, c: Curve, t: number, d: number, exp = true) {
  if (typeof c === 'number') {
    p.setValueAtTime(c, t);
    return;
  }
  p.setValueAtTime(c[0], t);
  for (let i = 1; i < c.length; i++) {
    const at = t + (d * i) / (c.length - 1);
    if (exp && c[i] > 0 && c[i - 1] > 0) p.exponentialRampToValueAtTime(c[i], at);
    else p.linearRampToValueAtTime(c[i], at);
  }
}

const first = (c: Curve) => (typeof c === 'number' ? c : c[0]);
const scale = (c: Curve, k: number): Curve => (typeof c === 'number' ? c * k : c.map((x) => x * k));

function applyEnv(p: AudioParam, e: Env, g: number, a: number, d: number, t: number, hold = 0, rel?: number) {
  const end = t + d;
  if (Array.isArray(e)) {
    p.setValueAtTime(e[0] * g, t);
    for (let i = 1; i < e.length; i++) p.linearRampToValueAtTime(e[i] * g, t + (d * i) / (e.length - 1));
    return;
  }
  switch (e) {
    case 'exp':
      p.setValueAtTime(0.0001, t);
      p.exponentialRampToValueAtTime(Math.max(0.0002, g), t + a);
      if (hold) p.setValueAtTime(g, t + a + hold);
      p.exponentialRampToValueAtTime(0.0001, end);
      p.linearRampToValueAtTime(0, end + 0.01);
      break;
    case 'lin':
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(g, t + a);
      if (hold) p.setValueAtTime(g, t + a + hold);
      p.linearRampToValueAtTime(0, end);
      break;
    case 'flat': {
      const r = rel ?? Math.min(0.08, d * 0.25);
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(g, t + a);
      p.setValueAtTime(g, Math.max(t + a, end - r));
      p.linearRampToValueAtTime(0, end);
      break;
    }
    case 'pad': {
      const at = a > 0.01 ? a : d * 0.35;
      const r = rel ?? d * 0.35;
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(g, t + at);
      p.setValueAtTime(g, Math.max(t + at, end - r));
      p.linearRampToValueAtTime(0, end);
      break;
    }
    case 'swell':
      p.setValueAtTime(0.0005, t);
      p.exponentialRampToValueAtTime(Math.max(0.001, g), t + d * 0.94);
      p.linearRampToValueAtTime(0, end);
      break;
  }
}

// ---------- Sources ----------

function noiseBuffer(k: K, kind: 'noise' | 'pink' | 'brown') {
  const hit = k._noise[kind];
  if (hit) return hit;
  const len = Math.ceil(Math.max(2.5, Math.min(k.dur + 0.5, 14)) * SR);
  const b = k.ctx.createBuffer(1, len, SR);
  const d = b.getChannelData(0);
  const rnd = rng(k.seed * 31 + kind.length * 1013 + 5);
  if (kind === 'noise') {
    for (let i = 0; i < len; i++) d[i] = rnd() * 2 - 1;
  } else if (kind === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (rnd() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  }
  k._noise[kind] = b;
  return b;
}

/** Réverbération (réponse impulsionnelle calculée), partagée par tous les éléments d'un son. */
export function reverb(k: K): AudioNode {
  if (k._rev) return k._rev;
  const len = Math.ceil(k.revSize * SR);
  const b = k.ctx.createBuffer(2, len, SR);
  const rnd = rng(k.seed + 991);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      lp += ((rnd() * 2 - 1) - lp) * (0.9 - x * 0.6);
      d[i] = lp * Math.pow(1 - x, 2.2) * (i < 80 ? i / 80 : 1);
    }
  }
  const conv = k.ctx.createConvolver();
  conv.buffer = b;
  const g = k.ctx.createGain();
  g.gain.value = 0.7;
  conv.connect(g).connect(k.out);
  k._rev = conv;
  return conv;
}

// ---------- Chaîne de traitement commune ----------

export interface ChainOpts {
  /** Volume crête. */
  g?: number;
  a?: number;
  hold?: number;
  rel?: number;
  e?: Env;
  lp?: Curve;
  hp?: Curve;
  bp?: Curve;
  /** Coupe-bande / pic. */
  pk?: [Curve, number, number];
  q?: number;
  /** Formants (voix, animaux) : [fréquence, Q, gain] en parallèle. */
  fmts?: [Curve, number, number][];
  /** Trémolo : [vitesse Hz, profondeur 0..1]. */
  trem?: [number, number];
  pan?: Curve;
  dist?: number;
  /** Réduction de résolution façon jeu vidéo (1..16 bits). */
  crush?: number;
  rev?: number;
  /** Écho : [délai s, retour 0..0.9, niveau]. */
  echo?: [number, number, number];
  dest?: AudioNode;
}

function distCurve(amount: number) {
  const n = 1024;
  const c = new Float32Array(n);
  const k = 1 + amount * 40;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return c;
}

function crushCurve(bits: number) {
  const n = 2048;
  const c = new Float32Array(n);
  const steps = Math.pow(2, bits);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.round(x * steps) / steps;
  }
  return c;
}

export function chain(k: K, o: ChainOpts, t: number, d: number): AudioNode {
  const ctx = k.ctx;
  const input = ctx.createGain();
  let last: AudioNode = input;
  const filt = (type: BiquadFilterType, c: Curve, q?: number) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q ?? o.q ?? (type === 'bandpass' ? 1.5 : 0.7);
    setCurve(f.frequency, c, t, d);
    last.connect(f);
    last = f;
  };
  if (o.hp) filt('highpass', o.hp, o.bp || o.lp ? 0.7 : undefined);
  if (o.lp) filt('lowpass', o.lp, o.bp ? 0.7 : undefined);
  if (o.bp) filt('bandpass', o.bp);
  if (o.pk) {
    const f = ctx.createBiquadFilter();
    f.type = 'peaking';
    setCurve(f.frequency, o.pk[0], t, d);
    f.Q.value = o.pk[1];
    f.gain.value = o.pk[2];
    last.connect(f);
    last = f;
  }
  if (o.fmts) {
    const sum = ctx.createGain();
    for (const [fc, q, g] of o.fmts) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      setCurve(f.frequency, fc, t, d);
      const gg = ctx.createGain();
      gg.gain.value = g;
      last.connect(f).connect(gg).connect(sum);
    }
    last = sum;
  }
  if (o.dist) {
    const ws = ctx.createWaveShaper();
    ws.curve = distCurve(o.dist);
    ws.oversample = '2x';
    last.connect(ws);
    last = ws;
  }
  if (o.crush) {
    const ws = ctx.createWaveShaper();
    ws.curve = crushCurve(o.crush);
    last.connect(ws);
    last = ws;
  }
  const env = ctx.createGain();
  applyEnv(env.gain, o.e ?? 'exp', o.g ?? 0.5, o.a ?? 0.004, d, t, o.hold, o.rel);
  last.connect(env);
  last = env;
  if (o.trem) {
    const tg = ctx.createGain();
    tg.gain.value = 1 - o.trem[1] / 2;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.trem[0];
    const depth = ctx.createGain();
    depth.gain.value = o.trem[1] / 2;
    lfo.connect(depth).connect(tg.gain);
    lfo.start(t);
    lfo.stop(t + d + 0.05);
    last.connect(tg);
    last = tg;
  }
  if (o.pan !== undefined && o.pan !== 0) {
    const p = ctx.createStereoPanner();
    setCurve(p.pan, o.pan, t, d, false);
    last.connect(p);
    last = p;
  }
  const dest = o.dest ?? k.out;
  last.connect(dest);
  if (o.rev) {
    const s = ctx.createGain();
    s.gain.value = o.rev;
    last.connect(s).connect(reverb(k));
  }
  if (o.echo) {
    const [dt, fb, lvl] = o.echo;
    const dl = ctx.createDelay(2);
    dl.delayTime.value = dt;
    const fbg = ctx.createGain();
    fbg.gain.value = fb;
    const wet = ctx.createGain();
    wet.gain.value = lvl;
    last.connect(dl);
    dl.connect(fbg).connect(dl);
    dl.connect(wet).connect(dest);
  }
  return input;
}

// ---------- Briques sonores ----------

export interface ToneOpts extends ChainOpts {
  t?: number;
  d: number;
  w?: Wave;
  /** Fréquence (Hz), fixe ou trajectoire. */
  f?: Curve;
  /** Trajectoire de fréquence linéaire plutôt qu'exponentielle. */
  flin?: boolean;
  /** Vibrato : [vitesse Hz, profondeur en demi-tons]. */
  vib?: [number, number];
  /** Modulation de fréquence : [rapport, indice]. */
  fm?: [number, number];
  /** Désaccord (cents) : ajoute deux oscillateurs autour (son plus large). */
  det?: number;
  /** Vitesse de lecture du bruit (grave / aigu). */
  rate?: number;
}

/** Une « voix » : oscillateur ou bruit → filtres → enveloppe → panoramique / réverbération. */
export function tone(k: K, o: ToneOpts) {
  const ctx = k.ctx;
  const t = o.t ?? 0;
  const d = Math.max(0.005, o.d);
  const input = chain(k, o, t, d);
  const w = o.w ?? 'sine';
  const stopAt = t + d + 0.05;
  if (w === 'noise' || w === 'pink' || w === 'brown') {
    const src = ctx.createBufferSource();
    const buf = noiseBuffer(k, w);
    src.buffer = buf;
    src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    src.connect(input);
    src.start(t, k.rnd() * Math.max(0, buf.duration - 0.5));
    src.stop(stopAt);
    return;
  }
  const f = o.f ?? 440;
  const voices = o.det ? [-o.det, 0, o.det] : [0];
  const vg = ctx.createGain();
  vg.gain.value = 1 / Math.sqrt(voices.length);
  vg.connect(input);
  let vib: GainNode | null = null;
  if (o.vib) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vib[0];
    vib = ctx.createGain();
    vib.gain.value = o.vib[1] * 100;
    lfo.connect(vib);
    lfo.start(t);
    lfo.stop(stopAt);
  }
  for (const dt of voices) {
    const osc = ctx.createOscillator();
    osc.type = w;
    setCurve(osc.frequency, f, t, d, !o.flin);
    osc.detune.value = dt;
    if (vib) vib.connect(osc.detune);
    if (o.fm) {
      const mod = ctx.createOscillator();
      setCurve(mod.frequency, scale(f, o.fm[0]), t, d, !o.flin);
      const mg = ctx.createGain();
      mg.gain.value = o.fm[1] * first(f);
      mod.connect(mg).connect(osc.frequency);
      mod.start(t);
      mod.stop(stopAt);
    }
    osc.connect(vg);
    osc.start(t);
    osc.stop(stopAt);
  }
}

/** Résonance (cloche, métal, verre, bois) : partiels [rapport, durée, amplitude]. */
export function modal(k: K, o: ChainOpts & { t?: number; f: number; parts: [number, number, number][]; d?: number; w?: OscillatorType }) {
  const t = o.t ?? 0;
  const bus = k.ctx.createGain();
  const longest = Math.max(...o.parts.map((p) => p[1]));
  chainInto(k, bus, { ...o, e: o.e ?? [1, 1], g: o.g ?? 0.5 }, t, o.d ?? longest);
  for (const [ratio, dec, amp] of o.parts) {
    const fr = o.f * ratio;
    if (fr > 20000) continue;
    tone(k, { t, d: dec, w: o.w ?? 'sine', f: fr, a: 0.0015, g: amp, dest: bus });
  }
}

function chainInto(k: K, src: AudioNode, o: ChainOpts, t: number, d: number) {
  const input = chain(k, o, t, d);
  src.connect(input);
}

/** Corde pincée (algorithme de Karplus-Strong) : guitare, harpe, pizzicato. */
export function pluck(k: K, o: ChainOpts & { t?: number; f: number; d: number; damp?: number; bright?: number }) {
  const n = Math.ceil(o.d * SR);
  const data = new Float32Array(n);
  const period = Math.max(2, Math.round(SR / o.f));
  const buf = new Float32Array(period);
  const bright = o.bright ?? 0.7;
  let prev = 0;
  for (let i = 0; i < period; i++) {
    const w = k.rnd() * 2 - 1;
    prev = prev + (w - prev) * bright;
    buf[i] = prev;
  }
  const damp = o.damp ?? 0.996;
  for (let i = 0; i < n; i++) {
    const idx = i % period;
    const nx = (idx + 1) % period;
    const val = buf[idx];
    data[i] = val;
    buf[idx] = damp * 0.5 * (val + buf[nx]);
  }
  play(k, data, { ...o, e: o.e ?? [1, 1, 0.9, 0], a: 0 });
}

/** Joue un signal calculé échantillon par échantillon. */
export function play(k: K, data: Float32Array, o: ChainOpts & { t?: number; rate?: number }) {
  const b = k.ctx.createBuffer(1, data.length, SR);
  b.getChannelData(0).set(data);
  const t = o.t ?? 0;
  const src = k.ctx.createBufferSource();
  src.buffer = b;
  if (o.rate) src.playbackRate.value = o.rate;
  const d = data.length / SR / (o.rate ?? 1);
  src.connect(chain(k, { e: 'flat', g: 0.6, a: 0.001, ...o }, t, d));
  src.start(t);
}

/** Signal calculé par une fonction (crépitements, grésillements…). */
export function gen(k: K, o: ChainOpts & { t?: number; d: number; fn: (i: number, time: number, rnd: () => number) => number }) {
  const n = Math.ceil(o.d * SR);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = o.fn(i, i / SR, k.rnd);
  play(k, data, o);
}

/** Répartit des événements au hasard (pluie, applaudissements, pas…) : `rate` par seconde. */
export function scatter(k: K, t0: number, d: number, rate: Curve, fn: (t: number, i: number, x: number) => void) {
  let t = t0;
  let i = 0;
  const rateAt = (x: number) => {
    if (typeof rate === 'number') return rate;
    const p = x * (rate.length - 1);
    const j = Math.min(rate.length - 2, Math.floor(p));
    return rate[j] + (rate[j + 1] - rate[j]) * (p - j);
  };
  while (i < 4000) {
    const x = (t - t0) / d;
    const rt = Math.max(0.01, rateAt(Math.min(1, Math.max(0, x))));
    t += -Math.log(1 - k.rnd() * 0.999) / rt;
    if (t >= t0 + d) break;
    fn(t, i++, (t - t0) / d);
  }
}

/** Suite de notes : [instant, fréquence, durée]. */
export function seq(k: K, notes: [number, number, number][], o: Omit<ToneOpts, 'd' | 't' | 'f'>) {
  for (const [t, f, d] of notes) tone(k, { ...o, t, f, d });
}

// ---------- Percussions (aussi utilisées par la boîte à rythmes) ----------

export interface DrumOpts {
  g?: number;
  tune?: number;
  decay?: number;
  pan?: number;
  rev?: number;
  dest?: AudioNode;
}

export const drums = {
  kick(k: K, t: number, o: DrumOpts = {}) {
    const tn = o.tune ?? 1;
    tone(k, { t, d: 0.45 * (o.decay ?? 1), f: [150 * tn, 55 * tn, 42 * tn], g: o.g ?? 0.95, a: 0.002, dest: o.dest, pan: o.pan, rev: o.rev });
    tone(k, { t, d: 0.02, w: 'noise', hp: 1500, g: (o.g ?? 0.9) * 0.35, a: 0.001, dest: o.dest });
  },
  kick808(k: K, t: number, o: DrumOpts = {}) {
    const tn = o.tune ?? 1;
    tone(k, { t, d: 1.1 * (o.decay ?? 1), f: [120 * tn, 48 * tn, 45 * tn], g: o.g ?? 0.95, a: 0.002, dist: 0.15, dest: o.dest, rev: o.rev });
  },
  snare(k: K, t: number, o: DrumOpts = {}) {
    const tn = o.tune ?? 1;
    const g = o.g ?? 0.7;
    tone(k, { t, d: 0.12, f: [260 * tn, 180 * tn], w: 'triangle', g: g * 0.7, dest: o.dest, pan: o.pan });
    tone(k, { t, d: 0.22 * (o.decay ?? 1), w: 'noise', hp: 1200, bp: 4500, q: 0.6, g, dest: o.dest, pan: o.pan, rev: o.rev });
  },
  clap(k: K, t: number, o: DrumOpts = {}) {
    const g = o.g ?? 0.7;
    for (let i = 0; i < 4; i++) {
      const last = i === 3;
      tone(k, { t: t + i * 0.011, d: last ? 0.18 * (o.decay ?? 1) : 0.012, w: 'noise', bp: 1300 * (o.tune ?? 1), q: 1.2, g, a: 0.001, dest: o.dest, pan: o.pan, rev: o.rev ?? 0.1 });
    }
  },
  hat(k: K, t: number, o: DrumOpts & { open?: boolean } = {}) {
    const d = (o.open ? 0.45 : 0.05) * (o.decay ?? 1);
    const g = (o.g ?? 0.35) * (o.open ? 0.9 : 1);
    tone(k, { t, d, w: 'noise', hp: 7000 * (o.tune ?? 1), g, a: 0.001, dest: o.dest, pan: o.pan ?? 0.2 });
    modal(k, { t, f: 3200 * (o.tune ?? 1), parts: [[1, d, 0.05], [1.47, d, 0.04], [2.13, d * 0.8, 0.04], [2.71, d * 0.6, 0.03]], w: 'square', hp: 6000, g: g * 0.6, dest: o.dest, pan: o.pan ?? 0.2 });
  },
  crash(k: K, t: number, o: DrumOpts = {}) {
    const d = 2.2 * (o.decay ?? 1);
    tone(k, { t, d, w: 'noise', hp: 4000 * (o.tune ?? 1), lp: [14000, 7000], g: o.g ?? 0.45, a: 0.002, dest: o.dest, pan: o.pan ?? -0.2, rev: o.rev ?? 0.15 });
    modal(k, { t, f: 420 * (o.tune ?? 1), parts: [[1, d * 0.6, 0.1], [1.83, d * 0.5, 0.08], [2.61, d * 0.5, 0.08], [3.97, d * 0.4, 0.07], [5.42, d * 0.3, 0.06], [7.1, d * 0.3, 0.05]], w: 'square', hp: 3000, g: (o.g ?? 0.45) * 0.4, dest: o.dest });
  },
  ride(k: K, t: number, o: DrumOpts = {}) {
    modal(k, { t, f: 620 * (o.tune ?? 1), parts: [[1, 1.4, 0.2], [2.1, 1.2, 0.15], [3.3, 1, 0.12], [4.6, 0.8, 0.1], [6.2, 0.6, 0.08]], w: 'triangle', hp: 1500, g: o.g ?? 0.35, dest: o.dest, pan: o.pan ?? 0.3 });
    tone(k, { t, d: 0.6, w: 'noise', hp: 8000, g: (o.g ?? 0.35) * 0.3, dest: o.dest });
  },
  tom(k: K, t: number, o: DrumOpts = {}) {
    const f = 140 * (o.tune ?? 1);
    tone(k, { t, d: 0.5 * (o.decay ?? 1), f: [f * 1.6, f, f * 0.9], g: o.g ?? 0.8, dest: o.dest, pan: o.pan, rev: o.rev });
    tone(k, { t, d: 0.05, w: 'noise', lp: 3000, g: (o.g ?? 0.8) * 0.3, dest: o.dest });
  },
  rim(k: K, t: number, o: DrumOpts = {}) {
    modal(k, { t, f: 1700 * (o.tune ?? 1), parts: [[1, 0.05, 0.4], [1.9, 0.03, 0.2], [0.47, 0.04, 0.3]], g: o.g ?? 0.6, dest: o.dest, pan: o.pan });
    tone(k, { t, d: 0.02, w: 'noise', bp: 3000, g: (o.g ?? 0.6) * 0.5, dest: o.dest });
  },
  cowbell(k: K, t: number, o: DrumOpts = {}) {
    const f = 560 * (o.tune ?? 1);
    tone(k, { t, d: 0.35, w: 'square', f, bp: 1000, q: 2, g: (o.g ?? 0.4) * 0.7, dest: o.dest, pan: o.pan });
    tone(k, { t, d: 0.3, w: 'square', f: f * 1.48, bp: 1000, q: 2, g: (o.g ?? 0.4) * 0.6, dest: o.dest, pan: o.pan });
  },
  shaker(k: K, t: number, o: DrumOpts = {}) {
    tone(k, { t, d: 0.09 * (o.decay ?? 1), w: 'noise', hp: 5000, bp: 8000, q: 0.8, g: o.g ?? 0.3, a: 0.025, e: 'lin', dest: o.dest, pan: o.pan ?? -0.3 });
  },
  tambourine(k: K, t: number, o: DrumOpts = {}) {
    drums.shaker(k, t, { ...o, g: (o.g ?? 0.4) * 0.7 });
    modal(k, { t, f: 5200 * (o.tune ?? 1), parts: [[1, 0.25, 0.1], [1.23, 0.2, 0.08], [1.61, 0.22, 0.08], [2.07, 0.15, 0.06]], g: o.g ?? 0.4, dest: o.dest, pan: o.pan ?? 0.3 });
  },
  conga(k: K, t: number, o: DrumOpts = {}) {
    const f = 330 * (o.tune ?? 1);
    tone(k, { t, d: 0.35 * (o.decay ?? 1), f: [f * 1.15, f], g: o.g ?? 0.7, dest: o.dest, pan: o.pan ?? -0.2 });
    tone(k, { t, d: 0.015, w: 'noise', bp: 2000, g: (o.g ?? 0.7) * 0.4, dest: o.dest });
  },
  bongo(k: K, t: number, o: DrumOpts = {}) {
    drums.conga(k, t, { ...o, tune: (o.tune ?? 1) * 1.55, decay: 0.6 * (o.decay ?? 1), pan: o.pan ?? 0.25 });
  },
  woodblock(k: K, t: number, o: DrumOpts = {}) {
    modal(k, { t, f: 900 * (o.tune ?? 1), parts: [[1, 0.09, 0.5], [2.6, 0.04, 0.2], [4.1, 0.025, 0.1]], g: o.g ?? 0.6, dest: o.dest, pan: o.pan });
  },
  clave(k: K, t: number, o: DrumOpts = {}) {
    modal(k, { t, f: 2500 * (o.tune ?? 1), parts: [[1, 0.12, 0.5], [2.7, 0.03, 0.1]], g: o.g ?? 0.5, dest: o.dest, pan: o.pan });
  },
  triangle(k: K, t: number, o: DrumOpts = {}) {
    modal(k, { t, f: 2400 * (o.tune ?? 1), parts: [[1, 2.5, 0.3], [2.76, 1.8, 0.15], [5.4, 1.2, 0.1], [8.9, 0.8, 0.06]], g: o.g ?? 0.4, dest: o.dest, pan: o.pan, rev: o.rev ?? 0.1 });
  },
  timpani(k: K, t: number, o: DrumOpts = {}) {
    const f = 90 * (o.tune ?? 1);
    modal(k, { t, f, parts: [[1, 1.6, 0.5], [1.5, 1.2, 0.3], [1.98, 0.9, 0.2], [2.44, 0.7, 0.12]], g: o.g ?? 0.8, dest: o.dest, rev: o.rev ?? 0.2 });
    tone(k, { t, d: 0.08, w: 'noise', lp: 1500, g: (o.g ?? 0.8) * 0.3, dest: o.dest });
  },
  gong(k: K, t: number, o: DrumOpts = {}) {
    const f = 110 * (o.tune ?? 1);
    modal(k, {
      t, f,
      parts: [[1, 6, 0.4], [1.42, 5, 0.3], [1.93, 5, 0.25], [2.37, 4, 0.2], [2.95, 3.5, 0.18], [3.61, 3, 0.15], [4.3, 2.5, 0.12], [5.17, 2, 0.1], [6.2, 1.5, 0.08]],
      g: o.g ?? 0.6, dest: o.dest, rev: o.rev ?? 0.3, e: [0.6, 1, 0.8, 0.6, 0.4, 0.2, 0],
    });
    tone(k, { t, d: 0.3, w: 'brown', lp: 400, g: (o.g ?? 0.6) * 0.4, dest: o.dest });
  },
};
