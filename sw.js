// Offline copy of the app. Change VERSION whenever a file changes, or phones keep the old one.
importScripts('sessions.js'); // for the list of voice files
const VERSION = 'tidelamp-5';
const FILES = ['./', 'index.html', 'style.css', 'sessions.js', 'synth.js', 'trial.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...TideLines.all().map(x => `voice/${x.name}.mp3`)];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith('tidelamp-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin)
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
