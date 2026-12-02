// Transforme la timeline à l'instant t en opérations de dessin pour le compositeur.
// Utilisé à l'identique par l'aperçu et par l'export : ce que tu vois est ce que tu exportes.

import type { Clip, Project } from '../types';
import { Compositor, type DrawOp, type TexInfo } from './compositor';
import { buildLayers, getProp, type Layer } from './timeline';
import { renderText } from './text';
import { getBitmapSync, getLutSync } from '../media/registry';

export type VideoFrameSource = { source: TexImageSource; w: number; h: number } | null;

export class FrameRenderer {
  private tex = new Map<string, TexInfo & { key?: string }>();

  constructor(readonly comp: Compositor) {}

  private texFor(id: string): TexInfo & { key?: string } {
    let t = this.tex.get(id);
    if (!t) {
      t = { tex: this.comp.createTexture(), w: 0, h: 0 };
      this.tex.set(id, t);
    }
    return t;
  }

  /** Libère les textures des clips qui n'existent plus. */
  prune(keep: Set<string>) {
    for (const [id, t] of this.tex) {
      if (!keep.has(id)) {
        this.comp.deleteTexture(t.tex);
        this.tex.delete(id);
      }
    }
  }

  private sourceFor(layer: Layer, videoFrame: (l: Layer) => VideoFrameSource | 'keep'): TexInfo | null {
    const c = layer.clip;
    const W = this.comp.canvas.width;
    const H = this.comp.canvas.height;
    if (c.type === 'video') {
      const t = this.texFor('v:' + c.id);
      const f = videoFrame(layer);
      if (f === 'keep') return t.w ? t : null;
      if (!f) return t.w ? t : null;
      this.comp.upload(t.tex, f.source);
      t.w = f.w;
      t.h = f.h;
      return t;
    }
    if (c.type === 'image' && c.assetId) {
      const t = this.texFor('i:' + c.assetId);
      if (!t.w) {
        const bm = getBitmapSync(c.assetId);
        if (!bm) return null;
        this.comp.upload(t.tex, bm);
        t.w = bm.width;
        t.h = bm.height;
      }
      return t;
    }
    if (c.type === 'text' && c.text) {
      const scale = Math.min(W, H) / 1080;
      const r = renderText(c.id, c.text, scale, layer.fx.reveal);
      const t = this.texFor('t:' + c.id);
      if (t.key !== r.key) {
        this.comp.upload(t.tex, r.canvas);
        t.key = r.key;
        t.w = r.w;
        t.h = r.h;
      }
      return t;
    }
    return null;
  }

  private ensureLut(c: Clip) {
    const id = c.color.lutId;
    if (!id || this.comp.hasLut(id)) return;
    const lut = getLutSync(id);
    if (lut) this.comp.setLut(id, lut.size, lut.data);
  }

  render(p: Project, t: number, videoFrame: (l: Layer) => VideoFrameSource | 'keep') {
    const W = this.comp.canvas.width;
    const H = this.comp.canvas.height;
    const ops: DrawOp[] = [];
    for (const layer of buildLayers(p, t)) {
      const c = layer.clip;
      const fx = layer.fx;
      this.ensureLut(c);
      const lt = Math.min(Math.max(layer.localT, 0), c.duration);
      const opacity = Math.max(0, Math.min(1, getProp(c, 'opacity', lt) * fx.opacity));
      const common = {
        opacity,
        blend: c.blend,
        grade: c.color,
        blur: Math.min(1, c.effects.blur + fx.blur),
        vignette: c.effects.vignette,
        grain: c.effects.grain,
        sharpen: c.effects.sharpen,
        chroma: c.chroma,
        dim: fx.dim,
        dimColor: fx.dimColor,
        wipe: fx.wipe,
      };
      if (c.type === 'adjust') {
        ops.push({
          ...common, kind: 'adjust', cx: 0, cy: 0, w: W, h: H, rotation: 0, uvRect: [0, 0, 1, 1],
          flipH: false, flipV: false, bgBlur: false,
        });
        continue;
      }
      if (opacity <= 0.001) continue;
      const src = this.sourceFor(layer, videoFrame);
      if (!src || !src.w) continue;
      const scale = getProp(c, 'scale', lt) * fx.scale;
      const rot = ((getProp(c, 'rotation', lt) + fx.rotation) * Math.PI) / 180;
      const x = getProp(c, 'x', lt) + fx.dx;
      const y = getProp(c, 'y', lt) + fx.dy;
      let fullW: number;
      let fullH: number;
      if (c.type === 'text') {
        fullW = src.w * scale;
        fullH = src.h * scale;
      } else if (c.fit === 'fill') {
        fullW = W * scale;
        fullH = H * scale;
      } else {
        const k = c.fit === 'cover' ? Math.max(W / src.w, H / src.h) : Math.min(W / src.w, H / src.h);
        fullW = src.w * k * scale;
        fullH = src.h * k * scale;
      }
      const cr = c.type === 'text' ? { left: 0, right: 0, top: 0, bottom: 0 } : c.crop;
      const qw = fullW * Math.max(0.001, 1 - cr.left - cr.right);
      const qh = fullH * Math.max(0.001, 1 - cr.top - cr.bottom);
      const ox = ((cr.left - cr.right) / 2) * fullW;
      const oy = ((cr.top - cr.bottom) / 2) * fullH;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      ops.push({
        ...common,
        kind: 'layer',
        src,
        cx: W / 2 + x * W + ox * cos - oy * sin,
        cy: H / 2 + y * H + ox * sin + oy * cos,
        w: qw,
        h: qh,
        rotation: rot,
        uvRect: [cr.left, cr.top, 1 - cr.left - cr.right, 1 - cr.top - cr.bottom],
        flipH: c.transform.flipH,
        flipV: c.transform.flipV,
        bgBlur: c.bgBlur && c.type !== 'text',
      });
    }
    this.comp.time = t;
    this.comp.render(ops, p.background);
  }

  dispose() {
    for (const t of this.tex.values()) this.comp.deleteTexture(t.tex);
    this.tex.clear();
  }
}
