// Modèle de données d'un projet de montage.
// Tout ce qui est ici est sérialisable en JSON (sauvegarde, annuler/rétablir).

export type AssetKind = 'video' | 'audio' | 'image' | 'lut';

export interface Asset {
  id: string;
  name: string;
  kind: AssetKind;
  /** Durée en secondes (0 pour les images et les LUT). */
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  size: number;
  mime: string;
}

export type TrackKind = 'video' | 'audio';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
}

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'adjust';

export type AnimProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export const ANIM_PROPS: AnimProp[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'];

export type Easing = 'linear' | 'ease' | 'hold';

export interface Keyframe {
  /** Temps local au clip (secondes depuis le début du clip). */
  t: number;
  v: number;
  ease: Easing;
}

export interface Transform {
  /** Décalage horizontal en fraction de la largeur de sortie (0 = centré). */
  x: number;
  /** Décalage vertical en fraction de la hauteur de sortie (0 = centré). */
  y: number;
  scale: number;
  /** Degrés. */
  rotation: number;
  opacity: number;
  flipH: boolean;
  flipV: boolean;
}

export interface ColorParams {
  exposure: number; // -2..2
  contrast: number; // -1..1
  saturation: number; // -1..1
  vibrance: number; // -1..1
  temperature: number; // -1..1
  tint: number; // -1..1
  highlights: number; // -1..1
  shadows: number; // -1..1
  hue: number; // -180..180
  fade: number; // 0..1
  splitShadow: string; // couleur hex
  splitHighlight: string; // couleur hex
  splitAmount: number; // 0..1
  lutId: string | null;
  lutAmount: number; // 0..1
}

export interface EffectParams {
  blur: number; // 0..1
  vignette: number; // 0..1
  grain: number; // 0..1
  sharpen: number; // 0..1
}

export interface ChromaKey {
  enabled: boolean;
  color: string;
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spill: number; // 0..1
}

export interface Crop {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type AnimType =
  | 'none'
  | 'fade'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'pop'
  | 'spin'
  | 'blur'
  | 'typewriter';

export interface ClipAnim {
  inType: AnimType;
  inDuration: number;
  outType: AnimType;
  outDuration: number;
}

export type TransitionType =
  | 'none'
  | 'dissolve'
  | 'dip-black'
  | 'dip-white'
  | 'push-left'
  | 'push-right'
  | 'push-up'
  | 'push-down'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down'
  | 'zoom'
  | 'blur'
  | 'spin';

export interface Transition {
  type: TransitionType;
  duration: number;
}

export type BlendMode = 'normal' | 'screen' | 'multiply' | 'add' | 'lighten' | 'darken';
export type FitMode = 'contain' | 'cover' | 'fill';

export interface TextStyle {
  content: string;
  fontFamily: string;
  /** Taille en px pour une sortie de référence de 1080 px (côté le plus court). */
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  strokeColor: string;
  strokeWidth: number;
  shadow: number; // 0..1
  shadowColor: string;
  bgColor: string;
  bgOpacity: number; // 0..1
  bgPadding: number;
  bgRadius: number;
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  assetId: string | null;
  name: string;
  /** Position sur la timeline (secondes). */
  start: number;
  /** Durée sur la timeline (secondes). */
  duration: number;
  /** Point d'entrée dans le média source (secondes). */
  inPoint: number;
  speed: number;
  volume: number; // 0..2
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
  transform: Transform;
  fit: FitMode;
  crop: Crop;
  blend: BlendMode;
  bgBlur: boolean;
  color: ColorParams;
  filterName: string | null;
  effects: EffectParams;
  chroma: ChromaKey;
  anim: ClipAnim;
  /** Transition depuis le clip précédent (collé) sur la même piste. */
  transition: Transition | null;
  keyframes: Partial<Record<AnimProp, Keyframe[]>>;
  text: TextStyle | null;
}

export interface Marker {
  id: string;
  t: number;
  label: string;
  color: string;
}

export interface Project {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  background: string;
  tracks: Track[];
  clips: Clip[];
  assets: Asset[];
  markers: Marker[];
  createdAt: number;
  updatedAt: number;
}
