// Offline copy of the app. Change VERSION whenever a file changes, or phones keep the old one.
const VERSION = 'tidelamp-3';
const FILES = ['./', 'index.html', 'style.css', 'sessions.js', 'synth.js', 'trial.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...Object.entries({ unwind: 11, drift: 10, short: 6, long: 6 }).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => `voice/${k}-${i}.mp3`))];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith('tidelamp-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin)
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
