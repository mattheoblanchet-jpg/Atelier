// Générateur de musique de fond (synthèse, libre de droits) : lo-fi, pop, ambient, épique, électro, acoustique, trap.

const SR = 44100;

export interface MusicStyle {
  id: string;
  name: string;
  bpm: number;
  minor: boolean;
  progression: number[]; // degrés de la gamme (0 = tonique)
  mood: string;
}

export const MUSIC_STYLES: MusicStyle[] = [
  { id: 'lofi', name: 'Lo-fi chill', bpm: 80, minor: false, progression: [1, 4, 0, 5], mood: 'Détendu, parfait pour un vlog du quotidien' },
  { id: 'pop', name: 'Pop entraînante', bpm: 118, minor: false, progression: [0, 4, 5, 3], mood: 'Joyeux et énergique' },
  { id: 'chill', name: 'Ambient', bpm: 70, minor: false, progression: [0, 5, 3, 4], mood: 'Doux, contemplatif (paysages)' },
  { id: 'cinematic', name: 'Épique cinéma', bpm: 90, minor: true, progression: [0, 5, 2, 6], mood: 'Grandiose, pour les moments forts' },
  { id: 'electro', name: 'Électro', bpm: 124, minor: true, progression: [0, 5, 6, 4], mood: 'Dansant, rythmé (sport, soirée)' },
  { id: 'acoustic', name: 'Acoustique', bpm: 96, minor: false, progression: [0, 3, 5, 4], mood: 'Chaleureux, voyage' },
  { id: 'trap', name: 'Trap / hip-hop', bpm: 140, minor: true, progression: [0, 5, 3, 4], mood: 'Urbain, percutant' },
];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Accord (en notes MIDI) sur un degré : triade + septième. */
function chord(root: number, scale: number[], degree: number, notes = 4): number[] {
  const out: number[] = [];
  for (let k = 0; k < notes; k++) {
    const idx = degree + k * 2;
    out.push(root + scale[idx % 7] + 12 * Math.floor(idx / 7));
  }
  return out;
}

