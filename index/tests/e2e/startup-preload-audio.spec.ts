import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("startup data preloads are limited to the shell's required files", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  await page.addInitScript(() => {
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
    localStorage.setItem("flashKanji.progress.v2", JSON.stringify({ settings: { language: "en", languageManuallySelected: true, sound: false } }));
  });
  await page.goto("./#home");
  await expect(page.locator(".home-v2")).toBeVisible();
  const preloads = await page.locator('link[rel="preload"][as="fetch"]').evaluateAll(links => links.map(link => new URL(link.getAttribute("href")!, document.baseURI).pathname));
  expect(preloads).toEqual(expect.arrayContaining(["/data/lessons.json", "/data/i18n.json", "/data/rewards.json", "/data/lessons/lesson-1.json", "/data/lessons/lesson-2.json", "/data/lessons/generated/bulk-n5-01.json"]));
  expect(new Set(preloads).size).toBe(preloads.length);
  expect(preloads.every(path => /^\/data\/(?:lessons|i18n|rewards)/.test(path))).toBe(true);
  await page.waitForTimeout(1000);
  expect(requests.filter(path => path.includes("/audio/ux_sounds/"))).toHaveLength(0);
  // The actual sound asset is still requested when the learner uses an effect;
  // disabling eager preloads must not remove interaction audio.
  await page.waitForFunction(() => !!window.FlashKanjiSound);
  const settings = page.locator("#headerSettings");
  if (!(await settings.evaluate(el => (el as HTMLDetailsElement).open))) await settings.locator("summary").click();
  await page.locator('[data-action="sound"]:visible').first().click();
  const extension = await page.evaluate(() => new Audio().canPlayType('audio/ogg; codecs="opus"') ? "ogg" : "mp3");
  const requested = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(`/audio/ux_sounds/answer_correct.${extension}`));
  await page.evaluate(() => { window.FlashKanjiSound?.playSound("answer_correct"); });
  await requested;
});
