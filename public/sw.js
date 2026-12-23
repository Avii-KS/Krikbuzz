const bucket = "krikbuzz-shell-4";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(bucket);
      const html = await fetch("/index.html", { cache: "reload" });
      const text = await html.clone().text();
      const assets = Array.from(
        text.matchAll(/"(\/assets\/[^"]+)"/g),
        (m) => m[1],
      );
      await cache.addAll([
        ...assets,
        "/stadium.svg",
        "/ball.svg",
        "/manifest.webmanifest",
      ]);
      await cache.put("/index.html", html);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("krikbuzz-shell-") && key !== bucket)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const r = event.request,
    u = new URL(r.url);
  if (
    r.method !== "GET" ||
    u.origin !== location.origin ||
    u.pathname.startsWith("/api/")
  )
    return;
  if (r.mode === "navigate")
    event.respondWith(
      fetch(r).catch(() =>
        caches.open(bucket).then((cache) => cache.match("/index.html")),
      ),
    );
  else if (
    u.pathname.startsWith("/assets/") ||
    ["/stadium.svg", "/ball.svg", "/manifest.webmanifest"].includes(u.pathname)
  )
    event.respondWith(
      (async () => {
        const cache = await caches.open(bucket),
          hit = await cache.match(r);
        if (hit) return hit;
        const response = await fetch(r);
        if (response.ok) await cache.put(r, response.clone());
        return response;
      })(),
    );
});
