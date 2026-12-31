import changelog from "./helpers/changelog-data";
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const seed = (language: "en" | "ru", cards: Record<string, unknown> = {}) => ({
  progress:{settings: { language, languageManuallySelected: true }, cards},changelogVersion:changelog.currentVersion
});
const setup = ({progress:p,changelogVersion}:{progress:object,changelogVersion:string}) => {
  localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
  localStorage.setItem("flashKanji.hasVisited", "true");
  localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
  if (!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2", JSON.stringify(p));
};

test("returning legacy card history is preserved and validated only on entering review", async ({ page }) => {
  test.setTimeout(90000);
  const dueAt = new Date(Date.now() - 60000).toISOString();
  const entry = {state:"Review",dueAt,lastReviewedAt:dueAt,reviewCount:8,correct:8,wrong:0,history:[{at:dueAt,rating:"good"}]};
  await page.addInitScript(setup, seed("en", {"card:10021":entry,"10021":entry,"orphan-card-from-old-build":entry}));
  const requested:string[] = [];
  page.on("request", req => requested.push(new URL(req.url()).pathname));
  await page.goto("./#home");
  const home=page.locator(".home-v2");
  await expect(home).toHaveAttribute("data-review-pending", "true");
  await expect(home.locator('[data-home-stage="review"]')).toContainText("Open SRS to check saved reviews");
  await expect(home.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText("—");
  await expect(home.locator('.home-v2-primary')).toContainText("Check reviews");
  await expect(home.getByText("SRS queue is clear")).toHaveCount(0);
  await page.waitForTimeout(3000);
  expect(requested.filter(url => /\/data\/lessons\/generated\/bulk-n5-02\.json|\/data\/jlpt\/n[1-4]\/kanji\.json/.test(url))).toEqual([]);
  await home.locator('.home-v2-primary').click();
  await expect(page.locator('[data-review-total-due]')).toHaveAttribute('data-review-total-due','1',{timeout:60000});
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("flashKanji.progress.v2") || "{}"));
  expect(saved.cards["10021"].reviewCount).toBe(8);
  expect(saved.cards["card:10021"].reviewCount).toBe(8);
  expect(saved.cards["orphan-card-from-old-build"].reviewCount).toBe(8);
  await page.locator('.bottom-nav [data-route="home"]').click();
  await expect(home).toHaveAttribute('data-review-pending','false');
  await expect(home.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText('1');
});

test("modern reader-only history remains exact on reload without legacy lesson loads", async ({ page }) => {
  await page.addInitScript(setup, seed("en"));
  await page.goto("./#home");
  const home = page.locator('.home-v2');
  await home.locator('[data-home-stage="read"]').click();
  await home.locator('[data-action="daily-reader-complete"]').click();
  await expect(home).toHaveAttribute('data-review-pending','false');
  await expect(home.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText('4');
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("flashKanji.progress.v2") || "{}").readingExercises || {}).length)).toBeGreaterThanOrEqual(4);
  const requested:string[]=[];
  page.on('request',req=>requested.push(new URL(req.url()).pathname));
  await page.reload();
  await expect(home).toHaveAttribute('data-review-pending','false');
  await expect(home.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText('4');
  await page.waitForTimeout(2500);
  expect(requested.filter(url => /\/data\/lessons\/generated\/bulk-n5-02\.json|\/data\/jlpt\/n[1-4]\/kanji\.json/.test(url))).toEqual([]);
});

for (const level of ['N5','N4','N3','N2','N1']) {
  test(`cold textbook ${level} loads only selected level and shared reading`,async ({page})=>{
    test.setTimeout(60000);
    await page.addInitScript(setup,seed("en"));
    const requested:string[]=[];
    page.on('request',req=>requested.push(new URL(req.url()).pathname));
    await page.goto(`./#textbooks/${level}`);
    await expect(page.locator(`#app .${level.toLowerCase()}-course-page:not([aria-busy="true"]) .n5-lesson-grid`)).toBeVisible({timeout:45000});
    await expect(page.locator('#app [data-route-error]')).toHaveCount(0);
    await page.waitForTimeout(2000);
    expect(requested.filter(url=> /\/data\/jlpt\/n[1-5]\//.test(url) && !url.includes(`/data/jlpt/${level.toLowerCase()}/`))).toEqual([]);
    expect(requested.some(url => url.endsWith('/reading-texts_N5_N1.md'))).toBe(true);
    expect(requested.some(url => url.endsWith(`/data/jlpt/${level.toLowerCase()}/reading.json`))).toBe(true);
    expect(requested.some(url => url.endsWith('/data/lessons/generated/bulk-n5-02.json'))).toBe(false);
  });
}
