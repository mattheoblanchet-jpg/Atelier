// Préréglages : filtres couleur, styles de texte, transitions classiques, animations, stickers.

import type { AnimType, ClassicTransition, ColorParams, LoopType, TextStyle } from '../types';

export interface FilterPreset {
  id: string;
  name: string;
  cat: string;
  swatch: string;
  color: Partial<ColorParams>;
  effects?: { vignette?: number; grain?: number };
}

type C = Partial<ColorParams>;
const F = (id: string, name: string, cat: string, a: string, b: string, color: C, effects?: { vignette?: number; grain?: number }): FilterPreset => ({
  id, name, cat, swatch: `linear-gradient(135deg,${a},${b})`, color, effects,
});

export const FILTER_CATEGORIES = ['Populaires', 'Ciné', 'Film', 'Vintage', 'Portrait', 'Paysage', 'Nourriture', 'Nuit', 'Noir & blanc', 'Saisons', 'Pop', 'Doux'];

export const FILTERS: FilterPreset[] = [
  F('none', 'Original', 'Populaires', '#888', '#ccc', {}),
  // Populaires
  F('vivid', 'Éclatant', 'Populaires', '#ff3d6e', '#ffd23f', { saturation: 0.3, vibrance: 0.35, contrast: 0.12 }),
  F('clear', 'Clair', 'Populaires', '#e0f7ff', '#ffffff', { exposure: 0.2, contrast: 0.08, vibrance: 0.15, shadows: 0.15 }),
  F('crisp', 'Net', 'Populaires', '#5ec8ff', '#ffe08a', { contrast: 0.25, vibrance: 0.25, highlights: -0.15, shadows: 0.1 }),
  F('warm', 'Doré', 'Populaires', '#f6a443', '#ffe29a', { temperature: 0.45, vibrance: 0.15, highlights: -0.1, shadows: 0.1 }),
  F('cool', 'Froid', 'Populaires', '#3a7bd5', '#a8e0ff', { temperature: -0.45, tint: 0.05, contrast: 0.08 }),
  F('teal', 'Teal & Orange', 'Populaires', '#008080', '#ff8c42', { splitShadow: '#008a8a', splitHighlight: '#ff8c42', splitAmount: 0.85, contrast: 0.15, saturation: 0.1 }),
  F('fade', 'Mat', 'Populaires', '#9fa4c4', '#e3e6f5', { fade: 0.8, contrast: -0.15, saturation: -0.15 }),
  F('drama', 'Dramatique', 'Populaires', '#232526', '#b33939', { contrast: 0.45, highlights: -0.35, shadows: -0.2, vibrance: 0.2, saturation: -0.05 }, { vignette: 0.45 }),
  F('vlog', 'Vlog', 'Populaires', '#ffb88c', '#de6262', { exposure: 0.1, temperature: 0.15, vibrance: 0.25, contrast: 0.1, fade: 0.15 }),
  F('insta', 'Insta', 'Populaires', '#f093fb', '#f5576c', { contrast: 0.1, saturation: 0.15, splitHighlight: '#ffd0a8', splitShadow: '#5a6fd8', splitAmount: 0.35, fade: 0.2 }),
  // Ciné
  F('cine', 'Ciné', 'Ciné', '#0f4c5c', '#e36414', { contrast: 0.18, saturation: -0.1, splitShadow: '#1a7f8e', splitHighlight: '#ff9a3c', splitAmount: 0.55, highlights: -0.2 }, { vignette: 0.35 }),
  F('blockbuster', 'Blockbuster', 'Ciné', '#00334d', '#ff9933', { contrast: 0.3, splitShadow: '#004d66', splitHighlight: '#ffa040', splitAmount: 0.9, saturation: 0.05, highlights: -0.25 }, { vignette: 0.3 }),
  F('matrix', 'Matrice', 'Ciné', '#002b00', '#7cff7c', { tint: -0.6, saturation: -0.3, contrast: 0.3, splitShadow: '#0a3d0a', splitAmount: 0.5 }, { vignette: 0.4 }),
  F('desert', 'Désert', 'Ciné', '#c2702b', '#f7d9a6', { temperature: 0.6, saturation: -0.15, contrast: 0.2, fade: 0.2 }, { grain: 0.2 }),
  F('arctic', 'Arctique', 'Ciné', '#1f3b57', '#d6ecff', { temperature: -0.6, saturation: -0.35, contrast: 0.15, exposure: 0.1 }),
  F('thriller', 'Thriller', 'Ciné', '#0b1a26', '#4d6b80', { temperature: -0.3, saturation: -0.45, contrast: 0.35, exposure: -0.2, tint: -0.1 }, { vignette: 0.55 }),
  F('western', 'Western', 'Ciné', '#5c3a1e', '#e0b070', { temperature: 0.5, saturation: -0.25, contrast: 0.3, fade: 0.15, splitHighlight: '#ffcf8a', splitAmount: 0.4 }, { grain: 0.3, vignette: 0.4 }),
  F('scifi', 'Science-fiction', 'Ciné', '#0a1f44', '#29c7ff', { temperature: -0.35, contrast: 0.25, splitShadow: '#102a5c', splitHighlight: '#7fe7ff', splitAmount: 0.6 }),
  F('noir-color', 'Polar', 'Ciné', '#1a1a1a', '#8a6f4d', { saturation: -0.6, contrast: 0.4, temperature: 0.15, exposure: -0.1 }, { vignette: 0.6 }),
  F('dreamy-cine', 'Rêverie', 'Ciné', '#4b3f72', '#ffb6c1', { fade: 0.4, highlights: 0.15, splitShadow: '#5c4d8a', splitHighlight: '#ffc9d6', splitAmount: 0.5, contrast: -0.1 }),
  F('wes', 'Pastel symétrique', 'Ciné', '#f7c6a3', '#9ad0c2', { saturation: 0.1, fade: 0.35, temperature: 0.15, tint: -0.1, contrast: -0.05 }),
  F('cyberpunk', 'Cyberpunk', 'Ciné', '#2b0040', '#00e5ff', { splitShadow: '#7a00ff', splitHighlight: '#00f0ff', splitAmount: 0.85, contrast: 0.3, saturation: 0.25 }),
  // Film
  F('portra', 'Portra', 'Film', '#e8b49a', '#f6e3c6', { temperature: 0.2, saturation: -0.1, fade: 0.25, contrast: -0.05, splitHighlight: '#ffd7b0', splitAmount: 0.3 }, { grain: 0.25 }),
  F('ektar', 'Ektar', 'Film', '#d6452b', '#ffcf3f', { saturation: 0.35, contrast: 0.2, temperature: 0.1 }, { grain: 0.2 }),
  F('velvia', 'Velvia', 'Film', '#007f5f', '#f9c74f', { saturation: 0.5, vibrance: 0.2, contrast: 0.25, shadows: -0.1 }, { grain: 0.15 }),
  F('fuji', 'Fuji', 'Film', '#3a7d44', '#c3e8bd', { tint: -0.15, saturation: 0.05, contrast: 0.1, splitShadow: '#2d6a4f', splitAmount: 0.3 }, { grain: 0.2 }),
  F('cinestill', 'Cinestill', 'Film', '#c1121f', '#669bbc', { temperature: -0.15, contrast: 0.15, splitHighlight: '#ff6b6b', splitShadow: '#264653', splitAmount: 0.45 }, { grain: 0.3 }),
  F('trix', 'Tri-X', 'Film', '#111', '#ddd', { saturation: -1, contrast: 0.45, fade: 0.1 }, { grain: 0.5 }),
  F('superia', 'Superia', 'Film', '#5a9367', '#f2e8cf', { tint: -0.1, saturation: 0.1, fade: 0.2, temperature: 0.05 }, { grain: 0.25 }),
  F('gold200', 'Gold 200', 'Film', '#e09f3e', '#fff3b0', { temperature: 0.35, saturation: 0.1, fade: 0.15, highlights: -0.1 }, { grain: 0.3 }),
  F('polaroid-f', 'Polaroïd', 'Film', '#d4a373', '#faedcd', { fade: 0.45, temperature: 0.2, saturation: -0.15, contrast: -0.1, splitShadow: '#4a6670', splitAmount: 0.35 }, { vignette: 0.3 }),
  F('instax', 'Instax', 'Film', '#ffafcc', '#bde0fe', { exposure: 0.2, fade: 0.3, saturation: -0.05, tint: 0.1 }),
  F('slide', 'Diapositive', 'Film', '#023e8a', '#ffb703', { contrast: 0.35, saturation: 0.3, shadows: -0.15 }, { vignette: 0.25 }),
  // Vintage
  F('vintage', 'Vintage', 'Vintage', '#a67c52', '#e8d5b0', { fade: 0.6, saturation: -0.3, temperature: 0.25, contrast: -0.1, splitHighlight: '#ffd59e', splitAmount: 0.3 }, { grain: 0.35, vignette: 0.4 }),
  F('retro', 'Rétro 70', 'Vintage', '#c06c84', '#f8b195', { hue: 8, temperature: 0.35, fade: 0.45, saturation: 0.05, splitShadow: '#6c5b7b', splitAmount: 0.4 }, { grain: 0.45 }),
  F('eighties', 'Années 80', 'Vintage', '#ff006e', '#3a86ff', { splitShadow: '#3a0ca3', splitHighlight: '#ff4d9d', splitAmount: 0.6, saturation: 0.2, fade: 0.2 }, { grain: 0.2 }),
  F('nineties', 'Années 90', 'Vintage', '#8ecae6', '#ffb703', { fade: 0.3, saturation: 0.1, contrast: 0.05, temperature: 0.1, tint: 0.05 }, { grain: 0.3 }),
  F('sepia', 'Sépia', 'Vintage', '#704214', '#e8c99b', { saturation: -0.75, temperature: 0.6, fade: 0.25, contrast: 0.05 }, { grain: 0.3, vignette: 0.35 }),
  F('faded-photo', 'Photo jaunie', 'Vintage', '#b5838d', '#ffe5d9', { fade: 0.7, saturation: -0.35, temperature: 0.4, exposure: 0.1 }, { grain: 0.4, vignette: 0.5 }),
  F('kodachrome', 'Kodachrome', 'Vintage', '#9b2226', '#ee9b00', { saturation: 0.3, contrast: 0.25, temperature: 0.15, shadows: -0.1 }, { grain: 0.25 }),
  F('lomo', 'Lomo', 'Vintage', '#6a040f', '#ffba08', { saturation: 0.4, contrast: 0.35, tint: 0.1 }, { vignette: 0.8 }),
  F('cross', 'Traitement croisé', 'Vintage', '#06d6a0', '#ffd166', { tint: -0.3, temperature: 0.2, contrast: 0.2, saturation: 0.15 }),
  F('vhs-color', 'Cassette', 'Vintage', '#5f0f40', '#0f4c5c', { saturation: 0.2, fade: 0.3, tint: 0.15, contrast: -0.05 }, { grain: 0.5 }),
  F('old-tv', 'Vieille télé', 'Vintage', '#4a4e69', '#c9ada7', { saturation: -0.5, fade: 0.35, contrast: 0.1 }, { grain: 0.6, vignette: 0.6 }),
  // Portrait
  F('skin', 'Peau douce', 'Portrait', '#f4a261', '#ffe8d6', { exposure: 0.1, highlights: -0.1, shadows: 0.2, temperature: 0.12, saturation: -0.05, fade: 0.1 }),
  F('glow-p', 'Lumineux', 'Portrait', '#ffd6e0', '#fffffc', { exposure: 0.25, contrast: -0.1, shadows: 0.25, fade: 0.15, tint: 0.05 }),
  F('bronze', 'Bronzé', 'Portrait', '#b5651d', '#f4c28f', { temperature: 0.4, saturation: 0.1, contrast: 0.15, tint: 0.05 }),
  F('porcelain', 'Porcelaine', 'Portrait', '#e5e5e5', '#ffffff', { exposure: 0.25, saturation: -0.3, temperature: -0.1, contrast: -0.05 }),
  F('rosy', 'Joues rosées', 'Portrait', '#ff8fab', '#ffe5ec', { tint: 0.2, temperature: 0.1, exposure: 0.1, fade: 0.1 }),
  F('editorial', 'Éditorial', 'Portrait', '#2b2d42', '#edf2f4', { contrast: 0.25, saturation: -0.25, highlights: -0.15, shadows: 0.05 }, { vignette: 0.25 }),
  F('golden-hour', 'Heure dorée', 'Portrait', '#f77f00', '#fcbf49', { temperature: 0.55, exposure: 0.1, highlights: -0.1, vibrance: 0.2, splitHighlight: '#ffcf70', splitAmount: 0.3 }),
  F('studio', 'Studio', 'Portrait', '#adb5bd', '#f8f9fa', { contrast: 0.15, shadows: 0.15, highlights: -0.1, vibrance: 0.1 }),
  // Paysage
  F('landscape', 'Paysage', 'Paysage', '#2a9d8f', '#e9c46a', { vibrance: 0.4, contrast: 0.15, highlights: -0.25, shadows: 0.1 }),
  F('green', 'Verdure', 'Paysage', '#2d6a4f', '#95d5b2', { vibrance: 0.3, tint: -0.15, saturation: 0.1 }),
  F('ocean', 'Océan', 'Paysage', '#0077b6', '#90e0ef', { temperature: -0.25, vibrance: 0.3, contrast: 0.1 }),
  F('sunset', 'Coucher de soleil', 'Paysage', '#f94144', '#f9c74f', { temperature: 0.5, saturation: 0.2, splitShadow: '#7b2cbf', splitAmount: 0.35, highlights: -0.15 }),
  F('mountain', 'Montagne', 'Paysage', '#335c67', '#e09f3e', { contrast: 0.25, highlights: -0.3, shadows: 0.15, vibrance: 0.15, temperature: -0.05 }),
  F('tropical', 'Tropical', 'Paysage', '#06d6a0', '#ffd166', { saturation: 0.35, vibrance: 0.3, temperature: 0.1, tint: -0.05 }),
  F('misty', 'Brume', 'Paysage', '#8d99ae', '#edf2f4', { fade: 0.55, contrast: -0.2, saturation: -0.2, exposure: 0.1 }),
  F('city', 'Ville', 'Paysage', '#22223b', '#9a8c98', { contrast: 0.25, saturation: -0.2, temperature: -0.15 }),
  F('autumn-l', 'Forêt', 'Paysage', '#386641', '#bc4749', { hue: -10, temperature: 0.2, saturation: 0.2, contrast: 0.1 }),
  // Nourriture
  F('food', 'Gourmand', 'Nourriture', '#e85d04', '#ffba08', { temperature: 0.25, saturation: 0.25, vibrance: 0.2, contrast: 0.1, exposure: 0.1 }),
  F('fresh', 'Frais', 'Nourriture', '#52b788', '#d8f3dc', { exposure: 0.15, vibrance: 0.3, tint: -0.05, contrast: 0.05 }),
  F('cafe', 'Café', 'Nourriture', '#6f4518', '#d4a276', { temperature: 0.35, saturation: -0.1, contrast: 0.15, fade: 0.15 }),
  F('dessert', 'Dessert', 'Nourriture', '#ffafcc', '#ffc8dd', { exposure: 0.2, tint: 0.1, fade: 0.2, saturation: 0.05 }),
  F('brunch', 'Brunch', 'Nourriture', '#fcbf49', '#fefae0', { exposure: 0.2, temperature: 0.2, shadows: 0.2, vibrance: 0.15 }),
  // Nuit
  F('night', 'Nuit', 'Nuit', '#141e30', '#243b55', { exposure: -0.35, temperature: -0.5, saturation: -0.2, contrast: 0.2 }, { vignette: 0.5 }),
  F('neon-city', 'Néon urbain', 'Nuit', '#7400b8', '#48bfe3', { splitShadow: '#5e00b5', splitHighlight: '#3fd5ff', splitAmount: 0.7, contrast: 0.25, saturation: 0.25 }),
  F('moonlight', 'Clair de lune', 'Nuit', '#0d1b2a', '#778da9', { temperature: -0.6, exposure: -0.2, saturation: -0.4, contrast: 0.15 }, { vignette: 0.45 }),
  F('party', 'Soirée', 'Nuit', '#ff006e', '#8338ec', { saturation: 0.35, contrast: 0.2, tint: 0.2, splitShadow: '#3a0ca3', splitAmount: 0.4 }),
  F('streetlight', 'Lampadaire', 'Nuit', '#3d2c0f', '#ffb000', { temperature: 0.55, exposure: -0.1, contrast: 0.25, saturation: -0.1 }, { vignette: 0.4 }),
  F('lowlight', 'Faible lumière', 'Nuit', '#1b263b', '#e0e1dd', { exposure: 0.4, shadows: 0.35, contrast: -0.05, saturation: -0.1 }),
  // Noir & blanc
  F('bw', 'Noir & blanc', 'Noir & blanc', '#111', '#eee', { saturation: -1, contrast: 0.25 }),
  F('noir', 'Film noir', 'Noir & blanc', '#000', '#777', { saturation: -1, contrast: 0.5, exposure: -0.2, highlights: 0.15 }, { vignette: 0.6, grain: 0.3 }),
  F('bw-soft', 'N&B doux', 'Noir & blanc', '#555', '#f5f5f5', { saturation: -1, contrast: -0.1, fade: 0.35, exposure: 0.1 }),
  F('bw-high', 'N&B contrasté', 'Noir & blanc', '#000', '#fff', { saturation: -1, contrast: 0.7, highlights: 0.2, shadows: -0.3 }),
  F('selenium', 'Sélénium', 'Noir & blanc', '#3c2f3d', '#d8cfd9', { saturation: -1, contrast: 0.3, splitShadow: '#5a3d6b', splitHighlight: '#e6dcd0', splitAmount: 0.45 }),
  F('cyanotype', 'Cyanotype', 'Noir & blanc', '#0b3c5d', '#a9d6e5', { saturation: -1, splitShadow: '#003d7a', splitHighlight: '#cfe8ff', splitAmount: 1, contrast: 0.15 }),
  F('silver', 'Argentique', 'Noir & blanc', '#333', '#ccc', { saturation: -1, contrast: 0.35, fade: 0.1 }, { grain: 0.6 }),
  // Saisons
  F('summer', 'Été', 'Saisons', '#ff9966', '#ff5e62', { exposure: 0.15, temperature: 0.3, saturation: 0.2, shadows: 0.15 }),
  F('spring', 'Printemps', 'Saisons', '#90be6d', '#ffcad4', { exposure: 0.15, vibrance: 0.25, tint: 0.05, fade: 0.15 }),
  F('autumn', 'Automne', 'Saisons', '#bc6c25', '#dda15e', { temperature: 0.4, hue: -8, saturation: 0.15, contrast: 0.1 }),
  F('winter', 'Hiver', 'Saisons', '#cddafd', '#ffffff', { temperature: -0.45, exposure: 0.15, saturation: -0.25, contrast: 0.05 }),
  F('christmas', 'Noël', 'Saisons', '#9d0208', '#2d6a4f', { saturation: 0.25, contrast: 0.15, temperature: 0.15, splitShadow: '#1b4332', splitHighlight: '#ffd6a5', splitAmount: 0.35 }, { vignette: 0.3 }),
  F('halloween', 'Halloween', 'Saisons', '#ff7b00', '#10002b', { splitShadow: '#240046', splitHighlight: '#ff8800', splitAmount: 0.7, contrast: 0.3, exposure: -0.15 }, { vignette: 0.5 }),
  // Pop
  F('cyber', 'Néon', 'Pop', '#ff00cc', '#3333ff', { splitShadow: '#3a00ff', splitHighlight: '#ff2bd6', splitAmount: 0.8, contrast: 0.25, saturation: 0.3 }),
  F('candy', 'Bonbon', 'Pop', '#ff70a6', '#70d6ff', { saturation: 0.45, tint: 0.1, exposure: 0.1, contrast: 0.05 }),
  F('comic-c', 'Bande dessinée', 'Pop', '#ff0054', '#ffbd00', { saturation: 0.6, contrast: 0.45 }),
  F('acid', 'Acide', 'Pop', '#b5e48c', '#ff006e', { hue: 40, saturation: 0.5, contrast: 0.3 }),
  F('inverted', 'Inversé', 'Pop', '#00ffff', '#ff00ff', { hue: 180, saturation: 0.3 }),
  F('psyche', 'Psychédélique', 'Pop', '#7209b7', '#f72585', { hue: -60, saturation: 0.6, contrast: 0.2, splitShadow: '#3f37c9', splitAmount: 0.5 }),
  F('lime', 'Citron vert', 'Pop', '#80ed99', '#fcf6bd', { tint: -0.35, saturation: 0.3, exposure: 0.1 }),
  F('magenta', 'Magenta', 'Pop', '#f72585', '#ffc8dd', { tint: 0.45, saturation: 0.2 }),
  // Doux
  F('pastel', 'Pastel', 'Doux', '#fbc2eb', '#a6c1ee', { exposure: 0.2, contrast: -0.2, saturation: -0.15, fade: 0.35, tint: -0.15 }),
  F('cream', 'Crème', 'Doux', '#f1e3d3', '#fffaf0', { fade: 0.4, temperature: 0.2, saturation: -0.2, exposure: 0.1 }),
  F('cloud', 'Nuage', 'Doux', '#dee2e6', '#ffffff', { exposure: 0.3, contrast: -0.25, fade: 0.3, saturation: -0.2 }),
  F('blush', 'Rose poudré', 'Doux', '#ffcad4', '#f4acb7', { tint: 0.2, fade: 0.35, exposure: 0.15, saturation: -0.1 }),
  F('mint', 'Menthe', 'Doux', '#b7e4c7', '#e9f5db', { tint: -0.2, fade: 0.3, exposure: 0.15, temperature: -0.1 }),
  F('lavender', 'Lavande', 'Doux', '#cdb4db', '#e2ece9', { tint: 0.15, temperature: -0.2, fade: 0.35, exposure: 0.1 }),
  F('airy', 'Aérien', 'Doux', '#caf0f8', '#ffffff', { exposure: 0.35, highlights: -0.2, shadows: 0.3, fade: 0.2, saturation: -0.1 }),
  F('hazy', 'Voilé', 'Doux', '#e9d8a6', '#f8edeb', { fade: 0.6, contrast: -0.25, temperature: 0.15 }),
];

