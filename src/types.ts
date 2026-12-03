// Modèle de données d'un projet de montage.
// Tout ce qui est ici est sérialisable en JSON (sauvegarde, annuler/rétablir).

export type AssetKind = 'video' | 'audio' | 'image' | 'lut' | 'font';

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
  /** Vidéo ou photo 360° (détectée à l'import). */
  is360?: boolean;
  /** Fichier brut Insta360 (.insv / .insp) : deux objectifs fisheye. */
  dualFisheye?: boolean;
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

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'adjust' | 'drawing';

/** Pinceaux de l'outil Dessin (Apple Pencil, stylet, doigt ou souris). */
export type BrushId = 'pen' | 'marker' | 'highlighter' | 'neon' | 'pencil' | 'brush' | 'airbrush' | 'calligraphy' | 'eraser';

/** Un trait : points à plat [x, y, pression, inclinaison, …] (x, y en fraction de l'image). */
export interface Stroke {
  brush: BrushId;
  color: string;
  /** Épaisseur en pixels pour une image de 1080 px de haut. */
  size: number;
  opacity: number;
  /** Graine du grain (crayon, pinceau) pour un rendu identique à l'export. */
  seed: number;
  pts: number[];
}

export interface Drawing {
  strokes: Stroke[];
  /** 'draw' : le dessin se trace progressivement (écriture animée). */
  reveal: 'none' | 'draw';
  revealDuration: number;
}

/** Filtre visage façon Snapchat : effet (oreilles, lunettes, arc-en-ciel…) + retouche du visage. */
export interface FaceFx {
  /** Effet visage choisi, ou null. */
  lens: string | null;
  /** Taille / intensité de l'effet (0..2). */
  amount: number;
  /** Lisser la peau 0..1. */
  smooth: number;
  /** Teint lumineux 0..1. */
  glow: number;
  /** Déformations -1..1 (0 = visage d'origine). */
  eyes: number;
  slim: number;
  chin: number;
  nose: number;
  mouth: number;
  smile: number;
  head: number;
  /** Maquillage 0..1 et couleurs. */
  lips: number;
  lipColor: string;
  blush: number;
  blushColor: string;
  shadow: number;
  shadowColor: string;
}

/** Vidéo ou photo 360° (Insta360, GoPro Max…) recadrée comme dans l'appli de la caméra. */
export interface Vr360 {
  enabled: boolean;
  /** 'equirect' : vidéo 360 exportée (2:1) ; 'dfisheye' : fichier brut à deux objectifs. */
  source: 'equirect' | 'dfisheye';
  /** Direction du regard, en degrés. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Champ de vision en degrés. */
  fov: number;
  /** 0 = vue normale, 1 = petite planète (projection stéréographique). */
  planet: number;
  /** Fichier brut : angle de chaque objectif (degrés). */
  lensFov: number;
}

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
  /** Roues chromatiques : ombres (lift), tons moyens (gamma), hautes lumières (gain). x/y = couleur, l = luminosité. */
  wheels: { lift: Wheel; gamma: Wheel; gain: Wheel };
  /** Courbes : points (x, y) entre 0 et 1, pour la luminosité et chaque canal. */
  curves: { master: [number, number][]; r: [number, number][]; g: [number, number][]; b: [number, number][] };
  /** Correspondance avec un autre plan (gain et décalage par canal). */
  match: { gain: [number, number, number]; offset: [number, number, number] } | null;
}

