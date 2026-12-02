// Lecteur d'aperçu temps réel : synchronise les éléments <video>/<audio> avec la timeline,
// mixe le son via Web Audio et dessine chaque image avec le compositeur WebGL.

import type { Clip, Project } from '../types';
import { Compositor } from './compositor';
import { FrameRenderer } from './frame';
import { audioGain, projectDuration, sourceTime, speedAt, trackWindows, type ClipWindow } from './timeline';
import { buildChain, ensureWorklets, isNeutral, type Chain } from './audioChain';
import { useEditor } from '../state/store';
import { urlFor, useMedia } from '../media/registry';
import { proxyUrl, useProxies } from '../media/proxy';

interface MediaSlot {
  el: HTMLVideoElement | HTMLAudioElement;
  assetId: string;
  node: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  chain: Chain | null;
  chainKey: string;
  lastUse: number;
}

const PRELOAD = 1.5;
const MAX_SLOTS = 24;

class Player {
  private comp: Compositor | null = null;
  private frames: FrameRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private slots = new Map<string, MediaSlot>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meters: AnalyserNode[] = [];
  private worklets = false;
  private raf = 0;
  private dirty = true;
  private playStartWall = 0;
  private playStartTime = 0;
  private unsub: (() => void)[] = [];
  error: string | null = null;

  attach(canvas: HTMLCanvasElement) {
    this.detach();
    this.canvas = canvas;
    try {
      this.comp = new Compositor(canvas);
      this.frames = new FrameRenderer(this.comp);
    } catch (e) {
      this.error = (e as Error).message;
      return;
    }
    let lastProject = useEditor.getState().project;
    let lastTime = useEditor.getState().time;
    this.unsub.push(
      useEditor.subscribe((s) => {
        if (s.project !== lastProject || s.time !== lastTime) {
          lastProject = s.project;
          lastTime = s.time;
          this.dirty = true;
        }
      }),
      useMedia.subscribe(() => (this.dirty = true)),
    );
    this.dirty = true;
    this.tick();
  }

  detach() {
    cancelAnimationFrame(this.raf);
    this.unsub.forEach((u) => u());
    this.unsub = [];
    this.frames?.dispose();
    this.comp?.dispose();
    this.frames = null;
    this.comp = null;
    this.canvas = null;
  }

