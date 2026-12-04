// Lecteur d'aperçu temps réel : synchronise les éléments vidéo avec la timeline,
// mixe le son via Web Audio et dessine chaque image avec le compositeur WebGL.
//
// Pensé pour rester fluide sur iPad (Safari) :
// - Les éléments vidéo forment une réserve réutilisée. Chacun est « débloqué » une fois par un
//   toucher : sans ça, Safari refuse de lancer avec le son une vidéo préparée plus tard.
// - L'horloge de lecture attend la vidéo principale quand elle démarre ou se recale, puis la suit.
//   Les autres pistes sont rattrapées en douceur (vitesse ajustée de quelques %) plutôt que
//   recalées en boucle, ce qui faisait saccader l'image.
// - L'image n'est redessinée qu'au rythme du projet (30 i/s…), pas à chaque rafraîchissement d'écran,
//   et une image vidéo déjà envoyée à la carte graphique n'est pas renvoyée.

import type { Clip, Project } from '../types';
import { Compositor } from './compositor';
import { FrameRenderer } from './frame';
import { audioGain, projectDuration, sourceTime, speedAt, trackWindows, type ClipWindow } from './timeline';
import { buildChain, ensureWorklets, isNeutral, type Chain } from './audioChain';
import { toast, useEditor } from '../state/store';
import { urlFor, useMedia } from '../media/registry';
import { proxyUrl } from '../media/proxy';

interface MediaSlot {
  el: HTMLVideoElement;
  /** Clip servi par cet élément (null : libre, dans la réserve). */
  clipId: string | null;
  /** Fichier chargé. Gardé quand l'élément est libre : un autre clip du même fichier le reprend sans recharger. */
  url: string | null;
  node: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  chain: Chain | null;
  chainKey: string;
  lastUse: number;
  /** Démarré une fois pendant un toucher : Safari le laissera jouer avec le son. */
  unlocked: boolean;
  /** Lecture refusée (iPad, pas de toucher) : il joue sans le son jusqu'au prochain toucher. */
  forcedMute: boolean;
  /** Même sans le son, la lecture est refusée (mode économie d'énergie…) : on attend un toucher. */
  blocked: boolean;
  /** Position au moment de play() : il a vraiment démarré quand il s'en éloigne (null = il tourne). */
  startPos: number | null;
  waitSince: number;
  lastSeek: number;
  /** Instant de la dernière image envoyée à la carte graphique. */
  uploadedAt: number;
}

interface Rolling {
  s: MediaSlot;
  target: number;
  rate: number;
  /** Avance de l'élément sur l'horloge, en secondes de timeline (négatif = en retard). */
  drift: number;
  ready: boolean;
  /** Importance pour l'horloge : vidéo visible avec le son > vidéo > son seul. */
  score: number;
  /** Lancé au ralenti (sans le son) juste avant son entrée, pour tourner déjà à la coupe. */
  preroll: boolean;
}

/** Secondes d'avance pour préparer un clip (chargé et positionné). */
const PRELOAD = 1.5;
/**
 * Secondes d'avance pour lancer le clip suivant au ralenti : une vidéo met du temps à démarrer
 * (surtout sur iPad), mais changer sa vitesse est instantané.
 */
const PREROLL = 0.3;
const PREROLL_RATE = 0.25;
/** Éléments créés dès l'ouverture, débloqués au premier toucher. */
const POOL_START = 8;
const POOL_MAX = 16;
/** Éléments gardés chargés au maximum (la mémoire de l'iPad est vite pleine avec des vidéos 4K). */
const LOADED_MAX = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 ? 6 : 12;
/** Attente maximale d'une vidéo qui démarre avant de continuer sans elle. */
const STALL_MAX = 2500;
/** Écart (s) au-delà duquel une piste secondaire est recalée plutôt que rattrapée en douceur. */
const RESYNC = 0.4;
/** Écart (s) au-delà duquel la vidéo principale est recalée. */
const LEAD_RESYNC = 1;
/** Correction maximale de vitesse pour rattraper un petit écart. */
const NUDGE = 0.06;

