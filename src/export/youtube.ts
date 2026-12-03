// Envoi direct sur YouTube (API YouTube Data v3).
// Nécessite un « ID client OAuth » Google, à créer une fois (voir le README) et à coller dans les réglages.

import { desktop } from '../desktop';

const KEY = 'atelier.youtube.clientId';
const SCOPE = 'https://www.googleapis.com/auth/youtube.upload';

export const getClientId = () => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};
export const setClientId = (id: string) => {
  try {
    localStorage.setItem(KEY, id.trim());
  } catch {
    /* rien */
  }
};

interface TokenClient {
  requestAccessToken: () => void;
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient: (o: { client_id: string; scope: string; callback: (r: { access_token?: string; error?: string }) => void }) => TokenClient } } };
  }
}

function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => res();
    s.onerror = () => rej(new Error('Impossible de charger la connexion Google.'));
    document.head.appendChild(s);
  });
}

async function token(clientId: string): Promise<string> {
  // Application de bureau : Google refuse les connexions dans une fenêtre intégrée,
  // la connexion se fait donc dans le navigateur habituel.
  if (desktop) return desktop.googleToken(clientId, SCOPE);
  await loadGis();
  return new Promise((res, rej) => {
    const c = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => (r.access_token ? res(r.access_token) : rej(new Error(r.error || 'Connexion refusée'))),
    });
    c.requestAccessToken();
  });
}

export interface YoutubeMeta {
  title: string;
  description: string;
  privacy: 'private' | 'unlisted' | 'public';
  tags: string[];
}

/** Envoie la vidéo et renvoie son adresse YouTube. */
export async function uploadToYoutube(video: Blob, meta: YoutubeMeta, onProgress: (f: number) => void): Promise<string> {
  const clientId = getClientId();
  if (!clientId) throw new Error("Ajoute d'abord ton ID client Google (voir le guide).");
  const access = await token(clientId);
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${access}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(video.size),
      'X-Upload-Content-Type': video.type || 'video/mp4',
    },
    body: JSON.stringify({
      snippet: { title: meta.title.slice(0, 100), description: meta.description.slice(0, 5000), tags: meta.tags, categoryId: '22' },
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: false },
    }),
  });
  if (!init.ok) throw new Error(`YouTube a refusé l'envoi (${init.status}) : ${(await init.text()).slice(0, 200)}`);
  const url = init.headers.get('Location');
  if (!url) throw new Error("YouTube n'a pas fourni d'adresse d'envoi.");
  const id = await new Promise<string>((res, rej) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Authorization', `Bearer ${access}`);
    xhr.setRequestHeader('Content-Type', video.type || 'video/mp4');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) res(JSON.parse(xhr.responseText).id);
      else rej(new Error(`Envoi échoué (${xhr.status}).`));
    };
    xhr.onerror = () => rej(new Error('Connexion interrompue pendant l’envoi.'));
    xhr.send(video);
  });
  return `https://youtu.be/${id}`;
}
