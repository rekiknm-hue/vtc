// Cache hors ligne : appli d'abord depuis le réseau (pour recevoir les mises à jour),
// moteur de lecture (gros fichiers) depuis le cache.
const CACHE = 'courses-v58';
const APP = ['./', 'index.html', 'superviseur/', 'superviseur/manifest.webmanifest', 'chauffeur/', 'chauffeur/manifest.webmanifest', 'app.css', 'manifest.webmanifest', 'js/app.js', 'js/parse.js', 'js/calc.js', 'js/geo.js', 'js/lieux.js', 'js/store.js', 'js/ocr.js', 'js/ocrcore.js', 'js/config.js', 'js/ik.js', 'js/entreprise.js', 'js/pdfik.js', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // services d'adresses : toujours le réseau
  if (u.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      const copie = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); return res;
    })));
    return;
  }
  // no-cache : redemande toujours au serveur la dernière version (sinon le navigateur garde jusqu'à 10 min l'ancienne)
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    const copie = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); return res;
  }).catch(() => caches.match(e.request)));
});
