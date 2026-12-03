// Fichiers projet (.atelier) : enregistrer une copie, ouvrir, retrouver les médias.
// Dans l'application de bureau, les fenêtres d'enregistrement et d'ouverture sont celles du système.

import { exportProjectFile, importProjectFile, relinkByName } from '../persist/projectFile';
import { runJob, toast, useEditor } from '../state/store';
import { desktop, saveBlobToDisk } from '../desktop';

const fileName = (n: string) => `${(n || 'projet').replace(/[\\/:*?"<>|]+/g, '-')}.atelier`;

export async function saveFileDialog(withMedia: boolean) {
  const p = useEditor.getState().project;
  if (desktop) {
    // D'abord l'emplacement, ensuite la préparation (qui peut être longue avec les médias).
    const path = await desktop.chooseSavePath(fileName(p.name), [{ name: 'Projet Atelier', extensions: ['atelier'] }]);
    if (!path) return;
    const blob = await runJob(withMedia ? 'Préparation du fichier projet' : 'Fichier projet', (pr) => exportProjectFile(withMedia, pr));
    if (!blob) return;
    const ok = await runJob('Enregistrement du fichier', (pr) => saveBlobToDisk(blob, path, pr));
    if (ok) {
      desktop.addRecent(path);
      toast(`Projet enregistré : ${path.split(/[\\/]/).pop()}`);
    }
    return;
  }
  const blob = await runJob(withMedia ? 'Préparation du fichier projet' : 'Fichier projet', (pr) => exportProjectFile(withMedia, pr));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName(p.name);
  a.click();
  toast('Fichier projet enregistré dans tes téléchargements.');
}

export function openFileDialog() {
  if (desktop) {
    desktop.openProjectDialog();
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.atelier,.zip';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) runJob('Ouverture du projet', () => importProjectFile(f));
  };
  input.click();
}

export function relinkDialog() {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.onchange = async () => {
    const n = await relinkByName(Array.from(input.files ?? []));
    toast(n ? `${n} média(s) retrouvé(s).` : 'Aucun fichier ne correspond aux médias manquants (même nom attendu).', n ? 'info' : 'error');
  };
  input.click();
}
