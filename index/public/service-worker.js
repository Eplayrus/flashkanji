const SW_BUILD_VERSION = "2026-08-29-contextual-study-scroll-v1";
const CACHE_PREFIX = "flash-kanji-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${SW_BUILD_VERSION}`;
const DATA_CACHE = `${CACHE_PREFIX}data-${SW_BUILD_VERSION}`;
const AUDIO_CACHE = `${CACHE_PREFIX}audio-v1`;
const SCOPED_AUDIO_MAX_BYTES = 512 * 1024;
const SCOPED_AUDIO_MAX_ENTRIES = 80;
const scopedAudioInflight = new Map();
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-v1`;
const CURRENT_CACHES = new Set([STATIC_CACHE, DATA_CACHE, AUDIO_CACHE, RUNTIME_CACHE]);
const FLASH_KANJI_CACHE_PATTERN = /^(flash-kanji-|fk-)/;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./download/",
  "./download/index.html",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/brand/flash-kanji-logo.webp",
  "./assets/brand/study-room.webp"
];

const NOTIFICATION_FALLBACKS = {
  review: {
    title: "Flash Kanji",
    body: "Твои карточки ждут повторения.",
    url: "./#review"
  },
  streak: {
    title: "Твой стрик",
    body: "Не потеряй свою серию занятий.",
    url: "./#home"
  },
  daily_bonus: {
    title: "Ежедневный бонус",
    body: "Забери XP и Moon Fragments.",
    url: "./#home"
  },
  lesson: {
    title: "Новый урок ждёт",
    body: "Продолжи изучать кандзи.",
    url: "./#textbooks"
  }
};

function notificationPayload(type = "review", overrides = {}) {
  const base = NOTIFICATION_FALLBACKS[type] || NOTIFICATION_FALLBACKS.review;
  return {
    title: overrides.title || base.title,
    options: {
      body: overrides.body || base.body,
      tag: overrides.tag || `flash-kanji-${type}`,
      renotify: false,
      icon: "./assets/icon-192.png",
      badge: "./assets/icon-192.png",
      data: { url: overrides.url || base.url, type }
    }
  };
}

function isFlashKanjiCache(cacheName) {
  return FLASH_KANJI_CACHE_PATTERN.test(cacheName);
}

function toRequest(input) {
  if (input instanceof Request) return input;
  return new Request(new URL(input, self.registration.scope).href, { credentials: "same-origin" });
}

// CacheStorage is shared by all accounts on this origin. Never intercept
// account/provider requests or a callback URL containing auth parameters.
function isPrivateRequestUrl(url) {
  if (/\/(?:api(?:\/v1)?|__test|oauth2?|auth)(?:\/|$)/i.test(url.pathname)) return true;
  const sensitive = new Set(["account", "code", "state", "access_token", "id_token", "oauth_token", "token", "session", "error"]);
  return Array.from(url.searchParams.keys()).some(key => sensitive.has(key.toLowerCase()));
}
function isCacheableUrl(url) {
  return (url.protocol === "http:" || url.protocol === "https:") && url.origin === self.location.origin && !isPrivateRequestUrl(url);
}
function responseIsPrivate(response) {
  return /(?:^|,)\s*(?:no-store|private)(?:\s*(?:=|,|$))/i.test(response.headers.get("cache-control") || "");
}

async function trimCache(cacheName, maxEntries) {
  if (!maxEntries) return;
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function putInCache(cacheName, request, response, { maxEntries = 0 } = {}) {
  if (!response || !response.ok || response.type === "opaque" || responseIsPrivate(response) || !isCacheableUrl(new URL(request.url))) return response;
  if (request.headers.has("authorization") || request.cache === "no-store") return response;
  const cache = await caches.open(cacheName);
  try { await cache.put(request, response.clone()); } catch { return response; }
  if (maxEntries) await trimCache(cacheName, maxEntries);
  return response;
}

async function matchInCurrentCaches(request) {
  for (const cacheName of CURRENT_CACHES) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) return cached;
  }
  return null;
}

async function cacheFirst(request, cacheName = RUNTIME_CACHE, { maxEntries = 120 } = {}) {
  const url = new URL(request.url);
  if (!isCacheableUrl(url)) {
    return fetch(request);
  }
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  return putInCache(cacheName, request, response, { maxEntries });
}

async function staleWhileRevalidate(event, request, cacheName = DATA_CACHE, { maxEntries = 80 } = {}) {
  const url = new URL(request.url);
  if (!isCacheableUrl(url)) {
    return fetch(request);
  }
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const revalidate = fetch(request)
    .then((response) => putInCache(cacheName, request, response, { maxEntries }))
    .catch(() => null);
  if (cached) {
    event.waitUntil(revalidate);
    return cached;
  }
  const response = await revalidate;
  return response || new Response("", { status: 503, statusText: "Offline" });
}

async function networkFirst(request, fallbackRequests = [], cacheName = STATIC_CACHE) {
  const url = new URL(request.url);
  if (!isCacheableUrl(url)) {
    return fetch(request);
  }
  try {
    const response = await fetch(request);
    if (response.ok) {
      await putInCache(cacheName, request, response);
      return response;
    }
    throw new Error(`Unexpected response for ${request.url}`);
  } catch {
    for (const fallbackRequest of fallbackRequests.map(toRequest)) {
      const cached = await matchInCurrentCaches(fallbackRequest);
      if (cached) return cached;
    }
    const cached = await matchInCurrentCaches(request);
    if (cached) return cached;
    return new Response("", { status: 503, statusText: "Offline" });
  }
}

function isDownloadDocumentUrl(url) {
  return /\/download(?:\/index\.html)?\/?$/i.test(url.pathname);
}

function downloadDocumentRequest() {
  return new Request(new URL("./download/index.html", self.registration.scope).href, {
    credentials: "same-origin"
  });
}

function isDataRequest(url) {
  return url.pathname.includes("/data/");
}

function isCriticalJlptCourseDataRequest(url) {
  return /\/data\/jlpt\/n[1-5]\/(?:meta|lessons|kanji|exercises)\.json$/i.test(url.pathname);
}

function isAudioRequest(request, url) {
  return request.destination === "audio" || /\/audio\/|\/sounds\//i.test(url.pathname);
}

// Native audio elements normally request byte ranges. Keep only complete,
// bounded responses in Cache Storage and serve requested slices from them.
// This is restricted to public same-origin pronunciation/UX assets, never
// arbitrary media, private URLs, or generic Range requests.
function isScopedAudioAsset(url) {
  return url.origin === self.location.origin && /^\/audio\/(?:ux_sounds|kanji)\/[^?#]+\.(?:ogg|mp3)$/i.test(url.pathname);
}

function parseAudioByteRange(value) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(String(value || "").trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : null;
  const end = match[2] ? Number(match[2]) : null;
  if ((start !== null && !Number.isSafeInteger(start)) || (end !== null && !Number.isSafeInteger(end))) return null;
  if (start !== null && end !== null && end < start) return null;
  return { start, end };
}

function isCompleteAudioResponse(response) {
  return response.status === 200 && /^audio\//i.test(response.headers.get("content-type") || "")
    && !response.headers.has("content-range");
}

async function getCompleteScopedAudio(request) {
  // Static audio is public; never attach account cookies to a reusable cache entry.
  const key = new Request(request.url, { credentials: "omit" });
  let cache = null;
  try {
    cache = await caches.open(AUDIO_CACHE);
    const cached = await cache.match(key);
    if (cached && isCompleteAudioResponse(cached) && !responseIsPrivate(cached)) {
      const cachedLength = Number(cached.headers.get("content-length"));
      if (!cachedLength || cachedLength <= SCOPED_AUDIO_MAX_BYTES) return cached;
    }
  } catch {
    // Cache Storage may be disabled or temporarily unavailable.
  }
  const existing = scopedAudioInflight.get(key.url);
  if (existing) return (await existing).clone();
  const pending = (async () => {
    let response;
    try {
      // A single full request avoids downloading a partial response and then
      // downloading it again for offline storage.
      response = await fetch(key);
    } catch {
      return new Response("", { status: 503, statusText: "Offline" });
    }
    if (!isCompleteAudioResponse(response)) return response;
    const length = Number(response.headers.get("content-length"));
    if (cache && !responseIsPrivate(response) && (!length || length <= SCOPED_AUDIO_MAX_BYTES)) {
      try {
        const body = await response.clone().arrayBuffer();
        if (body.byteLength > 0 && body.byteLength <= SCOPED_AUDIO_MAX_BYTES) {
          await cache.put(key, response.clone());
          await trimCache(AUDIO_CACHE, SCOPED_AUDIO_MAX_ENTRIES);
        }
      } catch {
        // Quota/Cache Storage failure must not stop successful online playback.
      }
    }
    return response;
  })();
  scopedAudioInflight.set(key.url, pending);
  try { return (await pending).clone(); }
  finally { if (scopedAudioInflight.get(key.url) === pending) scopedAudioInflight.delete(key.url); }
}

async function scopedAudioRangeResponse(request, range) {
  const response = await getCompleteScopedAudio(request);
  if (!isCompleteAudioResponse(response)) return response;
  const ifRange = request.headers.get("if-range");
  if (ifRange && ifRange !== response.headers.get("etag") && ifRange !== response.headers.get("last-modified")) return response;
  const length = Number(response.headers.get("content-length"));
  // HTTP permits a server to ignore Range and send 200; don't make a second
  // request or buffer an unexpectedly large audio asset just to synthesize 206.
  if (length > SCOPED_AUDIO_MAX_BYTES) return response;
  const bytes = await response.clone().arrayBuffer();
  if (bytes.byteLength > SCOPED_AUDIO_MAX_BYTES) return response;
  const total = bytes.byteLength;
  const start = range.start === null ? Math.max(0, total - range.end) : range.start;
  const end = range.start === null || range.end === null ? total - 1 : Math.min(range.end, total - 1);
  if (total === 0 || start >= total || end < start) {
    return new Response(null, { status: 416, headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes */${total}` } });
  }
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.delete("transfer-encoding");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, statusText: "Partial Content", headers });
}

