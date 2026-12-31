import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { performanceProgress, installPerformanceProbe, measureHome } from "./helpers/performance-fixture.mjs";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
  });
});

test("Home measurement drains previous idle saves but still detects Home-triggered writes", async ({ page }) => {
  await page.addInitScript(installPerformanceProbe, performanceProgress("fresh"));
  await page.goto("./#home");
  await expect(page.locator(".home-shell")).toBeVisible();
  // Hold a genuine prior-route-style save in the idle queue. The measurement's
  // idle barrier must run after it, rather than attributing it to the next click.
  await page.evaluate(() => {
    const progress = localStorage.getItem("flashKanji.progress.v2")!;
    requestIdleCallback(() => localStorage.setItem("flashKanji.progress.v2", progress));
  });
  const clean = await measureHome(page);
  expect(clean.calls["storage.setItem:flashKanji.progress.v2"] || 0).toBe(0);
  await page.evaluate(() => {
    const progress = localStorage.getItem("flashKanji.progress.v2")!;
    document.addEventListener("click", () => localStorage.setItem("flashKanji.progress.v2", progress), { once: true, capture: true });
  });
  const detected = await measureHome(page);
  expect(detected.calls["storage.setItem:flashKanji.progress.v2"]).toBe(1);
});

test("home does not eagerly fetch heavy deferred data or Chart.js", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.includes("/data/") || url.pathname.includes("/vendor/chart.umd.min.js")) {
      requested.push(url.pathname);
    }
  });

  await page.goto("./#home");
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
  await page.waitForTimeout(7_600);

  const forbiddenStartupRequests = [
    "/data/vocabulary/index.json",
    "/data/sentences/index.json",
    "/data/jlpt/n2/kanji.json",
    "/data/jlpt/n3/kanji.json",
    "/vendor/chart.umd.min.js"
  ];

  for (const forbidden of forbiddenStartupRequests) {
    expect(requested.some((pathname) => pathname.endsWith(forbidden))).toBe(false);
  }
});

test("heavy data starts only when a route needs it", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.includes("/data/")) {
      requested.push(url.pathname);
    }
  });

  await page.goto("./#home");
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
  await page.locator('.bottom-nav [data-route="dictionary"]').click();

  await expect.poll(() => requested.some((pathname) => pathname.endsWith("/data/vocabulary/index.json"))).toBe(true);
});

test("Chart.js remains lazy until stats route", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.includes("/vendor/chart.umd.min.js")) {
      requested.push(url.pathname);
    }
  });

  await page.goto("./#home");
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
  expect(requested).toHaveLength(0);

  await page.goto("./#stats");
  await expect.poll(() => requested.length).toBeGreaterThan(0);
});

test("unrelated deferred JSON cannot block Dictionary -> Home", async ({ page }) => {
  await page.addInitScript(installPerformanceProbe, performanceProgress("fresh"));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let requested = false;
  await page.route("**/data/vocabulary/index.json", async (route) => {
    requested = true;
    await gate;
    await route.continue();
  });
  await page.goto("./#dictionary");
  await expect.poll(() => requested).toBe(true);
  try {
    const result = await measureHome(page);
    expect(result.timedOut).not.toBe(true);
    expect(result.interactiveMs).toBeLessThan(700);
    await expect(page.locator(".home-shell")).toBeVisible();
  } finally { release(); }
});

