// Traitement du son (aperçu et export) : égaliseur, voix claire, réduction de bruit,
// compression, changement de hauteur, écho, réverbération. Plus l'étirement temporel
// (accélérer sans voix de Mickey) et l'inversion du son pour l'export.

import type { AudioFx } from '../types';

const WORKLETS = `
class PitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'pitch', defaultValue: 0, minValue: -24, maxValue: 24 }]; }
  constructor() {
    super();
    this.size = 16384;
    this.win = Math.round(sampleRate * 0.05);
    this.bufs = [];
    this.w = 0;
    this.phase = 0;
  }
  read(buf, pos) {
    const n = this.size;
    let i = Math.floor(pos);
    const f = pos - i;
    i = ((i % n) + n) % n;
    const j = (i + 1) % n;
    return buf[i] * (1 - f) + buf[j] * f;
  }
  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    const ratio = Math.pow(2, params.pitch[0] / 12);
    const chans = output.length;
    while (this.bufs.length < chans) this.bufs.push(new Float32Array(this.size));
    const frames = output[0].length;
    let phase = this.phase;
    let w = this.w;
    for (let s = 0; s < frames; s++) {
      phase += (1 - ratio) / this.win;
      phase -= Math.floor(phase);
      const p2 = (phase + 0.5) % 1;
      const g1 = Math.sin(Math.PI * phase);
      const g2 = Math.sin(Math.PI * p2);
      for (let c = 0; c < chans; c++) {
        const buf = this.bufs[c];
        const x = input[c] ? input[c][s] : (input[0] ? input[0][s] : 0);
        buf[w] = x;
        output[c][s] = ratio === 1 ? x : this.read(buf, w - phase * this.win - 2) * g1 + this.read(buf, w - p2 * this.win - 2) * g2;
      }
      w = (w + 1) % this.size;
    }
    this.phase = phase;
    this.w = w;
    return true;
  }
}
registerProcessor('atelier-pitch', PitchShifter);

class NoiseGate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'amount', defaultValue: 0, minValue: 0, maxValue: 1 }]; }
  constructor() { super(); this.env = 0; this.gain = 1; }
  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    const amount = params.amount[0];
    const thr = Math.pow(10, (-52 + amount * 18) / 20);
    const floor = 1 - amount * 0.9;
    const att = Math.exp(-1 / (sampleRate * 0.004));
    const rel = Math.exp(-1 / (sampleRate * 0.12));
    const frames = output[0].length;
    for (let s = 0; s < frames; s++) {
      let v = 0;
      for (let c = 0; c < input.length; c++) v = Math.max(v, Math.abs(input[c][s]));
      this.env = v > this.env ? v + (this.env - v) * att : v + (this.env - v) * rel;
      const target = this.env > thr ? 1 : floor;
      this.gain += (target - this.gain) * (target > this.gain ? 0.02 : 0.0015);
      for (let c = 0; c < output.length; c++) output[c][s] = (input[c] ? input[c][s] : 0) * this.gain;
    }
    return true;
  }
}
registerProcessor('atelier-gate', NoiseGate);
`;

let workletUrl: string | null = null;
const ready = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** Charge les processeurs audio personnalisés dans un contexte (une seule fois). */
export function ensureWorklets(ctx: BaseAudioContext): Promise<boolean> {
  let p = ready.get(ctx);
  if (!p) {
    if (!workletUrl) workletUrl = URL.createObjectURL(new Blob([WORKLETS], { type: 'application/javascript' }));
    p = ctx.audioWorklet
      ? ctx.audioWorklet.addModule(workletUrl).then(() => true, () => false)
      : Promise.resolve(false);
    ready.set(ctx, p);
  }
  return p;
}

const irCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function impulse(ctx: BaseAudioContext): AudioBuffer {
  let ir = irCache.get(ctx);
  if (!ir) {
    const len = Math.round(ctx.sampleRate * 2.2);
    ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let seed = 1234 + c * 77;
      for (let i = 0; i < len; i++) {
        seed = (seed * 16807) % 2147483647;
        const n = (seed / 2147483647) * 2 - 1;
        d[i] = n * Math.pow(1 - i / len, 2.6);
      }
    }
    irCache.set(ctx, ir);
  }
  return ir;
}

export const isNeutral = (fx: AudioFx | undefined) =>
  !fx || (!fx.eqLow && !fx.eqMid && !fx.eqHigh && !fx.denoise && !fx.voice && !fx.compressor && !fx.pitch && !fx.echo && !fx.reverb);

export interface Chain {
  input: AudioNode;
  output: AudioNode;
  dispose: () => void;
}

