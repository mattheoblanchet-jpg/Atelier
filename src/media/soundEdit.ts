// Retouche d'un son (enregistrement, fichier ou bruitage) : couper, fondus, hauteur, vitesse,
// envers et effets de voix (robot, radio, monstre…).

import { timeStretch } from '../engine/audioChain';
import { cloneBuffer } from './audioUtil';
import { finishBuffer } from './sfx';

export type VoiceEffect =
  | 'none' | 'robot' | 'radio' | 'phone' | 'megaphone' | 'cave' | 'cathedral' | 'monster' | 'chipmunk'
  | 'underwater' | 'alien' | 'echo' | 'distortion' | 'walkie' | 'lofi' | 'stadium';

export const VOICE_EFFECTS: { id: VoiceEffect; label: string }[] = [
  { id: 'none', label: 'Aucun' },
  { id: 'robot', label: 'Robot' },
  { id: 'monster', label: 'Monstre' },
  { id: 'chipmunk', label: 'Écureuil' },
  { id: 'alien', label: 'Extraterrestre' },
  { id: 'radio', label: 'Vieille radio' },
  { id: 'phone', label: 'Téléphone' },
  { id: 'walkie', label: 'Talkie-walkie' },
  { id: 'megaphone', label: 'Mégaphone' },
  { id: 'stadium', label: 'Annonce de stade' },
  { id: 'cave', label: 'Grotte' },
  { id: 'cathedral', label: 'Cathédrale' },
  { id: 'echo', label: 'Écho' },
  { id: 'underwater', label: "Sous l'eau" },
  { id: 'distortion', label: 'Saturation' },
  { id: 'lofi', label: 'Lo-fi' },
];

export interface EditOps {
  /** Sélection gardée (fractions 0..1). */
  start: number;
  end: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  reverse: boolean;
  /** Hauteur en demi-tons. */
  pitch: number;
  /** Garder la durée quand la hauteur change (sinon : effet « vitesse »). */
  keepDuration: boolean;
  speed: number;
  effect: VoiceEffect;
  amount: number;
  normalize: boolean;
  /** Répéter le morceau gardé (boucle). */
  repeat: number;
}

export const DEFAULT_EDIT: EditOps = {
  start: 0, end: 1, gain: 1, fadeIn: 0, fadeOut: 0, reverse: false, pitch: 0, keepDuration: true, speed: 1,
  effect: 'none', amount: 0.7, normalize: true, repeat: 1,
};

function impulse(ctx: BaseAudioContext, seconds: number, decay = 3) {
  const n = Math.ceil(seconds * ctx.sampleRate);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return b;
}

function shaper(ctx: BaseAudioContext, amount: number) {
  const ws = ctx.createWaveShaper();
  const c = new Float32Array(1024);
  const k = 1 + amount * 40;
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    c[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  ws.curve = c;
  return ws;
}

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.7) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

