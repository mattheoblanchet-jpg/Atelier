// Bruitages générés par synthèse (aucun fichier, aucun droit d'auteur) : whoosh, pop, ding, impact…

const SR = 44100;

type Synth = (ctx: OfflineAudioContext) => void;

function noiseBuffer(ctx: BaseAudioContext, seconds: number) {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  let seed = 98765;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  return b;
}

function noise(ctx: OfflineAudioContext, t0: number, dur: number) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, dur + 0.05);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
  return src;
}

function env(ctx: OfflineAudioContext, t0: number, a: number, d: number, peak = 1) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.001, a));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  return g;
}

function tone(ctx: OfflineAudioContext, type: OscillatorType, f0: number, f1: number, t0: number, a: number, d: number, peak = 0.5) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + a + d);
  const g = env(ctx, t0, a, d, peak);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + a + d + 0.05);
}

function filteredNoise(ctx: OfflineAudioContext, t0: number, dur: number, type: BiquadFilterType, f0: number, f1: number, a: number, peak = 0.6, q = 1) {
  const n = noise(ctx, t0, dur);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = env(ctx, t0, a, dur - a, peak);
  n.connect(f).connect(g).connect(ctx.destination);
}

export interface SfxDef {
  id: string;
  name: string;
  cat: string;
  duration: number;
  synth: Synth;
}

