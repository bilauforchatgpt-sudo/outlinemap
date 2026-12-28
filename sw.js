// Ha van net, friss fájlok; ha nincs vagy lassú, a tárolt példány.
const CACHE = "vakterkep-v8";
const FILES = ["./", "index.html", "style.css", "app.js", "data.js", "qrcode.js", "water.js", "ski.js", "banner.svg", "poodle.svg", "bike.svg", "dancer.svg", "skier.svg", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith("vakterkep-") && k !== CACHE).map(k => caches.delete(k))))
  .then(() => clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!hit) return net;
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then(r => r.ok ? r : hit, () => hit), new Promise(res => setTimeout(() => res(hit), 2500))]);
  }));
});
