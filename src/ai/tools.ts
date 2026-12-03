// Outils que l'assistant IA peut utiliser pour agir sur le montage.
// Chaque outil = une description (pour Claude) + une fonction qui modifie l'éditeur.

import type Anthropic from '@anthropic-ai/sdk';
import type { AnimProp, AnimType, Clip, LoopType, MaskType, TransitionType } from '../types';
import { endMerge, redo, undo, update, useEditor } from '../state/store';
import {
  addAssetClip, addEffect, addTextClip, applyFilter, deleteClips, detachAudio, duckMusic, freezeFrame, groupClips, markBeats,
  matchColor, moveClips, normalizeClips, removeEffect, removeSilences, setReverse, setSpeed, setSpeedCurve, setTransition, splitAt,
  SPEED_CURVES, trimClip, ungroupClips, updateClips,
} from '../state/actions';
import { clipEnd, getProp, projectDuration } from '../engine/timeline';
import { player } from '../engine/player';
import { EFFECTS, EFFECTS_BY_ID } from '../engine/effects';
import { getTransitionSync, loadTransitions, prettyName } from '../engine/gltransitions';
import { ANIMS, FILTERS, LOOPS, TEXT_PRESETS, TRANSITIONS } from '../ui/presets';
import { allFonts, loadFontCatalog } from '../media/fonts';
import { RATIOS, defaultAnim, uid } from '../state/defaults';
import { addMemory } from './memory';

type Tool = Anthropic.Beta.Messages.BetaTool;
type ResultContent = Anthropic.Beta.Messages.BetaToolResultBlockParam['content'];

// ---------- Validation simple des entrées ----------

