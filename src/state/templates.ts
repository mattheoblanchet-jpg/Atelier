// Modèles prêts à l'emploi : intro, outro, montage voyage, vlog, TikTok, cinéma, rétro.

import { addAdjustmentClip, addAssetClip, addEffect, addTextClip, applyFilter, mainTrackId, normalizeClips, removeSilences, setTransition, updateClips } from './actions';
import { beginBatch, endBatch, toast, update, useEditor } from './store';
import { defaultAnim } from './defaults';
import { clipEnd, projectDuration } from '../engine/timeline';
import { FILTERS, TEXT_PRESETS } from '../ui/presets';
import { SFX, renderSfx } from '../media/sfx';
import { generateMusic } from '../media/music';
import { encodeWav } from '../export/exporter';
import { importFiles } from '../persist/session';

export interface Template {
  id: string;
  name: string;
  description: string;
  emoji: string;
  run: () => Promise<void>;
}

const st = () => useEditor.getState();

export async function addSfx(id: string, at: number) {
  const def = SFX.find((x) => x.id === id);
  if (!def) return;
  const file = new File([encodeWav(await renderSfx(def))], `${def.name}.wav`, { type: 'audio/wav' });
  const [a] = await importFiles([{ file }]);
  if (a) addAssetClip(a.id, { start: at });
}

export async function addMusic(style: string, seconds: number, name: string, volume = 0.35) {
  const buf = await generateMusic(style, Math.max(10, seconds), Math.floor(Math.random() * 1e9));
  const file = new File([encodeWav(buf)], `${name}.wav`, { type: 'audio/wav' });
  const [a] = await importFiles([{ file }]);
  if (a) {
    addAssetClip(a.id, { start: 0 });
    const id = st().selection[0];
    updateClips([id], (c) => {
      c.volume = volume;
      c.fadeIn = 1;
      c.fadeOut = 2;
    });
  }
}