/** Construit la chaîne de traitement. `worklets` = processeurs personnalisés disponibles. */
export function buildChain(ctx: BaseAudioContext, fx: AudioFx, worklets: boolean): Chain {
  const nodes: AudioNode[] = [];
  const input = ctx.createGain();
  const output = ctx.createGain();
  nodes.push(input, output);
  let cur: AudioNode = input;
  const add = <T extends AudioNode>(n: T): T => {
    cur.connect(n);
    cur = n;
    nodes.push(n);
    return n;
  };
  const biquad = (type: BiquadFilterType, freq: number, gain = 0, q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = freq;
    b.gain.value = gain;
    b.Q.value = q;
    return add(b);
  };
  if (fx.voice || fx.denoise > 0) biquad('highpass', 75 + fx.denoise * 60 + (fx.voice ? 20 : 0));
  if (fx.denoise > 0) biquad('lowpass', 14000 - fx.denoise * 6000);
  if (fx.denoise > 0 && worklets) {
    const g = new AudioWorkletNode(ctx, 'atelier-gate', { outputChannelCount: [2] });
    g.parameters.get('amount')!.value = fx.denoise;
    add(g);
  }
  if (fx.eqLow) biquad('lowshelf', 200, fx.eqLow);
  if (fx.eqMid) biquad('peaking', 1000, fx.eqMid, 0.9);
  if (fx.eqHigh) biquad('highshelf', 4500, fx.eqHigh);
  if (fx.voice) {
    biquad('peaking', 300, -2, 1);
    biquad('peaking', 3200, 3.5, 1.1);
  }
  if (fx.compressor > 0 || fx.voice) {
    const amount = Math.max(fx.compressor, fx.voice ? 0.35 : 0);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16 - amount * 14;
    comp.ratio.value = 2 + amount * 6;
    comp.knee.value = 8;
    comp.attack.value = 0.005;
    comp.release.value = 0.16;
    add(comp);
    const makeup = ctx.createGain();
    makeup.gain.value = Math.pow(10, (amount * 7) / 20);
    add(makeup);
  }
  if (fx.pitch && worklets) {
    const p = new AudioWorkletNode(ctx, 'atelier-pitch', { outputChannelCount: [2] });
    p.parameters.get('pitch')!.value = fx.pitch;
    add(p);
  }
  cur.connect(output);
  if (fx.echo > 0) {
    const d = ctx.createDelay(2);
    d.delayTime.value = 0.28;
    const fb = ctx.createGain();
    fb.gain.value = 0.25 + fx.echo * 0.35;
    const wet = ctx.createGain();
    wet.gain.value = fx.echo * 0.6;
    cur.connect(d);
    d.connect(fb).connect(d);
    d.connect(wet).connect(output);
    nodes.push(d, fb, wet);
  }
  if (fx.reverb > 0) {
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = fx.reverb * 0.7;
    cur.connect(conv).connect(wet).connect(output);
    nodes.push(conv, wet);
  }
  return {
    input,
    output,
    dispose: () => nodes.forEach((n) => n.disconnect()),
  };
}

// ---------- Étirement temporel (WSOLA) : change la vitesse sans changer la hauteur ----------

export function timeStretch(input: AudioBuffer, speed: number): AudioBuffer {
  const sr = input.sampleRate;
  const N = Math.round(sr * 0.046);
  const Hs = Math.floor(N / 2);
  const Ha = Hs * speed;
  const tol = Math.round(sr * 0.012);
  const outLen = Math.max(1, Math.floor(input.length / speed));
  const chans = input.numberOfChannels;
  const src = Array.from({ length: chans }, (_, c) => input.getChannelData(c));
  const out = Array.from({ length: chans }, () => new Float32Array(outLen + N));
  const norm = new Float32Array(outLen + N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const mono = src[0];
  let prevEnd = 0;
  for (let k = 0; ; k++) {
    const outPos = k * Hs;
    if (outPos >= outLen) break;
    const nominal = Math.round(k * Ha);
    let best = nominal;
    if (k > 0) {
      // Cherche le décalage qui prolonge le mieux le segment précédent.
      let bestScore = -Infinity;
      const ref = prevEnd;
      for (let d = -tol; d <= tol; d += 2) {
        const cand = nominal + d;
        if (cand < 0 || cand + N >= mono.length) continue;
        let score = 0;
        for (let i = 0; i < Hs; i += 4) score += mono[ref + i] * mono[cand + i];
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
    }
    if (best + N >= mono.length) best = Math.max(0, mono.length - N - 1);
    for (let c = 0; c < chans; c++) {
      const s = src[c];
      const o = out[c];
      for (let i = 0; i < N; i++) o[outPos + i] += (s[best + i] ?? 0) * win[i];
    }
    for (let i = 0; i < N; i++) norm[outPos + i] += win[i];
    prevEnd = Math.min(mono.length - Hs - 1, best + Hs);
  }
  const res = new AudioBuffer({ length: outLen, numberOfChannels: chans, sampleRate: sr });
  for (let c = 0; c < chans; c++) {
    const o = out[c];
    for (let i = 0; i < outLen; i++) o[i] = norm[i] > 1e-3 ? o[i] / norm[i] : o[i];
    res.copyToChannel(o.subarray(0, outLen), c);
  }
  return res;
}

export function reverseBuffer(input: AudioBuffer): AudioBuffer {
  const res = new AudioBuffer({ length: input.length, numberOfChannels: input.numberOfChannels, sampleRate: input.sampleRate });
  for (let c = 0; c < input.numberOfChannels; c++) {
    const d = Float32Array.from(input.getChannelData(c)).reverse();
    res.copyToChannel(d, c);
  }
  return res;
}