function isVersionedAsset(url) {
  return /\/assets\/.+-[A-Za-z0-9_-]{8,}\.(?:js|css|webp|png|jpg|jpeg|svg|woff2?)$/i.test(url.pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => isFlashKanjiCache(key) && !CURRENT_CACHES.has(key))
      .map((key) => caches.delete(key)));
    // Older builds cache-first'ed cross-origin GETs. Remove only private or
    // foreign entries from surviving Flash Kanji caches; keep public offline assets.
    await Promise.all(keys.filter(key => CURRENT_CACHES.has(key)).map(async key => {
      const cache = await caches.open(key);
      await Promise.all((await cache.keys()).map(async request => {
        if (!isCacheableUrl(new URL(request.url)) || request.headers.has("authorization")) { await cache.delete(request); return; }
        const response = await cache.match(request);
        if (response && responseIsPrivate(response)) await cache.delete(request);
      }));
    }));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  // Auth/private requests bypass every cache, including the scoped audio handler.
  if (request.headers.has("authorization") || request.cache === "no-store") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (!isCacheableUrl(url)) return;
  if (isScopedAudioAsset(url)) {
    if (request.headers.has("range")) {
      const range = parseAudioByteRange(request.headers.get("range"));
      if (range) event.respondWith(scopedAudioRangeResponse(request, range));
      return;
    }
    event.respondWith(getCompleteScopedAudio(request));
    return;
  }
  if (request.headers.has("range")) return;
  const isDocument = request.destination === "document" || request.mode === "navigate";
  // Legacy PWA launch URLs must reach the root even when the network is offline.
  if (isDocument && url.origin === self.location.origin &&
      /^\/index(?:\/dist)?(?:\/index\.html)?\/?$/.test(url.pathname)) {
    event.respondWith(Response.redirect(new URL("/" + url.search, url.origin).href, 302));
    return;
  }

  if (/\/(?:build-meta\.json|reports\/bundle-size\.json)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request, [], STATIC_CACHE));
    return;
  }

  if (isDocument) {
    if (isDownloadDocumentUrl(url)) {
      event.respondWith(networkFirst(downloadDocumentRequest(), ["./download/index.html", "./download/", "./index.html", "./"]));
      return;
    }
    event.respondWith(networkFirst(request, ["./index.html", "./"]));
    return;
  }

  if (isCriticalJlptCourseDataRequest(url)) {
    event.respondWith(networkFirst(request, [], DATA_CACHE));
    return;
  }

  if (isDataRequest(url)) {
    event.respondWith(staleWhileRevalidate(event, request, DATA_CACHE, { maxEntries: 90 }));
    return;
  }

  if (isAudioRequest(request, url)) {
    event.respondWith(cacheFirst(request, AUDIO_CACHE, { maxEntries: 80 }));
    return;
  }

  if (isVersionedAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  event.respondWith(cacheFirst(request, RUNTIME_CACHE, { maxEntries: 120 }));
});

