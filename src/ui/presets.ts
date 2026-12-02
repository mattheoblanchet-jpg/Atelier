// Préréglages : filtres couleur, styles de texte, transitions, animations.

import type { AnimType, ColorParams, TextStyle, TransitionType } from '../types';

export interface FilterPreset {
  id: string;
  name: string;
  swatch: string;
  color: Partial<ColorParams>;
  effects?: { vignette?: number; grain?: number };
}

export const FILTERS: FilterPreset[] = [
  { id: 'none', name: 'Original', swatch: 'linear-gradient(135deg,#888,#ccc)', color: {} },
  { id: 'vivid', name: 'Éclatant', swatch: 'linear-gradient(135deg,#ff3d6e,#ffd23f)', color: { saturation: 0.3, vibrance: 0.35, contrast: 0.12 } },
  { id: 'cine', name: 'Ciné', swatch: 'linear-gradient(135deg,#0f4c5c,#e36414)', color: { contrast: 0.18, saturation: -0.1, splitShadow: '#1a7f8e', splitHighlight: '#ff9a3c', splitAmount: 0.55, highlights: -0.2 }, effects: { vignette: 0.35 } },
  { id: 'warm', name: 'Doré', swatch: 'linear-gradient(135deg,#f6a443,#ffe29a)', color: { temperature: 0.45, vibrance: 0.15, highlights: -0.1, shadows: 0.1 } },
  { id: 'cool', name: 'Froid', swatch: 'linear-gradient(135deg,#3a7bd5,#a8e0ff)', color: { temperature: -0.45, tint: 0.05, contrast: 0.08 } },
  { id: 'vintage', name: 'Vintage', swatch: 'linear-gradient(135deg,#a67c52,#e8d5b0)', color: { fade: 0.6, saturation: -0.3, temperature: 0.25, contrast: -0.1, splitHighlight: '#ffd59e', splitAmount: 0.3 }, effects: { grain: 0.35, vignette: 0.4 } },
  { id: 'bw', name: 'Noir & blanc', swatch: 'linear-gradient(135deg,#111,#eee)', color: { saturation: -1, contrast: 0.25 } },
  { id: 'noir', name: 'Film noir', swatch: 'linear-gradient(135deg,#000,#777)', color: { saturation: -1, contrast: 0.5, exposure: -0.2, highlights: 0.15 }, effects: { vignette: 0.6, grain: 0.3 } },
  { id: 'fade', name: 'Mat', swatch: 'linear-gradient(135deg,#9fa4c4,#e3e6f5)', color: { fade: 0.8, contrast: -0.15, saturation: -0.15 } },
  { id: 'teal', name: 'Teal & Orange', swatch: 'linear-gradient(135deg,#008080,#ff8c42)', color: { splitShadow: '#008a8a', splitHighlight: '#ff8c42', splitAmount: 0.85, contrast: 0.15, saturation: 0.1 } },
  { id: 'summer', name: 'Été', swatch: 'linear-gradient(135deg,#ff9966,#ff5e62)', color: { exposure: 0.15, temperature: 0.3, saturation: 0.2, shadows: 0.15 } },
  { id: 'night', name: 'Nuit', swatch: 'linear-gradient(135deg,#141e30,#243b55)', color: { exposure: -0.35, temperature: -0.5, saturation: -0.2, contrast: 0.2 }, effects: { vignette: 0.5 } },
  { id: 'pastel', name: 'Pastel', swatch: 'linear-gradient(135deg,#fbc2eb,#a6c1ee)', color: { exposure: 0.2, contrast: -0.2, saturation: -0.15, fade: 0.35, tint: -0.15 } },
  { id: 'drama', name: 'Dramatique', swatch: 'linear-gradient(135deg,#232526,#b33939)', color: { contrast: 0.45, highlights: -0.35, shadows: -0.2, vibrance: 0.2, saturation: -0.05 }, effects: { vignette: 0.45 } },
  { id: 'retro', name: 'Rétro 70', swatch: 'linear-gradient(135deg,#c06c84,#f8b195)', color: { hue: 8, temperature: 0.35, fade: 0.45, saturation: 0.05, splitShadow: '#6c5b7b', splitAmount: 0.4 }, effects: { grain: 0.45 } },
  { id: 'cyber', name: 'Néon', swatch: 'linear-gradient(135deg,#ff00cc,#3333ff)', color: { splitShadow: '#3a00ff', splitHighlight: '#ff2bd6', splitAmount: 0.8, contrast: 0.25, saturation: 0.3 } },
];

