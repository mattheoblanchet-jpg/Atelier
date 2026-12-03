// Modèles « à remplir » façon CapCut : une structure de montage complète (rythme calé sur la musique,
// transitions, effets, textes, bruitages) avec des cases vides à remplacer par tes vidéos.
// Et « Mes modèles » : n'importe quel montage peut devenir un modèle réutilisable.

import type { Clip, ClipAnim, Project, Track, TransitionType } from '../types';
import { beginBatch, endBatch, toast, update, useEditor } from './store';
import { applyFilter, fillAllPlaceholders, mainTrackId, setFaceValues } from './actions';
import { defaultAnim, makeClip, RATIOS, uid } from './defaults';
import { addMusic, addPresetText, addSfx, adjustment } from './templates';
import { MUSIC_STYLES } from '../media/music';
import { FILTERS } from '../ui/presets';
import { EFFECTS_BY_ID, defaultEffectParams } from '../engine/effects';
import { BEAUTY_PRESETS } from '../engine/face';
import { clipEnd } from '../engine/timeline';

export interface Slot {
  /** Durée en temps (battements) de la musique du modèle, ou en secondes si `d` est donné. */
  b?: number;
  d?: number;
  label: string;
  fx?: string[];
  trans?: TransitionType;
  tdur?: number;
  anim?: Partial<ClipAnim>;
}

export interface SlotText {
  /** Case où le texte apparaît (ou instant absolu `at`). */
  slot?: number;
  at?: number;
  /** Durée (par défaut : celle de la case). */
  d?: number;
  off?: number;
  preset: string;
  content: string;
  x?: number;
  y?: number;
}

export interface FillTemplate {
  id: string;
  name: string;
  emoji: string;
  cat: 'TikTok / Reels' | 'YouTube';
  desc: string;
  ratio: string;
  music?: string;
  musicVolume?: number;
  /** Son d'origine des vidéos coupé (montage rythmé sur la musique). */
  mute?: boolean;
  filter?: string;
  beauty?: string;
  slots: Slot[];
  texts?: SlotText[];
  sfx?: { slot?: number; at?: number; id: string }[];
  adjust?: { effect?: string; filter?: string }[];
}

const S = (label: string, b: number, extra: Partial<Slot> = {}): Slot => ({ label, b, ...extra });

