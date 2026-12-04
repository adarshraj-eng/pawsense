const V = 'pawsense-v1';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'assets/icon.svg', 'css/app.css',
  'js/app.js', 'js/views.js', 'js/species.js', 'js/icons.js', 'js/audio.js', 'js/motion.js',
  'js/engine.js', 'js/reminders.js', 'js/voice.js', 'js/backup.js', 'js/db.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== V).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first so updates show up straight away; fall back to the cache when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(V).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((m) => m || caches.match('index.html')))
  );
});