class Player {
  private comp: Compositor | null = null;
  private frames: FrameRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private pool: MediaSlot[] = [];
  /** Clip → élément qui le joue. */
  private slots = new Map<string, MediaSlot>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meters: AnalyserNode[] = [];
  private meterBuf = new Float32Array(1024);
  private worklets = false;
  private raf = 0;
  private dirty = true;
  private unsub: (() => void)[] = [];
  private gestures = false;
  private muteHint = false;
  // Horloge de lecture
  private clock = 0;
  private lastTick = 0;
  private written = -1;
  private frameIdx = -1;
  private stalled = false;
  private correction = 0;
  private hardSync = false;
  private lead: MediaSlot | null = null;
  /** Fichiers qui ont trop fait attendre : l'horloge ne les attend plus (jusqu'à la prochaine lecture). */
  private slowUrls = new Set<string>();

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
    for (const s of this.pool) s.uploadedAt = NaN;
    while (this.pool.length < POOL_START) this.newSlot();
    if (!this.gestures) {
      this.gestures = true;
      for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, this.unlock, { capture: true, passive: true });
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

  // ---------- Réserve d'éléments vidéo ----------

  private newSlot(): MediaSlot {
    const el = document.createElement('video');
    el.preload = 'auto';
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.addEventListener('seeked', () => (this.dirty = true));
    el.addEventListener('loadeddata', () => (this.dirty = true));
    const s: MediaSlot = {
      el,
      clipId: null,
      url: null,
      node: null,
      gain: null,
      chain: null,
      chainKey: '',
      lastUse: 0,
      unlocked: false,
      forcedMute: false,
      blocked: false,
      startPos: null,
      waitSince: 0,
      lastSeek: 0,
      uploadedAt: NaN,
    };
    this.pool.push(s);
    if (this.ctx) this.connect(s);
    return s;
  }

  /**
   * Appelé à chaque toucher / clic / touche : Safari n'autorise une vidéo à jouer avec le son
   * que si elle a été lancée une première fois pendant un geste de l'utilisateur.
   */
  private unlock = () => {
    for (const s of this.pool) {
      s.blocked = false;
      if (s.unlocked && !s.forcedMute) continue;
      const el = s.el;
      const wasPaused = el.paused;
      s.unlocked = true;
      let pr: Promise<void> | undefined;
      try {
        pr = el.play();
      } catch {
        /* rien */
      }
      if (wasPaused) el.pause();
      if (s.forcedMute) {
        el.muted = false;
        s.forcedMute = false;
      }
      pr?.catch((e: unknown) => {
        if ((e as DOMException)?.name === 'NotAllowedError') s.unlocked = false;
      });
    }
  };

  private load(s: MediaSlot, url: string) {
    s.url = url;
    s.el.src = url;
    s.uploadedAt = NaN;
    s.startPos = null;
    s.waitSince = 0;
  }

  private unload(s: MediaSlot) {
    s.url = null;
    s.el.removeAttribute('src');
    s.el.load();
  }

  /** Élément qui joue ce clip (pris dans la réserve au besoin). */
  private slotFor(c: Clip, keep: Map<string, unknown>): MediaSlot | null {
    if (!c.assetId) return null;
    const url = proxyUrl(c.assetId) ?? urlFor(c.assetId);
    if (!url) return null;
    let s = this.slots.get(c.id);
    if (s) {
      if (s.url !== url) this.load(s, url);
      return s;
    }
    const free = this.pool.filter((x) => !x.clipId);
    s = free.find((x) => x.url === url) ?? free.find((x) => !x.url) ?? free.sort((a, b) => a.lastUse - b.lastUse)[0];
    if (!s && this.pool.length < POOL_MAX) s = this.newSlot();
    if (!s) {
      const victim = [...this.slots.entries()].filter(([id]) => !keep.has(id)).sort((a, b) => a[1].lastUse - b[1].lastUse)[0];
      if (!victim) return null;
      this.release(victim[0]);
      s = victim[1];
    }
    s.clipId = c.id;
    s.chainKey = '';
    s.startPos = null;
    s.waitSince = 0;
    s.uploadedAt = NaN;
    this.slots.set(c.id, s);
    if (s.url !== url) this.load(s, url);
    return s;
  }

