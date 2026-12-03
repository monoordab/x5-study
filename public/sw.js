// X5 Plan service worker: the app works offline after the first visit.
// Our own files are fetched network-first (a new deploy shows up at once) and fall back to the cache offline.
// Fonts from Google are cache-first. /api/ is never cached.
const VERSION = 'x5-v15';
const SHELL = ['./', './index.html', './sync.js', './groups.js', './outings.js', './board.js', './khatma.js', './admin.js', './push.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/favicon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const put = (key, res) => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); return res; };

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return; // account data always goes to the network

  if (url.origin === location.origin) {
    const key = req.mode === 'navigate' ? './index.html' : req;
    e.respondWith(
      fetch(req).then(res => (res.ok ? put(key, res) : res)).catch(() => caches.match(key))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => (res.ok || res.type === 'opaque' ? put(req, res) : res)))
  );
});

// Web Push reminders (src/push.ts). The payload is {title, body, tag, url}.
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'X5 Plan', {
    body: m.body || '', tag: m.tag || 'x5', lang: 'ar', dir: 'rtl',
    icon: './icons/icon-192.png', badge: './icons/favicon.png', data: { url: m.url || './' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.location.origin));
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
