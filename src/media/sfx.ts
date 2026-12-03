// Bruitages générés par synthèse (aucun fichier, aucun droit d'auteur).
// Recettes dans sfx/library.ts, briques de synthèse dans sfx/kit.ts.

import { SR, makeKit } from './sfx/kit';
import { SFX, SFX_BY_ID, SFX_CATEGORIES, searchSfx, type SfxDef } from './sfx/library';

export { SFX, SFX_BY_ID, SFX_CATEGORIES, searchSfx, type SfxDef };

/** Ramène le son à un niveau crête homogène et adoucit la fin (pas de clic). */
export function finishBuffer(buf: AudioBuffer, peak = 0.89) {
  let max = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = Math.abs(d[i]);
      if (v > max) max = v;
    }
  }
  const k = max > 1e-5 ? peak / max : 1;
  const fade = Math.min(buf.length, Math.round(buf.sampleRate * 0.01));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= k;
    for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
  }
  return buf;
}

const cache = new Map<string, Promise<AudioBuffer>>();

/** Calcule le son (graine 0 = version d'origine, autres graines = variantes). */
export function renderSfx(def: SfxDef, seed = 0): Promise<AudioBuffer> {
  const key = `${def.id}:${seed}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const ctx = new OfflineAudioContext(2, Math.ceil(def.duration * SR), SR);
      const k = makeKit(ctx, def.duration, seed);
      def.synth(k);
      const buf = await ctx.startRendering();
      return finishBuffer(buf, def.cat === 'Ambiances' ? 0.6 : 0.89);
    })();
    cache.set(key, p);
    if (cache.size > 60) cache.delete(cache.keys().next().value!);
    p.catch(() => cache.delete(key));
  }
  return p;
}