export const FILL_TEMPLATES: FillTemplate[] = [
  // ---------- TikTok / Reels / Shorts ----------
  {
    id: 'mini-vlog', name: 'Mini-vlog rapide', emoji: '📱', cat: 'TikTok / Reels', ratio: '9:16', music: 'pop', mute: true, filter: 'vivid',
    desc: '8 plans calés sur la musique, flashs, zooms et accroche en haut.',
    slots: [
      S('Accroche : le moment fort', 2, { fx: ['zoom-pulse'] }), S('Le réveil', 2, { trans: 'dip-white', tdur: 0.2 }), S('En route', 2), S("L'endroit", 2, { trans: 'dip-white', tdur: 0.2 }),
      S('Un détail', 2), S('Les gens', 2, { trans: 'dip-white', tdur: 0.2 }), S('Le meilleur moment', 2, { fx: ['shake'] }), S('La fin', 4, { trans: 'dissolve', tdur: 0.4 }),
    ],
    texts: [{ slot: 0, d: 2.5, preset: 'hook', content: 'une journée avec moi ☀️', y: -0.32 }],
    sfx: [{ slot: 0, id: 'whoosh' }],
  },
  {
    id: 'day-in-life', name: 'Une journée dans ma vie', emoji: '☀️', cat: 'TikTok / Reels', ratio: '9:16', music: 'lofi', mute: true, filter: 'vlog',
    desc: "Les heures de ta journée s'affichent sur chaque plan, ambiance lo-fi.",
    slots: ['7h00 ☕ Réveil', '8h30 🥐 Petit-déj', '10h00 💻 Travail', '12h30 🍜 Déjeuner', '15h00 🚶 Balade', '18h00 🏋️ Sport', '20h00 🍝 Dîner', '23h00 😴 Dodo'].map((l, i) =>
      S(l, 4, i ? { trans: 'dissolve', tdur: 0.35 } : {}),
    ),
    texts: [
      { slot: 0, d: 2.5, preset: 'emoji-title', content: 'Une journée dans ma vie', y: -0.3 },
      ...['7h00 ☕', '8h30 🥐', '10h00 💻', '12h30 🍜', '15h00 🚶', '18h00 🏋️', '20h00 🍝', '23h00 😴'].map((c, i) => ({ slot: i, preset: 'caption', content: c, y: 0.3 })),
    ],
  },
  {
    id: 'grwm', name: 'GRWM (prépare-toi avec moi)', emoji: '💄', cat: 'TikTok / Reels', ratio: '9:16', music: 'lofi', musicVolume: 0.2, beauty: 'natural', filter: 'skin',
    desc: 'Étapes de ta routine, retouche douce du visage, paillettes sur le résultat.',
    slots: [S('Ma peau', 6), S('Le teint', 6, { trans: 'dissolve', tdur: 0.4 }), S('Les yeux', 6, { trans: 'dissolve', tdur: 0.4 }), S('Les lèvres', 6, { trans: 'dissolve', tdur: 0.4 }), S('Les cheveux', 6, { trans: 'dissolve', tdur: 0.4 }), S('Le résultat ✨', 8, { trans: 'dip-white', tdur: 0.4, fx: ['sparkles'] })],
    texts: [{ slot: 0, d: 3, preset: 'pov', content: 'GRWM : prépare-toi avec moi 💄', y: -0.32 }, { slot: 5, preset: 'outline', content: 'READY ✨', y: -0.3 }],
    sfx: [{ slot: 5, id: 'magic' }],
  },
  {
    id: 'before-after', name: 'Avant / Après', emoji: '✨', cat: 'TikTok / Reels', ratio: '9:16', music: 'electro', mute: true,
    desc: 'La transformation : « avant », flash, puis « après » qui brille.',
    slots: [S('AVANT', 8), S('APRÈS', 12, { trans: 'dip-white', tdur: 0.3, fx: ['sparkles', 'glow'] })],
    texts: [{ slot: 0, preset: 'outline', content: 'AVANT', y: -0.34 }, { slot: 1, preset: 'outline', content: 'APRÈS ✨', y: -0.34 }],
    sfx: [{ slot: 1, id: 'magic' }],
  },
  {
    id: 'top5', name: 'Top 5', emoji: '🏆', cat: 'TikTok / Reels', ratio: '9:16', music: 'trap', mute: true,
    desc: 'Un classement du n°5 au n°1 avec gros numéros et whoosh entre chaque.',
    slots: [S('Le sujet du top', 4), ...['N°5', 'N°4', 'N°3', 'N°2', 'N°1 🏆'].map((l) => S(l, 6, { trans: 'push-left', tdur: 0.3 }))],
    texts: [
      { slot: 0, preset: 'hook', content: 'MON TOP 5 🔥', y: -0.3 },
      ...['#5', '#4', '#3', '#2', '#1'].map((c, i) => ({ slot: i + 1, preset: 'counter', content: c, y: -0.3 })),
    ],
    sfx: [1, 2, 3, 4, 5].map((slot) => ({ slot, id: 'swoosh' })),
  },
  {
    id: 'pov', name: 'POV', emoji: '🎬', cat: 'TikTok / Reels', ratio: '9:16', music: 'chill', mute: true, filter: 'dreamy-cine',
    desc: 'Texte « POV » en haut pendant toute la vidéo, plans doux enchaînés.',
    slots: [S('Plan 1', 5), S('Plan 2', 5, { trans: 'dissolve', tdur: 0.6 }), S('Plan 3', 5, { trans: 'dissolve', tdur: 0.6 }), S('Plan 4', 5, { trans: 'dissolve', tdur: 0.6 })],
    texts: [{ at: 0, d: 999, preset: 'pov', content: 'POV : tu as enfin pris des vacances', y: -0.33 }],
  },
  {
    id: 'beat-cuts', name: 'Coupes au rythme', emoji: '⚡', cat: 'TikTok / Reels', ratio: '9:16', music: 'electro', mute: true, filter: 'crisp',
    desc: '12 coupes sur chaque temps avec effets glitch et zoom, impact final.',
    slots: [...Array.from({ length: 11 }, (_, i) => S(`Coupe ${i + 1}`, 1, { fx: [['zoom-pulse', 'rgb-split', 'shake'][i % 3]] })), S('Plan final', 6, { fx: ['slow-zoom'] })],
    sfx: [{ slot: 11, id: 'transition-boom' }],
  },
  {
    id: 'photo-dump', name: 'Photo dump', emoji: '🖼️', cat: 'TikTok / Reels', ratio: '4:5', music: 'acoustic', filter: 'portra',
    desc: '10 photos qui défilent au rythme, son d’appareil photo et titre manuscrit.',
    slots: Array.from({ length: 10 }, (_, i) => S(`Photo ${i + 1}`, 2, i ? { trans: 'push-up', tdur: 0.25 } : {})),
    texts: [{ slot: 0, d: 3, preset: 'handwritten', content: 'photo dump 📸', y: 0.3 }],
    sfx: Array.from({ length: 10 }, (_, slot) => ({ slot, id: 'shutter' })),
  },
  {
    id: 'recipe', name: 'Recette', emoji: '🍳', cat: 'TikTok / Reels', ratio: '9:16', music: 'acoustic', musicVolume: 0.25, filter: 'warm',
    desc: 'Ingrédients, étapes numérotées et plat final, look chaleureux.',
    slots: [S('Les ingrédients', 6), S('Étape 1', 6, { trans: 'wipe-left', tdur: 0.3 }), S('Étape 2', 6, { trans: 'wipe-left', tdur: 0.3 }), S('Étape 3', 6, { trans: 'wipe-left', tdur: 0.3 }), S('Étape 4', 6, { trans: 'wipe-left', tdur: 0.3 }), S('Le plat fini 😋', 8, { trans: 'dip-white', tdur: 0.3, fx: ['sparkles'] })],
    texts: [
      { slot: 0, preset: 'question', content: 'Les ingrédients 🛒', y: -0.33 },
      ...[1, 2, 3, 4].map((i) => ({ slot: i, preset: 'caption', content: `Étape ${i}`, y: -0.33 })),
      { slot: 5, preset: 'outline', content: 'BON APPÉTIT !', y: -0.3 },
    ],
    sfx: [{ slot: 5, id: 'tada' }],
  },
  {
    id: 'storytime', name: 'Storytime', emoji: '🗣️', cat: 'TikTok / Reels', ratio: '9:16', music: 'lofi', musicVolume: 0.12,
    desc: 'Face caméra en 3 parties, accroche choc, ta voix reste au premier plan.',
    slots: [{ label: 'Le contexte', d: 8 }, { label: 'Le moment où tout bascule', d: 10, trans: 'dip-white', tdur: 0.2 }, { label: 'La fin de l’histoire', d: 8, trans: 'dip-white', tdur: 0.2 }],
    texts: [{ slot: 0, d: 2.5, preset: 'hook', content: 'STORYTIME 😱', y: -0.3 }],
    sfx: [{ slot: 1, id: 'meme-boom' }],
  },
  {
    id: 'workout', name: 'Sport / motivation', emoji: '💪', cat: 'TikTok / Reels', ratio: '9:16', music: 'trap', mute: true, filter: 'drama',
    desc: 'Montage énergique : contrastes forts, secousses sur les temps forts.',
    slots: Array.from({ length: 8 }, (_, i) => S(`Exercice ${i + 1}`, 4, { fx: i % 2 ? ['shake'] : ['zoom-pulse'], trans: i ? 'dip-black' : undefined, tdur: 0.15 })),
    texts: [{ slot: 0, d: 2, preset: 'impact', content: "LET'S GO 💪", y: -0.25 }, { slot: 7, preset: 'outline', content: 'FINI ✅', y: -0.25 }],
    sfx: [{ slot: 0, id: 'whoosh-hit' }],
  },

  // ---------- YouTube ----------
  {
    id: 'travel', name: 'Vlog voyage', emoji: '✈️', cat: 'YouTube', ratio: '16:9', music: 'acoustic', mute: true, filter: 'golden-hour',
    desc: 'Transitions dynamiques, look doré, titre du lieu, musique acoustique.',
    slots: ["L'arrivée", 'La ville', 'Un panorama', 'La nourriture', 'Les rencontres', 'Une activité', 'Le coucher de soleil', 'Le départ'].map((l, i) =>
      S(l, 4, i ? { trans: (['gl:CrossZoom', 'gl:Directional', 'dissolve', 'gl:SimpleZoom'] as TransitionType[])[i % 4], tdur: 0.7 } : {}),
    ),
    texts: [{ slot: 0, d: 3, preset: 'location', content: '📍 Ma destination', x: -0.3, y: 0.32 }],
    sfx: [{ slot: 0, id: 'whoosh' }],
  },
  {
    id: 'cinematic', name: 'Vlog cinématique', emoji: '🎞️', cat: 'YouTube', ratio: '16:9', music: 'cinematic', mute: true, filter: 'blockbuster',
    desc: 'Bandes cinéma, grain, zooms lents, titre élégant et fondus longs.',
    slots: Array.from({ length: 6 }, (_, i) => S(['Plan large', 'Détail', 'Mouvement', 'Portrait', 'Paysage', 'Plan final'][i], 8, { fx: ['slow-zoom'], trans: i ? 'dissolve' : undefined, tdur: 1 })),
    texts: [{ slot: 0, off: 0.8, d: 4, preset: 'cinema', content: 'CHAPITRE 1' }],
    adjust: [{ effect: 'letterbox' }, { effect: 'old-film' }],
    sfx: [{ at: 0, id: 'riser' }],
  },
  {
    id: 'channel-intro', name: 'Intro de chaîne', emoji: '🎬', cat: 'YouTube', ratio: '16:9', music: 'electro', mute: true, filter: 'vivid',
    desc: 'Flashs ultra-rapides de tes meilleurs plans puis ton nom en grand.',
    slots: [...Array.from({ length: 6 }, (_, i) => S(`Flash ${i + 1}`, 1, { fx: [i % 2 ? 'rgb-split' : 'glitch'] })), S('Toi, face caméra', 8, { trans: 'dip-white', tdur: 0.2 })],
    texts: [{ slot: 6, off: 0.2, preset: 'big-bold', content: '{nom}' }],
    sfx: [{ at: 0, id: 'glitch' }, { slot: 6, id: 'whoosh-hit' }],
  },
  {
    id: 'weekly', name: 'Vlog de la semaine', emoji: '🗓️', cat: 'YouTube', ratio: '16:9', music: 'lofi', mute: true, filter: 'nineties',
    desc: 'Un plan par jour, du lundi au dimanche, avec le nom du jour.',
    slots: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((l, i) => S(l, 6, i ? { trans: 'push-left', tdur: 0.4 } : {})),
    texts: ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE'].map((c, i) => ({ slot: i, d: 2.5, preset: 'chapter', content: c })),
  },
  {
    id: 'unboxing', name: 'Unboxing / test', emoji: '📦', cat: 'YouTube', ratio: '16:9', music: 'pop', musicVolume: 0.15, filter: 'clear',
    desc: 'Le colis, l’ouverture, la découverte, l’essai et ton verdict.',
    slots: [S('Le colis 📦', 6), S("L'ouverture", 10, { trans: 'dissolve', tdur: 0.4 }), S('La découverte', 10, { trans: 'dissolve', tdur: 0.4 }), S('En action', 12, { trans: 'dissolve', tdur: 0.4 }), S('Mon verdict ⭐', 10, { trans: 'dip-white', tdur: 0.3 })],
    texts: [
      { slot: 0, preset: 'lower', content: 'UNBOXING\nle colis est arrivé', x: -0.28, y: 0.3 },
      { slot: 4, preset: 'question', content: 'Mon verdict : ⭐⭐⭐⭐', y: -0.3 },
    ],
    sfx: [{ slot: 2, id: 'tada' }],
  },
];

