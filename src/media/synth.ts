// Synthétiseur de bruitages (dans l'esprit des générateurs de sons de jeux vidéo) :
// une onde, une enveloppe, une hauteur qui glisse, des filtres et des effets.
// Le son est calculé échantillon par échantillon : instantané, même sur iPad.

export type SynthWave = 'square' | 'saw' | 'sine' | 'triangle' | 'noise' | 'pink' | 'organ';

export interface SynthParams {
  wave: SynthWave;
  /** Enveloppe (secondes). */
  attack: number;
  sustain: number;
  punch: number;
  decay: number;
  /** Hauteur de départ (Hz). */
  freq: number;
  /** Glissement (octaves par seconde) et accélération du glissement. */
  slide: number;
  deltaSlide: number;
  /** Vibrato : profondeur (demi-tons) et vitesse (Hz). */
  vibDepth: number;
  vibSpeed: number;
  /** Saut de hauteur (« arpège ») : multiplicateur et instant. */
  arpMult: number;
  arpTime: number;
  /** Largeur d'impulsion (onde carrée) et son évolution. */
  duty: number;
  dutySweep: number;
  /** Répétition (fois par seconde, 0 = aucune). */
  repeat: number;
  /** Filtres (0..1) et leur balayage (par seconde). */
  lpf: number;
  lpfSweep: number;
  lpfRes: number;
  hpf: number;
  hpfSweep: number;
  /** Trémolo (Hz, profondeur). */
  tremSpeed: number;
  tremDepth: number;
  bitcrush: number;
  distortion: number;
  echo: number;
  echoTime: number;
  reverb: number;
  volume: number;
}

export const DEFAULT_SYNTH: SynthParams = {
  wave: 'square', attack: 0, sustain: 0.12, punch: 0.3, decay: 0.25, freq: 440, slide: 0, deltaSlide: 0,
  vibDepth: 0, vibSpeed: 6, arpMult: 1, arpTime: 0.1, duty: 0.5, dutySweep: 0, repeat: 0,
  lpf: 1, lpfSweep: 0, lpfRes: 0, hpf: 0, hpfSweep: 0, tremSpeed: 0, tremDepth: 0,
  bitcrush: 0, distortion: 0, echo: 0, echoTime: 0.15, reverb: 0, volume: 0.7,
};

export const SR = 44100;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function synthDuration(p: SynthParams) {
  const core = p.attack + p.sustain + p.decay;
  const tail = (p.echo > 0.01 ? p.echoTime * 6 * p.echo + 0.2 : 0) + (p.reverb > 0.01 ? 1.5 * p.reverb + 0.3 : 0);
  return Math.min(12, Math.max(0.05, core + tail));
}