export interface TextPreset {
  id: string;
  name: string;
  cat: string;
  style: Partial<TextStyle>;
  anim?: { inType: AnimType; outType: AnimType; inDuration?: number; outDuration?: number; loopType?: LoopType };
  y?: number;
}

export const TEXT_CATEGORIES = ['Titres', 'Sous-titres', 'Réseaux', 'Élégant', 'Fun', 'Néon & effets'];

export const TEXT_PRESETS: TextPreset[] = [
  // Titres
  { id: 'title', name: 'Titre', cat: 'Titres', style: { content: 'MON VLOG', fontFamily: 'Bebas Neue', fontSize: 160, bold: false, letterSpacing: 6 }, anim: { inType: 'zoom-in', outType: 'fade' } },
  { id: 'big-bold', name: 'Gros titre', cat: 'Titres', style: { content: 'JOUR 1', fontFamily: 'Anton', fontSize: 200, bold: false, shadow: 0.8 }, anim: { inType: 'letters-pop', outType: 'zoom-out', inDuration: 0.8 } },
  { id: 'outline', name: 'Contour', cat: 'Titres', style: { content: 'WOW', fontFamily: 'Anton', fontSize: 180, color: '#ffe14d', strokeWidth: 6, strokeColor: '#000000', bold: false }, anim: { inType: 'pop', outType: 'zoom-out' } },
  { id: 'cinema', name: 'Cinéma', cat: 'Titres', style: { content: 'LE VOYAGE', fontFamily: 'Cinzel', fontSize: 110, bold: false, letterSpacing: 18, shadow: 0.3 }, anim: { inType: 'letters-fade', outType: 'fade', inDuration: 2 } },
  { id: 'impact', name: 'Impact', cat: 'Titres', style: { content: 'BOOM', fontFamily: 'Bangers', fontSize: 200, color: '#ff3d3d', strokeWidth: 5, strokeColor: '#ffffff', bold: false }, anim: { inType: 'shake-in', outType: 'fade' } },
  { id: 'chapter', name: 'Chapitre', cat: 'Titres', style: { content: 'Chapitre 1', fontFamily: 'Playfair Display', fontSize: 96, italic: true, bold: false, letterSpacing: 2 }, anim: { inType: 'blur', outType: 'blur' } },
  { id: 'stamp', name: 'Tampon', cat: 'Titres', style: { content: 'VALIDÉ', fontFamily: 'Black Ops One', fontSize: 120, color: '#e63946', strokeWidth: 3, strokeColor: '#e63946', bold: false }, anim: { inType: 'zoom-out', outType: 'fade', inDuration: 0.3 } },
  { id: 'gradient-ish', name: 'Rétro 80', cat: 'Titres', style: { content: 'RETRO', fontFamily: 'Monoton', fontSize: 150, color: '#ff71ce', shadow: 1, shadowColor: '#01cdfe', bold: false }, anim: { inType: 'flash', outType: 'fade' } },
  // Sous-titres
  { id: 'subtitle', name: 'Sous-titre', cat: 'Sous-titres', style: { content: 'Sous-titre', fontFamily: 'Inter', fontSize: 54, bold: true, bgOpacity: 0.55, bgColor: '#000000', shadow: 0 }, y: 0.36 },
  { id: 'subtitle-clean', name: 'Sous-titre net', cat: 'Sous-titres', style: { content: 'Ce que je dis', fontFamily: 'Inter', fontSize: 52, bold: true, strokeWidth: 3, strokeColor: '#000000', shadow: 0.3 }, y: 0.36 },
  { id: 'subtitle-yellow', name: 'Sous-titre jaune', cat: 'Sous-titres', style: { content: 'Texte important', fontFamily: 'Montserrat', fontSize: 56, bold: true, color: '#ffe14d', strokeWidth: 4, strokeColor: '#000000' }, y: 0.36 },
  { id: 'lower', name: 'Bandeau', cat: 'Sous-titres', style: { content: 'Prénom Nom\nlieu · date', fontFamily: 'Montserrat', fontSize: 46, align: 'left', bgOpacity: 0.85, bgColor: '#ff5a5f', bgRadius: 8, shadow: 0 }, anim: { inType: 'slide-left', outType: 'slide-left' }, y: 0.3 },
  { id: 'lower-min', name: 'Bandeau sobre', cat: 'Sous-titres', style: { content: 'PARIS — 12 MARS', fontFamily: 'Oswald', fontSize: 44, letterSpacing: 4, align: 'left', shadow: 0.5 }, anim: { inType: 'wipe-right', outType: 'wipe-left' }, y: 0.33 },
  { id: 'location', name: 'Lieu', cat: 'Sous-titres', style: { content: '📍 Lisbonne, Portugal', fontFamily: 'Poppins', fontSize: 50, bold: true, bgOpacity: 0.9, bgColor: '#ffffff', color: '#111111', bgRadius: 40, shadow: 0 }, anim: { inType: 'pop', outType: 'fade' }, y: 0.32 },
  { id: 'karaoke', name: 'Karaoké', cat: 'Sous-titres', style: { content: 'Et là, surprise !', fontFamily: 'Montserrat', fontSize: 64, bold: true, strokeWidth: 3 }, anim: { inType: 'words-fade', outType: 'fade', inDuration: 1.2 }, y: 0.3 },
  // Réseaux
  { id: 'caption', name: 'Légende TikTok', cat: 'Réseaux', style: { content: 'quand tu réalises que…', fontFamily: 'Montserrat', fontSize: 60, color: '#000000', bgColor: '#ffffff', bgOpacity: 1, bgRadius: 14, shadow: 0 }, y: -0.25 },
  { id: 'pov', name: 'POV', cat: 'Réseaux', style: { content: 'POV : tu pars en vacances', fontFamily: 'Poppins', fontSize: 58, bold: true, color: '#ffffff', strokeWidth: 3, strokeColor: '#000000' }, anim: { inType: 'typewriter', outType: 'fade', inDuration: 1.2 }, y: -0.3 },
  { id: 'hook', name: 'Accroche', cat: 'Réseaux', style: { content: 'ATTENDS LA FIN 😱', fontFamily: 'Anton', fontSize: 110, color: '#ffffff', strokeWidth: 5, strokeColor: '#000000', bold: false }, anim: { inType: 'pop', outType: 'fade', loopType: 'pulse' }, y: -0.3 },
  { id: 'subscribe', name: 'Abonne-toi', cat: 'Réseaux', style: { content: '🔔 ABONNE-TOI', fontFamily: 'Montserrat', fontSize: 64, bold: true, color: '#ffffff', bgColor: '#ff0000', bgOpacity: 1, bgRadius: 12, shadow: 0 }, anim: { inType: 'pop', outType: 'zoom-out', loopType: 'heartbeat' }, y: 0.3 },
  { id: 'question', name: 'Question', cat: 'Réseaux', style: { content: 'Tu préfères quoi ?', fontFamily: 'Poppins', fontSize: 60, bold: true, color: '#111111', bgColor: '#ffe14d', bgOpacity: 1, bgRadius: 20, shadow: 0 }, anim: { inType: 'drop', outType: 'fade' }, y: -0.3 },
  { id: 'counter', name: 'Top / numéro', cat: 'Réseaux', style: { content: '#1', fontFamily: 'Bebas Neue', fontSize: 260, bold: false, color: '#ffe14d', shadow: 0.7 }, anim: { inType: 'zoom-in', outType: 'fade' } },
  { id: 'emoji-title', name: 'Avec emojis', cat: 'Réseaux', style: { content: '✨ Ma routine ✨', fontFamily: 'Poppins', fontSize: 76, bold: true, shadow: 0.6 }, anim: { inType: 'letters-rise', outType: 'fade', inDuration: 0.9 } },
  // Élégant
  { id: 'elegant', name: 'Élégant', cat: 'Élégant', style: { content: 'Chapitre 1', fontFamily: 'Playfair Display', fontSize: 96, italic: true, bold: false, letterSpacing: 2 }, anim: { inType: 'blur', outType: 'blur' } },
  { id: 'wedding', name: 'Mariage', cat: 'Élégant', style: { content: 'Léa & Tom', fontFamily: 'Great Vibes', fontSize: 150, bold: false, color: '#f8e9d2', shadow: 0.5 }, anim: { inType: 'letters-fade', outType: 'fade', inDuration: 2 } },
  { id: 'minimal', name: 'Minimaliste', cat: 'Élégant', style: { content: 'simplement', fontFamily: 'Montserrat', fontSize: 60, bold: false, letterSpacing: 20, uppercase: true, shadow: 0 }, anim: { inType: 'letters-fade', outType: 'fade', inDuration: 1.5 } },
  { id: 'serif', name: 'Magazine', cat: 'Élégant', style: { content: 'Vogue', fontFamily: 'Bodoni Moda', fontSize: 180, bold: true, letterSpacing: -2, shadow: 0 }, anim: { inType: 'rise', outType: 'fade' } },
  { id: 'quote', name: 'Citation', cat: 'Élégant', style: { content: '« Le voyage est le but »', fontFamily: 'Cormorant Garamond', fontSize: 84, italic: true, bold: false, shadow: 0.4 }, anim: { inType: 'letters-blur', outType: 'fade', inDuration: 1.6 } },
  { id: 'date', name: 'Date', cat: 'Élégant', style: { content: '2 DÉCEMBRE 2026', fontFamily: 'Josefin Sans', fontSize: 44, letterSpacing: 12, bold: false, shadow: 0.2 }, anim: { inType: 'wipe-right', outType: 'fade' }, y: 0.12 },
  // Fun
  { id: 'handwritten', name: 'Manuscrit', cat: 'Fun', style: { content: 'Souvenirs ✨', fontFamily: 'Caveat', fontSize: 120, bold: true, shadow: 0.6 }, anim: { inType: 'fade', outType: 'fade' } },
  { id: 'comic', name: 'BD', cat: 'Fun', style: { content: 'BAM !', fontFamily: 'Bangers', fontSize: 170, color: '#ffe14d', strokeWidth: 7, strokeColor: '#111111', bold: false, letterSpacing: 3 }, anim: { inType: 'pop', outType: 'spin', loopType: 'wobble' } },
  { id: 'bubble', name: 'Bulles', cat: 'Fun', style: { content: 'Trop mignon', fontFamily: 'Fredoka', fontSize: 110, bold: true, color: '#ff8fab', strokeWidth: 6, strokeColor: '#ffffff' }, anim: { inType: 'letters-pop', outType: 'fade', loopType: 'float' } },
  { id: 'kids', name: 'Rigolo', cat: 'Fun', style: { content: 'Coucou !', fontFamily: 'Luckiest Guy', fontSize: 140, color: '#4cc9f0', strokeWidth: 6, strokeColor: '#ffffff', bold: false }, anim: { inType: 'letters-drop', outType: 'fade', loopType: 'wave-letters' } },
  { id: 'marker', name: 'Feutre', cat: 'Fun', style: { content: 'à faire absolument', fontFamily: 'Permanent Marker', fontSize: 90, bold: false, shadow: 0.4 }, anim: { inType: 'typewriter', outType: 'fade', inDuration: 1.2 } },
  { id: 'pixel', name: 'Jeu vidéo', cat: 'Fun', style: { content: 'GAME OVER', fontFamily: 'Press Start 2P', fontSize: 70, bold: false, color: '#ffffff', shadow: 0.8, shadowColor: '#ff006e' }, anim: { inType: 'typewriter', outType: 'flash', inDuration: 1 } },
  { id: 'rainbow-t', name: 'Arc-en-ciel', cat: 'Fun', style: { content: 'Bonne journée', fontFamily: 'Fredoka', fontSize: 100, bold: true, strokeWidth: 3, strokeColor: '#ffffff' }, anim: { inType: 'letters-rise', outType: 'fade', loopType: 'rainbow' } },
  // Néon & effets
  { id: 'neon', name: 'Néon', cat: 'Néon & effets', style: { content: 'NEON', fontFamily: 'Permanent Marker', fontSize: 140, color: '#ffffff', shadow: 1, shadowColor: '#ff2bd6', bold: false }, anim: { inType: 'pop', outType: 'fade', loopType: 'flicker' } },
  { id: 'neon-blue', name: 'Néon bleu', cat: 'Néon & effets', style: { content: 'open', fontFamily: 'Tilt Neon', fontSize: 150, color: '#e0fbff', shadow: 1, shadowColor: '#00b4ff', bold: false }, anim: { inType: 'flash', outType: 'fade', loopType: 'flicker' } },
  { id: 'glitch-t', name: 'Glitch', cat: 'Néon & effets', style: { content: 'ERREUR 404', fontFamily: 'Rubik Glitch', fontSize: 120, bold: false, color: '#ffffff' }, anim: { inType: 'shake-in', outType: 'flash', loopType: 'shake' } },
  { id: 'typewriter', name: 'Machine à écrire', cat: 'Néon & effets', style: { content: 'Il était une fois…', fontFamily: 'Roboto Mono', fontSize: 64, bold: false }, anim: { inType: 'typewriter', outType: 'fade', inDuration: 1.5 } },
  { id: 'fire', name: 'Feu', cat: 'Néon & effets', style: { content: 'HOT', fontFamily: 'Bungee', fontSize: 170, color: '#ffd60a', shadow: 1, shadowColor: '#ff4800', bold: false }, anim: { inType: 'rise', outType: 'fade', loopType: 'pulse' } },
  { id: 'ice', name: 'Glace', cat: 'Néon & effets', style: { content: 'FROZEN', fontFamily: 'Audiowide', fontSize: 130, color: '#e0fbfc', shadow: 0.9, shadowColor: '#4cc9f0', bold: false }, anim: { inType: 'blur-zoom', outType: 'fade' } },
  { id: 'gold', name: 'Or', cat: 'Néon & effets', style: { content: 'PREMIUM', fontFamily: 'Cinzel Decorative', fontSize: 120, color: '#ffd166', strokeWidth: 2, strokeColor: '#8a5a00', shadow: 0.6, shadowColor: '#000000', bold: true }, anim: { inType: 'letters-fade', outType: 'fade' } },
];