  /** Taille de rendu de l'aperçu (en pixels réels du canevas). */
  resize(w: number, h: number) {
    if (!this.canvas) return;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = true;
    }
  }

  invalidate() {
    this.dirty = true;
  }

  private ensureAudio() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      const split = this.ctx.createChannelSplitter(2);
      this.master.connect(split);
      this.meters = [0, 1].map((i) => {
        const a = this.ctx!.createAnalyser();
        a.fftSize = 1024;
        split.connect(a, i);
        return a;
      });
      ensureWorklets(this.ctx).then((ok) => {
        this.worklets = ok;
        for (const sl of this.slots.values()) sl.chainKey = '';
      });
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    for (const s of this.slots.values()) this.connect(s);
  }

  private connect(s: MediaSlot) {
    if (!this.ctx || s.node) return;
    try {
      s.node = this.ctx.createMediaElementSource(s.el);
      s.gain = this.ctx.createGain();
      s.gain.gain.value = 0;
      s.gain.connect(this.master!);
      s.node.connect(s.gain);
      s.chainKey = '';
    } catch {
      /* élément déjà connecté */
    }
  }

  play() {
    const s = useEditor.getState();
    const dur = projectDuration(s.project);
    if (dur <= 0) return;
    this.ensureAudio();
    let t = s.time;
    if (t >= dur - 0.02) t = 0;
    this.playStartTime = t;
    this.playStartWall = performance.now();
    useEditor.setState({ playing: true, time: t });
  }

  pause() {
    useEditor.setState({ playing: false });
    for (const s of this.slots.values()) {
      s.el.pause();
      if (s.gain) s.gain.gain.value = 0;
    }
    this.dirty = true;
  }

  toggle() {
    if (useEditor.getState().playing) this.pause();
    else this.play();
  }

  seek(t: number) {
    const s = useEditor.getState();
    const clamped = Math.max(0, t);
    if (s.playing) {
      this.playStartTime = clamped;
      this.playStartWall = performance.now();
    }
    useEditor.setState({ time: clamped });
  }

  private proxyVersion = 0;

  private slotFor(c: Clip): MediaSlot | null {
    const pv = useProxies.getState().version;
    if (pv !== this.proxyVersion) {
      // Bascule proxys / originaux : on recharge les éléments.
      this.proxyVersion = pv;
      for (const id of [...this.slots.keys()]) this.dropSlot(id);
    }
    let s = this.slots.get(c.id);
    if (s && s.assetId !== c.assetId) {
      this.dropSlot(c.id);
      s = undefined;
    }
    if (s) return s;
    if (!c.assetId) return null;
    const url = proxyUrl(c.assetId) ?? urlFor(c.assetId);
    if (!url) return null;
    const asset = useEditor.getState().project.assets.find((a) => a.id === c.assetId);
    const el = asset?.kind === 'audio' ? new Audio() : document.createElement('video');
    el.preload = 'auto';
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
      el.muted = false;
    }
    el.src = url;
    el.addEventListener('seeked', () => (this.dirty = true));
    el.addEventListener('loadeddata', () => (this.dirty = true));
    s = { el, assetId: c.assetId, node: null, gain: null, chain: null, chainKey: '', lastUse: performance.now() };
    this.slots.set(c.id, s);
    if (this.ctx) this.connect(s);
    return s;
  }

  private dropSlot(id: string) {
    const s = this.slots.get(id);
    if (!s) return;
    s.el.pause();
    s.el.removeAttribute('src');
    s.el.load();
    s.node?.disconnect();
    s.gain?.disconnect();
    s.chain?.dispose();
    this.slots.delete(id);
  }

  /** Reconstruit la chaîne d'effets audio d'un élément si ses réglages ont changé. */
  private updateChain(s: MediaSlot, c: Clip) {
    if (!this.ctx || !s.node || !s.gain) return;
    const key = JSON.stringify(c.audioFx ?? null) + (this.worklets ? '1' : '0');
    if (key === s.chainKey) return;
    s.chainKey = key;
    s.node.disconnect();
    s.chain?.dispose();
    s.chain = null;
    if (isNeutral(c.audioFx)) {
      s.node.connect(s.gain);
      return;
    }
    s.chain = buildChain(this.ctx, c.audioFx, this.worklets);
    s.node.connect(s.chain.input);
    s.chain.output.connect(s.gain);
  }

  /** Niveaux sonores actuels (gauche, droite) en dBFS, pour le vumètre. */
  levels(): [number, number] {
    if (!this.meters.length || !useEditor.getState().playing) return [-90, -90];
    return this.meters.map((a) => {
      const buf = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      return peak > 0 ? 20 * Math.log10(peak) : -90;
    }) as [number, number];
  }

  /** Aligne chaque élément média sur la timeline. */
  private syncMedia(p: Project, t: number, playing: boolean) {
    const now = performance.now();
    const assetsWithAudio = new Set(p.assets.filter((a) => a.hasAudio).map((a) => a.id));
    const active = new Map<string, { w: ClipWindow; gain: number }>();
    // Fenêtres de tous les clips médias (vidéo ou audio), pistes vidéo masquées comprises (le son reste).
    for (const track of p.tracks) {
      for (const w of trackWindows(p, track)) {
        const c = w.clip;
        if (c.type !== 'video' && c.type !== 'audio') continue;
        if (t < w.from - PRELOAD || t >= w.to + 0.25) continue;
        const g = c.assetId && assetsWithAudio.has(c.assetId) ? audioGain(w, track, t) : 0;
        active.set(c.id, { w, gain: g });
      }
    }
    for (const { w, gain } of active.values()) {
      const c = w.clip;
      const s = this.slotFor(c);
      if (!s) continue;
      s.lastUse = now;
      const el = s.el;
      const inside = t >= w.from && t < w.to;
      const target = Math.max(0, sourceTime(c, inside ? t : Math.max(t, w.from)));
      const dur = isFinite(el.duration) ? el.duration : Infinity;
      this.updateChain(s, c);
      const rate = Math.min(16, Math.max(0.0625, speedAt(c, t - c.start)));
      if (Math.abs(el.playbackRate - rate) > 0.01) el.playbackRate = rate;
      if (playing && inside && c.reverse) {
        // Lecture à l'envers : on positionne l'image à chaque instant (aperçu moins fluide, export parfait).
        if (!el.paused) el.pause();
        if (s.gain) s.gain.gain.value = 0;
        if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - Math.min(target, dur)) > 1 / p.fps) el.currentTime = Math.min(target, dur);
      } else if (playing && inside && !c.hold && target < dur - 0.01) {
        if (el.paused) {
          el.currentTime = target;
          el.play().catch(() => undefined);
        } else if (Math.abs(el.currentTime - target) > 0.25) {
          el.currentTime = target;
        }
        if (s.gain && this.ctx) s.gain.gain.setTargetAtTime(Math.min(4, gain), this.ctx.currentTime, 0.015);
      } else {
        if (!el.paused) el.pause();
        if (s.gain) s.gain.gain.value = 0;
        const tol = playing ? 0.1 : 0.5 / p.fps;
        if (el.readyState >= 1 && Math.abs(el.currentTime - Math.min(target, dur)) > tol && !el.seeking) {
          el.currentTime = Math.min(target, dur);
        }
      }
    }
    for (const [id, s] of this.slots) {
      if (active.has(id)) continue;
      if (!s.el.paused) s.el.pause();
      if (s.gain) s.gain.gain.value = 0;
    }
    // Libère les éléments inutilisés depuis longtemps.
    if (this.slots.size > MAX_SLOTS) {
      const idle = [...this.slots.entries()].filter(([id]) => !active.has(id)).sort((a, b) => a[1].lastUse - b[1].lastUse);
      for (const [id] of idle.slice(0, this.slots.size - MAX_SLOTS)) this.dropSlot(id);
    }
    for (const id of [...this.slots.keys()]) if (!p.clips.some((c) => c.id === id)) this.dropSlot(id);
  }

  private tick = () => {
    this.raf = requestAnimationFrame(this.tick);
    const s = useEditor.getState();
    const p = s.project;
    let t = s.time;
    if (s.playing) {
      t = this.playStartTime + (performance.now() - this.playStartWall) / 1000;
      const dur = projectDuration(p);
      if (t >= dur) {
        t = dur;
        useEditor.setState({ time: t });
        this.pause();
      } else {
        useEditor.setState({ time: t });
      }
      this.dirty = true;
    }
    this.syncMedia(p, t, useEditor.getState().playing);
    if (!this.dirty || !this.frames) return;
    this.dirty = false;
    this.frames.render(p, t, (layer) => {
      const slot = this.slots.get(layer.clip.id);
      const el = slot?.el;
      if (!(el instanceof HTMLVideoElement)) return null;
      if (el.readyState < 2 || !el.videoWidth) {
        this.dirty = true;
        return 'keep';
      }
      if (el.seeking) this.dirty = true;
      return { source: el, w: el.videoWidth, h: el.videoHeight };
    });
  };

  /** Capture l'image courante de l'aperçu (JPEG), réduite à `maxW` pixels de large. */
  snapshot(maxW = 1280): string | null {
    const c = this.canvas;
    if (!c) return null;
    try {
      const k = Math.min(1, maxW / c.width);
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(c.width * k));
      out.height = Math.max(1, Math.round(c.height * k));
      out.getContext('2d')!.drawImage(c, 0, 0, out.width, out.height);
      return out.toDataURL('image/jpeg', 0.85);
    } catch {
      return null;
    }
  }
}

export const player = new Player();