export function renderSynth(p: SynthParams, seed = 1): AudioBuffer {
  const total = synthDuration(p);
  const n = Math.ceil(total * SR);
  const core = Math.ceil((p.attack + p.sustain + p.decay) * SR);
  const out = new Float32Array(n);
  let rs = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => {
    rs ^= rs << 13;
    rs ^= rs >>> 17;
    rs ^= rs << 5;
    return ((rs >>> 0) / 4294967296) * 2 - 1;
  };

  let f = 0;
  let slide = 0;
  let duty = 0;
  let arpDone = false;
  let sinceRestart = 0;
  const restart = () => {
    f = p.freq;
    slide = p.slide;
    duty = p.duty;
    arpDone = false;
    sinceRestart = 0;
  };
  restart();
  let phase = 0;
  let noiseVal = rnd();
  let noiseStep = 0;
  let pinkB = [0, 0, 0];
  let lp = p.lpf;
  let hp = p.hpf;
  // Filtre passe-bas résonant (variable d'état) et passe-haut à un pôle.
  let low = 0;
  let band = 0;
  let hpPrevIn = 0;
  let hpOut = 0;
  let crushCount = 0;
  let crushVal = 0;
  const a = Math.max(1, p.attack * SR);
  const s = Math.max(1, p.sustain * SR);
  const d = Math.max(1, p.decay * SR);
  const repeatLen = p.repeat > 0 ? SR / p.repeat : Infinity;
  const distK = 1 + p.distortion * 25;
  const distN = Math.tanh(distK);

  for (let i = 0; i < core; i++) {
    const t = i / SR;
    // Enveloppe
    let env: number;
    if (i < a) env = i / a;
    else if (i < a + s) env = 1 + p.punch * 2 * (1 - (i - a) / s);
    else env = Math.max(0, 1 - (i - a - s) / d) ** 1.5;
    // Hauteur
    if (++sinceRestart >= repeatLen) restart();
    slide += p.deltaSlide / SR;
    f *= Math.pow(2, slide / SR);
    f = clamp(f, 10, 20000);
    if (!arpDone && p.arpMult !== 1 && sinceRestart / SR >= p.arpTime) {
      f *= p.arpMult;
      arpDone = true;
    }
    duty = clamp(duty + p.dutySweep / SR, 0.02, 0.98);
    const vib = p.vibDepth > 0 ? Math.pow(2, (p.vibDepth * Math.sin(2 * Math.PI * p.vibSpeed * t)) / 12) : 1;
    const fr = f * vib;
    const prevPhase = phase;
    phase += fr / SR;
    if (phase >= 1) phase -= Math.floor(phase);
    let x: number;
    switch (p.wave) {
      case 'square':
        x = phase < duty ? 0.8 : -0.8;
        break;
      case 'saw':
        x = 1 - 2 * phase;
        break;
      case 'sine':
        x = Math.sin(2 * Math.PI * phase);
        break;
      case 'triangle':
        x = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
        break;
      case 'organ':
        x = (Math.sin(2 * Math.PI * phase) + 0.5 * Math.sin(4 * Math.PI * phase) + 0.25 * Math.sin(6 * Math.PI * phase)) * 0.6;
        break;
      case 'noise':
      case 'pink': {
        // Bruit « accordé » : une nouvelle valeur 16 fois par période.
        const steps = Math.floor(phase * 16);
        if (steps !== noiseStep || phase < prevPhase) {
          noiseStep = steps;
          noiseVal = rnd();
          if (p.wave === 'pink') {
            pinkB = [0.99 * pinkB[0] + noiseVal * 0.1, 0.96 * pinkB[1] + noiseVal * 0.3, 0.57 * pinkB[2] + noiseVal * 0.6];
            noiseVal = (pinkB[0] + pinkB[1] + pinkB[2]) * 0.5;
          }
        }
        x = noiseVal;
        break;
      }
    }
    // Filtres
    lp = clamp(lp + p.lpfSweep / SR, 0.001, 1);
    hp = clamp(hp + p.hpfSweep / SR, 0, 1);
    if (lp < 0.999) {
      const fc = Math.min(0.99, 2 * Math.sin((Math.PI * Math.min(20000, 20 + lp * lp * 18000)) / SR / 2));
      const q = 1 - p.lpfRes * 0.92;
      low += fc * band;
      const high = x - low - q * band;
      band += fc * high;
      x = clamp(low, -3, 3);
    }
    if (hp > 0.001) {
      const rc = 1 / (2 * Math.PI * (20 + hp * hp * 8000));
      const k = rc / (rc + 1 / SR);
      hpOut = k * (hpOut + x - hpPrevIn);
      hpPrevIn = x;
      x = hpOut;
    }
    if (p.tremDepth > 0 && p.tremSpeed > 0) x *= 1 - p.tremDepth * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.tremSpeed * t));
    x *= env;
    if (p.distortion > 0) x = Math.tanh(x * distK) / distN;
    if (p.bitcrush > 0) {
      const hold = 1 + Math.floor(p.bitcrush * p.bitcrush * 24);
      if (crushCount++ % hold === 0) {
        const steps = Math.pow(2, 16 - p.bitcrush * 12);
        crushVal = Math.round(x * steps) / steps;
      }
      x = crushVal;
    }
    out[i] = x;
  }

  // Écho
  if (p.echo > 0.01) {
    const dl = Math.max(1, Math.round(p.echoTime * SR));
    const fb = 0.25 + p.echo * 0.5;
    for (let i = dl; i < n; i++) out[i] += out[i - dl] * fb * (i - dl < core ? 1 : 1);
  }
  // Réverbération simple (filtres en peigne + passe-tout).
  if (p.reverb > 0.01) {
    const wet = new Float32Array(n);
    const combs = [1116, 1188, 1277, 1356].map((l) => ({ buf: new Float32Array(l), i: 0, store: 0 }));
    const fb = 0.78 + p.reverb * 0.16;
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (const c of combs) {
        const y = c.buf[c.i];
        c.store = y * 0.8 + c.store * 0.2;
        c.buf[c.i] = out[i] * 0.25 + c.store * fb;
        c.i = (c.i + 1) % c.buf.length;
        acc += y;
      }
      wet[i] = acc;
    }
    for (const l of [556, 441]) {
      const buf = new Float32Array(l);
      let j = 0;
      for (let i = 0; i < n; i++) {
        const y = buf[j];
        buf[j] = wet[i] + y * 0.5;
        wet[i] = y - wet[i] * 0.5;
        j = (j + 1) % l;
      }
    }
    for (let i = 0; i < n; i++) out[i] = out[i] * (1 - p.reverb * 0.4) + wet[i] * p.reverb * 0.6;
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const k = peak > 0 ? (0.95 / peak) * p.volume : 0;
  const fade = Math.min(n, 441);
  const buf = new AudioBuffer({ numberOfChannels: 1, length: n, sampleRate: SR });
  const ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = out[i] * k * (i > n - fade ? (n - i) / fade : 1);
  return buf;
}