export async function generateMusic(styleId: string, seconds: number, seed = Date.now(), keyRoot = 0): Promise<AudioBuffer> {
  const st = MUSIC_STYLES.find((s) => s.id === styleId) ?? MUSIC_STYLES[0];
  const rand = rng(seed);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
  const beat = 60 / st.bpm;
  const bar = beat * 4;
  const bars = Math.ceil(seconds / bar);
  const scale = st.minor ? MINOR : MAJOR;
  const root = 48 + keyRoot + (st.minor ? 9 : 0);

  // Bus de mixage : compression, réverbération, fondu de fin.
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, 0);
  master.gain.exponentialRampToValueAtTime(0.9, Math.min(2, seconds / 4));
  master.gain.setValueAtTime(0.9, Math.max(0, seconds - 3));
  master.gain.linearRampToValueAtTime(0.0001, seconds);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  let tail: AudioNode = comp;
  if (st.id === 'lofi') {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    comp.connect(lp);
    tail = lp;
  }
  tail.connect(master).connect(ctx.destination);
  const reverb = ctx.createConvolver();
  const irLen = Math.round(SR * 2.5);
  const ir = ctx.createBuffer(2, irLen, SR);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < irLen; i++) d[i] = (rand() * 2 - 1) * Math.pow(1 - i / irLen, 3);
  }
  reverb.buffer = ir;
  const revGain = ctx.createGain();
  revGain.gain.value = st.id === 'chill' || st.id === 'cinematic' ? 0.5 : 0.22;
  reverb.connect(revGain).connect(comp);
  const pump = ctx.createGain(); // « sidechain » électro
  pump.connect(comp);
  pump.connect(reverb);

  const noiseBuf = ctx.createBuffer(1, SR, SR);
  {
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1;
  }
  const out = (node: AudioNode, send = 0.3) => {
    node.connect(comp);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      node.connect(s).connect(reverb);
    }
  };
  const envGain = (t: number, a: number, d: number, peak: number, sustain = 0) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    if (sustain > 0) g.gain.setValueAtTime(peak, t + a + sustain);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + sustain + d);
    return g;
  };
  const osc = (type: OscillatorType, f: number, t: number, len: number, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start(t);
    o.stop(t + len + 0.1);
    return o;
  };
  const noiseHit = (t: number, type: BiquadFilterType, f: number, d: number, peak: number) => {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    n.start(t, rand() * 0.5);
    n.stop(t + d + 0.05);
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    const g = envGain(t, 0.001, d, peak);
    n.connect(flt).connect(g);
    out(g, 0.05);
  };

  // --- Instruments ---
  const kick = (t: number, peak = 0.9) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    o.start(t);
    o.stop(t + 0.45);
    const g = envGain(t, 0.002, 0.38, peak);
    o.connect(g);
    out(g, 0);
    if (st.id === 'electro') {
      pump.gain.setValueAtTime(0.25, t);
      pump.gain.linearRampToValueAtTime(1, t + beat * 0.8);
    }
  };
  const snare = (t: number) => {
    noiseHit(t, 'bandpass', 1800, 0.18, 0.5);
    const o = osc('triangle', 190, t, 0.12);
    const g = envGain(t, 0.001, 0.1, 0.3);
    o.connect(g);
    out(g, 0.2);
  };
  const hat = (t: number, open = false, peak = 0.18) => noiseHit(t, 'highpass', 8000, open ? 0.22 : 0.045, peak);
  const bass = (t: number, m: number, len: number, type: OscillatorType = 'triangle', peak = 0.35) => {
    const o = osc(type, mtof(m), t, len);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const g = envGain(t, 0.01, 0.15, peak, Math.max(0, len - 0.2));
    o.connect(lp).connect(g);
    out(g, 0);
  };
  const pad = (t: number, notes: number[], len: number, peak = 0.05) => {
    for (const m of notes) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = st.id === 'cinematic' ? 900 : 1400;
      const g = envGain(t, Math.min(0.6, len / 3), 0.8, peak, Math.max(0, len - 0.8));
      lp.connect(g);
      out(g, 0.6);
      for (const det of [-8, 8]) osc('sawtooth', mtof(m), t, len + 0.8, det).connect(lp);
      if (st.id === 'electro') g.disconnect(), g.connect(pump);
    }
  };
  const keys = (t: number, notes: number[], len: number, peak = 0.11) => {
    for (const m of notes) {
      const o = osc('triangle', mtof(m), t, len);
      const g = envGain(t, 0.005, Math.min(1.6, len + 0.4), peak);
      o.connect(g);
      out(g, 0.35);
    }
  };
  const pluck = (t: number, m: number, peak = 0.12, type: OscillatorType = 'square') => {
    const o = osc(type, mtof(m), t, 0.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4000, t);
    lp.frequency.exponentialRampToValueAtTime(400, t + 0.3);
    const g = envGain(t, 0.002, 0.35, peak);
    o.connect(lp).connect(g);
    out(g, 0.4);
  };
  const tom = (t: number, f = 90, peak = 0.8) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.4);
    o.start(t);
    o.stop(t + 0.8);
    const g = envGain(t, 0.003, 0.7, peak);
    o.connect(g);
    out(g, 0.4);
    noiseHit(t, 'lowpass', 800, 0.2, 0.25);
  };

  // --- Partition ---
  const pent = st.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
  let melodyNote = 2;
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar;
    if (t0 >= seconds) break;
    const degree = st.progression[b % st.progression.length];
    const ch = chord(root, scale, degree);
    const intro = b < 2;
    const outro = b >= bars - 1;
    switch (st.id) {
      case 'lofi': {
        keys(t0, ch.map((m) => m + 12), bar * 0.9, 0.09);
        bass(t0, ch[0] - 12, beat * 1.5);
        bass(t0 + beat * 2.5, ch[0] - 12, beat);
        if (!intro) {
          const sw = beat * 0.08;
          [0, 1.75, 2.5].forEach((x) => kick(t0 + x * beat, 0.7));
          [1, 3].forEach((x) => snare(t0 + x * beat));
          for (let i = 0; i < 8; i++) hat(t0 + i * beat * 0.5 + (i % 2 ? sw : 0), false, 0.08);
        }
        for (let i = 0; i < 6; i++) noiseHit(t0 + rand() * bar, 'highpass', 3000, 0.01, 0.04);
        break;
      }
      case 'pop': {
        for (let i = 0; i < 4; i++) keys(t0 + i * beat + beat / 2, ch.map((m) => m + 12), beat * 0.4, 0.07);
        for (let i = 0; i < 8; i++) bass(t0 + i * beat * 0.5, ch[0] - 12, beat * 0.45, 'sawtooth', 0.18);
        if (!intro) {
          [0, 2].forEach((x) => kick(t0 + x * beat));
          [1, 3].forEach((x) => snare(t0 + x * beat));
          for (let i = 0; i < 8; i++) hat(t0 + i * beat * 0.5);
          for (let i = 0; i < 8; i++) {
            if (rand() < 0.55) {
              melodyNote = Math.max(0, Math.min(9, melodyNote + Math.round((rand() - 0.5) * 4)));
              pluck(t0 + i * beat * 0.5, root + 24 + pent[melodyNote % 5] + 12 * Math.floor(melodyNote / 5), 0.09, 'triangle');
            }
          }
        }
        break;
      }
      case 'chill': {
        pad(t0, ch.map((m) => m + 12), bar, 0.04);
        bass(t0, ch[0] - 12, bar * 0.9, 'sine', 0.2);
        for (let i = 0; i < 8; i++) if (rand() < 0.6) pluck(t0 + i * beat * 0.5, ch[i % 4] + 24, 0.05, 'sine');
        break;
      }
      case 'cinematic': {
        pad(t0, [...ch, ch[0] + 12], bar, 0.05);
        bass(t0, ch[0] - 12, bar * 0.95, 'sawtooth', 0.2);
        if (!intro) {
          tom(t0, 80);
          tom(t0 + beat * 1.5, 100, 0.5);
          tom(t0 + beat * 2, 80);
          if (b % 4 === 3) for (let i = 0; i < 4; i++) tom(t0 + beat * (3 + i * 0.25), 120, 0.4 + i * 0.1);
        }
        break;
      }
      case 'electro': {
        pad(t0, ch.map((m) => m + 12), bar, 0.035);
        for (let i = 0; i < 16; i++) pluck(t0 + i * beat * 0.25, ch[i % 3] + 24 + (i % 8 === 7 ? 12 : 0), 0.06, 'sawtooth');
        if (!intro) {
          for (let i = 0; i < 4; i++) kick(t0 + i * beat);
          for (let i = 0; i < 4; i++) hat(t0 + i * beat + beat / 2, true, 0.14);
          [1, 3].forEach((x) => {
            noiseHit(t0 + x * beat, 'bandpass', 1500, 0.12, 0.4);
            noiseHit(t0 + x * beat + 0.012, 'bandpass', 1200, 0.15, 0.35);
          });
          for (let i = 0; i < 4; i++) bass(t0 + i * beat + beat / 2, ch[0] - 12, beat * 0.45, 'sawtooth', 0.22);
        }
        break;
      }
      case 'acoustic': {
        const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
        for (let i = 0; i < 8; i++) pluck(t0 + i * beat * 0.5, ch[pattern[i]] + 12, 0.1, 'triangle');
        bass(t0, ch[0] - 12, beat * 1.8, 'sine', 0.25);
        bass(t0 + beat * 2, ch[0] - 12, beat * 1.8, 'sine', 0.22);
        if (!intro) {
          [0, 2].forEach((x) => kick(t0 + x * beat, 0.45));
          for (let i = 0; i < 8; i++) hat(t0 + i * beat * 0.5, false, 0.06);
        }
        break;
      }
      case 'trap': {
        pad(t0, ch.map((m) => m + 12), bar, 0.03);
        const o = osc('sine', mtof(ch[0] - 12), t0, bar * 0.9);
        const g = envGain(t0, 0.01, 0.4, 0.55, bar * 0.5);
        o.connect(g);
        out(g, 0);
        if (!intro) {
          [0, 2.75].forEach((x) => kick(t0 + x * beat, 0.8));
          snare(t0 + 2 * beat);
          for (let i = 0; i < 16; i++) {
            hat(t0 + i * beat * 0.25, false, 0.08);
            if (i % 8 === 7 && rand() < 0.6) for (let r = 1; r < 3; r++) hat(t0 + i * beat * 0.25 + (r * beat) / 12, false, 0.06);
          }
        }
        break;
      }
    }
    if (outro) break;
  }
  return ctx.startRendering();
}