export const SFX: SfxDef[] = [
  { id: 'whoosh', name: 'Whoosh', cat: 'Transitions', duration: 0.9, synth: (c) => filteredNoise(c, 0, 0.85, 'bandpass', 300, 3500, 0.35, 0.9, 2) },
  { id: 'swoosh', name: 'Swoosh rapide', cat: 'Transitions', duration: 0.45, synth: (c) => filteredNoise(c, 0, 0.4, 'bandpass', 800, 6000, 0.12, 0.9, 3) },
  { id: 'reverse-whoosh', name: 'Aspiration', cat: 'Transitions', duration: 1.2, synth: (c) => filteredNoise(c, 0, 1.15, 'bandpass', 5000, 400, 1.0, 0.8, 2) },
  { id: 'riser', name: 'Montée (riser)', cat: 'Transitions', duration: 2.6, synth: (c) => {
    filteredNoise(c, 0, 2.5, 'highpass', 200, 8000, 2.3, 0.5);
    tone(c, 'sawtooth', 110, 880, 0, 2.3, 0.2, 0.15);
  } },
  { id: 'downlifter', name: 'Descente', cat: 'Transitions', duration: 2.1, synth: (c) => {
    filteredNoise(c, 0, 2, 'lowpass', 9000, 200, 0.05, 0.5);
    tone(c, 'sawtooth', 880, 80, 0, 0.05, 1.9, 0.12);
  } },
  { id: 'impact', name: 'Impact', cat: 'Impacts', duration: 1.6, synth: (c) => {
    tone(c, 'sine', 120, 35, 0, 0.005, 1.5, 0.95);
    filteredNoise(c, 0, 0.5, 'lowpass', 3000, 200, 0.003, 0.7);
  } },
  { id: 'boom', name: 'Boum grave', cat: 'Impacts', duration: 2.2, synth: (c) => {
    tone(c, 'sine', 80, 28, 0, 0.01, 2.1, 1);
    tone(c, 'triangle', 160, 40, 0, 0.01, 0.6, 0.3);
  } },
  { id: 'punch', name: 'Coup de poing', cat: 'Impacts', duration: 0.4, synth: (c) => {
    tone(c, 'sine', 180, 50, 0, 0.002, 0.3, 0.9);
    filteredNoise(c, 0, 0.15, 'bandpass', 1500, 600, 0.002, 0.8, 1);
  } },
  { id: 'pop', name: 'Pop', cat: 'Interface', duration: 0.2, synth: (c) => tone(c, 'sine', 900, 220, 0, 0.003, 0.12, 0.8) },
  { id: 'click', name: 'Clic', cat: 'Interface', duration: 0.08, synth: (c) => filteredNoise(c, 0, 0.04, 'highpass', 2000, 2000, 0.001, 0.7) },
  { id: 'ding', name: 'Ding', cat: 'Interface', duration: 1.4, synth: (c) => {
    tone(c, 'sine', 1320, 1320, 0, 0.003, 1.3, 0.5);
    tone(c, 'sine', 2640, 2640, 0, 0.003, 0.7, 0.15);
  } },
  { id: 'notification', name: 'Notification', cat: 'Interface', duration: 0.6, synth: (c) => {
    tone(c, 'sine', 880, 880, 0, 0.005, 0.25, 0.5);
    tone(c, 'sine', 1320, 1320, 0.12, 0.005, 0.4, 0.5);
  } },
  { id: 'success', name: 'Réussite', cat: 'Interface', duration: 0.9, synth: (c) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(c, 'triangle', f, f, i * 0.09, 0.005, 0.4, 0.4));
  } },
  { id: 'fail', name: 'Raté', cat: 'Interface', duration: 1.2, synth: (c) => {
    [392, 370, 349, 330].forEach((f, i) => tone(c, 'sawtooth', f, f * 0.97, i * 0.25, 0.01, 0.35, 0.18));
  } },
  { id: 'error', name: 'Erreur', cat: 'Interface', duration: 0.5, synth: (c) => tone(c, 'square', 140, 130, 0, 0.005, 0.45, 0.25) },
  { id: 'coin', name: 'Pièce', cat: 'Jeu', duration: 0.5, synth: (c) => {
    tone(c, 'square', 988, 988, 0, 0.002, 0.08, 0.25);
    tone(c, 'square', 1319, 1319, 0.08, 0.002, 0.35, 0.25);
  } },
  { id: 'laser', name: 'Laser', cat: 'Jeu', duration: 0.4, synth: (c) => tone(c, 'sawtooth', 2000, 150, 0, 0.002, 0.35, 0.3) },
  { id: 'jump', name: 'Saut', cat: 'Jeu', duration: 0.35, synth: (c) => tone(c, 'square', 300, 900, 0, 0.002, 0.3, 0.25) },
  { id: 'magic', name: 'Magie', cat: 'Ambiance', duration: 1.8, synth: (c) => {
    [1568, 2093, 2637, 3136, 2637, 3520].forEach((f, i) => tone(c, 'sine', f, f, i * 0.07, 0.005, 0.9, 0.18));
    filteredNoise(c, 0, 1.5, 'highpass', 6000, 9000, 0.2, 0.12);
  } },
  { id: 'heartbeat', name: 'Battement de cœur', cat: 'Ambiance', duration: 1.6, synth: (c) => {
    [0, 0.25, 0.9, 1.15].forEach((t) => tone(c, 'sine', 70, 40, t, 0.005, 0.18, 0.9));
  } },
  { id: 'shutter', name: 'Appareil photo', cat: 'Objets', duration: 0.35, synth: (c) => {
    filteredNoise(c, 0, 0.05, 'bandpass', 3000, 2500, 0.001, 0.9, 2);
    filteredNoise(c, 0.12, 0.08, 'bandpass', 2000, 1500, 0.001, 0.8, 2);
  } },
  { id: 'typewriter', name: 'Machine à écrire', cat: 'Objets', duration: 1.6, synth: (c) => {
    for (let i = 0; i < 8; i++) filteredNoise(c, i * 0.13 + (i % 3) * 0.02, 0.04, 'bandpass', 2500, 2200, 0.001, 0.7, 3);
    tone(c, 'sine', 2093, 2093, 1.2, 0.003, 0.35, 0.3);
  } },
  { id: 'scratch', name: 'Disque rayé', cat: 'Objets', duration: 0.7, synth: (c) => {
    filteredNoise(c, 0, 0.3, 'bandpass', 400, 2400, 0.01, 0.8, 4);
    filteredNoise(c, 0.3, 0.35, 'bandpass', 2400, 300, 0.01, 0.8, 4);
  } },
  { id: 'glitch', name: 'Glitch', cat: 'Ambiance', duration: 0.8, synth: (c) => {
    for (let i = 0; i < 10; i++) tone(c, 'square', 80 + ((i * 397) % 900), 60 + ((i * 211) % 700), i * 0.07, 0.001, 0.05, 0.2);
  } },
  { id: 'wind', name: 'Vent', cat: 'Ambiance', duration: 5, synth: (c) => {
    const n = noise(c, 0, 5);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.value = 500;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.3;
    const depth = c.createGain();
    depth.gain.value = 300;
    lfo.connect(depth).connect(f.frequency);
    lfo.start(0);
    const g = env(c, 0, 1.2, 3.8, 0.5);
    n.connect(f).connect(g).connect(c.destination);
  } },
];

export async function renderSfx(def: SfxDef): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil(def.duration * SR), SR);
  def.synth(ctx);
  return ctx.startRendering();
}
