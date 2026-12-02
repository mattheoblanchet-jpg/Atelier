// Catalogue des transitions GL (collection libre gl-transitions, licence MIT — voir public/data/gl-transitions-LICENSE.txt).
// Le catalogue (~1,5 Mo) est chargé à la demande.

import type { ParamValue } from '../types';
import { bumpMedia } from '../media/registry';

export interface GLParam {
  t: string;
  d?: ParamValue;
  min?: number;
  max?: number;
  ste?: number;
  c?: 1;
  h?: string;
}

export interface GLTransition {
  n: string;
  a: string;
  l: string;
  d: string;
  t: string[];
  p: number;
  k: Record<string, GLParam>;
  g: string;
}

let catalog: GLTransition[] | null = null;
let byName = new Map<string, GLTransition>();
let loading: Promise<GLTransition[]> | null = null;

export function loadTransitions(): Promise<GLTransition[]> {
  if (catalog) return Promise.resolve(catalog);
  if (!loading) {
    loading = fetch(new URL('data/transitions.json', document.baseURI).href)
      .then((r) => r.json() as Promise<GLTransition[]>)
      .then((list) => {
        catalog = list;
        byName = new Map(list.map((t) => [t.n, t]));
        bumpMedia();
        return list;
      })
      .catch((e) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}

export const getTransitionSync = (name: string) => {
  if (!catalog) loadTransitions().catch(() => undefined);
  return byName.get(name) ?? null;
};

export const transitionsLoaded = () => !!catalog;

/** « CrossZoom » -> « Cross Zoom ». */
export const prettyName = (n: string) => n.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

export const TAG_FR: Record<string, string> = {
  '3d': '3D', wipe: 'Volets', organic: 'Organique', shadow: 'Ombres', reveal: 'Révélation', rotate: 'Rotation',
  slide: 'Glissement', directional: 'Directionnel', grid: 'Grille', zoom: 'Zoom', color: 'Couleur', light: 'Lumière',
  distort: 'Distorsion', dissolve: 'Dissolution', liquid: 'Liquide', vertical: 'Vertical', retro: 'Rétro', tiles: 'Tuiles',
  split: 'Division', shape: 'Formes', blend: 'Fondu', paper: 'Papier', abstract: 'Abstrait', horizontal: 'Horizontal',
  flip: 'Retournement', stripes: 'Rayures', radial: 'Radial', flat: 'Plat', noise: 'Bruit', fade: 'Fondus',
  graphic: 'Graphique', circle: 'Cercles', water: 'Eau', 'motion-blur': 'Flou de mouvement', blocks: 'Blocs',
  wave: 'Vagues', squares: 'Carrés', fold: 'Pliage', pattern: 'Motifs', glow: 'Lueur', palette: 'Palette',
  gravity: 'Gravité', glitch: 'Glitch', blur: 'Flou', poster: 'Affiche', chromatic: 'Chromatique',
  reflection: 'Reflets', iris: 'Iris', geometric: 'Géométrique', game: 'Jeu vidéo', spiral: 'Spirale',
  playful: 'Ludique', physical: 'Physique', paint: 'Peinture', mosaic: 'Mosaïque', push: 'Pousser', lens: 'Objectif',
  refraction: 'Réfraction', swirl: 'Tourbillon', bounce: 'Rebond',
};

export const TRANSITION_HEADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform float progress;
uniform float ratio;
vec4 getFromColor(vec2 uv) { return texture(u_from, uv); }
vec4 getToColor(vec2 uv) { return texture(u_to, uv); }
`;

export function transitionShader(t: GLTransition): string {
  return `${TRANSITION_HEADER}${t.g}\nvoid main() { o = transition(vec2(v_uv.x, 1.0 - v_uv.y)); }\n`;
}

/** Paramètres effectifs (valeurs par défaut + réglages du clip). */
export function transitionParams(t: GLTransition, overrides?: Record<string, ParamValue>) {
  return Object.entries(t.k).map(([name, p]) => ({
    name,
    type: p.t,
    value: overrides && name in overrides ? overrides[name] : (p.d ?? (p.t.startsWith('vec') ? new Array(Number(p.t.slice(-1))).fill(0) : 0)),
  }));
}
