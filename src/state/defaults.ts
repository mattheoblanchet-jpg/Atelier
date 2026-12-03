import type { FaceFx, Vr360,
  Asset,
  AudioFx,
  Clip,
  ClipAnim,
  ClipType,
  Mask,
  ColorParams,
  EffectParams,
  Project,
  TextStyle,
  Track,
  TrackKind,
} from '../types';

export const uid = (p = '') =>
  p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export const defaultColor = (): ColorParams => ({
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
  splitShadow: '#2a6fdb',
  splitHighlight: '#ff9a3c',
  splitAmount: 0,
  lutId: null,
  lutAmount: 1,
  wheels: { lift: { x: 0, y: 0, l: 0 }, gamma: { x: 0, y: 0, l: 0 }, gain: { x: 0, y: 0, l: 0 } },
  curves: { master: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
  match: null,
});

export const defaultEffects = (): EffectParams => ({ blur: 0, vignette: 0, grain: 0, sharpen: 0 });

export const defaultText = (content = 'Ton texte ici'): TextStyle => ({
  content,
  fontFamily: 'Inter',
  fontSize: 72,
  color: '#ffffff',
  bold: true,
  italic: false,
  uppercase: false,
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.15,
  strokeColor: '#000000',
  strokeWidth: 0,
  shadow: 0.4,
  shadowColor: '#000000',
  bgColor: '#000000',
  bgOpacity: 0,
  bgPadding: 24,
  bgRadius: 12,
});

export function makeTrack(kind: TrackKind, index: number): Track {
  return {
    id: uid('t_'),
    kind,
    name: kind === 'video' ? `Vidéo ${index}` : `Audio ${index}`,
    muted: false,
    hidden: false,
    locked: false,
  };
}

export function makeClip(type: ClipType, trackId: string, start: number, duration: number, asset?: Asset): Clip {
  const names: Record<ClipType, string> = {
    video: 'Vidéo',
    image: 'Image',
    audio: 'Audio',
    text: 'Texte',
    adjust: "Calque d'ajustement",
    drawing: 'Dessin',
  };
  return {
    id: uid('c_'),
    trackId,
    type,
    assetId: asset?.id ?? null,
    name: asset?.name ?? names[type],
    start,
    duration,
    inPoint: 0,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
    fit: 'contain',
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    blend: 'normal',
    bgBlur: false,
    color: defaultColor(),
    filterName: null,
    effects: defaultEffects(),
    fx: [],
    mask: defaultMask(),
    chroma: { enabled: false, color: '#00ff00', similarity: 0.35, smoothness: 0.1, spill: 0.3 },
    anim: defaultAnim(),
    transition: null,
    keyframes: {},
    text: type === 'text' ? defaultText() : null,
    hold: false,
    audioFx: defaultAudioFx(),
    speedCurve: null,
    speedCurveName: null,
    reverse: false,
    linkId: null,
    groupId: null,
    segment: { enabled: false, threshold: 0.5, feather: 0.15 },
    motion: null,
    drawing: type === 'drawing' ? { strokes: [], reveal: 'none', revealDuration: 2 } : null,
    face: null,
    vr: asset?.is360 && (type === 'video' || type === 'image') ? defaultVr(asset.dualFisheye) : null,
    placeholder: null,
  };
}

export const defaultFace = (): FaceFx => ({
  lens: null, amount: 1, smooth: 0, glow: 0, eyes: 0, slim: 0, chin: 0, nose: 0, mouth: 0, smile: 0, head: 0,
  lips: 0, lipColor: '#c2185b', blush: 0, blushColor: '#ff6f91', shadow: 0, shadowColor: '#7b4b94',
});

export const defaultVr = (dual = false): Vr360 => ({
  enabled: true, source: dual ? 'dfisheye' : 'equirect', yaw: 0, pitch: 0, roll: 0, fov: 80, planet: 0, lensFov: 200,
});

export const defaultAudioFx = (): AudioFx => ({
  eqLow: 0, eqMid: 0, eqHigh: 0, denoise: 0, voice: false, compressor: 0, pitch: 0, echo: 0, reverb: 0,
});

export const defaultMask = (): Mask => ({
  type: 'none',
  x: 0,
  y: 0,
  w: 0.6,
  h: 0.6,
  rotation: 0,
  feather: 0.05,
  roundness: 0,
  invert: false,
});

export const defaultAnim = (): ClipAnim => ({
  inType: 'none',
  inDuration: 0.5,
  outType: 'none',
  outDuration: 0.5,
  loopType: 'none',
  loopSpeed: 1,
  loopAmount: 1,
});

/** Complète un clip enregistré par une ancienne version avec les nouveaux champs. */
export function upgradeClip(c: Clip): Clip {
  const base = makeClip(c.type, c.trackId, c.start, c.duration);
  return {
    ...base,
    ...c,
    fx: c.fx ?? [],
    mask: { ...defaultMask(), ...(c.mask ?? {}) },
    anim: { ...defaultAnim(), ...(c.anim ?? {}) },
    color: { ...defaultColor(), ...c.color },
    effects: { ...defaultEffects(), ...c.effects },
    hold: c.hold ?? false,
    audioFx: { ...defaultAudioFx(), ...(c.audioFx ?? {}) },
    speedCurve: c.speedCurve ?? null,
    speedCurveName: c.speedCurveName ?? null,
    reverse: c.reverse ?? false,
    linkId: c.linkId ?? null,
    groupId: c.groupId ?? null,
    segment: c.segment ?? { enabled: false, threshold: 0.5, feather: 0.15 },
    motion: c.motion ?? null,
  };
}

export const RATIOS = [
  { id: '16:9', label: '16:9 · YouTube', w: 1920, h: 1080 },
  { id: '9:16', label: '9:16 · TikTok / Reels / Shorts', w: 1080, h: 1920 },
  { id: '1:1', label: '1:1 · Carré', w: 1080, h: 1080 },
  { id: '4:5', label: '4:5 · Post Instagram', w: 1080, h: 1350 },
  { id: '21:9', label: '21:9 · Cinéma', w: 2560, h: 1080 },
  { id: '4:3', label: '4:3 · Rétro', w: 1440, h: 1080 },
];

export function makeProject(name = 'Mon vlog'): Project {
  const now = Date.now();
  const v2 = makeTrack('video', 2);
  const v1 = makeTrack('video', 1);
  const a1 = makeTrack('audio', 1);
  const a2 = makeTrack('audio', 2);
  return {
    id: uid('p_'),
    name,
    width: 1920,
    height: 1080,
    fps: 30,
    background: '#000000',
    // Ordre d'affichage : la piste du haut est dessinée par-dessus les autres.
    tracks: [v2, v1, a1, a2],
    clips: [],
    assets: [],
    markers: [],
    createdAt: now,
    updatedAt: now,
  };
}
