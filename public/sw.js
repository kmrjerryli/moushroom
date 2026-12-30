const BUILD_CACHE = "__MOUSHROOM_CACHE__";
const CACHE = BUILD_CACHE.startsWith("__") ? "moushroom-shell-dev" : BUILD_CACHE;
const ROOT = self.registration.scope;
const scoped = (path) => new URL(path, ROOT).href;

const PRECACHE_PATHS = /* __MOUSHROOM_PRECACHE__ */ [
  "manifest.webmanifest?v=4",
  "icons/icon.svg",
  "icons/icon-192.png?v=4",
  "icons/icon-512.png?v=4",
  "icons/maskable-512.png?v=4",
];
const CMAP_PATHS = /* __MOUSHROOM_CMAPS__ */ [];

async function warmCache(urls) {
  if (!urls.length) return;
  try {
    const cache = await caches.open(CACHE);
    for (let index = 0; index < urls.length; index += 8) {
      const batch = urls.slice(index, index + 8);
      await Promise.all(batch.map(async (url) => {
        try {
          if (await cache.match(url)) return;
          const response = await fetch(url);
          if (response.ok) await cache.put(url, response);
        } catch {
          // Best-effort warm cache for optional CJK PDF CMaps.
        }
      }));
    }
  } catch {
    // Ignore cache storage errors during background warm-up.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(ROOT, { cache: "reload" });
      if (response.ok) await cache.put(ROOT, response.clone());
    } catch {
      // Allow install fallback if offline during reload; precache paths below populate shell.
    }
    await cache.addAll([...new Set(PRECACHE_PATHS.map(scoped))]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("moushroom-") && key !== CACHE)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
    warmCache(CMAP_PATHS.map(scoped));
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: "no-cache" });
        const contentType = response.headers.get("content-type") || "";
        if (response.ok && contentType.includes("text/html")) {
          const cache = await caches.open(CACHE);
          await cache.put(request, response.clone());
          return response;
        }
        if (response.ok) return response;
        return (await caches.match(request)) || (await caches.match(ROOT)) || response;
      } catch {
        return (await caches.match(request)) || (await caches.match(ROOT));
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
