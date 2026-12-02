// Fichiers de projet « .atelier » : pour sauvegarder, changer d'ordinateur ou partager un montage.
// Format : archive ZIP avec project.json, meta.json et (si demandé) les médias.

import { Zip, ZipPassThrough, unzip } from 'fflate';
import type { Project } from '../types';
import { useEditor, loadProject, toast } from '../state/store';
import { getFile, registerFile, setPeaks, setThumb, useMedia } from '../media/registry';
import { loadMeta, saveFile, saveMeta } from './db';
import { uid } from '../state/defaults';
import { saveNow } from './session';
import { player } from '../engine/player';
import { registerFontFile } from '../media/fonts';

const ext = (name: string) => (name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

/** Crée le fichier .atelier. Avec `withMedia`, les vidéos, photos et sons sont inclus. */
export async function exportProjectFile(withMedia: boolean, onProgress?: (f: number) => void): Promise<Blob> {
  const p = useEditor.getState().project;
  const parts: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failed = err;
    else parts.push(chunk);
  });
  const addText = (name: string, text: string) => {
    const f = new ZipPassThrough(name);
    zip.add(f);
    f.push(new TextEncoder().encode(text), true);
  };
  addText('project.json', JSON.stringify(p));
  const meta: Record<string, { thumb?: string; peaks?: number[] }> = {};
  for (const a of p.assets) meta[a.id] = (await loadMeta(a.id).catch(() => undefined)) ?? {};
  addText('meta.json', JSON.stringify(meta));
  if (withMedia) {
    const total = p.assets.reduce((s, a) => s + a.size, 0) || 1;
    let done = 0;
    for (const a of p.assets) {
      const file = getFile(a.id);
      if (!file) continue;
      const entry = new ZipPassThrough(`media/${a.id}${ext(file.name)}`);
      zip.add(entry);
      const step = 8 * 1024 * 1024;
      for (let off = 0; off < file.size; off += step) {
        const buf = new Uint8Array(await file.slice(off, off + step).arrayBuffer());
        entry.push(buf, off + step >= file.size);
        done += buf.length;
        onProgress?.(done / total);
      }
      if (file.size === 0) entry.push(new Uint8Array(0), true);
    }
  }
  zip.end();
  if (failed) throw failed;
  return new Blob(parts as BlobPart[], { type: 'application/zip' });
}

/** Ouvre un fichier .atelier (devient un nouveau projet). */
export async function importProjectFile(file: File): Promise<void> {
  const data = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))));
  const pj = entries['project.json'];
  if (!pj) throw new Error("Ce fichier n'est pas un projet Atelier.");
  const project = JSON.parse(new TextDecoder().decode(pj)) as Project;
  const meta = entries['meta.json'] ? (JSON.parse(new TextDecoder().decode(entries['meta.json'])) as Record<string, { thumb?: string; peaks?: number[] }>) : {};
  await saveNow();
  project.id = uid('p_');
  project.name = `${project.name} (importé)`;
  let missing = 0;
  for (const a of project.assets) {
    const key = Object.keys(entries).find((k) => k.startsWith(`media/${a.id}`));
    const m = meta[a.id];
    if (m?.thumb) setThumb(a.id, m.thumb);
    if (m?.peaks) setPeaks(a.id, m.peaks);
    if (m) await saveMeta(a.id, m);
    if (key) {
      const f = new File([entries[key] as BlobPart], a.name + ext(key), { type: a.mime });
      registerFile(a.id, f);
      await saveFile(a.id, f);
      if (a.kind === 'font') await registerFontFile(a.name, f).catch(() => undefined);
    } else if (!getFile(a.id)) missing++;
  }
  const { upgradeClip } = await import('../state/defaults');
  loadProject({ ...project, clips: project.clips.map(upgradeClip), markers: project.markers ?? [] });
  for (const a of project.assets) if (!getFile(a.id)) useMedia.setState((s) => ({ status: { ...s.status, [a.id]: 'missing' } }));
  await saveNow();
  player.invalidate();
  toast(missing ? `Projet ouvert. ${missing} média(s) à retrouver : utilise « Retrouver mes médias ».` : 'Projet ouvert.');
}

/** Associe des fichiers choisis aux médias introuvables (même nom de fichier). */
export async function relinkByName(files: File[]): Promise<number> {
  const p = useEditor.getState().project;
  let n = 0;
  for (const a of p.assets) {
    if (getFile(a.id)) continue;
    const f = files.find((x) => x.name.replace(/\.[^.]+$/, '') === a.name);
    if (!f) continue;
    registerFile(a.id, f);
    await saveFile(a.id, f);
    n++;
  }
  player.invalidate();
  return n;
}