class InputError extends Error {}
type Obj = Record<string, unknown>;
const num = (o: Obj, k: string, opt = false): number | undefined => {
  const v = o[k];
  if (v === undefined || v === null) {
    if (opt) return undefined;
    throw new InputError(`Paramètre « ${k} » manquant.`);
  }
  if (typeof v !== 'number' || !isFinite(v)) throw new InputError(`« ${k} » doit être un nombre.`);
  return v;
};
const str = (o: Obj, k: string, opt = false): string | undefined => {
  const v = o[k];
  if (v === undefined || v === null) {
    if (opt) return undefined;
    throw new InputError(`Paramètre « ${k} » manquant.`);
  }
  if (typeof v !== 'string') throw new InputError(`« ${k} » doit être du texte.`);
  return v;
};
const strs = (o: Obj, k: string): string[] => {
  const v = o[k];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new InputError(`« ${k} » doit être une liste d'identifiants.`);
  return v as string[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const S = (description: string, properties: Obj, required: string[] = []): Tool['input_schema'] => ({
  type: 'object',
  properties: properties as Tool['input_schema']['properties'],
  required,
  description,
} as Tool['input_schema']);

const ID_LIST = { type: 'array', items: { type: 'string' } };

// ---------- Description des outils ----------

export const TOOLS: Tool[] = [
  {
    name: 'get_project_state',
    description: "Renvoie l'état complet du montage : format, pistes, clips (avec leurs identifiants, positions, réglages), médias importés, repères, position du curseur et sélection. Appelle-le avant de modifier quoi que ce soit, et après des changements importants.",
    input_schema: S('', {}),
  },
  {
    name: 'look_at_frame',
    description: "Affiche l'image du montage à un instant donné (comme dans l'aperçu) pour vérifier visuellement le cadrage, les couleurs, la lisibilité d'un texte, etc.",
    input_schema: S('', { time: { type: 'number', description: 'Instant en secondes sur la timeline.' } }, ['time']),
  },
  {
    name: 'list_catalog',
    description: "Liste les éléments disponibles d'une bibliothèque, avec leurs identifiants : filtres, effets vidéo, transitions (445 transitions GL + classiques), animations d'entrée/sortie, animations en boucle, styles de texte, polices, bruitages (464, cherche avec des mots-clés en français), effets visage façon Snapchat, modèles à remplir (TikTok, Reels, YouTube). Utilise 'query' pour filtrer (recherche dans le nom et les catégories).",
    input_schema: S('', {
      kind: { type: 'string', enum: ['filters', 'effects', 'transitions', 'animations', 'loops', 'text_styles', 'fonts', 'sound_effects', 'face_lenses', 'fill_templates'] },
      query: { type: 'string' },
    }, ['kind']),
  },
  {
    name: 'add_media',
    description: "Ajoute un média importé (vidéo, photo, son) sur la timeline. Sans 'start', une vidéo/photo est ajoutée à la fin de la piste principale, un son au curseur.",
    input_schema: S('', {
      asset_id: { type: 'string' },
      start: { type: 'number', description: 'Position en secondes (facultatif).' },
      track_index: { type: 'integer', description: 'Index de piste (voir get_project_state). Facultatif.' },
    }, ['asset_id']),
  },
  {
    name: 'add_text',
    description: "Ajoute un texte (titre, sous-titre, légende…). Tu peux partir d'un style prédéfini (preset_id, voir list_catalog text_styles) puis surcharger police, taille, couleur, position et animations.",
    input_schema: S('', {
      content: { type: 'string' },
      start: { type: 'number' },
      duration: { type: 'number' },
      preset_id: { type: 'string' },
      font: { type: 'string', description: 'Nom exact d\'une police Google ou installée.' },
      size: { type: 'number', description: 'Taille en px pour une sortie 1080p (72 = normal, 150 = gros titre).' },
      color: { type: 'string', description: 'Couleur hexadécimale, ex. #ffffff' },
      x: { type: 'number', description: 'Décalage horizontal (-0.5 = bord gauche, 0 = centre, 0.5 = bord droit).' },
      y: { type: 'number', description: 'Décalage vertical (-0.5 = haut, 0 = centre, 0.5 = bas). Sous-titres : ~0.35.' },
      in_animation: { type: 'string' },
      out_animation: { type: 'string' },
      loop_animation: { type: 'string' },
    }, ['content', 'start']),
  },
  {
    name: 'update_clips',
    description: "Modifie un ou plusieurs clips. Tous les champs de 'changes' sont facultatifs. Position/échelle/rotation/opacité/volume modifient la valeur de base (ou l'image clé au curseur si le clip est animé).",
    input_schema: S('', {
      clip_ids: ID_LIST,
      changes: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          duration: { type: 'number', description: 'Images, textes et calques uniquement.' },
          speed: { type: 'number', description: 'Vidéo/audio : 0.1 à 8 (0.5 = ralenti).' },
          volume: { type: 'number', description: '0 à 2 (1 = normal).' },
          muted: { type: 'boolean' },
          fade_in: { type: 'number' },
          fade_out: { type: 'number' },
          x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, rotation: { type: 'number' }, opacity: { type: 'number' },
          flip_h: { type: 'boolean' }, flip_v: { type: 'boolean' },
          fit: { type: 'string', enum: ['contain', 'cover', 'fill'] },
          bg_blur: { type: 'boolean', description: 'Fond flou derrière (utile en vertical).' },
          blend: { type: 'string', enum: ['normal', 'screen', 'multiply', 'add', 'lighten', 'darken'] },
          crop: { type: 'object', properties: { left: { type: 'number' }, right: { type: 'number' }, top: { type: 'number' }, bottom: { type: 'number' } } },
          color: {
            type: 'object',
            description: 'Étalonnage. exposure -2..2, les autres -1..1, hue -180..180, fade 0..1.',
            properties: {
              exposure: { type: 'number' }, contrast: { type: 'number' }, saturation: { type: 'number' }, vibrance: { type: 'number' },
              temperature: { type: 'number' }, tint: { type: 'number' }, highlights: { type: 'number' }, shadows: { type: 'number' },
              hue: { type: 'number' }, fade: { type: 'number' },
            },
          },
          basic_effects: { type: 'object', properties: { blur: { type: 'number' }, vignette: { type: 'number' }, grain: { type: 'number' }, sharpen: { type: 'number' } } },
          chroma_key: { type: 'object', properties: { enabled: { type: 'boolean' }, color: { type: 'string' }, similarity: { type: 'number' }, smoothness: { type: 'number' } } },
          mask: { type: 'object', properties: { type: { type: 'string', enum: ['none', 'rect', 'ellipse', 'linear', 'mirror', 'star', 'heart'] }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, rotation: { type: 'number' }, feather: { type: 'number' }, invert: { type: 'boolean' } } },
          animation: {
            type: 'object',
            properties: {
              in: { type: 'string' }, in_duration: { type: 'number' }, out: { type: 'string' }, out_duration: { type: 'number' },
              loop: { type: 'string' }, loop_speed: { type: 'number' }, loop_amount: { type: 'number' },
            },
          },
          text: {
            type: 'object',
            properties: {
              content: { type: 'string' }, font: { type: 'string' }, size: { type: 'number' }, color: { type: 'string' },
              bold: { type: 'boolean' }, italic: { type: 'boolean' }, uppercase: { type: 'boolean' },
              align: { type: 'string', enum: ['left', 'center', 'right'] }, stroke_width: { type: 'number' }, stroke_color: { type: 'string' },
              shadow: { type: 'number' }, shadow_color: { type: 'string' }, bg_color: { type: 'string' }, bg_opacity: { type: 'number' }, letter_spacing: { type: 'number' },
            },
          },
        },
      },
    }, ['clip_ids', 'changes']),
  },
  {
    name: 'move_clip',
    description: 'Déplace un clip à une nouvelle position (et éventuellement sur une autre piste compatible). Ce qui se trouve à l\'arrivée est écrasé.',
    input_schema: S('', { clip_id: { type: 'string' }, start: { type: 'number' }, track_index: { type: 'integer' } }, ['clip_id', 'start']),
  },
  {
    name: 'trim_clip',
    description: 'Rogne un clip : nouveau début et/ou nouvelle fin, en secondes sur la timeline.',
    input_schema: S('', { clip_id: { type: 'string' }, new_start: { type: 'number' }, new_end: { type: 'number' } }, ['clip_id']),
  },
  {
    name: 'split',
    description: 'Coupe en deux les clips présents à un instant donné (ou seulement ceux listés).',
    input_schema: S('', { time: { type: 'number' }, clip_ids: ID_LIST }, ['time']),
  },
  {
    name: 'delete_clips',
    description: 'Supprime des clips. close_gap = true referme le trou en décalant la suite de la piste.',
    input_schema: S('', { clip_ids: ID_LIST, close_gap: { type: 'boolean' } }, ['clip_ids']),
  },
  {
    name: 'apply_filter',
    description: 'Applique un filtre couleur (identifiant de list_catalog filters) à des clips.',
    input_schema: S('', { clip_ids: ID_LIST, filter_id: { type: 'string' } }, ['clip_ids', 'filter_id']),
  },
  {
    name: 'add_effect',
    description: "Ajoute un effet vidéo (identifiant de list_catalog effects) aux clips. Avec une liste vide, crée un calque d'ajustement qui applique l'effet à tout ce qui est dessous. 'params' surcharge les réglages par défaut.",
    input_schema: S('', { clip_ids: ID_LIST, effect_id: { type: 'string' }, params: { type: 'object' } }, ['clip_ids', 'effect_id']),
  },
  {
    name: 'remove_effect',
    description: "Retire un effet d'un clip (effect_instance_id visible dans get_project_state).",
    input_schema: S('', { clip_id: { type: 'string' }, effect_instance_id: { type: 'string' } }, ['clip_id', 'effect_instance_id']),
  },
  {
    name: 'set_transition',
    description: "Place une transition entre un clip et celui qui le précède (collé, même piste). transition_id : 'none', une classique (dissolve, dip-black…) ou 'gl:Nom' (voir list_catalog transitions).",
    input_schema: S('', { clip_id: { type: 'string' }, transition_id: { type: 'string' }, duration: { type: 'number' } }, ['clip_id', 'transition_id']),
  },
  {
    name: 'add_keyframe',
    description: 'Ajoute une image clé pour animer une propriété (x, y, scale, rotation, opacity, volume) à un instant de la timeline. Mets au moins deux images clés pour créer un mouvement.',
    input_schema: S('', {
      clip_id: { type: 'string' },
      property: { type: 'string', enum: ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'] },
      time: { type: 'number' },
      value: { type: 'number' },
      easing: { type: 'string', enum: ['ease', 'linear', 'hold'] },
    }, ['clip_id', 'property', 'time', 'value']),
  },
  {
    name: 'set_project_format',
    description: 'Change le format du projet : ratio (16:9, 9:16, 1:1, 4:5, 21:9, 4:3), résolution (côté court : 720, 1080, 1440, 2160), images/seconde, couleur de fond.',
    input_schema: S('', { ratio: { type: 'string' }, resolution: { type: 'integer' }, fps: { type: 'integer' }, background: { type: 'string' } }),
  },
  {
    name: 'freeze_frame',
    description: "Fige l'image de la vidéo à un instant (arrêt sur image) pendant une durée ; la suite de la piste est décalée.",
    input_schema: S('', { time: { type: 'number' }, duration: { type: 'number' } }, ['time']),
  },
  {
    name: 'detect_beats',
    description: "Repère les temps forts (rythme) d'un clip audio ou vidéo, ajoute des repères verts et renvoie leurs instants : utile pour caler les coupes sur la musique.",
    input_schema: S('', { clip_id: { type: 'string' } }, ['clip_id']),
  },
  {
    name: 'remove_silences',
    description: "Supprime les passages silencieux d'un clip (vlog face caméra) et referme les trous.",
    input_schema: S('', { clip_id: { type: 'string' }, threshold_db: { type: 'number' }, min_duration: { type: 'number' } }, ['clip_id']),
  },
  {
    name: 'detach_audio',
    description: "Sépare le son d'une vidéo sur une piste audio (la vidéo devient muette).",
    input_schema: S('', { clip_id: { type: 'string' } }, ['clip_id']),
  },
  {
    name: 'seek',
    description: "Déplace le curseur de lecture (ce que l'utilisateur voit dans l'aperçu).",
    input_schema: S('', { time: { type: 'number' } }, ['time']),
  },
  {
    name: 'undo_redo',
    description: 'Annule (ou rétablit) la dernière modification.',
    input_schema: S('', { action: { type: 'string', enum: ['undo', 'redo'] } }, ['action']),
  },
  {
    name: 'generate_subtitles',
    description: "Crée les sous-titres automatiquement (reconnaissance vocale sur l'ordinateur) à partir des clips indiqués (ceux qui contiennent la voix, pas la musique). Le premier lancement télécharge un modèle (≈ 80 Mo).",
    input_schema: S('', { clip_ids: ID_LIST, language: { type: 'string', enum: ['french', 'english', 'spanish', 'german', 'italian', 'portuguese', 'auto'] }, style: { type: 'string', enum: ['classic', 'tiktok', 'box', 'karaoke', 'minimal', 'bold'] } }, ['clip_ids']),
  },
  {
    name: 'duck_music',
    description: 'Baisse automatiquement le volume des clips de musique indiqués pendant que quelqu’un parle dans les autres clips.',
    input_schema: S('', { music_clip_ids: ID_LIST, depth_db: { type: 'number', description: 'Atténuation en dB (12 par défaut).' } }, ['music_clip_ids']),
  },
  {
    name: 'normalize_audio',
    description: 'Harmonise le volume des clips (niveau moyen proche de la norme YouTube).',
    input_schema: S('', { clip_ids: ID_LIST }, ['clip_ids']),
  },
  {
    name: 'set_audio_effects',
    description: 'Traitement du son de clips : voice (voix claire), denoise 0..1, eq_low/eq_mid/eq_high en dB (-12..12), compressor 0..1, pitch en demi-tons (-12..12), echo 0..1, reverb 0..1.',
    input_schema: S('', { clip_ids: ID_LIST, voice: { type: 'boolean' }, denoise: { type: 'number' }, eq_low: { type: 'number' }, eq_mid: { type: 'number' }, eq_high: { type: 'number' }, compressor: { type: 'number' }, pitch: { type: 'number' }, echo: { type: 'number' }, reverb: { type: 'number' } }, ['clip_ids']),
  },
  {
    name: 'set_speed_ramp',
    description: "Applique une rampe de vitesse prédéfinie (hero, montage, bullet, jump, flash-in, flash-out, pulse, dramatic), 'none' pour revenir à vitesse constante. Et/ou lecture à l'envers (reverse).",
    input_schema: S('', { clip_ids: ID_LIST, ramp: { type: 'string' }, reverse: { type: 'boolean' } }, ['clip_ids']),
  },
  {
    name: 'apply_template',
    description: "Applique un style rapide au montage actuel (intro, outro, travel, vlog, tiktok, cinema, retro), OU un modèle à remplir complet (identifiants de list_catalog kind='fill_templates', ex. mini-vlog, grwm, top5, travel-film) : ce dernier REMPLACE la timeline par des cases à remplir (rythme, transitions, textes, musique), puis les remplit avec les vidéos de la médiathèque. Demande confirmation à l'utilisateur avant un modèle à remplir si la timeline n'est pas vide.",
    input_schema: S('', { template_id: { type: 'string' }, fill_with_asset_ids: ID_LIST }, ['template_id']),
  },
  {
    name: 'fill_placeholders',
    description: "Remplit les cases vides d'un modèle (clips 'placeholder' de get_project_state) avec des médias : soit une case précise (clip_id + asset_id), soit toutes, dans l'ordre, avec asset_ids (par défaut les vidéos non utilisées de la médiathèque).",
    input_schema: S('', { clip_id: { type: 'string' }, asset_id: { type: 'string' }, asset_ids: ID_LIST }),
  },
  {
    name: 'apply_face_filter',
    description: "Filtre visage façon Snapchat qui suit les visages (jusqu'à 3) : 'lens' = identifiant d'effet (list_catalog kind='face_lenses', ex. dog, sunglasses, crown, rainbow, big-eyes) ou 'none' ; 'beauty' = retouche prédéfinie (natural, glam, soft, doll, night, v-shape, reset) ; 'values' = réglages fins (smooth, glow, lips, blush, shadow : 0..1 ; eyes, slim, chin, nose, mouth, smile, head : -1..1 ; amount : 0..2 ; lipColor, blushColor, shadowColor : couleur #rrggbb). 'remove' = true retire tout.",
    input_schema: S('', { clip_ids: ID_LIST, lens: { type: 'string' }, beauty: { type: 'string' }, values: { type: 'object' }, remove: { type: 'boolean' } }, ['clip_ids']),
  },
  {
    name: 'set_360_view',
    description: "Vidéo 360° (Insta360…) : active/désactive le mode 360 et règle le cadrage. preset : normal, wide, planet (petite planète), rabbit (terrier de lapin), crystal, selfie. yaw (-180..180, gauche/droite), pitch (-90..90, haut/bas), roll (inclinaison), fov (30..300, zoom), planet (0..1, déformation petite planète). Avec 'time' (secondes, timeline), pose une image clé de cadrage à cet instant : plusieurs images clés = mouvement de caméra animé. source 'dfisheye' pour un fichier brut double fisheye.",
    input_schema: S('', {
      clip_id: { type: 'string' }, enabled: { type: 'boolean' }, preset: { type: 'string' },
      yaw: { type: 'number' }, pitch: { type: 'number' }, roll: { type: 'number' }, fov: { type: 'number' }, planet: { type: 'number' },
      time: { type: 'number' }, source: { type: 'string', enum: ['equirect', 'dfisheye'] }, clear_keyframes: { type: 'boolean' },
    }, ['clip_id']),
  },
  {
    name: 'add_sound_effect',
    description: "Ajoute un bruitage (bibliothèque de 464 sons générés : transitions, impacts, cartoon, mèmes, interface, 8-bit, humains, animaux, nature, ville, maison, horreur, science-fiction, magie, sport, jingles, percussions, alarmes, ambiances) à un instant. Donne soit 'sfx_id' (trouvé avec list_catalog kind='sound_effects'), soit 'query' (mots-clés en français, ex. « porte qui grince », « rire », « whoosh ») : le meilleur résultat est utilisé. 'variant' (entier ≥ 1) donne une variante légèrement différente du même son.",
    input_schema: S('', { sfx_id: { type: 'string' }, query: { type: 'string' }, time: { type: 'number' }, variant: { type: 'integer' }, volume: { type: 'number' } }, ['time']),
  },
  {
    name: 'generate_music',
    description: 'Compose une musique de fond libre de droits et la place au début : lofi, pop, chill, cinematic, electro, acoustic, trap.',
    input_schema: S('', { style: { type: 'string', enum: ['lofi', 'pop', 'chill', 'cinematic', 'electro', 'acoustic', 'trap'] }, duration: { type: 'number' }, volume: { type: 'number' } }, ['style']),
  },
  {
    name: 'video_ai',
    description: "Outils d'image : 'stabilize' (stabilisation), 'reframe' (recadrage automatique sur le visage), 'remove_background' (détourage de la personne sans fond vert, enabled true/false).",
    input_schema: S('', { clip_id: { type: 'string' }, action: { type: 'string', enum: ['stabilize', 'reframe', 'remove_background'] }, enabled: { type: 'boolean' } }, ['clip_id', 'action']),
  },
  {
    name: 'match_color',
    description: 'Harmonise les couleurs de clips avec un plan de référence.',
    input_schema: S('', { clip_ids: ID_LIST, reference_clip_id: { type: 'string' } }, ['clip_ids', 'reference_clip_id']),
  },
  {
    name: 'add_marker',
    description: 'Ajoute un repère nommé (sert aussi de chapitre YouTube).',
    input_schema: S('', { time: { type: 'number' }, label: { type: 'string' } }, ['time']),
  },
  {
    name: 'group_clips',
    description: 'Groupe (ou dégroupe avec ungroup=true) des clips pour qu’ils se déplacent ensemble.',
    input_schema: S('', { clip_ids: ID_LIST, ungroup: { type: 'boolean' } }, ['clip_ids']),
  },
  {
    name: 'remember',
    description: "Enregistre durablement une préférence de l'utilisateur (style, habitudes, choix récurrents) pour les prochaines fois. Utilise-le quand il exprime un goût ou une règle à retenir.",
    input_schema: S('', { note: { type: 'string' } }, ['note']),
  },
];

// Diffusion des entrées d'outils au fil de l'eau (validation faite par execTool).
for (const t of TOOLS) (t as Tool & { eager_input_streaming?: boolean }).eager_input_streaming = true;

// ---------- État du projet (résumé pour Claude) ----------

function clipSummary(c: Clip, trackIndex: number) {
  const o: Obj = {
    id: c.id, track: trackIndex, type: c.type, name: c.name,
    start: r3(c.start), end: r3(clipEnd(c)), duration: r3(c.duration),
  };
  if (c.assetId) o.asset_id = c.assetId;
  if (c.type === 'video' || c.type === 'audio') {
    o.source_in = r3(c.inPoint);
    if (c.speed !== 1) o.speed = c.speed;
    o.volume = r3(c.volume);
    if (c.muted) o.muted = true;
    if (c.fadeIn) o.fade_in = c.fadeIn;
    if (c.fadeOut) o.fade_out = c.fadeOut;
  }
  if (c.hold) o.freeze_frame = true;
  if (c.reverse) o.reverse = true;
  if (c.speedCurveName) o.speed_ramp = c.speedCurveName;
  if (c.role === 'caption') o.caption = true;
  if (c.segment?.enabled) o.background_removed = true;
  if (c.motion) o.stabilized = true;
  if (c.placeholder) o.placeholder = c.placeholder.label;
  if (c.face) o.face_filter = { lens: c.face.lens, ...Object.fromEntries(Object.entries(c.face).filter(([k, v]) => typeof v === 'number' && v !== 0 && k !== 'amount')) };
  if (c.vr?.enabled) o.video_360 = { source: c.vr.source, yaw: c.vr.yaw, pitch: c.vr.pitch, roll: c.vr.roll, fov: c.vr.fov, planet: c.vr.planet };
  if (c.linkId) o.linked = c.linkId;
  if (c.groupId) o.group = c.groupId;
  const afx = Object.entries(c.audioFx ?? {}).filter(([, v]) => v);
  if (afx.length) o.audio_effects = Object.fromEntries(afx);
  if (c.text) o.text = { content: c.text.content, font: c.text.fontFamily, size: c.text.fontSize, color: c.text.color };
  const tf = c.transform;
  if (tf.x || tf.y || tf.scale !== 1 || tf.rotation || tf.opacity !== 1) o.transform = { x: r3(tf.x), y: r3(tf.y), scale: r3(tf.scale), rotation: tf.rotation, opacity: tf.opacity };
  if (c.fit !== 'contain' && c.type !== 'text') o.fit = c.fit;
  if (c.bgBlur) o.bg_blur = true;
  if (c.filterName) o.filter = c.filterName;
  const col = Object.entries(c.color).filter(([k, v]) => typeof v === 'number' && v !== 0 && !['lutAmount', 'splitAmount'].includes(k));
  if (col.length) o.color = Object.fromEntries(col);
  if (c.fx.length) o.effects = c.fx.map((e) => ({ instance_id: e.id, effect: e.type, enabled: e.enabled }));
  if (c.mask.type !== 'none') o.mask = c.mask.type;
  if (c.chroma.enabled) o.chroma_key = c.chroma.color;
  if (c.transition) o.transition_from_previous = { id: c.transition.type, duration: c.transition.duration };
  const a = c.anim;
  if (a.inType !== 'none' || a.outType !== 'none' || a.loopType !== 'none') o.animation = { in: a.inType, out: a.outType, loop: a.loopType };
  const kf = Object.entries(c.keyframes).filter(([, v]) => v?.length);
  if (kf.length) o.keyframes = Object.fromEntries(kf.map(([k, v]) => [k, v!.map((x) => [r3(c.start + x.t), r3(x.v)])]));
  return o;
}

export function projectState() {
  const s = useEditor.getState();
  const p = s.project;
  const ratio = RATIOS.find((r) => Math.abs(r.w / r.h - p.width / p.height) < 0.01)?.id ?? `${p.width}x${p.height}`;
  return {
    name: p.name,
    format: { width: p.width, height: p.height, ratio, fps: p.fps, background: p.background },
    duration: r3(projectDuration(p)),
    playhead: r3(s.time),
    selection: s.selection,
    tracks: p.tracks.map((t, i) => ({ index: i, kind: t.kind, name: t.name, hidden: t.hidden, muted: t.muted, locked: t.locked })),
    clips: [...p.clips]
      .map((c) => ({ c, ti: p.tracks.findIndex((t) => t.id === c.trackId) }))
      .sort((a, b) => a.ti - b.ti || a.c.start - b.c.start)
      .map(({ c, ti }) => clipSummary(c, ti)),
    assets: p.assets.map((a) => ({ id: a.id, name: a.name, kind: a.kind, duration: r3(a.duration), width: a.width, height: a.height, has_audio: a.hasAudio, ...(a.is360 ? { is_360: true } : {}) })),
    markers: p.markers.map((m) => ({ time: r3(m.t), label: m.label })),
    magnetic_main_track: !!p.magnetic,
    notes: 'Piste 0 = tout en haut (dessinée par-dessus). Coordonnées x/y en fraction de l\'image, 0 = centre, y positif vers le bas.',
  };
}

// ---------- Exécution ----------

const ok = (data: unknown): ResultContent => JSON.stringify(data);

async function lookAtFrame(time: number): Promise<ResultContent> {
  const p = useEditor.getState().project;
  player.pause();
  player.seek(Math.max(0, Math.min(time, projectDuration(p))));
  // Laisse le temps aux vidéos de se positionner puis capture l'aperçu.
  await new Promise((r) => setTimeout(r, 700));
  const url = player.snapshot(1024);
  if (!url) return 'Aperçu indisponible.';
  return [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: url.split(',')[1] } },
    { type: 'text', text: `Image à ${r3(time)} s (format ${p.width}×${p.height}).` },
  ];
}