// ---------- Générateurs de départ ----------

const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const base = (o: Partial<SynthParams>): SynthParams => ({ ...DEFAULT_SYNTH, ...o });

export const SYNTH_PRESETS: { id: string; name: string; make: () => SynthParams }[] = [
  { id: 'coin', name: 'Pièce / bonus', make: () => base({ wave: pick(['square', 'sine', 'triangle']), freq: R(700, 1500), sustain: R(0.03, 0.1), decay: R(0.15, 0.4), punch: R(0.3, 0.6), arpMult: R(1.3, 1.6), arpTime: R(0.04, 0.1), duty: R(0.3, 0.5) }) },
  { id: 'laser', name: 'Laser / tir', make: () => base({ wave: pick(['square', 'saw', 'sine']), freq: R(800, 2500), slide: R(-14, -5), sustain: R(0.05, 0.15), decay: R(0.08, 0.25), duty: R(0.1, 0.5), dutySweep: R(-1, 1), hpf: Math.random() < 0.3 ? R(0, 0.3) : 0 }) },
  { id: 'explosion', name: 'Explosion', make: () => base({ wave: 'noise', freq: R(60, 300), slide: R(-3, 0.5), sustain: R(0.1, 0.4), decay: R(0.4, 1.2), punch: R(0.2, 0.8), repeat: Math.random() < 0.3 ? R(4, 10) : 0, vibDepth: Math.random() < 0.3 ? R(0, 1) : 0, vibSpeed: R(5, 20), lpf: R(0.4, 1), reverb: R(0, 0.4) }) },
  { id: 'powerup', name: 'Power-up', make: () => base({ wave: pick(['square', 'saw', 'triangle']), freq: R(200, 500), slide: R(1, 5), sustain: R(0.15, 0.4), decay: R(0.2, 0.5), vibDepth: Math.random() < 0.5 ? R(0.1, 0.6) : 0, vibSpeed: R(8, 20), repeat: Math.random() < 0.5 ? R(5, 12) : 0 }) },
  { id: 'hit', name: 'Coup / dégât', make: () => base({ wave: pick(['square', 'saw', 'noise']), freq: R(150, 600), slide: R(-10, -3), sustain: R(0.01, 0.06), decay: R(0.1, 0.25), hpf: Math.random() < 0.5 ? R(0, 0.3) : 0 }) },
  { id: 'jump', name: 'Saut', make: () => base({ wave: 'square', freq: R(250, 600), slide: R(2, 6), sustain: R(0.05, 0.2), decay: R(0.1, 0.3), duty: R(0.2, 0.5), hpf: Math.random() < 0.5 ? R(0, 0.2) : 0 }) },
  { id: 'blip', name: 'Bip / menu', make: () => base({ wave: pick(['square', 'sine', 'triangle']), freq: R(500, 1800), sustain: R(0.02, 0.08), decay: R(0.02, 0.1), duty: R(0.2, 0.5), punch: 0 }) },
  { id: 'whoosh', name: 'Whoosh', make: () => base({ wave: 'pink', freq: R(800, 3000), attack: R(0.1, 0.3), sustain: R(0.05, 0.2), decay: R(0.2, 0.5), punch: 0, lpf: R(0.25, 0.45), lpfSweep: R(0.3, 1.2), lpfRes: R(0.3, 0.7), hpf: R(0.05, 0.2) }) },
  { id: 'magic', name: 'Magie', make: () => base({ wave: pick(['sine', 'triangle']), freq: R(900, 2000), slide: R(0.5, 3), sustain: R(0.1, 0.3), decay: R(0.4, 1), vibDepth: R(0.2, 1), vibSpeed: R(12, 25), tremSpeed: R(10, 25), tremDepth: R(0.3, 0.8), echo: R(0.3, 0.6), echoTime: R(0.08, 0.15), reverb: R(0.3, 0.6) }) },
  { id: 'alarm', name: 'Alarme', make: () => base({ wave: pick(['square', 'saw']), freq: R(500, 1000), sustain: R(0.6, 1.2), decay: 0.05, punch: 0, vibDepth: R(2, 7), vibSpeed: R(2, 8), lpf: R(0.5, 0.8) }) },
  { id: 'robot', name: 'Robot', make: () => base({ wave: pick(['square', 'saw']), freq: R(100, 300), sustain: R(0.3, 0.6), decay: R(0.1, 0.3), repeat: R(6, 15), arpMult: R(0.5, 2), arpTime: R(0.02, 0.06), bitcrush: R(0.3, 0.6), punch: 0 }) },
  { id: 'drop', name: "Goutte d'eau", make: () => base({ wave: 'sine', freq: R(500, 900), slide: R(4, 9), sustain: 0.01, decay: R(0.06, 0.15), punch: 0, reverb: R(0.1, 0.3) }) },
  { id: 'engine', name: 'Moteur', make: () => base({ wave: 'saw', freq: R(30, 70), sustain: R(1, 2), decay: 0.2, punch: 0, tremSpeed: R(15, 30), tremDepth: R(0.4, 0.8), lpf: R(0.3, 0.5), distortion: R(0.2, 0.6) }) },
  { id: 'ufo', name: 'Ovni', make: () => base({ wave: pick(['sine', 'triangle']), freq: R(400, 800), sustain: R(1, 2), decay: 0.4, punch: 0, vibDepth: R(3, 8), vibSpeed: R(4, 9), reverb: R(0.2, 0.5) }) },
];

