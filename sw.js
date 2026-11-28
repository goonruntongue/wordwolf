// ワードウルフ／ワードエルフ Service Worker
// 静的資産は cache-first、/api/ は絶対にキャッシュしない（network-only）
// キャッシュ名の __FLAVOR__ は配信時（worker.js / server.mjs）にフレーバーへ置換される
const CACHE = "wordwolf-v3-__FLAVOR__";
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
  e.respondWith(
    caches.match(e.request).then((hit) => {
      if (hit) return hit;
      return fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match("index.html")); // オフライン時はキャッシュ済みトップ
    })
  );
});
