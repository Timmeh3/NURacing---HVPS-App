// NU26 Planner - keeps the page on the phone so it opens with no signal. Bump VER when the page changes.
const VER = 'nuracing-hvps-v2.0';
const FILES = ['./', 'index.html', 'app.js', 'planner.js', 'content.js', 'data/params.js', 'data/laps.js', 'data/faults.js', 'data/can.js', 'data/pen.js', 'data/docs.js', 'data/math.js', 'css/katex.min.css',
  'img/car.jpg', 'img/logo_s.png', 'manifest.json', 'icon180.png', 'icon192.png', 'icon512.png'];   // documents are cached the first time they are opened
self.addEventListener('install', e => e.waitUntil(caches.open(VER).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// network first (picks up updates), cached copy when there's no signal
self.addEventListener('fetch', e => e.respondWith(
  fetch(e.request).then(r => { const c = r.clone(); caches.open(VER).then(x => x.put(e.request, c)); return r; })
                  .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))));