// The dictionary is initially useful with a small startup lesson subset, while
// its full catalog arrives in scheduled batches. The shell's aria-busy=false
// is not evidence that these batches have finished. Read the actual manifest
// rather than assuming a wall-clock duration or a hard-coded content count.
function fullDictionaryCardCount() {
  const read = (file: string) => JSON.parse(fs.readFileSync(path.resolve("public", file), "utf8"));
  // Core lessons don't include all the catalog-only kanji. The product enriches
  // existing cards by level/glyph (or catalog alias ID at N4–N1), then appends
  // only missing glyphs. Derive the number from both authoritative inputs.
  const cards: { id: string | number; kanji: string; jlpt: string }[] = read("data/lessons.json").lessons
    .flatMap((lesson: { file: string }) => read(lesson.file).items);
  for (const level of ["N5", "N4", "N3", "N2", "N1"]) {
    const details: { id: string; courseCardId: string; kanji: string; jlpt: string }[] = read(`data/jlpt/${level.toLowerCase()}/kanji.json`).items;
    for (const detail of details) {
      const existing = cards.filter(card => card.kanji === detail.kanji &&
        (String(card.jlpt || detail.jlpt).toUpperCase() === level ||
          level !== "N5" && [detail.id, detail.courseCardId].includes(String(card.id))));
      if (existing.length) existing.forEach(card => { card.jlpt = level; });
      else cards.push({ id: detail.courseCardId || detail.id, kanji: detail.kanji, jlpt: level });
    }
  }
  return cards.length;
}
async function waitForFullDictionary(page: Page) {
  const count = fullDictionaryCardCount();
  await expect(page.locator("#app .section-head p").first()).toHaveText(new RegExp(`${count}/${count}$`), { timeout: 45_000 });
}
async function waitForWarmRoute(page: Page, route: string) {
  if (route === "dictionary") await waitForFullDictionary(page);
  else if (route === "review") await expect(page.locator("#app [data-review-total-due]")).toBeVisible({ timeout: 45_000 });
  else await expect(page.locator('#app .textbook-grid a[href="#textbooks/N5"]')).toBeVisible({ timeout: 45_000 });
}

test("slow overlapping dictionary and textbook loaders share one reading source", async ({ page }) => {
  await page.addInitScript(installPerformanceProbe, performanceProgress("medium"));
  const markdown = /\/data\/jlpt\/reading-texts_N5_N1\.md(?:\?|$)/;
  const requests: string[] = [];
  page.on("request", request => { if (markdown.test(request.url())) requests.push(request.url()); });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(markdown, async route => { await gate; await route.continue().catch(() => {}); });
  try {
    await page.goto("./#dictionary");
    await expect.poll(() => requests.length).toBe(1);
    // Force an overlapping second consumer, not merely a warm cached request.
    await page.evaluate(() => { location.hash = "textbooks/N5"; });
    await expect(page.locator("#app .n5-course-page[aria-busy='true']")).toBeVisible();
    release();
    await expect(page.locator("#app .n5-course-page .n5-lesson-grid")).toBeVisible({ timeout: 45_000 });
    await page.evaluate(() => { location.hash = "dictionary"; });
    await waitForFullDictionary(page);
    expect(requests, "one shared page fetch across independent consumers").toHaveLength(1);
  } finally { release(); }
});

test.describe("PWA performance (real Service Worker)", () => {
  test.use({ serviceWorkers: "allow" });
  test("activation and warm SPA navigation do not refresh the databases or reset storage", async ({ page, context }) => {
    await page.addInitScript(installPerformanceProbe, performanceProgress("medium"));
    const requests: { url: string; owner: "worker" | "page" }[] = [];
    context.on("request", request => requests.push({ url: request.url(), owner: request.serviceWorker() ? "worker" : "page" }));
    await page.goto("./#dictionary");
    await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await waitForFullDictionary(page);
    // Warm each route exactly once, waiting for its real content. Initial
    // requests from a route-specific loader are not repeat navigation traffic.
    for (const route of ["textbooks", "review", "dictionary"]) {
      await page.evaluate(hash => { location.hash = hash; }, route);
      await waitForWarmRoute(page, route);
    }
    // Warm Home's images and drain previous-route progress writes. Its runtime
    // cache is created lazily on the first asset, not at SW activation.
    await measureHome(page);
    const cacheNames = await page.evaluate(() => caches.keys());
    expect(cacheNames.some((name) => name.startsWith("flash-kanji-"))).toBe(true);
    requests.length = 0;
    for (const route of ["textbooks", "review", "dictionary"]) {
      await page.evaluate((hash) => { location.hash = hash; }, route);
      await waitForWarmRoute(page, route);
      const result = await measureHome(page);
      expect(result.timedOut).not.toBe(true);
      expect(result.interactiveMs).toBeLessThan(1200);
      expect(result.calls["storage.setItem:flashKanji.progress.v2"] || 0).toBe(0);
      expect(result.calls["storage.getItem:flashKanji.progress.v2"] || 0).toBe(0);
    }
    expect(requests.filter(({ url }) => /\/data\/|service-worker\.js/.test(url))).toEqual([]);
    expect(await page.evaluate(() => caches.keys())).toEqual(cacheNames);
    await page.reload();
    await expect(page.locator(".home-shell")).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("flashKanji.progress.v2") || "{}").cards)
      .filter((card: any) => card.reviewCount >= 8).length)).toBeGreaterThanOrEqual(160);
  });
});