export const FILL_CATS = ['TikTok / Reels', 'YouTube'] as const;

const st = () => useEditor.getState();

export function templateDuration(t: FillTemplate) {
  const bpm = MUSIC_STYLES.find((m) => m.id === t.music)?.bpm ?? 100;
  return t.slots.reduce((a, s) => a + slotSeconds(s, bpm), 0);
}

const slotSeconds = (s: Slot, bpm: number) => s.d ?? ((s.b ?? 4) * 60) / bpm;

/** Vide la timeline (les médias importés restent dans la médiathèque). */
function resetTimeline(ratio: { w: number; h: number }) {
  update((p) => {
    p.width = ratio.w;
    p.height = ratio.h;
    p.clips = [];
  });
}

function confirmReplace(): boolean {
  if (!st().project.clips.length) return true;
  return confirm('Ce modèle remplace le montage actuel (tes médias restent dans la médiathèque, et un Annuler le retire). Continuer ?');
}

export async function applyFillTemplate(t: FillTemplate, opts: { noConfirm?: boolean } = {}) {
  if (!opts.noConfirm && !confirmReplace()) return false;
  const ratio = RATIOS.find((r) => r.id === t.ratio) ?? RATIOS[0];
  const bpm = MUSIC_STYLES.find((m) => m.id === t.music)?.bpm ?? 100;
  beginBatch();
  try {
    resetTimeline(ratio);
    const trackId = mainTrackId(st().project)!;
    const starts: number[] = [];
    const ids: string[] = [];
    update((p) => {
      let at = 0;
      t.slots.forEach((s, i) => {
        const d = slotSeconds(s, bpm);
        const c = makeClip('image', trackId, at, d);
        c.placeholder = { label: `${i + 1} · ${s.label}` };
        c.name = s.label;
        c.fit = 'cover';
        c.volume = t.mute ? 0 : 1;
        if (s.anim) c.anim = { ...defaultAnim(), ...s.anim };
        if (i > 0 && s.trans && s.trans !== 'none') c.transition = { type: s.trans, duration: Math.min(s.tdur ?? 0.5, d / 2, slotSeconds(t.slots[i - 1], bpm) / 2) };
        for (const fx of s.fx ?? []) {
          const def = EFFECTS_BY_ID.get(fx);
          if (def) c.fx.push({ id: uid('e_'), type: fx, enabled: true, params: defaultEffectParams(def) });
        }
        p.clips.push(c);
        starts.push(at);
        ids.push(c.id);
        at += d;
      });
    });
    const total = starts.length ? starts[starts.length - 1] + slotSeconds(t.slots[t.slots.length - 1], bpm) : 0;
    if (t.filter) {
      const f = FILTERS.find((x) => x.id === t.filter);
      if (f) applyFilter(ids, f);
    }
    if (t.beauty) {
      const b = BEAUTY_PRESETS.find((x) => x.id === t.beauty);
      if (b) setFaceValues(ids, b.values);
    }
    for (const a of t.adjust ?? []) adjustment(0, total, a.effect, a.filter);
    for (const tx of t.texts ?? []) {
      const at = (tx.slot != null ? starts[tx.slot] ?? 0 : tx.at ?? 0) + (tx.off ?? 0);
      const d = Math.min(tx.d ?? (tx.slot != null ? slotSeconds(t.slots[tx.slot], bpm) : 3), Math.max(0.5, total - at));
      const id = addPresetText(tx.preset, at, d, tx.content.replace('{nom}', st().project.name.toUpperCase()));
      if (tx.x != null || tx.y != null) {
        update((p) => {
          const c = p.clips.find((x) => x.id === id);
          if (!c) return;
          if (tx.x != null) c.transform.x = tx.x;
          if (tx.y != null) c.transform.y = tx.y;
        });
      }
    }
    for (const fx of t.sfx ?? []) await addSfx(fx.id, fx.slot != null ? starts[fx.slot] ?? 0 : fx.at ?? 0);
    if (t.music) await addMusic(t.music, total, `Musique — ${t.name}`, t.musicVolume ?? 0.6);
    useEditor.setState({ time: 0, selection: [] });
    const filled = fillAllPlaceholders();
    toast(
      filled
        ? `Modèle « ${t.name} » rempli avec tes médias. Glisse une autre vidéo sur une case pour la remplacer.`
        : `Modèle « ${t.name} » prêt : glisse tes vidéos sur les ${t.slots.length} cases violettes, ou clique sur une case puis choisis un média.`,
    );
  } finally {
    endBatch();
  }
  return true;
}