export interface TextPreset {
  id: string;
  name: string;
  style: Partial<TextStyle>;
  anim?: { inType: AnimType; outType: AnimType; inDuration?: number; outDuration?: number };
  y?: number;
}

export const TEXT_PRESETS: TextPreset[] = [
  { id: 'title', name: 'Titre', style: { content: 'MON VLOG', fontFamily: 'Bebas Neue', fontSize: 160, bold: false, letterSpacing: 6 }, anim: { inType: 'zoom-in', outType: 'fade' } },
  { id: 'subtitle', name: 'Sous-titre', style: { content: 'Sous-titre', fontFamily: 'Inter', fontSize: 54, bold: true, bgOpacity: 0.55, bgColor: '#000000', shadow: 0 }, y: 0.36 },
  { id: 'lower', name: 'Bandeau', style: { content: 'Prénom Nom\nlieu · date', fontFamily: 'Montserrat', fontSize: 46, align: 'left', bgOpacity: 0.85, bgColor: '#ff5a5f', bgRadius: 8, shadow: 0 }, anim: { inType: 'slide-left', outType: 'slide-left' }, y: 0.3 },
  { id: 'typewriter', name: 'Machine à écrire', style: { content: 'Il était une fois…', fontFamily: 'Roboto Mono', fontSize: 64, bold: false }, anim: { inType: 'typewriter', outType: 'fade', inDuration: 1.5 } },
  { id: 'outline', name: 'Contour', style: { content: 'WOW', fontFamily: 'Anton', fontSize: 180, color: '#ffe14d', strokeWidth: 6, strokeColor: '#000000', bold: false }, anim: { inType: 'pop', outType: 'zoom-out' } },
  { id: 'handwritten', name: 'Manuscrit', style: { content: 'Souvenirs ✨', fontFamily: 'Caveat', fontSize: 120, bold: true, shadow: 0.6 }, anim: { inType: 'fade', outType: 'fade' } },
  { id: 'elegant', name: 'Élégant', style: { content: 'Chapitre 1', fontFamily: 'Playfair Display', fontSize: 96, italic: true, bold: false, letterSpacing: 2 }, anim: { inType: 'blur', outType: 'blur' } },
  { id: 'neon', name: 'Néon', style: { content: 'NEON', fontFamily: 'Permanent Marker', fontSize: 140, color: '#ffffff', shadow: 1, shadowColor: '#ff2bd6', bold: false }, anim: { inType: 'pop', outType: 'fade' } },
  { id: 'caption', name: 'Légende TikTok', style: { content: 'quand tu réalises que…', fontFamily: 'Montserrat', fontSize: 60, color: '#000000', bgColor: '#ffffff', bgOpacity: 1, bgRadius: 14, shadow: 0 }, y: -0.25 },
];

export const TRANSITIONS: { id: TransitionType; name: string; icon: string }[] = [
  { id: 'dissolve', name: 'Fondu enchaîné', icon: '◐' },
  { id: 'dip-black', name: 'Fondu au noir', icon: '●' },
  { id: 'dip-white', name: 'Fondu au blanc', icon: '○' },
  { id: 'push-left', name: 'Pousser ←', icon: '⇐' },
  { id: 'push-right', name: 'Pousser →', icon: '⇒' },
  { id: 'push-up', name: 'Pousser ↑', icon: '⇑' },
  { id: 'push-down', name: 'Pousser ↓', icon: '⇓' },
  { id: 'wipe-left', name: 'Volet ←', icon: '◧' },
  { id: 'wipe-right', name: 'Volet →', icon: '◨' },
  { id: 'wipe-up', name: 'Volet ↑', icon: '⬒' },
  { id: 'wipe-down', name: 'Volet ↓', icon: '⬓' },
  { id: 'zoom', name: 'Zoom', icon: '⊕' },
  { id: 'blur', name: 'Flou', icon: '≋' },
  { id: 'spin', name: 'Rotation', icon: '↻' },
];

export const ANIMS: { id: AnimType; name: string }[] = [
  { id: 'none', name: 'Aucune' },
  { id: 'fade', name: 'Fondu' },
  { id: 'slide-left', name: 'Glisser (gauche)' },
  { id: 'slide-right', name: 'Glisser (droite)' },
  { id: 'slide-up', name: 'Glisser (haut)' },
  { id: 'slide-down', name: 'Glisser (bas)' },
  { id: 'zoom-in', name: 'Zoom avant' },
  { id: 'zoom-out', name: 'Zoom arrière' },
  { id: 'pop', name: 'Pop' },
  { id: 'spin', name: 'Tourbillon' },
  { id: 'blur', name: 'Flou' },
  { id: 'typewriter', name: 'Machine à écrire (texte)' },
];
