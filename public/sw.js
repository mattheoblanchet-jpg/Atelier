// Fonctionnement hors ligne (iPad « Sur l'écran d'accueil », navigateur) : une fois ouvert une fois,
// Atelier se relance sans connexion. L'appli de bureau n'utilise pas ce fichier.
// - la page : réseau d'abord (pour recevoir les mises à jour), sinon la copie en cache ;
// - le reste (code, modèles d'IA, polices locales) : cache d'abord, sinon réseau.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `atelier-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './favicon.svg'])).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('atelier-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// La page envoie la liste de ce qu'elle a déjà chargé avant que ce script ne soit actif.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'precache' || !Array.isArray(e.data.urls)) return;
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(
        e.data.urls.map((u) =>
          c.match(u, { ignoreVary: true }).then((hit) => hit || fetch(u).then((r) => (r.ok ? c.put(u, r) : undefined)).catch(() => undefined)),
        ),
      ),
    ),
  );
});

function fetchAndKeep(req) {
  return fetch(req).then((r) => {
    if (r.ok) {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return r;
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  // Polices Google (titres, sous-titres) : gardées aussi pour le hors ligne.
  // Fichiers de police : cache d'abord (ils ne changent jamais). Feuille de style : réseau d'abord.
  if (url.host === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetchAndKeep(req)));
    return;
  }
  if (url.host === 'fonts.googleapis.com') {
    e.respondWith(fetchAndKeep(req).catch(() => caches.match(req, { ignoreVary: true }).then((hit) => hit || Response.error())));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return r;
        })
        .catch(() => caches.match('./', { ignoreVary: true }).then((r) => r || Response.error())),
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((r) => {
          if (r.ok && r.type === 'basic') {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return r;
        }),
    ),
  );
});
