/* UNBEATEN service worker – offline-first + auto-update
 *  - index.html / app code : network-first (always fresh when online, cached copy when offline)
 *  - Stockfish engine files : cache-first (big, rarely change) – bump ENGINE_CACHE to refresh
 */
const APP_CACHE = "unbeaten-app-v3";
const ENGINE_CACHE = "unbeaten-engine-v1";
const ENGINE_FILES = ["stockfish/stockfish.js", "stockfish/stockfish.wasm"];
const SHELL = ["./", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/favicon-64.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const app = await caches.open(APP_CACHE);
      await app.addAll(SHELL).catch(() => undefined);
      const eng = await caches.open(ENGINE_CACHE);
      await Promise.all(ENGINE_FILES.map((f) => eng.add(new Request(f, { cache: "reload" })).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = [APP_CACHE, ENGINE_CACHE];
      for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/version.json")) return; // always straight to network

  if (url.pathname.includes("/stockfish/")) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(ENGINE_CACHE).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
    return;
  }

  // "no-cache" = ask the server every time (GitHub Pages would otherwise let the browser reuse a copy for ~10 min),
  // so a new push reaches every device the next time it opens; the cached copy is only the offline fallback.
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(APP_CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === "navigate") return (await caches.match("./")) || Response.error();
        return Response.error();
      }),
  );
});
