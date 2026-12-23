// Keeps Vectra opening with no signal. Online, it always tries the newest page first.
const CACHE = 'vectra-1', FILES = ['./', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('vectra-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;       // GPS place lookups go straight out
  const page = r.mode === 'navigate', key = page ? './' : r;
  const net = fetch(r).then(async res => { if (res.ok) (await caches.open(CACHE)).put(key, res.clone()).catch(() => {}); return res; });
  const saved = () => caches.match(key);
  if (!page) return e.respondWith(saved().then(s => { if (s) { net.catch(() => {}); return s; } return net; }));
  e.respondWith(new Promise((ok, no) => {
    const slow = setTimeout(() => saved().then(s => s && ok(s)), 2500);              // weak signal: don't leave people waiting
    net.then(res => { clearTimeout(slow); ok(res); }, err => { clearTimeout(slow); saved().then(s => s ? ok(s) : no(err)).catch(() => no(err)); });
  }));
});
