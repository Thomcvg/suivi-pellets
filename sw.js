// Service worker : l'application s'ouvre hors ligne. La météo, elle, passe toujours par le réseau.
const CACHE = 'suivi-pellets-v2';
const FICHIERS = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/calc.js',
  'js/charts.js',
  'js/format.js',
  'js/meteo.js',
  'manifest.webmanifest',
  'icons/icone.svg',
  'icons/icone-192.png',
  'icons/icone-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches
      .keys()
      .then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Réseau d'abord pour les fichiers de l'application (on récupère les mises à jour),
// cache en secours quand on est hors ligne.
self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== self.location.origin) return;
  ev.respondWith(
    fetch(ev.request)
      .then((rep) => {
        if (rep.ok) {
          const copie = rep.clone();
          caches.open(CACHE).then((c) => c.put(ev.request, copie));
        }
        return rep;
      })
      .catch(() => caches.match(ev.request, { ignoreSearch: true })),
  );
});
