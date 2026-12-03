// Outils audio communs : décodage, écoute rapide, dessin de forme d'onde.

import { encodeWav } from '../export/exporter';

let ctx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;
let currentStop: (() => void) | null = null;

export function audioCtx() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** Écoute un son (arrête le précédent). Renvoie une fonction pour l'arrêter. */
export function playBuffer(buf: AudioBuffer, opts: { loop?: boolean; onEnd?: () => void; offset?: number } = {}) {
  stopPreview();
  const c = audioCtx();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = !!opts.loop;
  src.connect(c.destination);
  const startedAt = c.currentTime;
  src.start(0, opts.offset ?? 0);
  current = src;
  const stop = () => {
    try {
      src.stop();
    } catch {
      /* déjà arrêté */
    }
  };
  currentStop = opts.onEnd ?? null;
  src.onended = () => {
    if (current === src) {
      current = null;
      const cb = currentStop;
      currentStop = null;
      cb?.();
    }
  };
  return { stop, startedAt, ctx: c };
}

export function stopPreview() {
  if (current) {
    const s = current;
    current = null;
    try {
      s.stop();
    } catch {
      /* déjà arrêté */
    }
    const cb = currentStop;
    currentStop = null;
    cb?.();
  }
}

export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const data = await blob.arrayBuffer();
  return new Promise((resolve, reject) => audioCtx().decodeAudioData(data, resolve, reject));
}

export const bufferToWav = (buf: AudioBuffer) => encodeWav(buf);

export function cloneBuffer(buf: AudioBuffer, from = 0, to = buf.length): AudioBuffer {
  const n = Math.max(1, to - from);
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: n, sampleRate: buf.sampleRate });
  for (let c = 0; c < buf.numberOfChannels; c++) out.getChannelData(c).set(buf.getChannelData(c).subarray(from, from + n));
  return out;
}

/** Dessine la forme d'onde ; `sel` = sélection [début, fin] en fraction, `head` = position de lecture. */
export function drawWave(canvas: HTMLCanvasElement, buf: AudioBuffer | null, o: { color?: string; sel?: [number, number] | null; head?: number | null } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  if (o.sel) {
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(o.sel[0] * w, 0, (o.sel[1] - o.sel[0]) * w, h);
  }
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.fillRect(0, h / 2, w, 1);
  if (buf) {
    const d = buf.getChannelData(0);
    const d2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d;
    const step = d.length / w;
    g.fillStyle = o.color ?? getComputedStyle(canvas).getPropertyValue('--accent') ?? '#ff5a5f';
    for (let x = 0; x < w; x++) {
      let mn = 0;
      let mx = 0;
      const a = Math.floor(x * step);
      const b = Math.min(d.length, Math.floor((x + 1) * step) + 1);
      for (let i = a; i < b; i += Math.max(1, Math.floor((b - a) / 64))) {
        const v = (d[i] + d2[i]) / 2;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      const y0 = h / 2 - mx * h * 0.48;
      const y1 = h / 2 - mn * h * 0.48;
      g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
  }
  if (o.sel) {
    g.fillStyle = '#fff';
    g.fillRect(o.sel[0] * w, 0, 1.5 * dpr, h);
    g.fillRect(o.sel[1] * w - 1.5 * dpr, 0, 1.5 * dpr, h);
  }
  if (o.head != null) {
    g.fillStyle = '#ffd400';
    g.fillRect(o.head * w, 0, 1.5 * dpr, h);
  }
}

/** Durée lisible pour un son : « 0,8 s », « 12 s », « 1 min 05 ». */
export function fmtDur(sec: number) {
  if (!isFinite(sec) || sec < 0) return '–';
  if (sec < 10) return `${sec.toFixed(1).replace('.', ',')} s`;
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.floor(sec / 60);
  return `${m} min ${String(Math.round(sec - m * 60)).padStart(2, '0')}`;
}
