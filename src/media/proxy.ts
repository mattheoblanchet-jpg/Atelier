// Proxys : copies légères (540p) des vidéos lourdes, pour un aperçu fluide. L'export utilise toujours les originaux.

import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_MEDIUM, getFirstEncodableVideoCodec } from 'mediabunny';
import { create } from 'zustand';
import { getFile } from './registry';
import { loadFileKey, saveFileKey } from '../persist/db';

const proxies = new Map<string, File>();
const urls = new Map<string, string>();

const PREF = 'atelier.proxies';
export const useProxies = create<{ enabled: boolean; ready: Record<string, boolean>; version: number }>(() => ({
  enabled: (() => {
    try {
      return localStorage.getItem(PREF) !== '0';
    } catch {
      return true;
    }
  })(),
  ready: {},
  version: 0,
}));

export function setProxiesEnabled(on: boolean) {
  useProxies.setState((s) => ({ enabled: on, version: s.version + 1 }));
  try {
    localStorage.setItem(PREF, on ? '1' : '0');
  } catch {
    /* rien */
  }
}

/** URL à utiliser pour l'aperçu : le proxy s'il existe et est activé, sinon null. */
export function proxyUrl(assetId: string): string | null {
  if (!useProxies.getState().enabled) return null;
  const f = proxies.get(assetId);
  if (!f) return null;
  let u = urls.get(assetId);
  if (!u) {
    u = URL.createObjectURL(f);
    urls.set(assetId, u);
  }
  return u;
}

export async function restoreProxy(assetId: string) {
  const f = await loadFileKey('proxy:' + assetId).catch(() => null);
  if (f) {
    proxies.set(assetId, f);
    useProxies.setState((s) => ({ ready: { ...s.ready, [assetId]: true } }));
  }
}

export async function createProxy(assetId: string, onProgress?: (f: number) => void) {
  const file = getFile(assetId);
  if (!file) throw new Error('Fichier introuvable.');
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: 960, height: 540 });
  if (!codec) throw new Error("Ton navigateur ne sait pas créer de proxy.");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  try {
    const conv = await Conversion.init({
      input,
      output,
      video: { width: 960, codec, bitrate: QUALITY_MEDIUM, keyFrameInterval: 0.5, forceTranscode: true },
    });
    if (!conv.isValid) throw new Error('Conversion impossible pour ce fichier.');
    conv.onProgress = (p) => onProgress?.(p);
    await conv.execute();
  } finally {
    input.dispose();
  }
  if (!target.buffer) throw new Error('Proxy vide.');
  const f = new File([target.buffer], `proxy-${assetId}.mp4`, { type: 'video/mp4' });
  proxies.set(assetId, f);
  await saveFileKey('proxy:' + assetId, f);
  useProxies.setState((s) => ({ ready: { ...s.ready, [assetId]: true }, version: s.version + 1 }));
}
