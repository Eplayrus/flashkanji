// Compatibility worker for the former /index/dist/ installation scope.
// It only redirects old app entry points; it never touches progress or caches.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin ||
      !/^\/index\/dist(?:\/index\.html)?\/?$/.test(url.pathname)) return;
  event.respondWith(Response.redirect(new URL("/" + url.search, url.origin).href, 302));
});