// Sauvegarde locale dans le navigateur (IndexedDB) : projets, fichiers médias, vignettes.
// Rien n'est envoyé sur internet.

import type { Project } from '../types';

const DB_NAME = 'atelier';
const DB_VERSION = 2;

interface FileRecord {
  file?: File;
  handle?: FileSystemFileHandle;
  name: string;
}

export interface MetaRecord {
  thumb?: string;
  peaks?: number[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  thumb?: string;
  duration: number;
}

let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['projects', 'files', 'meta', 'kv', 'summaries', 'sounds']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const get = <T>(store: string, key: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(key));
const put = (store: string, key: string, value: unknown) => tx(store, 'readwrite', (s) => s.put(value, key));
const del = (store: string, key: string) => tx(store, 'readwrite', (s) => s.delete(key));

export async function saveFile(id: string, file: File, handle?: FileSystemFileHandle): Promise<boolean> {
  try {
    // Avec un « handle » (Chrome/Edge), on ne copie pas le fichier : on garde juste un lien vers lui.
    await put('files', id, handle ? { handle, name: file.name } : { file, name: file.name });
    return true;
  } catch (e) {
    console.warn('Sauvegarde du média impossible', e);
    return false;
  }
}

export async function loadFile(id: string): Promise<{ file: File | null; needsPermission?: FileSystemFileHandle }> {
  const rec = await get<FileRecord>('files', id);
  if (!rec) return { file: null };
  if (rec.file) return { file: rec.file };
  if (rec.handle) {
    const h = rec.handle as FileSystemFileHandle & {
      queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
    };
    const perm = h.queryPermission ? await h.queryPermission({ mode: 'read' }) : 'granted';
    if (perm !== 'granted') return { file: null, needsPermission: rec.handle };
    try {
      return { file: await rec.handle.getFile() };
    } catch {
      return { file: null };
    }
  }
  return { file: null };
}

export const deleteFile = (id: string) => Promise.all([del('files', id), del('meta', id)]).catch(() => undefined);

export async function saveMeta(id: string, patch: MetaRecord) {
  try {
    const old = (await get<MetaRecord>('meta', id)) ?? {};
    await put('meta', id, { ...old, ...patch });
  } catch {
    /* sans gravité */
  }
}

export const loadMeta = (id: string) => get<MetaRecord>('meta', id);

export async function saveProject(p: Project, summary: ProjectSummary) {
  await put('projects', p.id, p);
  await put('summaries', p.id, summary);
  await put('kv', 'lastProject', p.id);
}

export const loadProjectById = (id: string) => get<Project>('projects', id);
export const lastProjectId = () => get<string>('kv', 'lastProject');

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await tx<ProjectSummary[]>('summaries', 'readonly', (s) => s.getAll() as IDBRequest<ProjectSummary[]>);
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string) {
  await del('projects', id);
  await del('summaries', id);
}

export async function getKv<T>(key: string) {
  return get<T>('kv', key);
}

export async function setKv(key: string, v: unknown) {
  return put('kv', key, v);
}

/** Fichier rangé sous une clé libre (ex. proxys). */
export async function saveFileKey(key: string, file: File) {
  await put('files', key, { file, name: file.name });
}

export async function loadFileKey(key: string): Promise<File | null> {
  const rec = await get<FileRecord>('files', key);
  return rec?.file ?? null;
}

/** Bibliothèque personnelle de sons (commune à tous les projets). */
export const getAllIn = <T>(store: string) => tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
export const getIn = <T>(store: string, key: string) => get<T>(store, key);
export const putIn = (store: string, key: string, value: unknown) => put(store, key, value);
export const delIn = (store: string, key: string) => del(store, key);