async function listCatalog(kind: string, query?: string): Promise<ResultContent> {
  const q = (query ?? '').toLowerCase();
  const match = (...xs: string[]) => !q || xs.some((x) => x.toLowerCase().includes(q));
  switch (kind) {
    case 'filters':
      return ok(FILTERS.filter((f) => match(f.id, f.name, f.cat)).map((f) => ({ id: f.id, name: f.name, category: f.cat })));
    case 'effects':
      return ok(EFFECTS.filter((e) => match(e.id, e.name, e.cat)).map((e) => ({ id: e.id, name: e.name, category: e.cat, params: e.params.map((p) => `${p.k} (${p.min}..${p.max}, défaut ${p.def})`) })));
    case 'transitions': {
      const list = await loadTransitions().catch(() => []);
      const classic = TRANSITIONS.filter((t) => match(t.id, t.name)).map((t) => ({ id: t.id, name: t.name }));
      const gl = list.filter((t) => match(t.n, prettyName(t.n), ...t.t)).slice(0, 80).map((t) => ({ id: `gl:${t.n}`, tags: t.t.slice(0, 4).join(', '), description: t.d.slice(0, 90) }));
      return ok({ classic, library: gl, total_library: list.length });
    }
    case 'animations':
      return ok(ANIMS.filter((a) => match(a.id, a.name)).map((a) => ({ id: a.id, name: a.name })));
    case 'loops':
      return ok(LOOPS.filter((a) => match(a.id, a.name)).map((a) => ({ id: a.id, name: a.name })));
    case 'text_styles':
      return ok(TEXT_PRESETS.filter((t) => match(t.id, t.name, t.cat)).map((t) => ({ id: t.id, name: t.name, category: t.cat, font: t.style.fontFamily })));
    case 'fonts': {
      await loadFontCatalog().catch(() => null);
      return ok(allFonts().filter((f) => match(f.family, f.category)).slice(0, 80).map((f) => `${f.family} (${f.category})`));
    }
    case 'sound_effects': {
      const { SFX, SFX_CATEGORIES, searchSfx } = await import('../media/sfx');
      const list = q ? searchSfx(q, 40) : SFX.slice(0, 0);
      return ok({
        categories: SFX_CATEGORIES.map((c) => `${c.id} (${SFX.filter((x) => x.cat === c.id).length})`),
        results: list.map((x) => ({ id: x.id, name: x.name, category: x.cat, duration: x.duration })),
        hint: q ? undefined : 'Passe une query (ex. « porte », « explosion », « chat ») pour obtenir des identifiants.',
      });
    }
    case 'face_lenses': {
      const { FACE_LENSES, BEAUTY_PRESETS } = await import('../engine/face');
      return ok({
        lenses: FACE_LENSES.filter((l) => match(l.id, l.name, l.cat)).map((l) => ({ id: l.id, name: l.name, category: l.cat, reacts_to: l.hint })),
        beauty_presets: BEAUTY_PRESETS.map((b) => ({ id: b.id, name: b.name })),
      });
    }
    case 'fill_templates': {
      const { FILL_TEMPLATES, templateDuration } = await import('../state/fillTemplates');
      return ok(FILL_TEMPLATES.filter((t) => match(t.id, t.name, t.cat, t.desc)).map((t) => ({ id: t.id, name: t.name, category: t.cat, ratio: t.ratio, shots: t.slots.length, duration: r3(templateDuration(t)), description: t.desc })));
    }
  }
  throw new InputError('Bibliothèque inconnue.');
}