export interface Wheel {
  x: number;
  y: number;
  l: number;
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
  | 'typewriter'
  | 'drop'
  | 'rise'
  | 'flip-x'
  | 'flip-y'
  | 'stretch'
  | 'squeeze'
  | 'swing'
  | 'rotate-in'
  | 'blur-zoom'
  | 'wipe-right'
  | 'wipe-left'
  | 'wipe-up'
  | 'wipe-down'
  | 'shake-in'
  | 'flash'
  | 'letters-fade'
  | 'letters-rise'
  | 'letters-pop'
  | 'letters-drop'
  | 'letters-blur'
  | 'words-fade';

export type LoopType =
  | 'none'
  | 'pulse'
  | 'heartbeat'
  | 'float'
  | 'swing'
  | 'shake'
  | 'spin'
  | 'wobble'
  | 'bounce'
  | 'flicker'
  | 'zoom-loop'
  | 'drift'
  | 'wave-letters'
  | 'rainbow';

export interface ClipAnim {
  inType: AnimType;
  inDuration: number;
  outType: AnimType;
  outDuration: number;
  loopType: LoopType;
  /** Cycles par seconde. */
  loopSpeed: number;
  /** Intensité 0..2. */
  loopAmount: number;
}

/** Transitions « classiques » intégrées ; les autres sont des transitions GL, préfixées par « gl: ». */
export type ClassicTransition =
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

export type TransitionType = ClassicTransition | `gl:${string}`;

export type ParamValue = number | boolean | number[];

export interface Transition {
  type: TransitionType;
  duration: number;
  params?: Record<string, ParamValue>;
}

/** Effet vidéo empilable (flou de mouvement, glitch, VHS, néon…). */
export interface EffectInstance {
  id: string;
  type: string;
  enabled: boolean;
  params: Record<string, number>;
}

export type MaskType = 'none' | 'rect' | 'ellipse' | 'linear' | 'mirror' | 'star' | 'heart';

export interface Mask {
  type: MaskType;
  /** Centre du masque, relatif au clip (-0.5..0.5). */
  x: number;
  y: number;
  /** Taille relative au clip (0..1.5). */
  w: number;
  h: number;
  rotation: number;
  feather: number;
  roundness: number;
  invert: boolean;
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

/** Traitement du son d'un clip. */
export interface AudioFx {
  /** Égaliseur 3 bandes, en dB (-12..12). */
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  /** Réduction de bruit 0..1 (filtres + porte de bruit). */
  denoise: number;
  /** Préréglage « voix claire » (coupe les graves, présence, compression douce). */
  voice: boolean;
  /** Compression 0..1. */
  compressor: number;
  /** Hauteur en demi-tons (-12..12) : voix grave / aiguë. */
  pitch: number;
  echo: number;
  reverb: number;
}

/** Courbe de vitesse : points (position 0..1 dans le clip, vitesse). */
export interface SpeedPoint {
  x: number;
  v: number;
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
  /** Pile d'effets vidéo, appliqués dans l'ordre. */
  fx: EffectInstance[];
  mask: Mask;
  chroma: ChromaKey;
  anim: ClipAnim;
  /** Transition depuis le clip précédent (collé) sur la même piste. */
  transition: Transition | null;
  /** Images clés : position/échelle… (x, y, scale…) et tout réglage numérique (« color.exposure », « mask.x », « fx.<id>.<param> »). */
  keyframes: Partial<Record<string, Keyframe[]>>;
  text: TextStyle | null;
  /** Arrêt sur image : la vidéo reste figée sur son point d'entrée. */
  hold: boolean;
  audioFx: AudioFx;
  /** Courbe de vitesse (rampes). Si présente, remplace la vitesse constante. */
  speedCurve: SpeedPoint[] | null;
  speedCurveName: string | null;
  /** Lecture à l'envers. */
  reverse: boolean;
  /** Clips liés (ex. vidéo et son détaché) : ils bougent ensemble. */
  linkId: string | null;
  /** Groupe : sélectionner un clip sélectionne tout le groupe. */
  groupId: string | null;
  /** Détourage IA (sans fond vert). */
  segment: { enabled: boolean; threshold: number; feather: number };
  /** Rôle particulier (ex. sous-titre généré automatiquement). */
  role?: 'caption';
  /** Correction de mouvement (stabilisation) : décalages par image. */
  motion: { fps: number; dx: number[]; dy: number[]; zoom: number } | null;
  /** Dessin à main levée (clips de type 'drawing'). */
  drawing?: Drawing | null;
  /** Filtre visage (effet animé + retouche). */
  face?: FaceFx | null;
  /** Recadrage d'une vidéo 360°. */
  vr?: Vr360 | null;
  /** Case vide d'un modèle : à remplacer par une vidéo ou une photo. */
  placeholder?: { label: string } | null;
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
  /** Mode magnétique : la piste principale se referme automatiquement. */
  magnetic?: boolean;
  /** Crédits à citer (sons sous licence Creative Commons…). */
  credits?: string[];
  createdAt: number;
  updatedAt: number;
}
