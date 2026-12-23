/* Service worker: caches the whole app so it works fully offline. Bump VERSION on every change. */
const VERSION = 'v2.4.2';
const CACHE = `mozakra-${VERSION}`;
/* the app itself must be cached or installing fails (and is retried); icons are best effort so a missing one never breaks offline */
const CORE = ['./', 'index.html'];
const EXTRA = [
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png',
  /* libraries are now separate files, loaded when a PDF or Word file opens; cached here so they work offline */
  'pdf.min.js', 'pdf.worker.min.js', 'mammoth.browser.min.js',
  /* fonts */
  'cairo-arabic-400.woff2', 'cairo-latin-400.woff2', 'cairo-arabic-600.woff2', 'cairo-latin-600.woff2',
  'cairo-arabic-700.woff2', 'cairo-latin-700.woff2', 'reem-kufi-arabic-600.woff2', 'reem-kufi-latin-600.woff2',
  'aref-ruqaa-arabic-700.woff2', 'aref-ruqaa-latin-700.woff2',
  /* on-device page-number reader (book maker only) */
  'tesseract.min.js', 'tesseract-worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'eng.traineddata.gz'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    await Promise.allSettled(EXTRA.map(u => c.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('mozakra-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.status === 200) cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const home = (await cache.match('index.html')) || (await cache.match('./'));
        if (home) return home;
      }
      throw err;
    }
  })());
});
