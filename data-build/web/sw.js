// Keeps the site working without a connection. It only ever answers requests for this site's own files.
//  - the page itself: newest version if there is a connection, otherwise the last one seen
//  - program files and map data: kept for good; their names change when their contents do
//  - map tiles and photos: kept once seen, oldest thrown away first
const SHELL_FILES = __SHELL__;
const DATA = '__DATA__';
const SHELL = 'atlas-shell-__BUILD__';
const KEEP = `${DATA}-files`;
const TILES = `${DATA}-tiles`;
const PHOTOS = 'atlas-photos';
const LIMIT = { [TILES]: 3000, [PHOTOS]: 200 };

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  const mine = [SHELL, KEEP, TILES, PHOTOS];
  e.waitUntil(
    caches.keys()
      .then((all) => Promise.all(all.filter((k) => k.startsWith('atlas-') && !mine.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

let puts = 0;
async function store(name, key, res) {
  try {
    const c = await caches.open(name);
    await c.put(key, res);
    if (LIMIT[name] && ++puts % 50 === 0) {
      const keys = await c.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - LIMIT[name])).map((k) => c.delete(k)));
    }
  } catch {
    // Storage is full or not allowed: the site works, only not offline.
  }
}
async function kept(name, req, event) {
  const hit = await (await caches.open(name)).match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) event.waitUntil(store(name, req.url, res.clone()));
  return res;
}
/** Parts of the big map files. A cache can't hold partial answers, so each part is kept as a file of its own. */
async function part(req, event) {
  const range = req.headers.get('range');
  const key = `${req.url}?part=${encodeURIComponent(range)}`;
  const hit = await (await caches.open(TILES)).match(key);
  if (hit) return new Response(await hit.arrayBuffer(), { status: 206, headers: hit.headers });
  const res = await fetch(req);
  if (res.status === 206) {
    const copy = res.clone();
    event.waitUntil(copy.arrayBuffer().then((b) => store(TILES, key, new Response(b, { status: 200, headers: copy.headers }))));
  }
  return res;
}
async function page(req, event) {
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 6000))]);
    if (res.ok) event.waitUntil(store(SHELL, './', res.clone()));
    return res;
  } catch (e) {
    const hit = await (await caches.open(SHELL)).match('./');
    if (hit) return hit;
    return fetch(req);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const root = new URL('./', self.location).pathname;
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(root)) return;
  const path = url.pathname.slice(root.length);
  if (req.mode === 'navigate') return event.respondWith(page(req, event));
  if (path.startsWith('assets/') || SHELL_FILES.includes(path)) return event.respondWith(kept(SHELL, req, event));
  if (!path.startsWith(`${DATA}/`)) return;
  if (path.includes('/licenses/')) return event.respondWith(fetch(req).then((r) => { if (r.ok) event.waitUntil(store(KEEP, req.url, r.clone())); return r; }, async () => (await caches.match(req.url)) ?? Response.error()));
  if (req.headers.has('range')) return event.respondWith(part(req, event));
  event.respondWith(kept(path.includes('/photos/') && !path.endsWith('.json') ? PHOTOS : KEEP, req, event));
});
