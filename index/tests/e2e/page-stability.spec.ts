import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function measureRemountOpacity(page: Page, selector: string) {
  return page.evaluate(async (selector) => {
    const button = document.querySelector<HTMLElement>(selector);
    if (!button) throw new Error("Missing control: " + selector);
    const start = performance.now();
    let previous = document.querySelector("#app .page");
    let remounts = 0;
    let minimumOpacity = 1;
    let samples = 0;
    button.click();
    await new Promise<void>((resolve) => {
      function sample(now: number) {
        const element = document.querySelector("#app .page");
        if (element && element !== previous) {
          remounts++;
          previous = element;
        }
        if (element) {
          samples++;
          minimumOpacity = Math.min(minimumOpacity, Number(getComputedStyle(element).opacity));
        }
        if (now - start < 600) requestAnimationFrame(sample);
        else resolve();
      }
      requestAnimationFrame(sample);
    });
    return { remounts, minimumOpacity, samples };
  }, selector);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test("page stays visible when dialogue and lesson content update at " + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true"));
    await page.goto("./#home");
    await expect(page.locator("#app .home-hero-card")).toBeVisible();
    await page.locator('[data-action="home-panel-toggle"][data-panel="tools"]').click();
    await expect(page.locator('#app [data-action="eva-autonomy-next"]').first()).toBeVisible();
    const home = await measureRemountOpacity(page, '#app [data-action="eva-autonomy-next"]');
    expect(home.remounts).toBeGreaterThan(0);
    expect(home.samples).toBeGreaterThan(0);
    expect(home.minimumOpacity).toBeGreaterThanOrEqual(0.99);
    await page.goto("./#learn");
    await page.locator(".learning-path-node:not([disabled])").first().click();
    await expect(page.locator(".lesson-player-card")).toBeVisible();
    await expect(page.locator('[data-action="learning-path-step-next"]').first()).toBeEnabled();
    const lesson = await measureRemountOpacity(page, '[data-action="learning-path-step-next"]');
    expect(lesson.remounts).toBeGreaterThan(0);
    expect(lesson.samples).toBeGreaterThan(0);
    expect(lesson.minimumOpacity).toBeGreaterThanOrEqual(0.99);
    await expect(page.locator("#app [data-route-error]")).toHaveCount(0);
  });
}