self.addEventListener("message", (event) => {
  const type = event.data?.type;
  if (type === "FLASH_KANJI_SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (type === "FLASH_KANJI_BUILD_INFO") {
    event.ports[0]?.postMessage({ buildId: SW_BUILD_VERSION, staticCache: STATIC_CACHE, dataCache: DATA_CACHE });
    return;
  }
  if (type === "FLASH_KANJI_FORCE_CACHE_RESET") {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(isFlashKanjiCache).map((key) => caches.delete(key)));
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      clients.forEach((client) => client.postMessage({
        type: "FLASH_KANJI_CACHE_RESET_DONE",
        cacheName: STATIC_CACHE,
        buildVersion: SW_BUILD_VERSION
      }));
    })());
    return;
  }
  if (type !== "SHOW_NOTIFICATION") return;
  const payload = notificationPayload(event.data.notificationType, event.data);
  event.waitUntil(self.registration.showNotification(payload.title, payload.options));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data?.text() };
  }
  const type = data.type || "review";
  const payload = notificationPayload(type, data);
  event.waitUntil(self.registration.showNotification(payload.title, payload.options));
});

self.addEventListener("periodicsync", (event) => {
  if (event.tag !== "flash-kanji-daily") return;
  const payload = notificationPayload("review");
  event.waitUntil(self.registration.showNotification(payload.title, payload.options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./#review", self.registration.scope).href;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((client) => "focus" in client);
      if (existing) {
        existing.navigate?.(url);
        return existing.focus();
      }
      return clients.openWindow(url);
    })
  );
});