const ANIM_IDS = new Set(ANIMS.map((a) => a.id));
const LOOP_IDS = new Set(LOOPS.map((a) => a.id));
const checkAnim = (v: string | undefined, loop = false) => {
  if (v === undefined) return undefined;
  if (!(loop ? LOOP_IDS : ANIM_IDS).has(v as AnimType & LoopType)) throw new InputError(`Animation inconnue : ${v}. Utilise list_catalog.`);
  return v;
};

function applyChanges(ids: string[], ch: Obj) {
  const s = useEditor.getState();
  const local: Record<string, number> = {};
  for (const c of s.project.clips) if (ids.includes(c.id)) local[c.id] = Math.min(Math.max(s.time - c.start, 0), c.duration);
  if (typeof ch.speed === 'number') setSpeed(ids, ch.speed, uid('ai'));
  if (typeof ch.duration === 'number') {
    update((p) => {
      for (const c of p.clips) if (ids.includes(c.id) && c.type !== 'video' && c.type !== 'audio') c.duration = Math.max(1 / p.fps, ch.duration as number);
    });
  }
  const anim = (ch.animation ?? {}) as Obj;
  const text = (ch.text ?? {}) as Obj;
  checkAnim(anim.in as string | undefined);
  checkAnim(anim.out as string | undefined);
  checkAnim(anim.loop as string | undefined, true);
  updateClips(ids, (c) => {
    const t = c.transform;
    const setAnimated = (prop: AnimProp, v: unknown) => {
      if (typeof v !== 'number') return;
      const kfs = c.keyframes[prop];
      if (kfs?.length) {
        const lt = local[c.id] ?? 0;
        const k = kfs.find((x) => Math.abs(x.t - lt) < 1 / 60);
        if (k) k.v = v;
        else {
          kfs.push({ t: lt, v, ease: 'ease' });
          kfs.sort((a, b) => a.t - b.t);
        }
      } else if (prop === 'volume') c.volume = v;
      else t[prop] = v;
    };
    if (typeof ch.name === 'string') c.name = ch.name;
    setAnimated('x', ch.x);
    setAnimated('y', ch.y);
    setAnimated('scale', ch.scale);
    setAnimated('rotation', ch.rotation);
    setAnimated('opacity', ch.opacity);
    setAnimated('volume', ch.volume);
    if (typeof ch.muted === 'boolean') c.muted = ch.muted;
    if (typeof ch.fade_in === 'number') c.fadeIn = Math.max(0, ch.fade_in);
    if (typeof ch.fade_out === 'number') c.fadeOut = Math.max(0, ch.fade_out);
    if (typeof ch.flip_h === 'boolean') t.flipH = ch.flip_h;
    if (typeof ch.flip_v === 'boolean') t.flipV = ch.flip_v;
    if (ch.fit === 'contain' || ch.fit === 'cover' || ch.fit === 'fill') c.fit = ch.fit;
    if (typeof ch.bg_blur === 'boolean') c.bgBlur = ch.bg_blur;
    if (typeof ch.blend === 'string') c.blend = ch.blend as Clip['blend'];
    if (ch.crop && typeof ch.crop === 'object') Object.assign(c.crop, ch.crop);
    if (ch.color && typeof ch.color === 'object') {
      Object.assign(c.color, ch.color);
      c.filterName = null;
    }
    if (ch.basic_effects && typeof ch.basic_effects === 'object') Object.assign(c.effects, ch.basic_effects);
    if (ch.chroma_key && typeof ch.chroma_key === 'object') Object.assign(c.chroma, ch.chroma_key);
    if (ch.mask && typeof ch.mask === 'object') Object.assign(c.mask, ch.mask as { type?: MaskType });
    if (typeof anim.in === 'string') c.anim.inType = anim.in as AnimType;
    if (typeof anim.in_duration === 'number') c.anim.inDuration = anim.in_duration;
    if (typeof anim.out === 'string') c.anim.outType = anim.out as AnimType;
    if (typeof anim.out_duration === 'number') c.anim.outDuration = anim.out_duration;
    if (typeof anim.loop === 'string') c.anim.loopType = anim.loop as LoopType;
    if (typeof anim.loop_speed === 'number') c.anim.loopSpeed = anim.loop_speed;
    if (typeof anim.loop_amount === 'number') c.anim.loopAmount = anim.loop_amount;
    if (c.text) {
      const tx = c.text;
      if (typeof text.content === 'string') {
        tx.content = text.content;
        c.name = text.content.split('\n')[0].slice(0, 40) || 'Texte';
      }
      if (typeof text.font === 'string') tx.fontFamily = text.font;
      if (typeof text.size === 'number') tx.fontSize = text.size;
      if (typeof text.color === 'string') tx.color = text.color;
      if (typeof text.bold === 'boolean') tx.bold = text.bold;
      if (typeof text.italic === 'boolean') tx.italic = text.italic;
      if (typeof text.uppercase === 'boolean') tx.uppercase = text.uppercase;
      if (text.align === 'left' || text.align === 'center' || text.align === 'right') tx.align = text.align;
      if (typeof text.stroke_width === 'number') tx.strokeWidth = text.stroke_width;
      if (typeof text.stroke_color === 'string') tx.strokeColor = text.stroke_color;
      if (typeof text.shadow === 'number') tx.shadow = text.shadow;
      if (typeof text.shadow_color === 'string') tx.shadowColor = text.shadow_color;
      if (typeof text.bg_color === 'string') tx.bgColor = text.bg_color;
      if (typeof text.bg_opacity === 'number') tx.bgOpacity = text.bg_opacity;
      if (typeof text.letter_spacing === 'number') tx.letterSpacing = text.letter_spacing;
    }
  });
}

