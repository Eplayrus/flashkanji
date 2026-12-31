import changelog from "./helpers/changelog-data";
import { expect, test } from "@playwright/test";
test.use({ serviceWorkers: "block" });
for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test("reader glossary, first-time enrollment, SRS and persistence at " + viewport.width, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize(viewport);
    await page.addInitScript(({ value: preferred, changelogVersion }) => {
      localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
      localStorage.setItem("flashKanji.hasVisited", "true");
      localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
      if (!localStorage.getItem("flashKanji.progress.v2"))
        localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:preferred,languageManuallySelected:true}}));
    }, { value: viewport.width === 390 ? "ru" : "en", changelogVersion: changelog.currentVersion });
    const getSaved = () => page.evaluate(() => JSON.parse(localStorage.getItem("flashKanji.progress.v2") || "{}"));
    await page.goto("./#home");
    const reader = page.locator(".daily-reader");
    await expect(reader).toHaveCount(0);
    await page.locator('[data-home-stage="read"]').click();
    await expect(reader).toBeVisible({ timeout: 30000 });
    await expect(reader).toBeFocused();
    expect(await page.evaluate(() => location.hash)).toBe("#home");
    await reader.locator('[data-action="daily-reader-level"][data-level="N1"]').click();
    await expect(reader).toHaveAttribute("data-reader-level","N1");
    await expect(reader.locator(".daily-reader-jp")).toContainText("往来");
    await reader.locator('[data-action="daily-reader-level"][data-level="N5"]').click();
    await expect(reader).toHaveAttribute("data-reader-level","N5");
    const word = reader.locator('[data-action="daily-reader-word"][data-word="station"]');
    await word.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => scrollY);
    await word.click();
    await expect(reader.locator(".daily-reader-gloss")).toContainText("えき");
    await expect(reader.locator('[data-action="daily-reader-word"][data-word="station"]')).toHaveAttribute("aria-expanded", "true");
    expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(30);
    await reader.locator('[data-action="daily-reader-translation"]').click();
    await expect(reader.locator(".daily-reader-full-translation")).toBeVisible();
    await expect(reader.locator(".daily-reader-full-translation")).toContainText(viewport.width === 390 ? "Утром Ева" : "In the morning Eva");
    await reader.screenshot({ path: "../tmp/daily-reader-" + viewport.width + ".png" });
    await reader.locator('[data-action="daily-reader-complete"]').click();
    await expect(reader.locator(".daily-reader-done")).toBeVisible();
    await expect.poll(async () => Object.keys((await getSaved()).readingExercises || {}).filter(id=>id.startsWith("reader-station-n5-")).length).toBe(4);
    let saved = await getSaved();
    expect(saved.dailyReaderCompleted["station:N5"]).toBeTruthy();
    for (const item of Object.entries(saved.readingExercises).filter(([id])=>id.startsWith("reader-station-n5-")).map(([,v])=>v as any)) {
      expect(item.reviewCount).toBe(0);
      expect(item.state).toBe("Learning");
      expect(item.readerEnrolledAt).toBeTruthy();
      expect(item.history).toHaveLength(0);
    }
    await reader.locator('[data-action="home-review"]').click();
    await expect(page.locator('.reading-review-card')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('.reading-review-card')).toHaveAttribute("data-review-exercise-id",/^reader-station-n5-/);
    const id = await page.locator('.reading-review-card').getAttribute("data-review-exercise-id");
    const correctValue = id!.replace(/^reader-station-n5-/,"");
    await page.locator('.reading-review-card [data-action="reading-review-answer"][data-value="'+correctValue+'"]').click();
    await expect.poll(async ()=>(await getSaved()).readingExercises[id!].reviewCount).toBe(1);
    expect((await getSaved()).readingExercises[id!].correct).toBe(1);
    await page.goto("./#home");
    if (!(await reader.count())) await page.locator('[data-home-stage="read"]').click();
    await expect(reader).toBeVisible({ timeout: 30000 });
    await reader.locator('[data-action="daily-reader-level"][data-level="N5"]').click();
    await reader.locator('[data-action="daily-reader-story"][data-story="station"]').click();
    await expect(reader.locator(".daily-reader-done")).toBeVisible();
    expect((await getSaved()).readingExercises[id!].reviewCount).toBe(1);
    expect(await page.locator("#app [data-route-error]").count()).toBe(0);
    // Cold review of the remaining reader vocabulary should not load legacy JLPT reading data.
    await page.goto("./#review");
    const fetched: string[] = [];
    page.on("request", req => fetched.push(req.url()));
    await page.reload({waitUntil:"domcontentloaded"});
    await expect(page.locator(".reading-review-card")).toBeVisible({timeout:30000});
    await page.waitForTimeout(500);
    expect(fetched.filter(url => /\/data\/jlpt\/(?:n[1-5]\/reading\.json|reading-texts_N5_N1)/.test(url))).toEqual([]);
  });
}