  /** Rend l'élément à la réserve (il garde son fichier chargé). */
  private release(clipId: string) {
    const s = this.slots.get(clipId);
    if (!s) return;
    this.slots.delete(clipId);
    s.clipId = null;
    if (!s.el.paused) s.el.pause();
    if (s.gain) s.gain.gain.value = 0;
    s.startPos = null;
    s.waitSince = 0;
    if (this.lead === s) this.lead = null;
  }

  // ---------- Son ----------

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
        for (const sl of this.pool) sl.chainKey = '';
      });
    }
    // iPad : le contexte peut être « suspendu » ou « interrompu » (appel, mise en veille…).
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
    for (const s of this.pool) this.connect(s);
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
    const buf = this.meterBuf;
    return this.meters.map((a) => {
      a.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      return peak > 0 ? 20 * Math.log10(peak) : -90;
    }) as [number, number];
  }

  // ---------- Transport ----------

  play() {
    const s = useEditor.getState();
    const dur = projectDuration(s.project);
    if (dur <= 0) return;
    // Appelé pendant le toucher sur « Lecture » : on débloque et on lance tout de suite.
    this.unlock();
    this.ensureAudio();
    let t = s.time;
    if (t >= dur - 0.02) t = 0;
    const now = performance.now();
    this.clock = t;
    this.lastTick = now;
    this.written = t;
    this.frameIdx = -1;
    this.stalled = false;
    this.correction = 0;
    this.lead = null;
    this.slowUrls.clear();
    for (const sl of this.pool) sl.lastSeek = 0;
    useEditor.setState({ playing: true, time: t });
    const r = this.syncMedia(s.project, t, true, now);
    this.stalled = r.stalled;
  }

  pause() {
    const s = useEditor.getState();
    if (s.playing) {
      const t = Math.max(0, Math.min(this.clock, projectDuration(s.project)));
      this.written = t;
      useEditor.setState({ playing: false, time: t });
    }
    for (const sl of this.pool) {
      if (!sl.el.paused) sl.el.pause();
      if (sl.gain) sl.gain.gain.value = 0;
      sl.startPos = null;
      sl.waitSince = 0;
    }
    this.dirty = true;
  }

  toggle() {
    if (useEditor.getState().playing) this.pause();
    else this.play();
  }

  seek(t: number) {
    const clamped = Math.max(0, t);
    this.clock = clamped;
    this.written = clamped;
    this.hardSync = true;
    this.lead = null;
    useEditor.setState({ time: clamped });
  }

  // ---------- Synchronisation ----------

  private start(s: MediaSlot) {
    const el = s.el;
    let pr: Promise<void> | undefined;
    try {
      pr = el.play();
    } catch {
      return;
    }
    pr?.catch((e: unknown) => {
      if ((e as DOMException)?.name !== 'NotAllowedError') return;
      if (el.muted) {
        s.blocked = true;
        return;
      }
      // Safari refuse de lancer cette vidéo avec le son sans toucher l'écran :
      // elle joue sans le son, et le prochain toucher le remet.
      s.unlocked = false;
      s.forcedMute = true;
      el.muted = true;
      if (s.clipId && useEditor.getState().playing) el.play().catch(() => undefined);
      if (!this.muteHint) {
        this.muteHint = true;
        toast("Touche l'écran pour remettre le son de l'aperçu.");
      }
    });
  }

  private setRate(el: HTMLMediaElement, rate: number) {
    if (Math.abs(el.playbackRate - rate) > 0.004) el.playbackRate = rate;
  }

  private seekEl(s: MediaSlot, to: number, now: number) {
    s.el.currentTime = to;
    s.lastSeek = now;
  }

  /**
   * Aligne chaque élément sur la timeline. Renvoie si l'horloge doit attendre
   * (vidéo principale qui démarre ou se recale) et la correction à lui appliquer.
   */
  private syncMedia(p: Project, t: number, playing: boolean, now: number): { stalled: boolean; correction: number } {
    const assetsWithAudio = new Set(p.assets.filter((a) => a.hasAudio).map((a) => a.id));
    const active = new Map<string, { w: ClipWindow; gain: number; visible: boolean }>();
    // Fenêtres de tous les clips médias (vidéo ou audio), pistes vidéo masquées comprises (le son reste).
    for (const track of p.tracks) {
      for (const w of trackWindows(p, track)) {
        const c = w.clip;
        if (c.type !== 'video' && c.type !== 'audio') continue;
        if (t < w.from - PRELOAD || t >= w.to + 0.25) continue;
        const g = c.assetId && assetsWithAudio.has(c.assetId) ? audioGain(w, track, t) : 0;
        active.set(c.id, { w, gain: g, visible: c.type === 'video' && !track.hidden });
      }
    }
    const hard = this.hardSync;
    this.hardSync = false;
    const rolling: Rolling[] = [];
    for (const { w, gain, visible } of active.values()) {
      const c = w.clip;
      const s = this.slotFor(c, active);
      if (!s) continue;
      s.lastUse = now;
      const el = s.el;
      const inside = t >= w.from && t < w.to;
      const dur = isFinite(el.duration) ? el.duration : Infinity;
      this.updateChain(s, c);
      const rate = Math.min(16, Math.max(0.0625, speedAt(c, t - c.start)));
      const target = Math.max(0, sourceTime(c, inside ? t : Math.max(t, w.from)));
      const preroll = playing && !inside && !c.reverse && !c.hold && t >= w.from - PREROLL && t < w.from;
      if (playing && inside && c.reverse) {
        // Lecture à l'envers : on positionne l'image à chaque instant (aperçu moins fluide, export parfait).
        if (!el.paused) el.pause();
        s.startPos = null;
        if (s.gain) s.gain.gain.value = 0;
        const want = Math.min(target, dur);
        if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > 1 / p.fps) this.seekEl(s, want, now);
        continue;
      }
      if (playing && (inside || preroll) && !c.hold && !s.blocked && target < dur - 0.01) {
        if (el.paused) {
          if (!el.seeking && Math.abs(el.currentTime - target) > 0.04) this.seekEl(s, target, now);
          this.setRate(el, preroll ? PREROLL_RATE : rate);
          s.startPos = el.currentTime;
          this.start(s);
        } else {
          // Lancé en avance mais pas encore parti à l'heure de la coupe : vitesse normale tout de suite.
          if (preroll) this.setRate(el, PREROLL_RATE);
          else if (s.startPos !== null) this.setRate(el, rate);
          if (hard && !el.seeking && Math.abs(el.currentTime - target) > (preroll ? 0.1 : 0.5 / p.fps)) this.seekEl(s, target, now);
          if (s.startPos !== null && Math.abs(el.currentTime - s.startPos) > 0.0005) s.startPos = null;
        }
        const ready = s.startPos === null && !el.seeking && el.readyState >= 3;
        if (ready) {
          s.waitSince = 0;
          if (s.url) this.slowUrls.delete(s.url);
        } else if (!s.waitSince) s.waitSince = now;
        else if (now - s.waitSince > STALL_MAX && s.url) this.slowUrls.add(s.url);
        if (s.gain && this.ctx) s.gain.gain.setTargetAtTime(preroll ? 0 : Math.min(4, gain), this.ctx.currentTime, 0.015);
        rolling.push({
          s,
          target,
          rate,
          drift: (el.currentTime - target) / rate,
          ready,
          score: preroll ? 0 : (visible ? 2 : 0) + (gain > 0 ? 1 : 0) + Math.min(1, gain) * 0.5,
          preroll,
        });
        continue;
      }
      // À l'arrêt, ou clip pas encore commencé : l'élément attend, positionné sur la bonne image.
      if (!el.paused) el.pause();
      s.startPos = null;
      s.waitSince = 0;
      if (s.gain) s.gain.gain.value = 0;
      this.setRate(el, rate);
      const want = Math.min(target, dur);
      const tol = playing ? 0.1 : 0.5 / p.fps;
      if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - want) > tol) this.seekEl(s, want, now);
    }
    // Rend à la réserve les éléments des clips qui ne sont plus à l'écran.
    for (const id of [...this.slots.keys()]) if (!active.has(id)) this.release(id);
    // Libère la mémoire : pas trop d'éléments chargés en même temps.
    const loaded = this.pool.filter((x) => x.url);
    if (loaded.length > LOADED_MAX) {
      const idle = loaded.filter((x) => !x.clipId).sort((a, b) => a.lastUse - b.lastUse);
      for (const x of idle.slice(0, loaded.length - LOADED_MAX)) this.unload(x);
    }
    return this.steer(rolling, hard, now);
  }

  /**
   * Choisit l'élément qui mène (la vidéo visible qui donne le son, en priorité) :
   * l'horloge l'attend quand il démarre, puis le suit. Les autres le rattrapent en douceur.
   */
  private steer(rolling: Rolling[], hard: boolean, now: number): { stalled: boolean; correction: number } {
    const candidates = rolling.filter((r) => !r.preroll && !(r.s.url && this.slowUrls.has(r.s.url)));
    let top: Rolling | null = null;
    for (const r of candidates) if (!top || r.score > top.score) top = r;
    // Un peu d'hystérésis : on garde le meneur actuel s'il est presque aussi important.
    const cur = candidates.find((r) => r.s === this.lead);
    if (cur && top && cur.score >= top.score - 0.6) top = cur;
    let stalled = false;
    let correction = 0;
    if (top && !top.ready) {
      stalled = true;
      this.lead = null;
    } else if (top) {
      this.lead = top.s;
      if (!hard) {
        if (Math.abs(top.drift) > LEAD_RESYNC && now - top.s.lastSeek > 1000) this.seekEl(top.s, top.target, now);
        else correction = top.drift * 0.1;
      }
      this.setRate(top.s.el, top.rate);
    }
    for (const r of rolling) {
      if (r === top || !r.ready || r.preroll) continue;
      const el = r.s.el;
      if (Math.abs(r.drift) > RESYNC && now - r.s.lastSeek > 1500) {
        this.seekEl(r.s, r.target, now);
        this.setRate(el, r.rate);
      } else {
        const k = Math.abs(r.drift) < 0.02 ? 0 : Math.max(-NUDGE, Math.min(NUDGE, -r.drift * 0.5));
        this.setRate(el, r.rate * (1 + k));
      }
    }
    return { stalled, correction };
  }

  private tick = () => {
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now();
    const s = useEditor.getState();
    const p = s.project;
    let t = s.time;
    if (s.playing) {
      if (s.time !== this.written) {
        // Tête de lecture déplacée ailleurs pendant la lecture.
        this.clock = s.time;
        this.hardSync = true;
        this.lead = null;
      } else {
        const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
        if (!this.stalled) this.clock += dt + this.correction;
      }
      this.correction = 0;
      t = Math.max(0, this.clock);
      const dur = projectDuration(p);
      if (t >= dur) {
        t = dur;
        this.clock = dur;
        this.pause();
      } else {
        // L'interface et l'image suivent au rythme du projet (inutile de redessiner la même image).
        const fi = Math.floor(t * p.fps + 1e-6);
        if (fi !== this.frameIdx) {
          this.frameIdx = fi;
          this.dirty = true;
          this.written = t;
          useEditor.setState({ time: t });
        }
      }
    }
    this.lastTick = now;
    const r = this.syncMedia(p, t, useEditor.getState().playing, now);
    this.stalled = r.stalled;
    this.correction = r.correction;
    if (!this.dirty || !this.frames) return;
    this.dirty = false;
    this.frames.render(p, t, (layer) => {
      const slot = this.slots.get(layer.clip.id);
      const el = slot?.el;
      if (!slot || !el) return null;
      if (el.readyState < 2 || !el.videoWidth) {
        this.dirty = true;
        return 'keep';
      }
      if (el.seeking) {
        this.dirty = true;
        slot.uploadedAt = NaN;
      } else if (slot.uploadedAt === el.currentTime) {
        // Même image que la dernière fois : la carte graphique l'a déjà.
        return 'keep';
      } else {
        slot.uploadedAt = el.currentTime;
      }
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
