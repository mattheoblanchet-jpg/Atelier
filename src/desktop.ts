// Pont avec l'application de bureau (Electron) : menus du système, ouverture des fichiers .atelier
// (double-clic, glisser sur l'icône), enregistrement sur le disque, fermeture sans perte.
// Dans le navigateur, `desktop` vaut undefined et rien de tout cela n'est actif.

import { redo, toast, undo, useEditor, runJob } from './state/store';
import { copyClips, deleteClips, duplicateClips, groupClips, pasteClips, splitAt, ungroupClips } from './state/actions';
import { importFiles, newProject, pickFiles, saveNow } from './persist/session';
import { importProjectFile } from './persist/projectFile';

export interface DesktopBridge {
  platform: string;
  onCommand(cb: (cmd: string) => void): void;
  onOpenFile(cb: (f: { name: string; path: string; data: Uint8Array }) => void): void;
  onBeforeClose(cb: () => Promise<{ busy: string | null }>): void;
  onFullscreen(cb: (on: boolean) => void): void;
  ready(): void;
  info(): Promise<{ version: string; platform: string; arch: string }>;
  chooseSavePath(name: string, filters: { name: string; extensions: string[] }[]): Promise<string | null>;
  writeChunk(path: string, data: Uint8Array, append: boolean): Promise<void>;
  openProjectDialog(): void;
  showInFolder(path: string): void;
  addRecent(path: string): void;
  nativeEdit(cmd: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'): void;
  googleToken(clientId: string, scope: string): Promise<string>;
}

export const desktop = (window as unknown as { atelierDesktop?: DesktopBridge }).atelierDesktop;
export const isDesktop = !!desktop;

/** Export vidéo en cours (renseigné par la fenêtre d'export) : on prévient avant de quitter. */
export const busy = { export: false };

// Un raccourci clavier déjà traité par l'appli ne doit pas être rejoué par le menu du système.
const lastKey = new Map<string, number>();
export function markKeyHandled(action: string) {
  lastKey.set(action, performance.now());
}
const justHandled = (a: string) => performance.now() - (lastKey.get(a) ?? -1e9) < 500;

function typing() {
  const t = document.activeElement as HTMLElement | null;
  if (!t) return false;
  if (t.tagName === 'TEXTAREA' || t.isContentEditable) return true;
  if (t.tagName === 'INPUT') return !['range', 'checkbox', 'color', 'button', 'radio'].includes((t as HTMLInputElement).type);
  return false;
}

/** Écrit un Blob sur le disque par morceaux (pas de copie géante en mémoire). */
export async function saveBlobToDisk(blob: Blob, path: string, onProgress?: (f: number) => void) {
  if (!desktop) return false;
  const CHUNK = 16 * 1024 * 1024;
  for (let o = 0; o < blob.size || o === 0; o += CHUNK) {
    const part = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
    await desktop.writeChunk(path, part, o > 0);
    onProgress?.(Math.min(1, (o + CHUNK) / Math.max(1, blob.size)));
    if (!blob.size) break;
  }
  return true;
}

async function runCommand(cmd: string) {
  const s = useEditor.getState();
  if (justHandled(cmd)) return;
  const edit = cmd as 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll';
  switch (cmd) {
    case 'new-project':
      await newProject();
      break;
    case 'save':
      await saveNow();
      toast('Projet enregistré.');
      break;
    case 'save-copy':
    case 'save-copy-media': {
      const { saveFileDialog } = await import('./ui/projectFiles');
      await saveFileDialog(cmd === 'save-copy-media');
      break;
    }
    case 'relink': {
      const { relinkDialog } = await import('./ui/projectFiles');
      relinkDialog();
      break;
    }
    case 'import':
      await importFiles(await pickFiles('media'));
      break;
    case 'export':
      useEditor.setState({ exportOpen: true });
      break;
    case 'undo':
    case 'redo':
    case 'cut':
    case 'copy':
    case 'paste':
    case 'selectAll':
      if (typing()) {
        desktop?.nativeEdit(edit);
        break;
      }
      if (cmd === 'undo') undo();
      else if (cmd === 'redo') redo();
      else if (cmd === 'copy') copyClips(s.selection);
      else if (cmd === 'cut') {
        copyClips(s.selection);
        deleteClips(s.selection);
      } else if (cmd === 'paste') pasteClips();
      else useEditor.setState({ selection: s.project.clips.map((c) => c.id) });
      break;
    case 'duplicate':
      if (!typing()) duplicateClips(s.selection);
      break;
    case 'split':
      splitAt(s.time, s.selection);
      break;
    case 'group':
      groupClips(s.selection);
      break;
    case 'ungroup':
      ungroupClips(s.selection);
      break;
    case 'assistant':
      useEditor.setState({ assistantOpen: !s.assistantOpen });
      break;
    case 'shortcuts':
      useEditor.setState({ shortcutsOpen: true });
      break;
    case 'tour':
      useEditor.setState({ tourStep: 0 });
      break;
  }
}

function setTitle(name: string) {
  document.title = name ? `${name} — Atelier` : 'Atelier';
}

/** Branche l'appli sur la fenêtre de bureau. À appeler une fois au démarrage. */
export function installDesktop() {
  if (!desktop) return;
  const root = document.documentElement;
  root.classList.add('desktop', `desktop-${desktop.platform}`);
  desktop.onCommand((cmd) => void runCommand(cmd).catch((e) => toast(String((e as Error).message ?? e), 'error')));
  desktop.onFullscreen((on) => root.classList.toggle('fullscreen', on));
  desktop.onOpenFile((f) => {
    const file = new File([f.data as BlobPart], f.name);
    runJob('Ouverture du projet', () => importProjectFile(file)).then(() => desktop.addRecent(f.path));
  });
  desktop.onBeforeClose(async () => {
    const job = useEditor.getState().job;
    const why = busy.export ? "L'export de la vidéo" : job ? job.label : null;
    await saveNow().catch(() => undefined);
    return { busy: why };
  });
  setTitle(useEditor.getState().project.name);
  useEditor.subscribe((s, prev) => {
    if (s.project.name !== prev.project.name) setTitle(s.project.name);
  });
}

/** Les projets sont chargés : la fenêtre peut maintenant envoyer les fichiers à ouvrir. */
export function desktopReady() {
  desktop?.ready();
}
