// Cycle de vie du projet : chargement au démarrage, sauvegarde automatique,
// import de médias, gestion de plusieurs projets.

import type { Asset, Project } from '../types';
import { loadProject, toast, update, useEditor } from '../state/store';
import { makeProject, upgradeClip } from '../state/defaults';
import { projectDuration } from '../engine/timeline';
import { forgetFile, registerFile, setPeaks, setStatus, setThumb, useMedia } from '../media/registry';
import { computePeaks, importOne, type Incoming } from '../media/importer';
import {
  deleteFile,
  deleteProject,
  lastProjectId,
  loadFile,
  loadMeta,
  loadProjectById,
  saveFile,
  saveProject,
} from './db';
import { player } from '../engine/player';
import { registerFontFile } from '../media/fonts';
import { restoreProxy } from '../media/proxy';

const pendingHandles = new Map<string, FileSystemFileHandle>();

async function restoreMedia(p: Project) {
  pendingHandles.clear();
  await Promise.all(
    p.assets.map(async (a) => {
      setStatus(a.id, 'loading');
      const meta = await loadMeta(a.id).catch(() => undefined);
      if (meta?.thumb) setThumb(a.id, meta.thumb);
      if (meta?.peaks) setPeaks(a.id, meta.peaks);
      const { file, needsPermission } = await loadFile(a.id).catch(() => ({ file: null, needsPermission: undefined }));
      if (file) {
        registerFile(a.id, file);
        if (a.kind === 'font') await registerFontFile(a.name, file).catch(() => undefined);
        if (a.kind === 'video') restoreProxy(a.id);
        if (!meta?.peaks && (a.kind === 'audio' || (a.kind === 'video' && a.hasAudio))) computePeaks(a.id, file);
      } else if (needsPermission) {
        pendingHandles.set(a.id, needsPermission);
        setStatus(a.id, 'needs-permission');
      } else setStatus(a.id, 'missing');
    }),
  );
}

export const needsPermission = () => pendingHandles.size > 0;

/** Redemande l'accès aux fichiers (Chrome/Edge) — doit être appelé depuis un clic. */
export async function reconnectMedia() {
  for (const [id, h] of [...pendingHandles]) {
    const hh = h as FileSystemFileHandle & { requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState> };
    try {
      const perm = hh.requestPermission ? await hh.requestPermission({ mode: 'read' }) : 'granted';
      if (perm === 'granted') {
        registerFile(id, await h.getFile());
        pendingHandles.delete(id);
      }
    } catch {
      setStatus(id, 'missing');
      pendingHandles.delete(id);
    }
  }
  player.invalidate();
}

/** Remplace un média introuvable par un fichier choisi par l'utilisateur. */
export async function relinkAsset(id: string, file: File) {
  registerFile(id, file);
  await saveFile(id, file);
  player.invalidate();
}

export async function boot() {
  try {
    const id = await lastProjectId();
    const p = id ? await loadProjectById(id) : undefined;
    if (p) {
      loadProject(migrate(p));
      await restoreMedia(p);
    }
  } catch (e) {
    console.warn('Restauration impossible', e);
  }
  startAutosave();
}

/** Complète les anciens projets avec les champs ajoutés dans les nouvelles versions. */
function migrate(p: Project): Project {
  return { ...p, markers: p.markers ?? [], clips: p.clips.map(upgradeClip) };
}

let saveTimer = 0;
let autosaveStarted = false;

function startAutosave() {
  if (autosaveStarted) return;
  autosaveStarted = true;
  let last = useEditor.getState().project;
  useEditor.subscribe((s) => {
    if (s.project === last) return;
    last = s.project;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => saveNow(), 800);
  });
}

export async function saveNow() {
  const p = useEditor.getState().project;
  const firstVisual = p.assets.find((a) => a.kind === 'video' || a.kind === 'image');
  try {
    await saveProject(p, {
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      duration: projectDuration(p),
      thumb: firstVisual ? useMedia.getState().thumbs[firstVisual.id] : undefined,
    });
  } catch (e) {
    console.warn('Sauvegarde impossible', e);
  }
}

export async function newProject() {
  await saveNow();
  const p = makeProject();
  loadProject(p);
  await saveNow();
}

export async function openProject(id: string) {
  await saveNow();
  const p = await loadProjectById(id);
  if (!p) return;
  loadProject(migrate(p));
  await restoreMedia(p);
  player.invalidate();
}

export async function removeProject(id: string) {
  const p = await loadProjectById(id);
  if (p) await Promise.all(p.assets.map((a) => deleteFile(a.id)));
  await deleteProject(id);
  if (useEditor.getState().project.id === id) {
    loadProject(makeProject());
    await saveNow();
  }
}

