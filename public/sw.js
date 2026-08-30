const CACHE = "moushroom-shell-v4";
const ROOT = self.registration.scope;
const scoped = (path) => new URL(path, ROOT).href;
const SHELL = [
  "manifest.webmanifest?v=4",
  "icons/icon.svg",
  "icons/icon-192.png?v=4",
  "icons/icon-512.png?v=4",
  "icons/maskable-512.png?v=4",
  "pdfjs/standard_fonts/FoxitDingbats.pfb",
  "pdfjs/standard_fonts/FoxitFixed.pfb",
  "pdfjs/standard_fonts/FoxitFixedBold.pfb",
  "pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb",
  "pdfjs/standard_fonts/FoxitFixedItalic.pfb",
  "pdfjs/standard_fonts/FoxitSerif.pfb",
  "pdfjs/standard_fonts/FoxitSerifBold.pfb",
  "pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb",
  "pdfjs/standard_fonts/FoxitSerifItalic.pfb",
  "pdfjs/standard_fonts/FoxitSymbol.pfb",
  "pdfjs/standard_fonts/LiberationSans-Bold.ttf",
  "pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf",
  "pdfjs/standard_fonts/LiberationSans-Italic.ttf",
  "pdfjs/standard_fonts/LiberationSans-Regular.ttf",
].map(scoped);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const response = await fetch(ROOT, { cache: "reload" });
    await cache.put(ROOT, response.clone());
    const html = await response.text();
    const buildAssets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => scoped(match[1]))
      .filter((url) => new URL(url).origin === self.location.origin);
    await cache.addAll([...new Set([...SHELL, ...buildAssets])]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("moushroom-") && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
      return response;
    }).catch(async () => (await caches.match(request)) || caches.match(ROOT)));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
    return response;
  })));
});
