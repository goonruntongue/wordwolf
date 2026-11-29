// ワードウルフ／ワードエルフ Service Worker
// 方針：HTML/JS/CSS は network-first（更新が必ず届く）、アイコン類は stale-while-revalidate、
// /api/ は絶対にキャッシュしない（network-only）
// キャッシュ名の __FLAVOR__ は配信時（worker.js / server.mjs）にフレーバーへ置換される
const CACHE = "wordwolf-v4-__FLAVOR__";
const ASSETS = [
  "./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "icon-__FLAVOR__-192.png", "icon-__FLAVOR__-512.png", "icon-__FLAVOR__-512-maskable.png",
  "icon-__FLAVOR__-180.png", "icon-__FLAVOR__-32.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith("/api/")) return; // ゲームAPIは network-only
  if (e.request.method !== "GET") return;
  const isCode = url.pathname.endsWith("/") || /\.(html|js|css|webmanifest)$/.test(url.pathname);
  if (isCode) {
    // network-first：オンライン時は常に最新を取りに行き、キャッシュも更新する
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request).then((hit) => hit || caches.match("index.html")))
    );
    return;
  }
  // それ以外（アイコン等）は stale-while-revalidate
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const network = fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
