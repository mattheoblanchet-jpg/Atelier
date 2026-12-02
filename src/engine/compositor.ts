// Moteur de rendu WebGL2 : superpose les calques, applique l'étalonnage,
// les effets (flou, vignette, grain, netteté), l'incrustation (fond vert),
// les LUT 3D, les modes de fusion et les transitions.

import type { BlendMode } from '../types';

const VERT = `#version 300 es
in vec2 a_pos;
uniform mat3 u_matrix;
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  vec3 p = u_matrix * vec3(a_pos, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform sampler3D u_lut;
uniform int u_srcFlipY;
uniform int u_srcPremult;
uniform int u_adjust;
uniform vec4 u_uvRect;
uniform vec2 u_flip;
uniform float u_opacity;
uniform vec4 u_c1; // exposition, contraste, saturation, vibrance
uniform vec4 u_c2; // température, teinte, hautes lumières, ombres
uniform vec4 u_c3; // teinte (rad), fondu, split toning, LUT
uniform vec3 u_splitShadow;
uniform vec3 u_splitHigh;
uniform vec4 u_fx; // flou, vignette, grain, netteté
uniform vec2 u_texel;
uniform float u_time;
uniform vec4 u_chroma; // actif, similarité, douceur, débordement
uniform vec3 u_key;
uniform vec4 u_dim;
uniform vec4 u_wipe;
uniform float u_lutSize;
uniform int u_useLut;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec2 srcUV(vec2 uv) {
  vec2 u = u_uvRect.xy + uv * u_uvRect.zw;
  if (u_flip.x > 0.5) u.x = 1.0 - u.x;
  if (u_flip.y > 0.5) u.y = 1.0 - u.y;
  if (u_srcFlipY == 1) u.y = 1.0 - u.y;
  return u;
}

vec4 unpremult(vec4 c) {
  if (u_srcPremult == 1 && c.a > 0.0001) c.rgb /= c.a;
  return c;
}

vec4 sampleSrc(vec2 uv) {
  float r = u_fx.x;
  if (r <= 0.001) return unpremult(texture(u_tex, uv));
  vec4 acc = vec4(0.0);
  float aspect = u_texel.y / u_texel.x;
  float radius = r * 0.035;
  for (int i = 0; i < 40; i++) {
    float fi = float(i);
    float rr = sqrt((fi + 0.5) / 40.0) * radius;
    float th = fi * 2.39996323;
    acc += texture(u_tex, uv + vec2(cos(th), sin(th) * aspect) * rr);
  }
  return unpremult(acc / 40.0);
}

vec2 cbcr(vec3 c) {
  return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b);
}

vec3 hueRotate(vec3 c, float a) {
  if (abs(a) < 0.0001) return c;
  const mat3 toYIQ = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 toRGB = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 yiq = toYIQ * c;
  float h = atan(yiq.z, yiq.y) + a;
  float chroma = length(yiq.yz);
  return toRGB * vec3(yiq.x, chroma * cos(h), chroma * sin(h));
}

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

vec3 grade(vec3 c, vec2 uv) {
  c *= exp2(u_c1.x);
  c.r *= 1.0 + u_c2.x * 0.18;
  c.b *= 1.0 - u_c2.x * 0.18;
  c.g *= 1.0 - u_c2.y * 0.12;
  float l = luma(c);
  c += u_c2.w * 0.28 * (1.0 - smoothstep(0.0, 0.55, l));
  c += u_c2.z * 0.28 * smoothstep(0.45, 1.0, l);
  c = (c - 0.5) * (1.0 + u_c1.y) + 0.5;
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + u_c1.z);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, 1.0 + u_c1.w * (1.0 - clamp(mx - mn, 0.0, 1.0)));
  c = hueRotate(c, u_c3.x);
  if (u_c3.z > 0.0) {
    l = clamp(luma(c), 0.0, 1.0);
    c += (u_splitShadow - 0.5) * (1.0 - l) * u_c3.z * 0.6;
    c += (u_splitHigh - 0.5) * l * u_c3.z * 0.6;
  }
  c = c * (1.0 - 0.22 * u_c3.y) + 0.11 * u_c3.y;
  if (u_useLut == 1) {
    vec3 lc = clamp(c, 0.0, 1.0);
    vec3 coord = lc * ((u_lutSize - 1.0) / u_lutSize) + 0.5 / u_lutSize;
    c = mix(c, texture(u_lut, coord).rgb, u_c3.w);
  }
  if (u_fx.y > 0.0) {
    float d = distance(uv, vec2(0.5)) * 1.41421;
    c *= mix(1.0, 1.0 - smoothstep(0.35, 1.05, d), u_fx.y);
  }
  if (u_fx.z > 0.0) {
    c += (hash(uv * 1000.0 + u_time) - 0.5) * u_fx.z * 0.22;
  }
  return c;
}

void main() {
  vec2 uv = srcUV(v_uv);
  vec4 s = sampleSrc(uv);
  vec3 orig = s.rgb;
  float a = s.a;
  vec3 c = s.rgb;

  if (u_fx.w > 0.0) {
    vec2 d = u_texel * 1.5;
    vec3 n = unpremult(texture(u_tex, uv + vec2(d.x, 0.0))).rgb + unpremult(texture(u_tex, uv - vec2(d.x, 0.0))).rgb
           + unpremult(texture(u_tex, uv + vec2(0.0, d.y))).rgb + unpremult(texture(u_tex, uv - vec2(0.0, d.y))).rgb;
    c += (c - n * 0.25) * u_fx.w * 2.0;
  }

  if (u_chroma.x > 0.5) {
    float d = distance(cbcr(c), cbcr(u_key));
    float th = u_chroma.y * 0.45;
    float mask = smoothstep(th, th + u_chroma.z * 0.3 + 0.002, d);
    float spill = pow(clamp((d - th) / max(u_chroma.w * 0.5, 0.001), 0.0, 1.0), 1.5);
    c = mix(vec3(luma(c)), c, spill);
    a *= mask;
  }

  c = grade(c, v_uv);
  c = mix(c, u_dim.rgb, u_dim.a);
  c = clamp(c, 0.0, 1.0);

  if (u_adjust == 1) {
    c = mix(orig, c, u_opacity);
    o = vec4(c * a, a);
    return;
  }

  if (u_wipe.w > 0.5) {
    float coord = u_wipe.x < -0.5 ? 1.0 - v_uv.x : (u_wipe.x > 0.5 ? v_uv.x : (u_wipe.y < -0.5 ? 1.0 - v_uv.y : v_uv.y));
    a *= 1.0 - smoothstep(u_wipe.z - 0.01, u_wipe.z + 0.01, coord);
  }

  a *= u_opacity;
  o = vec4(c * a, a);
}`;

