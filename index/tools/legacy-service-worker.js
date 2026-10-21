// Kill switch. Browsers that registered a service worker under /index/dist/ (or /index/) keep serving the old cached app
// from that scope. They re-fetch this file on navigation; it wipes the Flash Kanji caches, unregisters itself and
// sends every open tab to the same page on the new site. generate-legacy-stubs.mjs copies it into dist/index/ and
// dist/index/dist/, replacing the origin placeholder below.
const NEW_ORIGIN = "__SITE_URL__";
const LEGACY_ROOTS = ["/index/dist", "/index"];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("flash-kanji-") || key.startsWith("fk-")).map((key) => caches.delete(key)));
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    await self.registration.unregister();
    for (const client of windows) {
      const url = new URL(client.url);
      const root = LEGACY_ROOTS.find((item) => url.pathname === item || url.pathname.startsWith(`${item}/`));
      const rest = root ? url.pathname.slice(root.length) || "/" : url.pathname;
      const target = new URL(rest, NEW_ORIGIN);
      target.search = url.search;
      target.hash = url.hash;
      client.navigate(target.href).catch(() => {});
    }
  })());
});
