// Moteur de rendu WebGL2 : superpose les calques, applique l'étalonnage,
// les effets (flou, vignette, grain, netteté), l'incrustation (fond vert),
// les LUT 3D, les modes de fusion et les transitions.

import type { BlendMode, ColorParams, Wheel } from '../types';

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
uniform vec4 u_mask; // type, adoucissement, arrondi, inversé
uniform int u_useWheels;
uniform vec3 u_liftC;
uniform vec3 u_gammaC;
uniform vec3 u_gainC;
uniform int u_useMatch;
uniform vec3 u_matchGain;
uniform vec3 u_matchOffset;
uniform int u_useCurves;
uniform sampler2D u_curves;
uniform sampler2D u_seg;
uniform vec3 u_segP; // actif, seuil, adoucissement
uniform vec4 u_maskGeo; // x, y, largeur, hauteur
uniform vec2 u_maskRot; // rotation (rad), rapport largeur/hauteur du calque

float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float dot2(vec2 v) { return dot(v, v); }
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float maskAlpha(vec2 uv) {
  int t = int(u_mask.x + 0.5);
  if (t == 0) return 1.0;
  float ar = u_maskRot.y;
  vec2 p = uv - 0.5 - u_maskGeo.xy;
  p.x *= ar;
  float c = cos(u_maskRot.x), s = sin(u_maskRot.x);
  p = mat2(c, -s, s, c) * p;
  vec2 hs = max(vec2(u_maskGeo.z * ar, u_maskGeo.w) * 0.5, vec2(0.0005));
  float m0 = min(hs.x, hs.y);
  float d;
  if (t == 1) d = sdBox(p, hs, m0 * u_mask.z);
  else if (t == 2) d = (length(p / hs) - 1.0) * m0;
  else if (t == 3) d = p.y;
  else if (t == 4) d = abs(p.y) - hs.y;
  else if (t == 5) d = sdStar5(vec2(p.x, -p.y) / m0, 1.0, 0.45) * m0;
  else d = sdHeart(vec2(p.x, -p.y) / (m0 * 1.6) + vec2(0.0, 0.5)) * m0 * 1.6;
  float f = max(u_mask.y * 0.3, 0.001);
  float m = 1.0 - smoothstep(-f, f, d);
  if (u_mask.w > 0.5) m = 1.0 - m;
  return m;
}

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

