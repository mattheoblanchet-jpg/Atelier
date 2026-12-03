// Transforme la timeline à l'instant t en éléments de dessin pour le compositeur.
// Utilisé à l'identique par l'aperçu et par l'export : ce que tu vois est ce que tu exportes.

import type { Clip, MaskType, Project } from '../types';
import { Compositor, type DrawItem, type DrawOp, type EffectPass, type TexInfo } from './compositor';
import { animateClip, buildFrame, getProp, sourceTime, type Layer } from './timeline';
import { detectFaces } from '../ai/face';
import { buildFaceFrame, faceActive, faceCanvases, FACE_SHADER, type Pt } from './face';
import { liveView } from './vr360';
import { renderPlaceholder } from './placeholder';
import { renderText } from './text';
import { isDrawingEditing, renderDrawing } from './drawing';
import { getBitmapSync, getLutSync } from '../media/registry';
import { personMask } from '../ai/vision';
import { EFFECTS_BY_ID, effectShader } from './effects';
import { getTransitionSync, transitionParams, transitionShader } from './gltransitions';

export type VideoFrameSource = { source: TexImageSource; w: number; h: number } | null;

const MASK_IDS: Record<MaskType, number> = { none: 0, rect: 1, ellipse: 2, linear: 3, mirror: 4, star: 5, heart: 6 };
const shaderCache = new Map<string, string>();

function effectSource(type: string): string | null {
  const cached = shaderCache.get('fx:' + type);
  if (cached) return cached;
  const def = EFFECTS_BY_ID.get(type);
  if (!def) return null;
  const src = effectShader(def);
  shaderCache.set('fx:' + type, src);
  return src;
}