export async function importFiles(items: Incoming[]) {
  if (!items.length) return [];
  toast(items.length > 1 ? `Import de ${items.length} fichiers…` : `Import de « ${items[0].file.name} »…`);
  const assets: Asset[] = [];
  for (const [i, it] of items.entries()) {
    if (items.length > 1 && i > 0) toast(`Import ${i + 1} / ${items.length}…`);
    const r = await importOne(it);
    if ('asset' in r) {
      assets.push(r.asset);
      // Chaque média apparaît dès qu'il est prêt (pas besoin d'attendre les suivants).
      update((p) => {
        p.assets.push(r.asset);
      });
    } else toast(`Impossible d'importer « ${it.file.name} » : ${r.error}`, 'error');
  }
  if (assets.length) {
    const unsupported = assets.filter((a) => useMedia.getState().status[a.id] === 'unsupported');
    if (unsupported.length) {
      toast(
        `Ton navigateur ne sait pas lire : ${unsupported.map((a) => a.name).join(', ')}. Mets à jour ton appareil ou essaie un autre format (MP4).`,
        'error',
      );
    } else {
      // Vidéos plus grandes que la HD (4K d'iPhone…) : lourdes à lire en direct sur une tablette.
      const heavy = navigator.maxTouchPoints > 1 && assets.some((a) => a.kind === 'video' && a.width * a.height > 2.2e6);
      toast(
        heavy
          ? `${assets.length} média(s) importé(s). Vidéo 4K : pour une lecture fluide sur la tablette, touche « Créer » à côté de « Aperçu fluide » dans les médias.`
          : `${assets.length} média(s) importé(s)`,
      );
    }
  }
  return assets;
}

export function removeAsset(id: string) {
  update((p) => {
    p.assets = p.assets.filter((a) => a.id !== id);
    p.clips = p.clips.filter((c) => c.assetId !== id);
    for (const c of p.clips) if (c.color.lutId === id) c.color.lutId = null;
  });
  forgetFile(id);
  deleteFile(id);
}

/** Ouvre le sélecteur de fichiers. Utilise l'API d'accès aux fichiers si disponible (pas de copie). */
export async function pickFiles(accept?: 'media' | 'audio' | 'lut' | 'font'): Promise<Incoming[]> {
  const w = window as unknown as {
    showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]>;
  };
  const types =
    accept === 'lut'
      ? [{ description: 'LUT', accept: { 'application/octet-stream': ['.cube'] } }]
      : accept === 'font'
      ? [{ description: 'Polices', accept: { 'font/*': ['.ttf', '.otf', '.woff', '.woff2'] } }]
      : accept === 'audio'
        ? [{ description: 'Audio', accept: { 'audio/*': ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.aiff'] } }]
        : [
            {
              description: 'Vidéos, photos, sons',
              accept: {
                'video/*': ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.insv'],
                'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.insp'],
                'audio/*': ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac'],
              },
            },
          ];
  if (w.showOpenFilePicker) {
    try {
      const handles = await w.showOpenFilePicker({ multiple: true, types, excludeAcceptAllOption: false, id: `atelier-${accept ?? 'media'}` });
      return Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return [];
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = accept === 'lut' ? '.cube' : accept === 'font' ? '.ttf,.otf,.woff,.woff2' : accept === 'audio' ? 'audio/*' : 'video/*,image/*,audio/*,.insv,.insp';
    // Safari (iPad, iPhone) : le champ doit rester dans la page tant que la fenêtre de choix est ouverte,
    // sinon il peut être effacé de la mémoire et les fichiers choisis n'arrivent jamais.
    input.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(input);
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files.map((file) => ({ file })));
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

/** Récupère les fichiers d'un glisser-déposer (avec « handle » si possible). */
export async function filesFromDrop(dt: DataTransfer): Promise<Incoming[]> {
  const items = Array.from(dt.items).filter((i) => i.kind === 'file');
  const out: Incoming[] = [];
  const withHandle = items.map((i) =>
    (i as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle?.(),
  );
  const files = items.map((i) => i.getAsFile());
  for (let i = 0; i < items.length; i++) {
    const f = files[i];
    if (!f) continue;
    let handle: FileSystemFileHandle | undefined;
    try {
      const h = await withHandle[i];
      if (h && h.kind === 'file') handle = h as FileSystemFileHandle;
    } catch {
      /* pas de handle */
    }
    out.push({ file: f, handle });
  }
  return out;
}
