import changelog from "./helpers/changelog-data";
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const primary = "/data/jlpt/n5/kanji.json";
const fallback = "/data/jlpt/n5/catalog-fallback.json";

function setup(changelogVersion:string) {
  localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
  localStorage.setItem("flashKanji.hasVisited", "true");
  localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
  if (!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:"en",languageManuallySelected:true},xp:321}));
}
const otherLevel = (url:string) => /\/data\/jlpt\/n[1-4]\//.test(url);

test("generated N5 catalog fallback is byte-identical to the authoritative source", async ({request})=>{
  const [a,b]=await Promise.all([request.get(primary),request.get(fallback)]);
  expect(a.ok()).toBe(true);expect(b.ok()).toBe(true);
  expect(await b.body()).toEqual(await a.body());
  const data=await b.json();expect(data.items).toHaveLength(80);
  expect(new Set(data.items.map((item:{id:string})=>item.id)).size).toBe(80);
});

test("normal N5 route never transfers the fallback or other level catalogs", async ({page})=>{
  await page.addInitScript(setup,changelog.currentVersion);
  const paths:string[]=[];page.on('request',req=>paths.push(new URL(req.url()).pathname));
  await page.goto('./#textbooks/N5/n5-lesson-5');
  await expect(page.locator('.lesson-study-card')).toBeVisible({timeout:15000});
  await expect(page.locator('#app')).toContainText(/Kanji 1 of 8|Kanji 1\/8/);
  expect(paths).toContain(primary);expect(paths).not.toContain(fallback);
  expect(paths.filter(otherLevel)).toEqual([]);
});

test("N5 503 loads only the exact fallback and retains real lesson cards",async ({page})=>{
  await page.addInitScript(setup,changelog.currentVersion);
  const paths:string[]=[];page.on('request',req=>paths.push(new URL(req.url()).pathname));
  await page.route('**/data/jlpt/n5/kanji.json*',route=>route.fulfill({status:503,body:'temporarily unavailable'}));
  await page.goto('./#textbooks/N5/n5-lesson-5');
  await expect(page.locator('.lesson-study-card')).toBeVisible({timeout:15000});
  await expect(page.locator('#app')).toContainText(/Kanji 1 of 8|Kanji 1\/8/);
  expect(paths).toContain(primary);expect(paths).toContain(fallback);
  expect(paths.filter(otherLevel)).toEqual([]);
  expect(paths.some(url=>url.includes('/data/lessons/generated/bulk-n5-02.json'))).toBe(false);
});

test("failure of both N5 catalog URLs shows an honest error instead of empty cards",async ({page})=>{
  await page.addInitScript(setup,changelog.currentVersion);
  await page.route('**/data/jlpt/n5/kanji.json*',route=>route.fulfill({status:503,body:'temporarily unavailable'}));
  await page.route('**/data/jlpt/n5/catalog-fallback.json*',route=>route.fulfill({status:503,body:'temporarily unavailable'}));
  await page.goto('./#textbooks/N5/n5-lesson-5');
  await expect(page.locator('[data-course-data-error="N5"]')).toBeVisible({timeout:15000});
  await expect(page.locator('#app')).toContainText('N5 catalog and fallback unavailable');
  await expect(page.locator('.lesson-study-card')).toHaveCount(0);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')||'{}'));
  expect(saved.n5Course?.completedLessons?.['n5-lesson-5']).toBeFalsy();
});