export function effectPasses(c: Clip, localT: number): EffectPass[] {
  const out: EffectPass[] = [];
  for (const e of c.fx ?? []) {
    if (!e.enabled) continue;
    const def = EFFECTS_BY_ID.get(e.type);
    const source = effectSource(e.type);
    if (!def || !source) continue;
    out.push({ key: 'fx:' + e.type, source, params: def.params.map((p) => e.params[p.k] ?? p.def), time: Math.max(0, localT) });
  }
  return out;
}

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

  /** Dernière image source de chaque clip avec filtre visage (analysée pour trouver les visages). */
  private faceSrc = new Map<string, { source: TexImageSource; stamp: number; cacheable: boolean }>();

  /** Vidéo ou photo 360° : la caméra virtuelle produit une image au format de la sortie. */
  private reframe(c: Clip, t: TexInfo | null): TexInfo | null {
    if (!t || !t.w || !c.vr?.enabled) return t;
    const W = this.comp.canvas.width;
    const H = this.comp.canvas.height;
    const v = liveView(c.id) ?? c.vr;
    return this.comp.project360('vr:' + c.id, t, W, H, { ...v, dual: c.vr.source === 'dfisheye', lensFov: c.vr.lensFov }) ?? t;
  }

  private sourceFor(layer: Layer, videoFrame: (l: Layer) => VideoFrameSource | 'keep', ac: Clip): TexInfo | null {
    const c = layer.clip;
    const W = this.comp.canvas.width;
    const H = this.comp.canvas.height;
    if (c.placeholder) {
      const r = renderPlaceholder(c.id, c.placeholder.label, c.duration, W, H);
      const t = this.texFor('p:' + c.id);
      if (t.key !== r.key) {
        this.comp.upload(t.tex, r.canvas);
        t.key = r.key;
        t.w = r.w;
        t.h = r.h;
      }
      return t;
    }
    if (c.type === 'video') {
      const t = this.texFor('v:' + c.id);
      const f = videoFrame(layer);
      if (f === 'keep' || !f) return this.reframe(ac, t.w ? t : null);
      this.comp.upload(t.tex, f.source);
      t.w = f.w;
      t.h = f.h;
      if (c.segment?.enabled) this.updateMask('g:' + c.id, f.source);
      if (faceActive(c.face) && !c.vr?.enabled) {
        const isEl = typeof HTMLVideoElement !== 'undefined' && f.source instanceof HTMLVideoElement;
        this.faceSrc.set(c.id, {
          source: f.source,
          stamp: isEl ? (f.source as HTMLVideoElement).currentTime : sourceTime(c, c.start + layer.localT),
          cacheable: !(isEl && (f.source as HTMLVideoElement).seeking),
        });
      }
      return this.reframe(ac, t);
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
      if (c.segment?.enabled && !this.masks.has('g:' + c.assetId)) {
        const bm = getBitmapSync(c.assetId);
        if (bm) this.updateMask('g:' + c.assetId, bm);
      }
      if (faceActive(c.face) && !c.vr?.enabled) {
        const bm = getBitmapSync(c.assetId);
        if (bm && this.faceSrc.get(c.id)?.source !== bm) this.faceSrc.set(c.id, { source: bm, stamp: 0, cacheable: true });
      }
      return this.reframe(ac, t);
    }
    if (c.type === 'text' && c.text) {
      const scale = Math.min(W, H) / 1080;
      const r = renderText(c.id, c.text, scale, layer.fx.reveal, layer.fx.text);
      const t = this.texFor('t:' + c.id);
      if (t.key !== r.key) {
        this.comp.upload(t.tex, r.canvas);
        t.key = r.key;
        t.w = r.w;
        t.h = r.h;
      }
      return t;
    }
    if (c.type === 'drawing' && c.drawing) {
      const d = c.drawing;
      const prog = d.reveal === 'draw' && !isDrawingEditing(c.id) ? layer.localT / Math.max(0.05, d.revealDuration) : 1;
      const r = renderDrawing(c.id, d, W, H, prog);
      const t = this.texFor('d:' + c.id);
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

  private masks = new Set<string>();

  /** Calcule le masque de détourage (personne) de l'image source et l'envoie au GPU. */
  private updateMask(key: string, source: TexImageSource) {
    const m = personMask(source);
    if (!m) return;
    const t = this.texFor(key);
    this.comp.uploadMask(t.tex, m.data, m.w, m.h);
    t.w = m.w;
    t.h = m.h;
    this.masks.add(key);
  }

  private maskFor(c: Clip): DrawOp['seg'] {
    if (!c.segment?.enabled) return null;
    const key = c.type === 'image' ? 'g:' + c.assetId : 'g:' + c.id;
    const t = this.tex.get(key);
    return t && this.masks.has(key) ? { tex: t.tex, threshold: c.segment.threshold, feather: c.segment.feather } : null;
  }

  private ensureLut(c: Clip) {
    const id = c.color.lutId;
    if (!id || this.comp.hasLut(id)) return;
    const lut = getLutSync(id);
    if (lut) this.comp.setLut(id, lut.size, lut.data);
  }

  /** Construit l'opération de dessin d'un calque (null s'il n'y a rien à dessiner). */
  private opFor(inputLayer: Layer, videoFrame: (l: Layer) => VideoFrameSource | 'keep'): DrawOp | null {
    const W = this.comp.canvas.width;
    const H = this.comp.canvas.height;
    // Réglages animés par images clés (couleur, masque, effets) évalués à cet instant.
    let layer = inputLayer;
    const c = animateClip(layer.clip, Math.min(Math.max(layer.localT, 0), layer.clip.duration));
    if (c.motion) {
      // Stabilisation : compense le mouvement de caméra mesuré.
      const i = Math.min(c.motion.dx.length - 1, Math.max(0, Math.round(layer.localT * c.motion.fps)));
      const mdx = c.motion.dx[i] ?? 0;
      const mdy = c.motion.dy[i] ?? 0;
      layer = { ...layer, fx: { ...layer.fx, dx: layer.fx.dx - mdx * c.motion.zoom, dy: layer.fx.dy - mdy * c.motion.zoom, scale: layer.fx.scale * c.motion.zoom } };
    }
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
      effects: effectPasses(c, layer.localT),
    };
    if (c.type === 'adjust') {
      return {
        ...common, kind: 'adjust', cx: 0, cy: 0, w: W, h: H, rotation: 0, uvRect: [0, 0, 1, 1],
        flipH: false, flipV: false, bgBlur: false,
      };
    }
    if (opacity <= 0.001) return null;
    const src = this.sourceFor(layer, videoFrame, c);
    if (!src || !src.w) return null;
    const scale = getProp(c, 'scale', lt) * fx.scale;
    const rot = ((getProp(c, 'rotation', lt) + fx.rotation) * Math.PI) / 180;
    const x = getProp(c, 'x', lt) + fx.dx;
    const y = getProp(c, 'y', lt) + fx.dy;
    let fullW: number;
    let fullH: number;
    if (c.type === 'text') {
      fullW = src.w * scale;
      fullH = src.h * scale;
    } else if (c.fit === 'fill' || c.type === 'drawing' || c.placeholder || c.vr?.enabled) {
      fullW = W * scale;
      fullH = H * scale;
    } else {
      const k = c.fit === 'cover' ? Math.max(W / src.w, H / src.h) : Math.min(W / src.w, H / src.h);
      fullW = src.w * k * scale;
      fullH = src.h * k * scale;
    }
    fullW *= fx.sx;
    fullH *= fx.sy;
    const cr = c.type === 'text' || c.type === 'drawing' ? { left: 0, right: 0, top: 0, bottom: 0 } : c.crop;
    const qw = fullW * Math.max(0.001, 1 - cr.left - cr.right);
    const qh = fullH * Math.max(0.001, 1 - cr.top - cr.bottom);
    const ox = ((cr.left - cr.right) / 2) * fullW;
    const oy = ((cr.top - cr.bottom) / 2) * fullH;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const m = c.mask;
    const cx = W / 2 + x * W + ox * cos - oy * sin;
    const cy = H / 2 + y * H + ox * sin + oy * cos;
    const uvRect: [number, number, number, number] = [cr.left, cr.top, 1 - cr.left - cr.right, 1 - cr.top - cr.bottom];
    if (faceActive(c.face) && (c.type === 'video' || c.type === 'image') && !c.vr?.enabled && !c.placeholder) {
      // Filtre visage : passe placée avant les autres effets (comme une vraie prise de vue avec le filtre).
      const fr = this.faceSrc.get(c.id);
      const faces = fr ? detectFaces('f:' + c.id, fr.stamp, fr.source, fr.cacheable) : null;
      if (faces?.length) {
        const map = (sx: number, sy: number): Pt => {
          let u = ((c.transform.flipH ? 1 - sx : sx) - uvRect[0]) / uvRect[2];
          let v = ((c.transform.flipV ? 1 - sy : sy) - uvRect[1]) / uvRect[3];
          u = (u - 0.5) * qw;
          v = (v - 0.5) * qh;
          return [cx + u * cos - v * sin, cy + u * sin + v * cos];
        };
        const ff = buildFaceFrame(c.id, c.face!, faces, map, W, H, lt);
        const layers = faceCanvases(c.id, W, H);
        const blank = this.texFor('blank').tex;
        const tOv = this.texFor('fo:' + c.id);
        const tTint = this.texFor('ft:' + c.id);
        if (ff.overlay) this.comp.upload(tOv.tex, layers.ov);
        if (ff.tint) this.comp.upload(tTint.tex, layers.tint);
        common.effects.unshift({
          key: 'face',
          source: FACE_SHADER,
          params: [],
          time: lt,
          textures: [{ name: 'u_ov', tex: ff.overlay ? tOv.tex : blank }, { name: 'u_tint', tex: ff.tint ? tTint.tex : blank }],
          vec4s: [{ name: 'u_wa', data: ff.wa }, { name: 'u_wb', data: ff.wb }, { name: 'u_fa', data: ff.fa }, { name: 'u_fb', data: ff.fb }],
          ints: [{ name: 'u_wn', value: ff.wn }, { name: 'u_fn', value: ff.fn }, { name: 'u_layers', value: (ff.tint ? 1 : 0) | (ff.overlay ? 2 : 0) }],
        });
      }
    }
    return {
      ...common,
      kind: 'layer',
      src,
      cx,
      cy,
      w: qw,
      h: qh,
      rotation: rot,
      uvRect,
      flipH: c.transform.flipH,
      flipV: c.transform.flipV,
      bgBlur: c.bgBlur && c.type !== 'text' && c.type !== 'drawing',
      seg: this.maskFor(c),
      mask:
        m && m.type !== 'none'
          ? { type: MASK_IDS[m.type], x: m.x, y: m.y, w: m.w, h: m.h, rotation: (m.rotation * Math.PI) / 180, feather: m.feather, roundness: m.roundness, invert: m.invert }
          : null,
    };
  }

  render(p: Project, t: number, videoFrame: (l: Layer) => VideoFrameSource | 'keep') {
    const items: DrawItem[] = [];
    for (const it of buildFrame(p, t)) {
      if (it.kind === 'layer') {
        const op = this.opFor(it.layer, videoFrame);
        if (op) items.push({ kind: 'op', op });
        continue;
      }
      const from = this.opFor(it.from, videoFrame);
      const to = this.opFor(it.to, videoFrame);
      const def = getTransitionSync(it.name);
      if (!def || !from || !to) {
        // Catalogue pas encore chargé (ou image manquante) : simple fondu enchaîné en attendant.
        if (from) items.push({ kind: 'op', op: from });
        if (to) items.push({ kind: 'op', op: { ...to, opacity: to.opacity * it.progress } });
        continue;
      }
      let source = shaderCache.get('gl:' + def.n);
      if (!source) {
        source = transitionShader(def);
        shaderCache.set('gl:' + def.n, source);
      }
      items.push({
        kind: 'transition',
        from,
        to,
        pass: { key: 'gl:' + def.n, source, progress: it.progress, params: transitionParams(def, it.params) },
      });
    }
    this.comp.time = t;
    this.comp.render(items, p.background);
  }

  dispose() {
    for (const t of this.tex.values()) this.comp.deleteTexture(t.tex);
    this.tex.clear();
  }
}
