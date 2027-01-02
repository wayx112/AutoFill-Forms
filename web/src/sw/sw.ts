// 例行表單系統 PWA Service Worker：靜態資源網路優先、離線回退快取，不快取 /api 寫入請求。
declare const self: ServiceWorkerGlobalScope;
const CACHE = 'autofill-forms-v1';
// 每次改版，assets/ 裡的程式檔都會換名字。只留最近用過的這麼多個（大約五個版本），舊的才不會一直堆在裝置裡
const KEEP = 20;

async function store(req: Request, res: Response) {
  const c = await caches.open(CACHE);
  const asset = (r: Request) => new URL(r.url).pathname.includes('/assets/');
  // 先刪再放，剛用過的才會排到最後面（有的瀏覽器覆蓋時不會換順序）
  if (asset(req)) await c.delete(req);
  await c.put(req, res);
  if (!asset(req)) return;
  const all = (await c.keys()).filter(asset);
  await Promise.all(all.slice(0, -KEEP).map((r) => c.delete(r)));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './logo.svg', './favicon.svg', './manifest.webmanifest']).catch(() => undefined)),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          event.waitUntil(store(req, res.clone()).catch(() => undefined));
          return res;
        }
        // 剛更新版本時舊程式檔已經不在伺服器上：這台裝置有留就先用留著的
        return caches.match(req).then((hit) => hit || res);
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()) as Response)),
  );
});