export function randomSynth(): SynthParams {
  const p = base({
    wave: pick(['square', 'saw', 'sine', 'triangle', 'noise', 'pink', 'organ']),
    attack: Math.random() < 0.7 ? R(0, 0.05) : R(0, 0.5),
    sustain: R(0.02, 0.5),
    punch: R(0, 0.8),
    decay: R(0.05, 0.8),
    freq: Math.exp(R(Math.log(60), Math.log(3000))),
    slide: Math.random() < 0.5 ? R(-8, 8) : 0,
    deltaSlide: Math.random() < 0.2 ? R(-10, 10) : 0,
    vibDepth: Math.random() < 0.3 ? R(0, 2) : 0,
    vibSpeed: R(2, 25),
    arpMult: Math.random() < 0.3 ? pick([0.5, 0.75, 1.25, 1.5, 2]) : 1,
    arpTime: R(0.03, 0.3),
    duty: R(0.1, 0.5),
    dutySweep: Math.random() < 0.3 ? R(-1, 1) : 0,
    repeat: Math.random() < 0.2 ? R(3, 15) : 0,
    lpf: Math.random() < 0.4 ? R(0.2, 1) : 1,
    lpfSweep: Math.random() < 0.3 ? R(-1, 1) : 0,
    lpfRes: R(0, 0.7),
    hpf: Math.random() < 0.3 ? R(0, 0.3) : 0,
    tremSpeed: R(2, 20),
    tremDepth: Math.random() < 0.2 ? R(0, 0.8) : 0,
    bitcrush: Math.random() < 0.15 ? R(0, 0.6) : 0,
    distortion: Math.random() < 0.15 ? R(0, 0.5) : 0,
    echo: Math.random() < 0.2 ? R(0, 0.5) : 0,
    reverb: Math.random() < 0.25 ? R(0, 0.5) : 0,
  });
  return p;
}

/** Petite variation aléatoire autour des réglages actuels. */
export function mutateSynth(p: SynthParams, amount = 0.1): SynthParams {
  const q = { ...p } as Record<string, unknown>;
  for (const [key, v] of Object.entries(p)) {
    if (typeof v !== 'number' || key === 'volume') continue;
    if (Math.random() < 0.5) continue;
    const range = SYNTH_RANGES[key as keyof SynthParams];
    if (!range) continue;
    const span = range.max - range.min;
    q[key] = clamp(v + (Math.random() * 2 - 1) * span * amount, range.min, range.max);
  }
  return q as unknown as SynthParams;
}