export function addPresetText(presetId: string, at: number, duration: number, content?: string) {
  const pr = TEXT_PRESETS.find((x) => x.id === presetId)!;
  useEditor.setState({ time: at });
  addTextClip(
    { ...pr.style, ...(content ? { content } : {}) },
    {
      anim: { ...defaultAnim(), inType: pr.anim?.inType ?? 'fade', outType: pr.anim?.outType ?? 'fade', inDuration: pr.anim?.inDuration ?? 0.5, loopType: pr.anim?.loopType ?? 'none' },
      transform: { x: 0, y: pr.y ?? 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
    },
  );
  const id = st().selection[0];
  updateClips([id], (c) => void (c.duration = duration));
  return id;
}

function mainClips() {
  const p = st().project;
  const id = mainTrackId(p);
  return p.clips.filter((c) => c.trackId === id).sort((a, b) => a.start - b.start);
}

export function adjustment(at: number, duration: number, effect?: string, filter?: string) {
  useEditor.setState({ time: at, selection: [] });
  addAdjustmentClip();
  const id = st().selection[0];
  updateClips([id], (c) => void (c.duration = duration));
  if (effect) addEffect([id], effect);
  if (filter) {
    const f = FILTERS.find((x) => x.id === filter);
    if (f) applyFilter([id], f);
  }
  return id;
}

async function wrap(name: string, fn: () => Promise<void>) {
  beginBatch();
  try {
    await fn();
    toast(`Modèle « ${name} » appliqué. Un seul Annuler (Ctrl/Cmd+Z) le retire.`);
  } finally {
    endBatch();
  }
}

export const TEMPLATES: Template[] = [
  {
    id: 'intro', name: 'Intro YouTube', emoji: '🎬', description: 'Titre animé, fuite de lumière et whoosh sur les 3 premières secondes.',
    run: () => wrap('Intro YouTube', async () => {
      addPresetText('big-bold', 0, 3, st().project.name.toUpperCase());
      adjustment(0, 3, 'light-leak');
      await addSfx('whoosh', 0);
    }),
  },
  {
    id: 'outro', name: 'Outro « Abonne-toi »', emoji: '🔔', description: 'Remerciement, bouton abonne-toi qui bat et fondu au noir à la fin.',
    run: () => wrap('Outro', async () => {
      const end = Math.max(4, projectDuration(st().project));
      const at = Math.max(0, end - 4);
      addPresetText('handwritten', at, 4, "Merci d'avoir regardé ❤️");
      const sub = addPresetText('subscribe', at + 0.5, 3.5);
      updateClips([sub], (c) => void (c.transform.y = 0.3));
      const adj = adjustment(at, 4);
      updateClips([adj], (c) => void (c.keyframes['color.exposure'] = [{ t: 2.5, v: 0, ease: 'ease' }, { t: 4, v: -4, ease: 'ease' }]));
      await addSfx('ding', at + 0.5);
    }),
  },
  {
    id: 'travel', name: 'Montage voyage', emoji: '✈️', description: 'Transitions dynamiques entre chaque plan, look doré, titre du lieu et musique.',
    run: () => wrap('Montage voyage', async () => {
      const clips = mainClips();
      const glNames = ['gl:CrossZoom', 'dissolve', 'gl:Directional', 'push-left', 'gl:SimpleZoom', 'gl:Swirl'];
      clips.forEach((c, i) => i > 0 && setTransition([c.id], glNames[i % glNames.length] as never, 0.7));
      const f = FILTERS.find((x) => x.id === 'golden-hour');
      if (f && clips.length) applyFilter(clips.map((c) => c.id), f);
      addPresetText('location', 0.3, 3, '📍 Ma destination');
      await addMusic('pop', projectDuration(st().project), 'Musique voyage');
    }),
  },
  {
    id: 'vlog', name: 'Vlog face caméra', emoji: '🎙️', description: 'Coupe les silences, harmonise le son, voix claire et titre « Jour 1 ».',
    run: () => wrap('Vlog', async () => {
      const clips = mainClips().filter((c) => c.type === 'video');
      for (const c of [...clips].reverse()) removeSilences(c.id);
      const after = mainClips().filter((c) => c.type === 'video').map((c) => c.id);
      updateClips(after, (c) => void (c.audioFx = { ...c.audioFx, voice: true, denoise: 0.3 }));
      await normalizeClips(after);
      const f = FILTERS.find((x) => x.id === 'vlog');
      if (f) applyFilter(after, f);
      addPresetText('big-bold', 0, 2.5, 'JOUR 1');
    }),
  },
  {
    id: 'tiktok', name: 'Format TikTok / Reels', emoji: '📱', description: 'Passe en 9:16 avec fond flou, accroche en haut et rythme rapide.',
    run: () => wrap('TikTok', async () => {
      update((p) => {
        p.width = 1080;
        p.height = 1920;
      });
      const visuals = st().project.clips.filter((c) => c.type === 'video' || c.type === 'image').map((c) => c.id);
      updateClips(visuals, (c) => {
        c.fit = 'contain';
        c.bgBlur = true;
      });
      addPresetText('hook', 0, 3);
      await addSfx('pop', 0);
    }),
  },
  {
    id: 'cinema', name: 'Look cinéma', emoji: '🎞️', description: 'Bandes noires, étalonnage teal & orange, lent zoom sur chaque plan, musique épique.',
    run: () => wrap('Cinéma', async () => {
      const total = projectDuration(st().project) || 10;
      adjustment(0, total, 'letterbox', 'blockbuster');
      for (const c of mainClips()) if (c.type === 'video' || c.type === 'image') addEffect([c.id], 'slow-zoom');
      await addMusic('cinematic', total, 'Musique épique');
    }),
  },
  {
    id: 'retro', name: 'Souvenir VHS', emoji: '📼', description: 'Image VHS, couleurs vintage, date incrustée façon caméscope.',
    run: () => wrap('Rétro', async () => {
      const total = projectDuration(st().project) || 10;
      adjustment(0, total, 'vhs', 'vintage');
      const id = addPresetText('date', 0, total, `▶ PLAY  ${new Date().toLocaleDateString('fr-FR')}`);
      updateClips([id], (c) => {
        c.transform.x = -0.3;
        c.transform.y = -0.4;
        if (c.text) {
          c.text.fontFamily = 'VT323';
          c.text.fontSize = 56;
          c.text.letterSpacing = 2;
        }
        c.anim = { ...c.anim, inType: 'none', outType: 'none', loopType: 'none' };
      });
    }),
  },
];

/** Fin de la timeline (pour les modèles qui ajoutent après le dernier clip). */
export const timelineEnd = () => Math.max(0, ...st().project.clips.map(clipEnd));