/** Monte la chaîne d'effet entre `input` et `out`. */
function effectChain(ctx: OfflineAudioContext, fx: VoiceEffect, amt: number, input: AudioNode, out: AudioNode, dur: number) {
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  dry.connect(out);
  wet.connect(out);
  const series = (...nodes: AudioNode[]) => {
    let last: AudioNode = input;
    for (const n of nodes) {
      last.connect(n);
      last = n;
    }
    last.connect(wet);
  };
  const reverbSend = (seconds: number, level: number, decay = 3) => {
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx, seconds, decay);
    const g = ctx.createGain();
    g.gain.value = level;
    input.connect(conv).connect(g).connect(wet);
  };
  const ringMod = (freq: number) => {
    const g = ctx.createGain();
    g.gain.value = 0;
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    osc.connect(g.gain);
    osc.start(0);
    osc.stop(dur + 1);
    return g;
  };
  dry.gain.value = 0;
  wet.gain.value = 1;
  switch (fx) {
    case 'none':
    case 'monster':
    case 'chipmunk':
      dry.gain.value = 1;
      wet.gain.value = 0;
      input.connect(dry);
      break;
    case 'robot': {
      // Modulation en anneau + résonance métallique (filtre en peigne).
      const rm = ringMod(30 + amt * 60);
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = 0.012;
      const fb = ctx.createGain();
      fb.gain.value = 0.5 + amt * 0.3;
      input.connect(rm);
      rm.connect(delay);
      delay.connect(fb).connect(delay);
      rm.connect(wet);
      delay.connect(wet);
      dry.gain.value = 0.15;
      input.connect(dry);
      break;
    }
    case 'alien': {
      const rm = ringMod(300 + amt * 500);
      input.connect(rm);
      rm.connect(wet);
      wet.gain.value = 0.7;
      dry.gain.value = 0.5;
      input.connect(dry);
      break;
    }
    case 'radio':
      series(biquad(ctx, 'highpass', 500), biquad(ctx, 'lowpass', 3200), shaper(ctx, 0.3 + amt * 0.5), biquad(ctx, 'peaking', 1500, 1));
      break;
    case 'phone':
      series(biquad(ctx, 'highpass', 600), biquad(ctx, 'lowpass', 3000), shaper(ctx, 0.15 + amt * 0.3));
      break;
    case 'walkie':
      series(biquad(ctx, 'highpass', 900), biquad(ctx, 'lowpass', 2500), shaper(ctx, 0.6 + amt * 0.4));
      break;
    case 'megaphone':
      series(biquad(ctx, 'bandpass', 1600, 0.9), shaper(ctx, 0.5 + amt * 0.5));
      wet.gain.value = 1.5;
      break;
    case 'stadium': {
      series(biquad(ctx, 'bandpass', 1400, 0.8), shaper(ctx, 0.3));
      const d = ctx.createDelay(1);
      d.delayTime.value = 0.18;
      const fb = ctx.createGain();
      fb.gain.value = 0.4 * amt;
      input.connect(d);
      d.connect(fb).connect(d);
      d.connect(wet);
      reverbSend(2.5, 0.5 * amt);
      break;
    }
    case 'cave': {
      dry.gain.value = 0.7;
      input.connect(dry);
      const d = ctx.createDelay(1);
      d.delayTime.value = 0.22;
      const fb = ctx.createGain();
      fb.gain.value = 0.35 + amt * 0.25;
      input.connect(d);
      d.connect(fb).connect(d);
      d.connect(wet);
      wet.gain.value = 0.5;
      reverbSend(2, 0.6 * amt);
      break;
    }
    case 'cathedral':
      dry.gain.value = 0.6;
      input.connect(dry);
      reverbSend(4.5, 0.8 * amt + 0.2, 2.2);
      break;
    case 'echo': {
      dry.gain.value = 1;
      input.connect(dry);
      const d = ctx.createDelay(2);
      d.delayTime.value = 0.32;
      const fb = ctx.createGain();
      fb.gain.value = 0.3 + amt * 0.4;
      input.connect(d);
      d.connect(fb).connect(d);
      d.connect(wet);
      wet.gain.value = 0.6;
      break;
    }
    case 'underwater': {
      const lp = biquad(ctx, 'lowpass', 900 - amt * 600, 2);
      const d = ctx.createDelay(0.05);
      d.delayTime.value = 0.01;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3;
      const depth = ctx.createGain();
      depth.gain.value = 0.004;
      lfo.connect(depth).connect(d.delayTime);
      lfo.start(0);
      lfo.stop(dur + 1);
      series(lp, d);
      break;
    }
    case 'distortion':
      series(shaper(ctx, 0.3 + amt * 0.7), biquad(ctx, 'lowpass', 6000));
      wet.gain.value = 0.7;
      break;
    case 'lofi':
      series(biquad(ctx, 'lowpass', 3500 - amt * 1800), biquad(ctx, 'highpass', 200), shaper(ctx, 0.2));
      break;
  }
}

/** Applique toutes les retouches. */
export async function renderEdit(src: AudioBuffer, o: EditOps): Promise<AudioBuffer> {
  const sr = src.sampleRate;
  const a = Math.floor(Math.min(o.start, o.end) * src.length);
  const b = Math.max(a + 1, Math.floor(Math.max(o.start, o.end) * src.length));
  let buf = cloneBuffer(src, a, b);
  if (o.reverse) for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).reverse();
  if (o.repeat > 1) {
    const rep = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: buf.length * o.repeat, sampleRate: sr });
    for (let c = 0; c < buf.numberOfChannels; c++) for (let r = 0; r < o.repeat; r++) rep.getChannelData(c).set(buf.getChannelData(c), r * buf.length);
    buf = rep;
  }
  const pitch = o.pitch + (o.effect === 'monster' ? -6 - o.amount * 4 : o.effect === 'chipmunk' ? 6 + o.amount * 4 : 0);
  const pr = Math.pow(2, pitch / 12);
  // Hauteur sans changer la durée : on étire d'abord, la lecture accélérée remet la durée d'origine.
  let rate = o.speed;
  if (pitch !== 0) {
    if (o.keepDuration || o.effect === 'monster' || o.effect === 'chipmunk') buf = timeStretch(buf, 1 / pr);
    rate *= pr;
  }
  const outLen = buf.length / rate;
  const tail = ['cave', 'cathedral', 'echo', 'stadium'].includes(o.effect) ? 2.5 : 0.05;
  const ctx = new OfflineAudioContext(2, Math.ceil(outLen + tail * sr), sr);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.playbackRate.value = rate;
  const g = ctx.createGain();
  const durOut = outLen / sr;
  g.gain.setValueAtTime(o.fadeIn > 0 ? 0 : 1, 0);
  if (o.fadeIn > 0) g.gain.linearRampToValueAtTime(1, Math.min(durOut, o.fadeIn));
  if (o.fadeOut > 0) {
    g.gain.setValueAtTime(1, Math.max(0, durOut - o.fadeOut));
    g.gain.linearRampToValueAtTime(0, durOut);
  }
  const out = ctx.createGain();
  out.gain.value = o.gain;
  s.connect(g);
  effectChain(ctx, o.effect, o.amount, g, out, durOut + tail);
  out.connect(ctx.destination);
  s.start(0);
  const res = await ctx.startRendering();
  return o.normalize ? finishBuffer(res, 0.89 * Math.min(1, o.gain)) : res;
}