const existing = (ids: string[]) => {
  const p = useEditor.getState().project;
  const missing = ids.filter((id) => !p.clips.some((c) => c.id === id));
  if (missing.length) throw new InputError(`Clips introuvables : ${missing.join(', ')}. Appelle get_project_state.`);
  return ids;
};

export async function execTool(name: string, input: unknown): Promise<{ content: ResultContent; isError?: boolean; label: string }> {
  const o = (input && typeof input === 'object' ? input : {}) as Obj;
  const s = () => useEditor.getState();
  try {
    endMerge();
    switch (name) {
      case 'get_project_state':
        return { content: ok(projectState()), label: 'Lecture du montage' };
      case 'look_at_frame': {
        const t = num(o, 'time')!;
        return { content: await lookAtFrame(t), label: `Regarde l'image à ${r3(t)} s` };
      }
      case 'list_catalog':
        return { content: await listCatalog(str(o, 'kind')!, str(o, 'query', true)), label: `Parcourt la bibliothèque (${o.kind})` };
      case 'add_media': {
        const assetId = str(o, 'asset_id')!;
        if (!s().project.assets.some((a) => a.id === assetId)) throw new InputError('Média introuvable.');
        const ti = num(o, 'track_index', true);
        const trackId = ti !== undefined ? s().project.tracks[ti]?.id : undefined;
        addAssetClip(assetId, { start: num(o, 'start', true), trackId, overwrite: trackId !== undefined });
        return { content: ok({ added_clip_id: s().selection[0] }), label: 'Ajoute un média' };
      }
      case 'add_text': {
        const preset = TEXT_PRESETS.find((p) => p.id === o.preset_id);
        const content = str(o, 'content')!;
        const start = num(o, 'start')!;
        s().time !== start && useEditor.setState({ time: start });
        const style = { ...(preset?.style ?? {}), content } as Obj;
        if (o.font) style.fontFamily = str(o, 'font');
        if (o.size !== undefined) style.fontSize = num(o, 'size');
        if (o.color) style.color = str(o, 'color');
        addTextClip(style, {
          anim: {
            ...defaultAnim(),
            inType: (checkAnim(str(o, 'in_animation', true)) ?? preset?.anim?.inType ?? 'fade') as AnimType,
            outType: (checkAnim(str(o, 'out_animation', true)) ?? preset?.anim?.outType ?? 'fade') as AnimType,
            loopType: (checkAnim(str(o, 'loop_animation', true), true) ?? preset?.anim?.loopType ?? 'none') as LoopType,
            inDuration: preset?.anim?.inDuration ?? 0.5,
          },
          transform: { x: num(o, 'x', true) ?? 0, y: num(o, 'y', true) ?? preset?.y ?? 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
        });
        const id = s().selection[0];
        const d = num(o, 'duration', true);
        if (d) updateClips([id], (c) => void (c.duration = Math.max(0.1, d)));
        return { content: ok({ added_clip_id: id }), label: `Ajoute le texte « ${content.slice(0, 30)} »` };
      }
      case 'update_clips': {
        const ids = existing(strs(o, 'clip_ids'));
        const ch = (o.changes ?? {}) as Obj;
        applyChanges(ids, ch);
        return { content: ok({ updated: ids.length }), label: `Modifie ${ids.length} clip(s)` };
      }
      case 'move_clip': {
        const id = existing([str(o, 'clip_id')!])[0];
        const c = s().project.clips.find((x) => x.id === id)!;
        const ti = num(o, 'track_index', true);
        moveClips([{ id, start: num(o, 'start')!, trackId: ti !== undefined ? s().project.tracks[ti]?.id ?? c.trackId : c.trackId }]);
        return { content: ok({ moved: id }), label: 'Déplace un clip' };
      }
      case 'trim_clip': {
        const id = existing([str(o, 'clip_id')!])[0];
        const ns = num(o, 'new_start', true);
        const ne = num(o, 'new_end', true);
        if (ns !== undefined) trimClip(id, 'start', ns, uid('ai'));
        if (ne !== undefined) trimClip(id, 'end', ne, uid('ai'));
        const c = s().project.clips.find((x) => x.id === id)!;
        return { content: ok({ start: r3(c.start), end: r3(clipEnd(c)) }), label: 'Rogne un clip' };
      }
      case 'split': {
        const before = new Set(s().project.clips.map((c) => c.id));
        splitAt(num(o, 'time')!, Array.isArray(o.clip_ids) ? strs(o, 'clip_ids') : undefined);
        const created = s().project.clips.filter((c) => !before.has(c.id)).map((c) => c.id);
        return { content: ok({ new_clip_ids: created }), label: `Coupe à ${r3(o.time as number)} s` };
      }
      case 'delete_clips': {
        const ids = existing(strs(o, 'clip_ids'));
        deleteClips(ids, o.close_gap === true);
        return { content: ok({ deleted: ids.length }), label: `Supprime ${ids.length} clip(s)` };
      }
      case 'apply_filter': {
        const f = FILTERS.find((x) => x.id === o.filter_id);
        if (!f) throw new InputError('Filtre inconnu. Utilise list_catalog filters.');
        applyFilter(existing(strs(o, 'clip_ids')), f);
        return { content: ok({ applied: f.id }), label: `Filtre « ${f.name} »` };
      }
      case 'add_effect': {
        const def = EFFECTS_BY_ID.get(str(o, 'effect_id')!);
        if (!def) throw new InputError('Effet inconnu. Utilise list_catalog effects.');
        const ids = strs(o, 'clip_ids');
        if (ids.length) existing(ids);
        addEffect(ids, def.id);
        const params = (o.params ?? {}) as Record<string, unknown>;
        const targets = ids.length ? ids : s().selection;
        updateClips(targets, (c) => {
          const e = c.fx[c.fx.length - 1];
          if (e?.type === def.id) for (const [k, v] of Object.entries(params)) if (typeof v === 'number') e.params[k] = v;
        });
        return { content: ok({ effect: def.id, clips: targets }), label: `Effet « ${def.name} »` };
      }
      case 'remove_effect':
        removeEffect(existing([str(o, 'clip_id')!])[0], str(o, 'effect_instance_id')!);
        return { content: ok({ removed: true }), label: 'Retire un effet' };
      case 'set_transition': {
        const id = existing([str(o, 'clip_id')!])[0];
        const tid = str(o, 'transition_id')!;
        if (tid.startsWith('gl:')) {
          await loadTransitions().catch(() => null);
          if (!getTransitionSync(tid.slice(3))) throw new InputError('Transition inconnue. Utilise list_catalog transitions.');
        } else if (tid !== 'none' && !TRANSITIONS.some((t) => t.id === tid)) throw new InputError('Transition inconnue.');
        const n = setTransition([id], tid as TransitionType, num(o, 'duration', true) ?? 0.7);
        if (!n && tid !== 'none') throw new InputError("Ce clip n'est pas collé à un clip précédent sur la même piste : une transition est impossible ici.");
        return { content: ok({ transition: tid }), label: 'Ajoute une transition' };
      }
      case 'add_keyframe': {
        const id = existing([str(o, 'clip_id')!])[0];
        const prop = str(o, 'property') as AnimProp;
        const t = num(o, 'time')!;
        const v = num(o, 'value')!;
        const ease = (str(o, 'easing', true) ?? 'ease') as 'ease' | 'linear' | 'hold';
        update((p) => {
          const c = p.clips.find((x) => x.id === id)!;
          const lt = Math.min(Math.max(t - c.start, 0), c.duration);
          const kfs = c.keyframes[prop] ?? [];
          if (!kfs.length) {
            // Première image clé : on garde la valeur actuelle comme point de départ au début du clip.
            const base = getProp(c, prop, 0);
            if (lt > 0.01) kfs.push({ t: 0, v: base, ease });
          }
          const i = kfs.findIndex((k) => Math.abs(k.t - lt) < 1 / 60);
          if (i >= 0) kfs[i] = { t: lt, v, ease };
          else kfs.push({ t: lt, v, ease });
          kfs.sort((a, b) => a.t - b.t);
          c.keyframes[prop] = kfs;
        });
        return { content: ok({ ok: true }), label: `Image clé (${prop})` };
      }
      case 'set_project_format': {
        const ratio = str(o, 'ratio', true);
        const res = num(o, 'resolution', true);
        const fps = num(o, 'fps', true);
        const bg = str(o, 'background', true);
        update((p) => {
          if (ratio || res) {
            const r = RATIOS.find((x) => x.id === ratio) ?? RATIOS.find((x) => Math.abs(x.w / x.h - p.width / p.height) < 0.01) ?? RATIOS[0];
            const short = res ?? Math.min(p.width, p.height);
            const k = short / Math.min(r.w, r.h);
            p.width = Math.round((r.w * k) / 2) * 2;
            p.height = Math.round((r.h * k) / 2) * 2;
          }
          if (fps) p.fps = fps;
          if (bg) p.background = bg;
        });
        const p = s().project;
        return { content: ok({ width: p.width, height: p.height, fps: p.fps }), label: 'Change le format' };
      }
      case 'freeze_frame':
        freezeFrame(num(o, 'time')!, num(o, 'duration', true) ?? 2);
        return { content: ok({ freeze_clip_id: s().selection[0] }), label: 'Arrêt sur image' };
      case 'detect_beats': {
        const times = markBeats(existing([str(o, 'clip_id')!])[0]);
        return { content: ok({ beats: times.map(r3) }), label: 'Repère les temps forts' };
      }
      case 'remove_silences': {
        const n = removeSilences(existing([str(o, 'clip_id')!])[0], num(o, 'threshold_db', true) ?? -38, num(o, 'min_duration', true) ?? 0.6);
        return { content: ok({ removed_ranges: n }), label: 'Supprime les silences' };
      }
      case 'detach_audio':
        detachAudio(existing([str(o, 'clip_id')!])[0]);
        return { content: ok({ ok: true }), label: 'Détache le son' };
      case 'seek':
        player.seek(num(o, 'time')!);
        return { content: ok({ playhead: s().time }), label: 'Déplace le curseur' };
      case 'undo_redo':
        if (o.action === 'redo') redo();
        else undo();
        return { content: ok({ ok: true }), label: o.action === 'redo' ? 'Rétablit' : 'Annule' };
      case 'generate_subtitles': {
        const ids = existing(strs(o, 'clip_ids'));
        const lang = str(o, 'language', true) ?? 'french';
        const style = str(o, 'style', true) ?? 'tiktok';
        const { transcribeClip, groupWords, placeCaptions, WHISPER_MODELS } = await import('./transcribe');
        const words = [];
        for (const id of ids) {
          const c = s().project.clips.find((x) => x.id === id)!;
          words.push(...(await transcribeClip(c, { model: WHISPER_MODELS[1].id, language: lang }, () => undefined)));
        }
        words.sort((a, b) => a.start - b.start);
        const caps = groupWords(words, s().project.height > s().project.width ? 22 : 34);
        placeCaptions(caps, style);
        return { content: ok({ captions: caps.length, preview: caps.slice(0, 5).map((c) => `${r3(c.start)}: ${c.text}`) }), label: `Sous-titres (${caps.length})` };
      }
      case 'duck_music': {
        const n = duckMusic(existing(strs(o, 'music_clip_ids')), num(o, 'depth_db', true) ?? 12);
        return { content: ok({ speech_passages: n }), label: 'Baisse la musique sous la voix' };
      }
      case 'normalize_audio': {
        const n = await normalizeClips(existing(strs(o, 'clip_ids')));
        return { content: ok({ normalized: n }), label: 'Harmonise le volume' };
      }
      case 'set_audio_effects': {
        const ids = existing(strs(o, 'clip_ids'));
        const map: Record<string, string> = { voice: 'voice', denoise: 'denoise', eq_low: 'eqLow', eq_mid: 'eqMid', eq_high: 'eqHigh', compressor: 'compressor', pitch: 'pitch', echo: 'echo', reverb: 'reverb' };
        updateClips(ids, (c) => {
          for (const [k, f] of Object.entries(map)) if (o[k] !== undefined) (c.audioFx as unknown as Record<string, unknown>)[f] = o[k];
        });
        return { content: ok({ updated: ids.length }), label: 'Traitement du son' };
      }
      case 'set_speed_ramp': {
        const ids = existing(strs(o, 'clip_ids'));
        const ramp = str(o, 'ramp', true);
        if (ramp !== undefined) {
          const cv = SPEED_CURVES.find((x) => x.id === ramp);
          if (ramp !== 'none' && !cv) throw new InputError('Rampe inconnue.');
          setSpeedCurve(ids, cv ? cv.points : null, cv ? cv.id : null);
        }
        if (typeof o.reverse === 'boolean') setReverse(ids, o.reverse);
        return { content: ok({ updated: ids.length }), label: 'Vitesse' };
      }
      case 'apply_template': {
        const id = str(o, 'template_id')!;
        const { FILL_TEMPLATES } = await import('../state/fillTemplates');
        const ft = FILL_TEMPLATES.find((x) => x.id === id);
        if (ft) {
          const { applyFillTemplate } = await import('../state/fillTemplates');
          const { fillAllPlaceholders } = await import('../state/actions');
          const assetIds = Array.isArray(o.fill_with_asset_ids) ? strs(o, 'fill_with_asset_ids') : undefined;
          await applyFillTemplate(ft, { noConfirm: true });
          if (assetIds?.length) fillAllPlaceholders(assetIds);
          const left = s().project.clips.filter((c) => c.placeholder).length;
          return { content: ok({ applied: ft.id, empty_slots_left: left }), label: `Modèle « ${ft.name} »` };
        }
        const { TEMPLATES } = await import('../state/templates');
        const t = TEMPLATES.find((x) => x.id === id);
        if (!t) throw new InputError("Modèle inconnu. Utilise list_catalog kind='fill_templates'.");
        await t.run();
        return { content: ok({ applied: t.id }), label: `Modèle « ${t.name} »` };
      }
      case 'fill_placeholders': {
        const { fillAllPlaceholders, fillPlaceholder } = await import('../state/actions');
        const clipId = str(o, 'clip_id', true);
        if (clipId) {
          const assetId = str(o, 'asset_id')!;
          if (!s().project.assets.some((a) => a.id === assetId)) throw new InputError('Média introuvable.');
          fillPlaceholder(existing([clipId])[0], assetId);
          return { content: ok({ filled: 1 }), label: 'Remplit une case' };
        }
        const n = fillAllPlaceholders(Array.isArray(o.asset_ids) ? strs(o, 'asset_ids') : undefined);
        return { content: ok({ filled: n, empty_slots_left: s().project.clips.filter((c) => c.placeholder).length }), label: `Remplit ${n} case${n > 1 ? 's' : ''}` };
      }
      case 'apply_face_filter': {
        const ids = existing(strs(o, 'clip_ids'));
        const { setFaceLens, setFaceValues, removeFace } = await import('../state/actions');
        const { BEAUTY_PRESETS, FACE_LENS_BY_ID } = await import('../engine/face');
        if (o.remove) {
          removeFace(ids);
          return { content: ok({ removed: true }), label: 'Retire le filtre visage' };
        }
        const done: string[] = [];
        const lens = str(o, 'lens', true);
        if (lens !== undefined) {
          const lid = lens === 'none' || lens === '' ? null : lens;
          if (lid && !FACE_LENS_BY_ID.has(lid)) throw new InputError("Effet visage inconnu. Utilise list_catalog kind='face_lenses'.");
          setFaceLens(ids, lid);
          done.push(lid ? FACE_LENS_BY_ID.get(lid)!.name : 'aucun effet');
        }
        const beauty = str(o, 'beauty', true);
        if (beauty) {
          const b = BEAUTY_PRESETS.find((x) => x.id === beauty);
          if (!b) throw new InputError('Retouche inconnue : natural, glam, soft, doll, night, v-shape, reset.');
          setFaceValues(ids, b.values);
          done.push(b.name);
        }
        if (o.values && typeof o.values === 'object') {
          const allowed = new Set(['amount', 'smooth', 'glow', 'eyes', 'slim', 'chin', 'nose', 'mouth', 'smile', 'head', 'lips', 'blush', 'shadow', 'lipColor', 'blushColor', 'shadowColor']);
          const vals: Obj = {};
          for (const [k, v] of Object.entries(o.values as Obj)) {
            if (!allowed.has(k)) continue;
            if (k.endsWith('Color') ? typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) : typeof v === 'number' && isFinite(v)) vals[k] = k.endsWith('Color') ? v : Math.max(-2, Math.min(2, v as number));
          }
          setFaceValues(ids, vals);
          done.push('réglages');
        }
        return { content: ok({ applied: done, clips: ids }), label: `Visage : ${done.join(', ') || 'rien'}` };
      }
      case 'set_360_view': {
        const id = existing([str(o, 'clip_id')!])[0];
        const { setVr, setVrKeyframe, clearVrKeyframes } = await import('../state/actions');
        const { VR_PRESETS } = await import('../engine/vr360');
        const { defaultVr } = await import('../state/defaults');
        if (o.enabled === false) {
          setVr([id], null);
          return { content: ok({ enabled: false }), label: 'Désactive le 360°' };
        }
        const clip = () => s().project.clips.find((c) => c.id === id)!;
        if (clip().type !== 'video' && clip().type !== 'image') throw new InputError('Le 360° ne marche que sur une vidéo ou une photo.');
        if (!clip().vr?.enabled) setVr([id], { ...defaultVr(o.source === 'dfisheye'), enabled: true });
        if (o.source === 'equirect' || o.source === 'dfisheye') setVr([id], { source: o.source });
        if (o.clear_keyframes) clearVrKeyframes(id, -1, clip().duration + 1);
        const view: Record<string, number> = {};
        const pr = str(o, 'preset', true);
        if (pr) {
          const p = VR_PRESETS.find((x) => x.id === pr);
          if (!p) throw new InputError('Préréglage inconnu : ' + VR_PRESETS.map((x) => x.id).join(', '));
          Object.assign(view, p.view);
        }
        for (const k of ['yaw', 'pitch', 'roll', 'fov', 'planet'] as const) {
          const v = num(o, k, true);
          if (v !== undefined) view[k] = v;
        }
        if (view.fov !== undefined) view.fov = Math.max(30, Math.min(300, view.fov));
        if (view.planet !== undefined) view.planet = Math.max(0, Math.min(1, view.planet));
        if (view.pitch !== undefined) view.pitch = Math.max(-90, Math.min(90, view.pitch));
        const t = num(o, 'time', true);
        if (t !== undefined) {
          const c = clip();
          const lt = Math.max(0, Math.min(c.duration, t - c.start));
          const cur = c.vr!;
          setVrKeyframe(id, lt, { yaw: cur.yaw, pitch: cur.pitch, roll: cur.roll, fov: cur.fov, planet: cur.planet, ...view });
        } else if (Object.keys(view).length) setVr([id], view);
        return { content: ok({ video_360: clip().vr, keyframed_at: t }), label: t !== undefined ? 'Image clé de cadrage 360°' : 'Cadrage 360°' };
      }
      case 'add_sound_effect': {
        const { SFX_BY_ID, searchSfx } = await import('../media/sfx');
        const { addSfxToTimeline } = await import('../ui/SoundsTab');
        const id = str(o, 'sfx_id', true);
        const query = str(o, 'query', true);
        const def = (id && SFX_BY_ID.get(id)) || (query ? searchSfx(query, 1)[0] : undefined) || (id ? searchSfx(id.replace(/[-_]/g, ' '), 1)[0] : undefined);
        if (!def) throw new InputError('Aucun bruitage trouvé : essaie d’autres mots-clés ou list_catalog kind="sound_effects".');
        await addSfxToTimeline(def, Math.max(0, Math.round(num(o, 'variant', true) ?? 0)), num(o, 'time')!);
        const vol = num(o, 'volume', true);
        const clipId = s().selection[0];
        if (vol !== undefined && clipId) updateClips([clipId], (c) => void (c.volume = vol));
        return { content: ok({ added: def.id, name: def.name, clip_id: clipId, duration: def.duration }), label: `Bruitage « ${def.name} »` };
      }
      case 'generate_music': {
        const { generateMusic, MUSIC_STYLES } = await import('../media/music');
        const { encodeWav } = await import('../export/exporter');
        const { importFiles } = await import('../persist/session');
        const st = MUSIC_STYLES.find((x) => x.id === o.style) ?? MUSIC_STYLES[0];
        const dur = num(o, 'duration', true) ?? Math.max(15, projectDuration(s().project));
        const buf = await generateMusic(st.id, dur, Math.floor(Math.random() * 1e9));
        const [a] = await importFiles([{ file: new File([encodeWav(buf)], `Musique ${st.name}.wav`, { type: 'audio/wav' }) }]);
        if (!a) throw new InputError('Création de la musique impossible.');
        addAssetClip(a.id, { start: 0 });
        const id = s().selection[0];
        const vol = num(o, 'volume', true) ?? 0.4;
        updateClips([id], (c) => {
          c.volume = vol;
          c.fadeOut = 2;
        });
        return { content: ok({ music_clip_id: id }), label: `Musique « ${st.name} »` };
      }
      case 'video_ai': {
        const id = existing([str(o, 'clip_id')!])[0];
        const { stabilizeClip, autoReframe } = await import('./motion');
        if (o.action === 'stabilize') await stabilizeClip(id);
        else if (o.action === 'reframe') await autoReframe(id);
        else updateClips([id], (c) => void (c.segment = { ...c.segment, enabled: o.enabled !== false }));
        return { content: ok({ done: o.action }), label: o.action === 'stabilize' ? 'Stabilise' : o.action === 'reframe' ? 'Recadre sur le visage' : 'Détourage IA' };
      }
      case 'match_color':
        await matchColor(existing(strs(o, 'clip_ids')), existing([str(o, 'reference_clip_id')!])[0]);
        return { content: ok({ ok: true }), label: 'Harmonise les couleurs' };
      case 'add_marker': {
        const t = num(o, 'time')!;
        const label = str(o, 'label', true);
        update((p) => void p.markers.push({ id: uid('m_'), t, label: label ?? `Repère ${p.markers.length + 1}`, color: '#ffc542' }));
        return { content: ok({ ok: true }), label: 'Ajoute un repère' };
      }
      case 'group_clips': {
        const ids = existing(strs(o, 'clip_ids'));
        if (o.ungroup) ungroupClips(ids);
        else groupClips(ids);
        return { content: ok({ ok: true }), label: o.ungroup ? 'Dégroupe' : 'Groupe' };
      }
      case 'remember': {
        const note = str(o, 'note')!;
        addMemory(note);
        return { content: ok({ saved: true }), label: 'Retient une préférence' };
      }
    }
    return { content: `Outil inconnu : ${name}`, isError: true, label: name };
  } catch (e) {
    return { content: (e as Error).message || String(e), isError: true, label: name };
  }
}
