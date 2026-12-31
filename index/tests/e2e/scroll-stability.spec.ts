import changelog from "./helpers/changelog-data";
import { expect, test, type Page } from "@playwright/test";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript((changelogVersion) => {
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
    localStorage.setItem("flashKanji.hasVisited", "true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
  }, changelog.currentVersion);
});

async function clickAndMeasure(page: Page, selector: string) {
  const button = page.locator(selector).first();
  await expect(button).toBeVisible({ timeout: 20_000 });
  await button.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const result = await button.evaluate(async (element: HTMLElement) => {
    const before = window.scrollY, hash = location.hash, positions: number[] = [];
    const start = performance.now();
    element.click();
    await new Promise<void>(resolve => {
      function sample(now: number) {
        positions.push(window.scrollY);
        if (now - start < 1000) requestAnimationFrame(sample);
        else resolve();
      }
      requestAnimationFrame(sample);
    });
    return { before, after: window.scrollY, minimum: Math.min(...positions), maximum: Math.max(...positions), sameRoute: location.hash === hash, maxScroll: Math.max(0, document.documentElement.scrollHeight - innerHeight) };
  });
  expect(result.before).toBeGreaterThan(100);
  expect(result.sameRoute).toBeTruthy();
  // A filter may legitimately shorten the document. Otherwise every sampled frame stays put.
  const expected = Math.min(result.before, result.maxScroll);
  expect(Math.abs(result.after - expected)).toBeLessThanOrEqual(4);
  expect(result.minimum).toBeGreaterThanOrEqual(expected - 4);
  expect(result.maximum).toBeLessThanOrEqual(result.before + 4);
  return result;
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test("in-place dialogue and profile controls retain the user's viewport at " + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("./#home");
    await expect(page.locator(".home-hero-card")).toBeVisible();
    await page.locator('[data-action="home-panel-toggle"][data-panel="tools"]').click();
    await expect(page.locator('#app [data-action="eva-autonomy-next"]').first()).toBeVisible();
    await page.waitForTimeout(1000);
    await clickAndMeasure(page, '#app [data-action="eva-autonomy-next"]');
    await page.goto("./#stats");
    await expect(page.locator('#app [data-section="shop-panel"]')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    for (const action of ["shop-category", "shop-filter", "shop-sort"]) {
      await clickAndMeasure(page, '#app [data-action="' + action + '"]');
    }
    await page.evaluate(() => scrollTo(0, 1000));
    const nav = page.locator('.nav-btn[data-route="home"]:visible').first();
    await nav.click();
    await expect(page.locator(".home-hero-card")).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(16);
    await expect(page.locator("#app [data-route-error]")).toHaveCount(0);
  });
}

test.describe("real desktop scrolling", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
  test("wheel intent after a same-route update is not restored away", async ({ page }) => {
    await page.goto("./#home");
    await page.locator('[data-home-stage="read"]').click();
    await page.locator('[data-action="home-panel-toggle"][data-panel="tools"]').click();
    const button = page.locator('#app [data-action="eva-autonomy-next"]').first();
    await expect(button).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    await button.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(500);
    await page.mouse.move(720, 450);
    await button.evaluate((element: HTMLElement) => element.click());
    await page.mouse.wheel(0, -400);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(before - 200);
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(900);
    expect(Math.abs(await page.evaluate(() => window.scrollY) - scrolled)).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => location.hash)).toBe("#home");
    await expect(page.locator("#app [data-route-error]")).toHaveCount(0);
  });
});