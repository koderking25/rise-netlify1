// Keeps Vectra opening with no signal. Online, it always tries the newest page first.
const CACHE = 'vectra-2', FILES = ['./', './manifest.webmanifest', './world.json', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('vectra-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;       // GPS place lookups go straight out
  const page = r.mode === 'navigate', key = page ? './' : r;
  if (r.url.endsWith('/world.json')) return e.respondWith(caches.match(r).then(s => s || fetch(r)));   // big, and only changes with a new version
  // plane and hotel wifi can answer with a sign-in page: never save one of those over the app
  const ours = res => res.ok && !res.redirected && (!page || (res.headers.get('content-type') || '').includes('html'));
  const net = fetch(r).then(async res => { if (ours(res)) (await caches.open(CACHE)).put(key, res.clone()).catch(() => {}); return res; });
  const saved = () => caches.match(key);
  if (!page) return e.respondWith(saved().then(s => { if (s) { net.catch(() => {}); return s; } return net; }));
  e.respondWith(new Promise((ok, no) => {
    const slow = setTimeout(() => saved().then(s => s && ok(s)), 2500);              // weak signal: don't leave people waiting
    net.then(res => { clearTimeout(slow); ok(res); }, err => { clearTimeout(slow); saved().then(s => s ? ok(s) : no(err)).catch(() => no(err)); });
  }));
});