export interface TexInfo {
  tex: WebGLTexture;
  w: number;
  h: number;
}

export interface GradeUniforms {
  exposure: number;
  contrast: number;
  saturation: number;
  vibrance: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
  hue: number;
  fade: number;
  splitShadow: string;
  splitHighlight: string;
  splitAmount: number;
  lutId: string | null;
  lutAmount: number;
}

export interface DrawOp {
  kind: 'layer' | 'adjust';
  src?: TexInfo;
  /** Centre en pixels de sortie. */
  cx: number;
  cy: number;
  /** Taille du quad (après recadrage) en pixels. */
  w: number;
  h: number;
  /** Radians. */
  rotation: number;
  /** Rectangle de recadrage en coordonnées 0..1 : x, y, largeur, hauteur. */
  uvRect: [number, number, number, number];
  flipH: boolean;
  flipV: boolean;
  opacity: number;
  blend: BlendMode;
  grade: GradeUniforms;
  blur: number;
  vignette: number;
  grain: number;
  sharpen: number;
  chroma: { enabled: boolean; color: string; similarity: number; smoothness: number; spill: number };
  dim: number;
  dimColor: [number, number, number];
  wipe: { dir: [number, number]; progress: number } | null;
  bgBlur: boolean;
}

export const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const NEUTRAL: GradeUniforms = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  hue: 0,
  fade: 0,
  splitShadow: '#808080',
  splitHighlight: '#808080',
  splitAmount: 0,
  lutId: null,
  lutAmount: 0,
};

interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export class Compositor {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private vao: WebGLVertexArrayObject;
  private a: Target | null = null;
  private b: Target | null = null;
  private small: Target | null = null;
  private luts = new Map<string, { tex: WebGLTexture; size: number }>();
  private dummyLut: WebGLTexture;
  time = 0;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: false,
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL2 n'est pas disponible dans ce navigateur.");
    this.gl = gl;
    this.prog = this.link(VERT, FRAG);
    const names = [
      'u_matrix', 'u_tex', 'u_lut', 'u_srcFlipY', 'u_srcPremult', 'u_adjust', 'u_uvRect', 'u_flip', 'u_opacity',
      'u_c1', 'u_c2', 'u_c3', 'u_splitShadow', 'u_splitHigh', 'u_fx', 'u_texel', 'u_time', 'u_chroma', 'u_key',
      'u_dim', 'u_wipe', 'u_lutSize', 'u_useLut',
    ];
    for (const n of names) this.u[n] = gl.getUniformLocation(this.prog, n);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.dummyLut = this.makeLutTexture(2, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]));
  }

  private link(vs: string, fs: string) {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  }

  createTexture(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return t;
  }

  upload(tex: WebGLTexture, source: TexImageSource) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  deleteTexture(tex: WebGLTexture) {
    this.gl.deleteTexture(tex);
  }

  private makeLutTexture(size: number, data: Float32Array) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, size, size, size, 0, gl.RGB, gl.FLOAT, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return t;
  }

  hasLut(id: string) {
    return this.luts.has(id);
  }

  setLut(id: string, size: number, data: Float32Array) {
    const old = this.luts.get(id);
    if (old) this.gl.deleteTexture(old.tex);
    this.luts.set(id, { tex: this.makeLutTexture(size, data), size });
  }

  private makeTarget(w: number, h: number): Target {
    const gl = this.gl;
    const tex = this.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, tex, w, h };
  }

  private ensureTargets(w: number, h: number) {
    const gl = this.gl;
    const fix = (t: Target | null, tw: number, th: number) => {
      if (t && t.w === tw && t.h === th) return t;
      if (t) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }
      return this.makeTarget(tw, th);
    };
    this.a = fix(this.a, w, h);
    this.b = fix(this.b, w, h);
    const sw = Math.max(8, Math.round(w / 24));
    const sh = Math.max(8, Math.round(h / 24));
    this.small = fix(this.small, sw, sh);
  }

  private setBlend(mode: BlendMode | 'none') {
    const gl = this.gl;
    if (mode === 'none') {
      gl.disable(gl.BLEND);
      return;
    }
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    switch (mode) {
      case 'normal':
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        break;
      case 'add':
        gl.blendFunc(gl.ONE, gl.ONE);
        break;
      case 'screen':
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        break;
      case 'multiply':
        gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
        break;
      case 'lighten':
        gl.blendEquation(gl.MAX);
        gl.blendFunc(gl.ONE, gl.ONE);
        break;
      case 'darken':
        gl.blendEquation(gl.MIN);
        gl.blendFunc(gl.ONE, gl.ONE);
        break;
    }
  }

  /** Matrice : quad unité -> espace de découpe, pour une cible de taille W x H (origine en haut à gauche). */
  private matrix(W: number, H: number, cx: number, cy: number, w: number, h: number, rot: number) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // p = T(cx,cy) * R * S(w,h) * T(-0.5,-0.5) * a
    const a00 = c * w, a01 = -s * h, a10 = s * w, a11 = c * h;
    const tx = cx - 0.5 * a00 - 0.5 * a01;
    const ty = cy - 0.5 * a10 - 0.5 * a11;
    // passage pixels -> clip : x' = 2x/W - 1, y' = 1 - 2y/H
    const sx = 2 / W, sy = -2 / H;
    // mat3 en colonnes
    return new Float32Array([a00 * sx, a10 * sy, 0, a01 * sx, a11 * sy, 0, tx * sx - 1, ty * sy + 1, 1]);
  }

  private draw(
    target: { w: number; h: number },
    src: TexInfo,
    opts: {
      cx: number; cy: number; w: number; h: number; rotation: number;
      uvRect?: [number, number, number, number]; flipH?: boolean; flipV?: boolean;
      srcFlipY?: boolean; srcPremult?: boolean; adjust?: boolean; opacity?: number;
      grade?: GradeUniforms; blur?: number; vignette?: number; grain?: number; sharpen?: number;
      chroma?: DrawOp['chroma']; dim?: number; dimColor?: [number, number, number];
      wipe?: DrawOp['wipe'];
    },
  ) {
    const gl = this.gl;
    const u = this.u;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.uniformMatrix3fv(u.u_matrix, false, this.matrix(target.w, target.h, opts.cx, opts.cy, opts.w, opts.h, opts.rotation));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(u.u_tex, 0);
    const g = opts.grade ?? NEUTRAL;
    const lut = g.lutId ? this.luts.get(g.lutId) : undefined;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lut?.tex ?? this.dummyLut);
    gl.uniform1i(u.u_lut, 1);
    gl.uniform1i(u.u_useLut, lut && g.lutAmount > 0 ? 1 : 0);
    gl.uniform1f(u.u_lutSize, lut?.size ?? 2);
    gl.uniform1i(u.u_srcFlipY, opts.srcFlipY ? 1 : 0);
    gl.uniform1i(u.u_srcPremult, opts.srcPremult ? 1 : 0);
    gl.uniform1i(u.u_adjust, opts.adjust ? 1 : 0);
    gl.uniform4fv(u.u_uvRect, opts.uvRect ?? [0, 0, 1, 1]);
    gl.uniform2f(u.u_flip, opts.flipH ? 1 : 0, opts.flipV ? 1 : 0);
    gl.uniform1f(u.u_opacity, opts.opacity ?? 1);
    gl.uniform4f(u.u_c1, g.exposure, g.contrast, g.saturation, g.vibrance);
    gl.uniform4f(u.u_c2, g.temperature, g.tint, g.highlights, g.shadows);
    gl.uniform4f(u.u_c3, (g.hue * Math.PI) / 180, g.fade, g.splitAmount, g.lutAmount);
    gl.uniform3fv(u.u_splitShadow, hexToRgb(g.splitShadow));
    gl.uniform3fv(u.u_splitHigh, hexToRgb(g.splitHighlight));
    gl.uniform4f(u.u_fx, opts.blur ?? 0, opts.vignette ?? 0, opts.grain ?? 0, opts.sharpen ?? 0);
    gl.uniform2f(u.u_texel, 1 / Math.max(1, src.w), 1 / Math.max(1, src.h));
    gl.uniform1f(u.u_time, this.time % 100);
    const ch = opts.chroma;
    gl.uniform4f(u.u_chroma, ch?.enabled ? 1 : 0, ch?.similarity ?? 0, ch?.smoothness ?? 0, ch?.spill ?? 0);
    gl.uniform3fv(u.u_key, hexToRgb(ch?.color ?? '#00ff00'));
    const dc = opts.dimColor ?? [0, 0, 0];
    gl.uniform4f(u.u_dim, dc[0], dc[1], dc[2], opts.dim ?? 0);
    const wp = opts.wipe;
    gl.uniform4f(u.u_wipe, wp?.dir[0] ?? 0, wp?.dir[1] ?? 0, wp?.progress ?? 0, wp ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private bind(t: Target | null, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, w, h);
  }

  /** Dessine une image complète dans le canevas. W x H = taille du canevas. */
  render(ops: DrawOp[], background: string) {
    const gl = this.gl;
    const W = this.canvas.width;
    const H = this.canvas.height;
    this.ensureTargets(W, H);
    let A = this.a!;
    let B = this.b!;
    const [r, g, b] = hexToRgb(background);
    this.bind(A, W, H);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    for (const op of ops) {
      if (op.kind === 'adjust') {
        this.bind(B, W, H);
        this.setBlend('none');
        this.draw(B, { tex: A.tex, w: W, h: H }, {
          cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true, adjust: true,
          opacity: op.opacity, grade: op.grade, blur: op.blur, vignette: op.vignette, grain: op.grain,
          sharpen: op.sharpen, dim: op.dim, dimColor: op.dimColor,
        });
        [A, B] = [B, A];
        continue;
      }
      if (!op.src) continue;
      if (op.bgBlur) {
        // Fond flou : on réduit l'image dans une petite cible puis on l'agrandit avec un flou.
        const S = this.small!;
        this.bind(S, S.w, S.h);
        this.setBlend('none');
        const cover = Math.max(S.w / op.src.w, S.h / op.src.h);
        this.draw(S, op.src, { cx: S.w / 2, cy: S.h / 2, w: op.src.w * cover, h: op.src.h * cover, rotation: 0, flipH: op.flipH, flipV: op.flipV });
        this.bind(A, W, H);
        this.setBlend('normal');
        this.draw(A, { tex: S.tex, w: S.w, h: S.h }, {
          cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true,
          blur: 0.6, opacity: op.opacity, grade: { ...NEUTRAL, exposure: -0.25 },
        });
      }
      this.bind(A, W, H);
      this.setBlend(op.blend);
      this.draw(A, op.src, op);
    }

    this.bind(null, W, H);
    this.setBlend('none');
    this.draw({ w: W, h: H }, { tex: A.tex, w: W, h: H }, { cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true });
    this.a = A;
    this.b = B;
  }

  dispose() {
    const gl = this.gl;
    for (const t of [this.a, this.b, this.small]) {
      if (!t) continue;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    }
    for (const l of this.luts.values()) gl.deleteTexture(l.tex);
    this.luts.clear();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