float curveAt(float v, int ch) {
  vec4 t = texture(u_curves, vec2(clamp(v, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, 0.5));
  return ch == 0 ? t.r : (ch == 1 ? t.g : (ch == 2 ? t.b : t.a));
}

vec3 grade(vec3 c, vec2 uv) {
  if (u_useMatch == 1) c = c * u_matchGain + u_matchOffset;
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
  if (u_useWheels == 1) {
    c = c * u_gainC + u_liftC * (1.0 - c);
    c = pow(max(c, vec3(0.0)), 1.0 / u_gammaC);
  }
  if (u_useCurves == 1) {
    c = vec3(curveAt(c.r, 3), curveAt(c.g, 3), curveAt(c.b, 3));
    c = vec3(curveAt(c.r, 0), curveAt(c.g, 1), curveAt(c.b, 2));
  }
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

  if (u_segP.x > 0.5) {
    float m = texture(u_seg, uv).r;
    a *= smoothstep(u_segP.y - u_segP.z, u_segP.y + u_segP.z, m);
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

  a *= u_opacity * maskAlpha(v_uv);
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
  wheels?: ColorParams['wheels'];
  curves?: ColorParams['curves'];
  match?: ColorParams['match'];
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
  mask?: MaskUniforms | null;
  /** Détourage IA : masque de la personne. */
  seg?: { tex: WebGLTexture; threshold: number; feather: number } | null;
  /** Passes d'effets appliquées à l'image du calque avant de l'assembler. */
  effects?: EffectPass[];
}

export interface MaskUniforms {
  type: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Radians. */
  rotation: number;
  feather: number;
  roundness: number;
  invert: boolean;
}

export interface EffectPass {
  key: string;
  source: string;
  params: number[];
  time: number;
  /** Textures supplémentaires (unités 1, 2…), ex. calque de stickers d'un filtre visage. */
  textures?: { name: string; tex: WebGLTexture }[];
  /** Tableaux de vec4 (déformations du visage…). */
  vec4s?: { name: string; data: Float32Array }[];
  ints?: { name: string; value: number }[];
}

/** Réglages de la caméra virtuelle d'une vidéo 360°. */
export interface View360 {
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  planet: number;
  dual: boolean;
  lensFov: number;
}

const VR_FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D u_tex;
uniform vec2 u_out;
uniform mat3 u_rot;
uniform float u_f;
uniform float u_d;
uniform int u_mode;
uniform float u_lens;
const float PI = 3.14159265;
vec4 fish(vec3 w, float side) {
  // side = 1 : objectif avant (moitié gauche), -1 : objectif arrière (moitié droite, image retournée).
  float th = acos(clamp(w.z * side, -1.0, 1.0));
  float r = th / (u_lens * 0.5);
  float ph = atan(w.y, w.x * side);
  vec2 c = vec2(side > 0.0 ? 0.25 : 0.75, 0.5);
  vec2 uv = c + vec2(cos(ph) * 0.25, -sin(ph) * 0.5) * r;
  return r <= 1.0 ? texture(u_tex, uv) : vec4(0.0);
}
void main() {
  vec2 s = gl_FragCoord.xy / u_out;
  // Le champ de vision s'applique au petit côté (paysage comme portrait).
  vec2 p = (s * 2.0 - 1.0) * u_out / min(u_out.x, u_out.y);
  p.y = -p.y;
  vec3 D = normalize(vec3(p * u_f, 1.0));
  float d = u_d;
  float t = d * D.z + sqrt(max(0.0, d * d * D.z * D.z - d * d + 1.0));
  vec3 P = normalize(vec3(0.0, 0.0, -d) + t * D);
  vec3 W = u_rot * P;
  if (u_mode == 1) {
    // Fichier brut à deux objectifs : mélange doux dans la zone de recouvrement.
    // L'objectif de la moitié gauche filme vers l'arrière de la vue par défaut : demi-tour.
    W = vec3(-W.x, W.y, -W.z);
    float th = acos(clamp(W.z, -1.0, 1.0));
    float hl = u_lens * 0.5;
    float wf = 1.0 - smoothstep(PI - hl, hl, th);
    vec4 a = fish(W, 1.0);
    vec4 b = fish(W, -1.0);
    o = vec4(mix(b.rgb, a.rgb, clamp(wf, 0.0, 1.0)), 1.0);
    return;
  }
  float lon = atan(W.x, W.z);
  float lat = asin(clamp(W.y, -1.0, 1.0));
  o = vec4(texture(u_tex, vec2(0.5 + lon / (2.0 * PI), 0.5 - lat / PI)).rgb, 1.0);
}`;

/** Matrice de rotation de la caméra virtuelle (lacet, tangage, roulis, en degrés). */
export function viewMatrix(yaw: number, pitch: number, roll: number): Float32Array {
  const r = Math.PI / 180;
  const cy = Math.cos(yaw * r), sy = Math.sin(yaw * r);
  const cp = Math.cos(pitch * r), sp = Math.sin(pitch * r);
  const cr = Math.cos(roll * r), sr = Math.sin(roll * r);
  // M = Ry(yaw) · Rx(-pitch) · Rz(roll) : tangage positif = regarder vers le haut.
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]) => {
    const o = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
    return o;
  };
  const m = mul(mul(Ry, Rx), Rz);
  // GLSL attend les colonnes : on transpose.
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

export interface TransitionPass {
  key: string;
  source: string;
  progress: number;
  params: { name: string; type: string; value: number | boolean | number[] }[];
}

export type DrawItem =
  | { kind: 'op'; op: DrawOp }
  | { kind: 'transition'; from: DrawOp; to: DrawOp; pass: TransitionPass };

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
      'u_dim', 'u_wipe', 'u_lutSize', 'u_useLut', 'u_mask', 'u_maskGeo', 'u_maskRot',
      'u_seg', 'u_segP', 'u_useWheels', 'u_liftC', 'u_gammaC', 'u_gainC', 'u_useMatch', 'u_matchGain', 'u_matchOffset', 'u_useCurves', 'u_curves',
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

  /** Masque en niveaux de gris (1 octet par pixel). */
  uploadMask(tex: WebGLTexture, data: Uint8Array, w: number, h: number) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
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

  private curveTex = new Map<string, WebGLTexture>();
  private dummy: WebGLTexture | null = null;

  private dummyCurve() {
    if (!this.dummy) this.dummy = this.createTexture();
    return this.dummy;
  }

  /** Texture 256 x 1 : courbes R, G, B et luminosité (A). Null si les courbes sont neutres. */
  private curveTexture(curves: ColorParams['curves']): WebGLTexture | null {
    const all = [curves.r, curves.g, curves.b, curves.master];
    const neutral = all.every((pts) => pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1);
    if (neutral) return null;
    const key = JSON.stringify(all);
    let t = this.curveTex.get(key);
    if (!t) {
      const luts = all.map(curveLut);
      const data = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = luts[c][i];
      const gl = this.gl;
      t = this.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (this.curveTex.size > 64) this.curveTex.clear();
      this.curveTex.set(key, t);
    }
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
      wipe?: DrawOp['wipe']; mask?: MaskUniforms | null; seg?: DrawOp['seg'];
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
    const wh = g.wheels;
    const hasWheels = !!wh && [wh.lift, wh.gamma, wh.gain].some((w) => w.x || w.y || w.l);
    gl.uniform1i(u.u_useWheels, hasWheels ? 1 : 0);
    if (hasWheels && wh) {
      const v = (w: Wheel) => wheelRgb(w);
      const L = v(wh.lift), G = v(wh.gamma), K = v(wh.gain);
      gl.uniform3f(u.u_liftC, L[0] * 0.25, L[1] * 0.25, L[2] * 0.25);
      gl.uniform3f(u.u_gammaC, Math.max(0.1, 1 + G[0] * 0.5), Math.max(0.1, 1 + G[1] * 0.5), Math.max(0.1, 1 + G[2] * 0.5));
      gl.uniform3f(u.u_gainC, Math.max(0, 1 + K[0] * 0.5), Math.max(0, 1 + K[1] * 0.5), Math.max(0, 1 + K[2] * 0.5));
    }
    gl.uniform1i(u.u_useMatch, g.match ? 1 : 0);
    if (g.match) {
      gl.uniform3fv(u.u_matchGain, g.match.gain);
      gl.uniform3fv(u.u_matchOffset, g.match.offset);
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, opts.seg?.tex ?? this.dummyCurve());
    gl.uniform1i(u.u_seg, 3);
    gl.uniform3f(u.u_segP, opts.seg ? 1 : 0, opts.seg?.threshold ?? 0.5, Math.max(0.01, opts.seg?.feather ?? 0.1));
    const curveTex = g.curves ? this.curveTexture(g.curves) : null;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, curveTex ?? this.dummyCurve());
    gl.uniform1i(u.u_curves, 2);
    gl.uniform1i(u.u_useCurves, curveTex ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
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
    const mk = opts.mask;
    gl.uniform4f(u.u_mask, mk ? mk.type : 0, mk?.feather ?? 0, mk?.roundness ?? 0, mk?.invert ? 1 : 0);
    gl.uniform4f(u.u_maskGeo, mk?.x ?? 0, mk?.y ?? 0, mk?.w ?? 1, mk?.h ?? 1);
    gl.uniform2f(u.u_maskRot, mk?.rotation ?? 0, opts.h > 0 ? opts.w / opts.h : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // ---------- Programmes à la demande (effets, transitions) ----------

  private programs = new Map<string, { prog: WebGLProgram; u: Map<string, WebGLUniformLocation | null> } | null>();
  /** Programmes dont la compilation a échoué (affiché dans l'interface). */
  readonly failed = new Set<string>();

  private program(key: string, fragSource: string) {
    if (this.programs.has(key)) return this.programs.get(key)!;
    let entry: { prog: WebGLProgram; u: Map<string, WebGLUniformLocation | null> } | null = null;
    try {
      const prog = this.link(VERT, fragSource);
      entry = { prog, u: new Map() };
    } catch (e) {
      console.warn('Shader non compilé :', key, e);
      this.failed.add(key);
    }
    this.programs.set(key, entry);
    return entry;
  }

  /** Compile à l'avance (renvoie false si le shader est invalide). */
  precompile(key: string, fragSource: string) {
    return !!this.program(key, fragSource);
  }

  private loc(entry: { prog: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }, name: string) {
    if (!entry.u.has(name)) entry.u.set(name, this.gl.getUniformLocation(entry.prog, name));
    return entry.u.get(name)!;
  }

  private fullQuad(entry: { prog: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }, W: number, H: number) {
    const gl = this.gl;
    gl.useProgram(entry.prog);
    gl.bindVertexArray(this.vao);
    gl.uniformMatrix3fv(this.loc(entry, 'u_matrix'), false, this.matrix(W, H, W / 2, H / 2, W, H, 0));
  }

  private runEffect(pass: EffectPass, srcT: Target, dstT: Target): boolean {
    const entry = this.program(pass.key, pass.source);
    if (!entry) return false;
    const gl = this.gl;
    this.bind(dstT, dstT.w, dstT.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.setBlend('none');
    this.fullQuad(entry, dstT.w, dstT.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcT.tex);
    gl.uniform1i(this.loc(entry, 'u_tex'), 0);
    gl.uniform2f(this.loc(entry, 'u_res'), dstT.w, dstT.h);
    gl.uniform1f(this.loc(entry, 'u_time'), pass.time);
    const p = new Float32Array(8);
    pass.params.slice(0, 8).forEach((v, i) => (p[i] = v));
    gl.uniform1fv(this.loc(entry, 'u_p[0]') ?? this.loc(entry, 'u_p'), p);
    pass.textures?.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(this.loc(entry, t.name), 1 + i);
    });
    for (const v of pass.vec4s ?? []) {
      const l = this.loc(entry, v.name + '[0]') ?? this.loc(entry, v.name);
      if (l && v.data.length) gl.uniform4fv(l, v.data);
    }
    for (const v of pass.ints ?? []) gl.uniform1i(this.loc(entry, v.name), v.value);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }

  private vrTargets = new Map<string, Target>();

  /** Recadre une image 360° (équirectangulaire ou double fisheye) avec une caméra virtuelle. */
  project360(id: string, src: TexInfo, w: number, h: number, v: View360): TexInfo | null {
    const entry = this.program('vr360', VR_FRAG);
    if (!entry) return null;
    const gl = this.gl;
    let t = this.vrTargets.get(id);
    if (!t || t.w !== w || t.h !== h) {
      if (t) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }
      t = this.makeTarget(w, h);
      this.vrTargets.set(id, t);
    }
    this.bind(t, w, h);
    this.setBlend('none');
    this.fullQuad(entry, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(this.loc(entry, 'u_tex'), 0);
    gl.uniform2f(this.loc(entry, 'u_out'), w, h);
    gl.uniformMatrix3fv(this.loc(entry, 'u_rot'), false, viewMatrix(v.yaw, v.pitch, v.roll));
    const d = Math.min(1, Math.max(0, v.planet));
    // Demi-angle couvert au bord haut/bas de l'image (limité par la projection choisie).
    const th = Math.min((Math.max(10, v.fov) * Math.PI) / 360, Math.acos(-d) * 0.985);
    gl.uniform1f(this.loc(entry, 'u_f'), Math.sin(th) / (d + Math.cos(th)));
    gl.uniform1f(this.loc(entry, 'u_d'), d);
    gl.uniform1i(this.loc(entry, 'u_mode'), v.dual ? 1 : 0);
    gl.uniform1f(this.loc(entry, 'u_lens'), (Math.max(184, v.lensFov) * Math.PI) / 180);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return { tex: t.tex, w, h };
  }

  private pool: Target[] = [];

  private poolTarget(i: number, w: number, h: number): Target {
    const gl = this.gl;
    let t = this.pool[i];
    if (t && t.w === w && t.h === h) return t;
    if (t) {
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    }
    t = this.makeTarget(w, h);
    this.pool[i] = t;
    return t;
  }

  /** Dessine un calque seul dans une cible transparente puis applique sa pile d'effets. */
  private renderIsolated(op: DrawOp, slotA: number, slotB: number, W: number, H: number): Target | null {
    if (!op.src) return null;
    const gl = this.gl;
    let cur = this.poolTarget(slotA, W, H);
    let other = this.poolTarget(slotB, W, H);
    this.bind(cur, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawLayerInto(cur, op, 1, 'normal');
    for (const pass of op.effects ?? []) {
      if (this.runEffect(pass, cur, other)) [cur, other] = [other, cur];
    }
    return cur;
  }

  private drawLayerInto(target: Target, op: DrawOp, opacity: number, blend: BlendMode) {
    if (!op.src) return;
    const W = target.w;
    const H = target.h;
    if (op.bgBlur) {
      const S = this.small!;
      this.bind(S, S.w, S.h);
      this.setBlend('none');
      const cover = Math.max(S.w / op.src.w, S.h / op.src.h);
      this.draw(S, op.src, { cx: S.w / 2, cy: S.h / 2, w: op.src.w * cover, h: op.src.h * cover, rotation: 0, flipH: op.flipH, flipV: op.flipV });
      this.bind(target, W, H);
      this.setBlend('normal');
      this.draw(target, { tex: S.tex, w: S.w, h: S.h }, {
        cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true,
        blur: 0.6, opacity: opacity * op.opacity, grade: { ...NEUTRAL, exposure: -0.25 },
      });
    }
    this.bind(target, W, H);
    this.setBlend(blend);
    this.draw(target, op.src, { ...op, opacity: op.opacity * opacity });
  }

  private composite(target: Target, layer: Target, opacity: number, blend: BlendMode) {
    const W = target.w;
    const H = target.h;
    this.bind(target, W, H);
    this.setBlend(blend);
    this.draw(target, { tex: layer.tex, w: W, h: H }, {
      cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true, opacity,
    });
  }

  private runTransition(target: Target, from: Target | null, to: Target | null, pass: TransitionPass) {
    const entry = this.program(pass.key, pass.source);
    const gl = this.gl;
    const W = target.w;
    const H = target.h;
    if (!entry) {
      // Repli : fondu enchaîné simple.
      if (from) this.composite(target, from, 1 - pass.progress, 'normal');
      if (to) this.composite(target, to, pass.progress, 'normal');
      return;
    }
    const empty = this.poolTarget(5, 2, 2);
    this.bind(target, W, H);
    this.setBlend('normal');
    this.fullQuad(entry, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, (from ?? empty).tex);
    gl.uniform1i(this.loc(entry, 'u_from'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (to ?? empty).tex);
    gl.uniform1i(this.loc(entry, 'u_to'), 1);
    gl.uniform1f(this.loc(entry, 'progress'), Math.min(0.9999, Math.max(0.0001, pass.progress)));
    gl.uniform1f(this.loc(entry, 'ratio'), W / H);
    for (const prm of pass.params) {
      const l = this.loc(entry, prm.name);
      if (!l) continue;
      const v = prm.value;
      switch (prm.type) {
        case 'float': gl.uniform1f(l, Number(v)); break;
        case 'int': gl.uniform1i(l, Math.round(Number(v))); break;
        case 'bool': gl.uniform1i(l, v ? 1 : 0); break;
        case 'vec2': gl.uniform2fv(l, v as number[]); break;
        case 'vec3': gl.uniform3fv(l, v as number[]); break;
        case 'vec4': gl.uniform4fv(l, v as number[]); break;
        case 'ivec2': gl.uniform2iv(l, (v as number[]).map(Math.round)); break;
        case 'ivec3': gl.uniform3iv(l, (v as number[]).map(Math.round)); break;
        case 'ivec4': gl.uniform4iv(l, (v as number[]).map(Math.round)); break;
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private bind(t: Target | null, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, w, h);
  }

  /** Dessine une image complète dans le canevas. W x H = taille du canevas. */
  render(items: DrawItem[], background: string) {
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

    for (const item of items) {
      if (item.kind === 'transition') {
        const from = this.renderIsolated(item.from, 0, 1, W, H);
        const to = this.renderIsolated(item.to, 2, 3, W, H);
        // Les transitions GL mélangent deux images opaques : on les compose sur une cible à part.
        const T = this.poolTarget(4, W, H);
        this.bind(T, W, H);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.runTransition(T, from, to, item.pass);
        const op = item.to;
        this.composite(A, T, 1, op.blend);
        continue;
      }
      const op = item.op;
      if (op.kind === 'adjust') {
        this.bind(B, W, H);
        this.setBlend('none');
        this.draw(B, { tex: A.tex, w: W, h: H }, {
          cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true, adjust: true,
          opacity: op.opacity, grade: op.grade, blur: op.blur, vignette: op.vignette, grain: op.grain,
          sharpen: op.sharpen, dim: op.dim, dimColor: op.dimColor,
        });
        [A, B] = [B, A];
        for (const pass of op.effects ?? []) {
          if (this.runEffect(pass, A, B)) [A, B] = [B, A];
        }
        continue;
      }
      if (!op.src) continue;
      if (op.effects?.length) {
        const layer = this.renderIsolated({ ...op, opacity: 1 }, 0, 1, W, H);
        if (layer) this.composite(A, layer, op.opacity, op.blend);
      } else {
        this.drawLayerInto(A, op, 1, op.blend);
      }
    }

    this.bind(null, W, H);
    this.setBlend('none');
    this.draw({ w: W, h: H }, { tex: A.tex, w: W, h: H }, { cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, srcFlipY: true, srcPremult: true });
    this.a = A;
    this.b = B;
  }

  dispose() {
    const gl = this.gl;
    for (const t of [this.a, this.b, this.small, ...this.pool, ...this.vrTargets.values()]) {
      if (!t) continue;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    }
    for (const l of this.luts.values()) gl.deleteTexture(l.tex);
    this.luts.clear();
    for (const p of this.programs.values()) if (p) gl.deleteProgram(p.prog);
    this.programs.clear();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Décalage de couleur (moyenne nulle) correspondant à la position sur une roue chromatique, plus la luminosité. */
export function wheelRgb(w: Wheel): [number, number, number] {
  const r = Math.min(1, Math.hypot(w.x, w.y));
  const h = (Math.atan2(w.y, w.x) / (2 * Math.PI) + 1) % 1;
  const k = (n: number) => {
    const x = Math.abs(((h * 6 + n) % 6) - 3) - 1;
    return Math.min(1, Math.max(0, x));
  };
  const rgb = [k(0), k(4), k(2)];
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((v) => (v - mean) * r * 0.8 + w.l) as [number, number, number];
}

/** Table 256 valeurs d'une courbe (interpolation monotone, sans dépassement). */
export function curveLut(pts: [number, number][]): Uint8Array {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  if (p[0][0] > 0) p.unshift([0, p[0][1]]);
  if (p[p.length - 1][0] < 1) p.push([1, p[p.length - 1][1]]);
  const n = p.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(Math.max(1e-6, p[i + 1][0] - p[i][0]));
    m.push((p[i + 1][1] - p[i][1]) / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  const out = new Uint8Array(256);
  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    while (seg < n - 2 && x > p[seg + 1][0]) seg++;
    const h = dx[seg];
    const u = Math.min(1, Math.max(0, (x - p[seg][0]) / h));
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const h11 = u ** 3 - u ** 2;
    const y = h00 * p[seg][1] + h10 * h * t[seg] + h01 * p[seg + 1][1] + h11 * h * t[seg + 1];
    out[i] = Math.round(Math.min(1, Math.max(0, y)) * 255);
  }
  return out;
}
