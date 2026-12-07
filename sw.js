// The Ornery Owlbear — offline cache: app shell is cached; content.json is network-first so DM updates arrive.
const CACHE = 'owlbear-v5';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/data-srd.js', 'js/library-core.js', 'js/engine.js', 'js/library.js', 'js/app.js', 'js/initiative-core.js', 'js/initiative.js', 'js/fx.js', 'js/cloud.js', 'js/campaign.js', 'js/vendor/supabase.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/favicon-32.png', 'img/logo.webp', 'img/logo-sm.webp',
  'fonts/almendra-latin-400-normal.woff2', 'fonts/almendra-latin-700-normal.woff2', 'fonts/cinzel-latin-600-normal.woff2', 'fonts/cinzel-latin-700-normal.woff2', 'fonts/cinzel-latin-800-normal.woff2',
  'fonts/alegreya-sans-latin-400-normal.woff2', 'fonts/alegreya-sans-latin-500-normal.woff2', 'fonts/alegreya-sans-latin-700-normal.woff2', 'fonts/alegreya-sans-latin-800-normal.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  // network-first for everything (so deploys show up), cache fallback when offline
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); if (r.ok) caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