export const TRANSITIONS: { id: ClassicTransition; name: string; icon: string }[] = [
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

export const ANIM_GROUPS: { label: string; items: { id: AnimType; name: string }[] }[] = [
  { label: 'Simples', items: [
    { id: 'none', name: 'Aucune' }, { id: 'fade', name: 'Fondu' }, { id: 'blur', name: 'Flou' }, { id: 'flash', name: 'Flash blanc' },
  ] },
  { label: 'Mouvement', items: [
    { id: 'slide-left', name: 'Glisser (gauche)' }, { id: 'slide-right', name: 'Glisser (droite)' },
    { id: 'slide-up', name: 'Glisser (haut)' }, { id: 'slide-down', name: 'Glisser (bas)' },
    { id: 'rise', name: 'Monter' }, { id: 'drop', name: 'Tomber (rebond)' }, { id: 'shake-in', name: 'Secousse' },
  ] },
  { label: 'Échelle et rotation', items: [
    { id: 'zoom-in', name: 'Zoom avant' }, { id: 'zoom-out', name: 'Zoom arrière' }, { id: 'pop', name: 'Pop' },
    { id: 'blur-zoom', name: 'Zoom flou' }, { id: 'spin', name: 'Tourbillon' }, { id: 'rotate-in', name: 'Rotation' },
    { id: 'swing', name: 'Balancier' }, { id: 'flip-x', name: 'Retourner (horizontal)' }, { id: 'flip-y', name: 'Retourner (vertical)' },
    { id: 'stretch', name: 'Étirer' }, { id: 'squeeze', name: 'Compresser' },
  ] },
  { label: 'Volets', items: [
    { id: 'wipe-right', name: 'Volet →' }, { id: 'wipe-left', name: 'Volet ←' }, { id: 'wipe-up', name: 'Volet ↑' }, { id: 'wipe-down', name: 'Volet ↓' },
  ] },
  { label: 'Texte (lettre par lettre)', items: [
    { id: 'typewriter', name: 'Machine à écrire' }, { id: 'letters-fade', name: 'Lettres en fondu' },
    { id: 'letters-rise', name: 'Lettres qui montent' }, { id: 'letters-pop', name: 'Lettres pop' },
    { id: 'letters-drop', name: 'Lettres qui tombent' }, { id: 'letters-blur', name: 'Lettres floues' },
    { id: 'words-fade', name: 'Mot par mot' },
  ] },
];

export const ANIMS = ANIM_GROUPS.flatMap((g) => g.items);

export const LOOPS: { id: LoopType; name: string }[] = [
  { id: 'none', name: 'Aucune' },
  { id: 'pulse', name: 'Pulsation' },
  { id: 'heartbeat', name: 'Battement de cœur' },
  { id: 'float', name: 'Flottement' },
  { id: 'swing', name: 'Balancier' },
  { id: 'shake', name: 'Tremblement' },
  { id: 'spin', name: 'Rotation continue' },
  { id: 'wobble', name: 'Gélatine' },
  { id: 'bounce', name: 'Rebond' },
  { id: 'flicker', name: 'Clignotement (néon)' },
  { id: 'zoom-loop', name: 'Zoom respiration' },
  { id: 'drift', name: 'Dérive' },
  { id: 'wave-letters', name: 'Vague de lettres (texte)' },
  { id: 'rainbow', name: 'Arc-en-ciel (texte)' },
];

export const STICKER_CATEGORIES: { name: string; items: string[] }[] = [
  { name: 'Réactions', items: ['😂', '🤣', '😍', '🥰', '😎', '🤩', '😱', '😭', '😡', '🤯', '🥳', '😴', '🤔', '🙄', '😏', '😇', '🤪', '😬', '🫠', '🥹', '😳', '🤫', '🤭', '😤'] },
  { name: 'Gestes', items: ['👍', '👎', '👏', '🙌', '🙏', '💪', '✌️', '🤞', '👌', '🤙', '👋', '🫶', '👀', '🫡', '🤝', '☝️', '👉', '👈', '👆', '👇'] },
  { name: 'Cœurs', items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💖', '💘', '💝', '💕', '💞', '💓', '💗', '❤️‍🔥', '💔', '♥️'] },
  { name: 'Symboles', items: ['🔥', '✨', '⭐', '🌟', '💫', '⚡', '💥', '💯', '✅', '❌', '⚠️', '❗', '❓', '💬', '💭', '🎯', '🏆', '🥇', '🔔', '📍', '➡️', '⬅️', '⬆️', '⬇️', '🔴', '🟢', '🔵', '🟡'] },
  { name: 'Voyage', items: ['✈️', '🌍', '🗺️', '🏖️', '🏝️', '🏔️', '🗼', '🗽', '🏰', '🚗', '🚆', '🚲', '⛵', '🧳', '📸', '🎒', '🏕️', '🌅', '🌄', '🎡'] },
  { name: 'Nourriture', items: ['🍕', '🍔', '🍟', '🌮', '🍣', '🍜', '🥐', '🥖', '🧀', '🍰', '🍩', '🍪', '🍫', '🍦', '☕', '🍷', '🍹', '🥂', '🍾', '🥑', '🍓', '🍉'] },
  { name: 'Nature', items: ['🌸', '🌺', '🌻', '🌹', '🌷', '🍀', '🌿', '🌴', '🌵', '🍁', '🌈', '☀️', '🌙', '⛅', '🌧️', '❄️', '🌊', '🐶', '🐱', '🦋', '🐝', '🦄'] },
  { name: 'Fête', items: ['🎉', '🎊', '🎈', '🎁', '🎂', '🎄', '🎃', '🎆', '🎇', '🪩', '🎵', '🎶', '🎤', '🎧', '🎬', '🎮', '⚽', '🏀', '🎾', '🏄'] },
];