// ---------- Mes modèles ----------

export interface MyTemplate {
  id: string;
  name: string;
  createdAt: number;
  width: number;
  height: number;
  tracks: Track[];
  clips: Clip[];
  slots: number;
  duration: number;
}

const KEY = 'atelier.myTemplates';

export function loadMyTemplates(): MyTemplate[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as MyTemplate[];
  } catch {
    return [];
  }
}

function saveMyTemplates(list: MyTemplate[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 40)));
    return true;
  } catch {
    toast("Impossible d'enregistrer le modèle (stockage du navigateur plein).");
    return false;
  }
}

/** Transforme le montage actuel en modèle : vidéos et photos deviennent des cases à remplir, le reste est gardé. */
export function saveCurrentAsTemplate(name: string): MyTemplate | null {
  const p: Project = st().project;
  const visual = p.clips.filter((c) => c.type === 'video' || c.type === 'image');
  if (!visual.length && !p.clips.some((c) => c.type === 'text')) {
    toast("Ton montage est vide : ajoute des vidéos, des textes ou des effets avant d'en faire un modèle.");
    return null;
  }
  let n = 0;
  const clips: Clip[] = [...p.clips]
    .sort((a, b) => a.start - b.start)
    .filter((c) => c.type !== 'audio')
    .map((c) => {
      const x: Clip = JSON.parse(JSON.stringify(c));
      if (x.type === 'video' || x.type === 'image') {
        n++;
        x.type = 'image';
        x.assetId = null;
        x.placeholder = { label: `${n} · ${c.placeholder?.label.replace(/^\d+ · /, '') ?? 'Plan ' + n}` };
        x.vr = null;
        x.motion = null;
        x.inPoint = 0;
        x.linkId = null;
      }
      return x;
    });
  const tpl: MyTemplate = {
    id: uid('t_'),
    name: name.trim() || 'Mon modèle',
    createdAt: Date.now(),
    width: p.width,
    height: p.height,
    tracks: JSON.parse(JSON.stringify(p.tracks)),
    clips,
    slots: n,
    duration: Math.max(0, ...clips.map(clipEnd)),
  };
  if (!saveMyTemplates([tpl, ...loadMyTemplates()])) return null;
  toast(`Modèle « ${tpl.name} » enregistré (${n} case${n > 1 ? 's' : ''} à remplir).`);
  return tpl;
}

export function deleteMyTemplate(id: string) {
  saveMyTemplates(loadMyTemplates().filter((t) => t.id !== id));
}

export function applyMyTemplate(t: MyTemplate) {
  if (!confirmReplace()) return false;
  beginBatch();
  try {
    update((p) => {
      const trackMap = new Map<string, string>();
      p.width = t.width;
      p.height = t.height;
      p.tracks = t.tracks.map((tr) => {
        const id = uid('t_');
        trackMap.set(tr.id, id);
        return { ...tr, id };
      });
      p.clips = t.clips
        .filter((c) => trackMap.has(c.trackId))
        .map((c) => ({ ...JSON.parse(JSON.stringify(c)), id: uid('c_'), trackId: trackMap.get(c.trackId)!, groupId: null, linkId: null }));
    });
    useEditor.setState({ time: 0, selection: [] });
    const filled = fillAllPlaceholders();
    toast(filled ? `Modèle « ${t.name} » rempli avec tes médias.` : `Modèle « ${t.name} » prêt : glisse tes vidéos sur les cases.`);
  } finally {
    endBatch();
  }
  return true;
}
