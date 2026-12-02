// Petit moteur partagé pour les vignettes et aperçus animés des transitions et effets.

import { Compositor, type DrawOp, type TexInfo } from '../engine/compositor';
import { getTransitionSync, transitionParams, transitionShader } from '../engine/gltransitions';
import { EFFECTS_BY_ID, defaultEffectParams, effectShader } from '../engine/effects';
import { defaultColor } from '../state/defaults';
import { useEditor } from '../state/store';
import { useMedia } from '../media/registry';

const W = 192;
const H = 108;

function sampleA(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, '#ff7e5f');
  sky.addColorStop(1, '#feb47b');
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff3b0';
  g.beginPath();
  g.arc(c.width * 0.7, c.height * 0.45, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#6a3d5a';
  g.beginPath();
  g.moveTo(0, c.height);
  g.lineTo(c.width * 0.3, c.height * 0.5);
  g.lineTo(c.width * 0.55, c.height * 0.8);
  g.lineTo(c.width * 0.8, c.height * 0.55);
  g.lineTo(c.width, c.height * 0.75);
  g.lineTo(c.width, c.height);
  g.fill();
  return c;
}

function sampleB(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d')!;
  const sea = g.createLinearGradient(0, 0, 0, c.height);
  sea.addColorStop(0, '#2193b0');
  sea.addColorStop(1, '#6dd5ed');
  g.fillStyle = sea;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(255,255,255,.75)';
  g.lineWidth = 5;
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let x = 0; x <= c.width; x += 8) g.lineTo(x, c.height * (0.55 + k * 0.12) + Math.sin(x / 25 + k) * 6);
    g.stroke();
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px sans-serif';
  g.fillText('B', 24, 60);
  return c;
}

const loadImg = (src: string) =>
  new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });

function fullOp(src: TexInfo, extra: Partial<DrawOp> = {}): DrawOp {
  return {
    kind: 'layer', src, cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, uvRect: [0, 0, 1, 1], flipH: false, flipV: false,
    opacity: 1, blend: 'normal', grade: defaultColor(), blur: 0, vignette: 0, grain: 0, sharpen: 0,
    chroma: { enabled: false, color: '#00ff00', similarity: 0, smoothness: 0, spill: 0 }, dim: 0, dimColor: [0, 0, 0],
    wipe: null, bgBlur: false, ...extra,
  };
}

class PreviewRenderer {
  readonly canvas: HTMLCanvasElement;
  private comp: Compositor | null = null;
  private a: TexInfo | null = null;
  private b: TexInfo | null = null;
  private thumbs = new Map<string, string>();
  private ready: Promise<void> | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
  }

  private init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      this.comp = new Compositor(this.canvas);
      // Utilise les vignettes du projet si possible, sinon des images d'exemple.
      const p = useEditor.getState().project;
      const thumbs = useMedia.getState().thumbs;
      const visuals = p.assets.filter((x) => (x.kind === 'video' || x.kind === 'image') && thumbs[x.id]);
      const srcA: TexImageSource = visuals[0] ? await loadImg(thumbs[visuals[0].id]).catch(sampleA) : sampleA();
      const srcB: TexImageSource = visuals[1] ? await loadImg(thumbs[visuals[1].id]).catch(sampleB) : sampleB();
      const up = (s: TexImageSource) => {
        const t = this.comp!.createTexture();
        this.comp!.upload(t, s);
        const ww = (s as HTMLCanvasElement).width || W;
        const hh = (s as HTMLCanvasElement).height || H;
        return { tex: t, w: ww, h: hh };
      };
      this.a = up(srcA);
      this.b = up(srcB);
    })();
    return this.ready;
  }

  async drawTransition(name: string, progress: number): Promise<HTMLCanvasElement | null> {
    await this.init();
    const def = getTransitionSync(name);
    if (!def || !this.comp || !this.a || !this.b) return null;
    this.comp.render(
      [{ kind: 'transition', from: fullOp(this.a), to: fullOp(this.b), pass: { key: 'gl:' + def.n, source: transitionShader(def), progress, params: transitionParams(def) } }],
      '#000000',
    );
    return this.canvas;
  }

  async drawEffect(type: string, time: number): Promise<HTMLCanvasElement | null> {
    await this.init();
    const def = EFFECTS_BY_ID.get(type);
    if (!def || !this.comp || !this.a) return null;
    const params = defaultEffectParams(def);
    this.comp.render(
      [{ kind: 'op', op: fullOp(this.a, { effects: [{ key: 'fx:' + type, source: effectShader(def), params: def.params.map((p) => params[p.k]), time }] }) }],
      '#000000',
    );
    return this.canvas;
  }

  async thumb(kind: 'gl' | 'fx', name: string, at: number): Promise<string | null> {
    const key = kind + ':' + name;
    const hit = this.thumbs.get(key);
    if (hit) return hit;
    const c = kind === 'gl' ? await this.drawTransition(name, at) : await this.drawEffect(name, at);
    if (!c) return null;
    const url = c.toDataURL('image/jpeg', 0.8);
    this.thumbs.set(key, url);
    return url;
  }
}

let instance: PreviewRenderer | null = null;
export const previews = () => (instance ??= new PreviewRenderer());