export interface Range {
  label: string;
  min: number;
  max: number;
  step: number;
  group: 'Enveloppe' | 'Hauteur' | 'Timbre' | 'Filtres' | 'Effets';
  log?: boolean;
  unit?: string;
  help?: string;
}

export const SYNTH_RANGES: Partial<Record<keyof SynthParams, Range>> = {
  attack: { label: 'Attaque', min: 0, max: 1, step: 0.005, group: 'Enveloppe', unit: 's', help: 'Temps pour atteindre le volume maximal' },
  sustain: { label: 'Maintien', min: 0, max: 2, step: 0.005, group: 'Enveloppe', unit: 's' },
  punch: { label: 'Impact', min: 0, max: 1, step: 0.01, group: 'Enveloppe', help: 'Renforce le début du son' },
  decay: { label: 'Extinction', min: 0, max: 2, step: 0.005, group: 'Enveloppe', unit: 's' },
  freq: { label: 'Hauteur', min: 30, max: 4000, step: 1, group: 'Hauteur', log: true, unit: 'Hz' },
  slide: { label: 'Glissement', min: -16, max: 16, step: 0.1, group: 'Hauteur', help: 'Monte (positif) ou descend (négatif)' },
  deltaSlide: { label: 'Accélération du glissement', min: -20, max: 20, step: 0.1, group: 'Hauteur' },
  vibDepth: { label: 'Vibrato', min: 0, max: 8, step: 0.05, group: 'Hauteur', unit: 'demi-tons' },
  vibSpeed: { label: 'Vitesse du vibrato', min: 0, max: 30, step: 0.1, group: 'Hauteur', unit: 'Hz' },
  arpMult: { label: 'Saut de note', min: 0.25, max: 3, step: 0.01, group: 'Hauteur', help: '1 = aucun saut' },
  arpTime: { label: 'Moment du saut', min: 0, max: 1, step: 0.005, group: 'Hauteur', unit: 's' },
  repeat: { label: 'Répétition', min: 0, max: 20, step: 0.1, group: 'Hauteur', unit: '/s', help: '0 = pas de répétition' },
  duty: { label: "Largeur d'onde", min: 0.02, max: 0.5, step: 0.01, group: 'Timbre', help: 'Onde carrée : fin = nasillard' },
  dutySweep: { label: 'Évolution de la largeur', min: -1, max: 1, step: 0.01, group: 'Timbre' },
  tremDepth: { label: 'Trémolo', min: 0, max: 1, step: 0.01, group: 'Timbre' },
  tremSpeed: { label: 'Vitesse du trémolo', min: 0, max: 40, step: 0.1, group: 'Timbre', unit: 'Hz' },
  lpf: { label: 'Coupe-aigus', min: 0, max: 1, step: 0.005, group: 'Filtres', help: '1 = ouvert' },
  lpfSweep: { label: 'Balayage coupe-aigus', min: -2, max: 2, step: 0.01, group: 'Filtres' },
  lpfRes: { label: 'Résonance', min: 0, max: 1, step: 0.01, group: 'Filtres' },
  hpf: { label: 'Coupe-graves', min: 0, max: 1, step: 0.005, group: 'Filtres' },
  hpfSweep: { label: 'Balayage coupe-graves', min: -2, max: 2, step: 0.01, group: 'Filtres' },
  bitcrush: { label: 'Son rétro (8-bit)', min: 0, max: 1, step: 0.01, group: 'Effets' },
  distortion: { label: 'Distorsion', min: 0, max: 1, step: 0.01, group: 'Effets' },
  echo: { label: 'Écho', min: 0, max: 1, step: 0.01, group: 'Effets' },
  echoTime: { label: "Délai de l'écho", min: 0.03, max: 0.6, step: 0.005, group: 'Effets', unit: 's' },
  reverb: { label: 'Réverbération', min: 0, max: 1, step: 0.01, group: 'Effets' },
  volume: { label: 'Volume', min: 0, max: 1, step: 0.01, group: 'Effets' },
};

export const WAVES: { id: SynthWave; label: string }[] = [
  { id: 'square', label: 'Carrée' },
  { id: 'saw', label: 'Dents de scie' },
  { id: 'sine', label: 'Sinus' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'organ', label: 'Orgue' },
  { id: 'noise', label: 'Bruit' },
  { id: 'pink', label: 'Bruit doux' },
];
