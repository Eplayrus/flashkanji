import changelog from "./helpers/changelog-data";
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

test.use({ serviceWorkers: "block" });
const read = (file: string) => JSON.parse(fs.readFileSync(path.resolve("public", file), "utf8"));
const manifest = read("data/lessons.json");
const cards = [...new Map<string, any>(manifest.lessons.flatMap((lesson: any) => read(lesson.file).items)
  .map((card: any) => [String(card.id), card])).values()];
const dueAt = "2026-01-01T00:00:00.000Z";
const existing = { state: "Review", dueAt, srsStep: 4, intervalDays: 2, reviewCount: 6, correct: 5, wrong: 1,
  easeFactor: 2.3, lapses: 1, successRate: 83, history: [{ at: dueAt, rating: "Good" }] };
const kanaId = (slug: string, glyph: string) => `kana:${slug}:${glyph.codePointAt(0)!.toString(16).toUpperCase()}`;

async function seed(page: Page, progress: object) {
  await page.addInitScript(({ value: payload, changelogVersion }) => {
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
    if (!sessionStorage.getItem("srs-regression-seeded")) {
      sessionStorage.setItem("srs-regression-seeded", "true");
      localStorage.setItem("flashKanji.progress.v2", JSON.stringify(payload));
    }
  }, { value: { settings: { language: "ru", languageManuallySelected: true, sound: false }, ...progress }, changelogVersion: changelog.currentVersion });
}
async function saved(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("flashKanji.progress.v2") || "{}"));
}

test("150 valid due cards stay a four-card session; answers are fast and next batch is explicit", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seed(page, { cards: Object.fromEntries(cards.slice(0, 150).map((card) => [card.id, existing])) });
  await page.goto("./#review");
  const review = page.locator("[data-review-session-size]");
  await expect(review).toHaveAttribute("data-review-total-due", "150");
  await expect(review).toHaveAttribute("data-review-session-size", "4");
  const seen = new Set<string>();
  const delays: number[] = [];
  for (let i = 0; i < 4; i++) {
    await expect(page.locator("#app .study-card")).toHaveCount(1);
    const symbol = await page.locator("#app .study-card .kanji-focus").first().innerText();
    expect(seen.has(symbol)).toBe(false);
    seen.add(symbol);
    await page.locator('[data-action="show-answer"]').click();
    const delay = await page.locator('[data-action="rate"][data-rating="forgot"]').evaluate((element) => new Promise<number>((resolve) => {
      const start = performance.now();
      (element as HTMLElement).click();
      requestAnimationFrame(() => resolve(performance.now() - start));
    }));
    delays.push(delay);
    expect(delay).toBeLessThan(650);
    await expect(review).toHaveAttribute("data-review-total-due", String(149 - i));
  }
  await expect(page.locator(".review-complete-card")).toBeVisible();
  await expect(page.locator("#app .study-card")).toHaveCount(0);
  await page.locator('#headerSettings summary').click();
  await page.locator('[data-action="theme"]').first().click();
  await page.locator('#headerSettings summary').click();
  await expect(page.locator(".review-complete-card")).toBeVisible();
  await page.locator('[data-action="review-next-batch"]').click();
  await expect(review).toHaveAttribute("data-review-session-size", "4");
  expect(seen.has(await page.locator("#app .study-card .kanji-focus").first().innerText())).toBe(false);
  expect(errors).toEqual([]);
  console.log("150-card backlog answer-to-frame ms:", delays.map((value) => value.toFixed(1)).join(", "));
});

for (const slug of ["hiragana", "katakana"]) {
  test(`${slug}: passing a lesson enrolls every symbol once and persists after reload`, async ({ page }) => {
    const course = read(`data/kana/${slug}.json`);
    const lesson = course.lessons[0];
    const ids = lesson.focus_characters.map((item: any) => kanaId(slug, item.kana));
    await seed(page, {});
    await page.goto(`./#textbooks/${slug}/${lesson.id}`);
    await expect(page.locator(".kana-lesson-page")).toBeVisible();
    expect(Object.keys((await saved(page)).kanaCourses?.courses?.[slug]?.review || {})).toHaveLength(0);
    for (const exercise of lesson.exercises) {
      const form = page.locator(`[data-kana-exercise-form][data-exercise="${exercise.id}"]`);
      for (const item of exercise.items) await form.locator(`input[name="kana-${item.number}"]`).fill(item.solution || item.accepted_answers[0]);
      await form.locator('[data-action="kana-submit-exercise"]').click();
    }
    await expect.poll(async () => Object.keys((await saved(page)).kanaCourses.courses[slug].review).sort()).toEqual(ids.sort());
    const before = (await saved(page)).kanaCourses.courses[slug].review;
    expect((await saved(page)).kanaCourses.courses[slug].lessons[lesson.id].passed).toBe(true);
    await page.locator('[data-action="kana-submit-exercise"]').last().click();
    await page.reload();
    await expect(page.locator(".kana-lesson-page")).toBeVisible();
    expect((await saved(page)).kanaCourses.courses[slug].review).toEqual(before);
  });
}

test("legacy completed kana and all JLPT levels restore missing enrollment without resetting history", async ({ page }) => {
  const seedProgress: any = { cards: {}, kanaCourses: { courses: {} } };
  const expectedKanji = new Set<string>();
  for (const level of ["N5", "N4", "N3", "N2", "N1"]) {
    const raw = read(`data/jlpt/${level.toLowerCase()}/lessons.json`);
    const lesson = (raw.lessons || raw.items)[0];
    seedProgress[`${level.toLowerCase()}Course`] = { completedLessons: { [lesson.id]: dueAt } };
    for (const glyph of lesson.kanji) {
      const card = cards.find((card) => card.kanji === glyph);
      if (card) expectedKanji.add(String(card.id));
    }
  }
  const preservedId = [...expectedKanji][0];
  seedProgress.cards[preservedId] = existing;
  for (const slug of ["hiragana", "katakana"]) {
    const lesson = read(`data/kana/${slug}.json`).lessons[0];
    seedProgress.kanaCourses.courses[slug] = { lessons: { [lesson.id]: { completed: true, passed: true } },
      review: { [kanaId(slug, lesson.focus_characters[0].kana)]: existing } };
  }
  await seed(page, seedProgress);
  await page.goto("./#review");
  await expect(page.locator("[data-review-session-size]")).toBeVisible();
  await expect.poll(async () => {
    const progress = await saved(page);
    return [...expectedKanji].every((id) => progress.cards[id]?.state !== "New" && progress.cards[id]?.dueAt);
  }).toBe(true);
  const before = await saved(page);
  expect(before.cards[preservedId]).toMatchObject(existing);
  for (const slug of ["hiragana", "katakana"]) {
    const lesson = read(`data/kana/${slug}.json`).lessons[0];
    expect(Object.keys(before.kanaCourses.courses[slug].review)).toHaveLength(lesson.focus_characters.length);
    expect(before.kanaCourses.courses[slug].review[kanaId(slug, lesson.focus_characters[0].kana)]).toMatchObject(existing);
  }
  await page.reload();
  await expect(page.locator("[data-review-session-size]")).toBeVisible();
  const after = await saved(page);
  for (const id of expectedKanji) expect(after.cards[id]).toEqual(before.cards[id]);
  expect(after.kanaCourses.courses.hiragana.review).toEqual(before.kanaCourses.courses.hiragana.review);
  expect(after.kanaCourses.courses.katakana.review).toEqual(before.kanaCourses.courses.katakana.review);
});

test("completing N5 study and exercises enrolls every lesson kanji and preserves their answers", async ({ page }) => {
  const lesson = read("data/jlpt/n5/lessons.json").items[0];
  const catalog = read("data/jlpt/n5/kanji.json").items;
  await seed(page, {});
  await page.goto(`./#textbooks/N5/${lesson.id}`);
  const ids: string[] = [];
  for (const glyph of lesson.kanji) {
    const button = page.locator('[data-action="jlpt-lesson-answer"][data-value="remember"]').first();
    await expect(button).toBeVisible();
    const id = (await button.getAttribute("data-card"))!;
    ids.push(id);
    await expect(page.locator(".lesson-study-card")).toContainText(glyph);
    await button.click();
  }
  const answers = [ids[0], lesson.kanji[1], catalog.find((card: any) => card.kanji === lesson.kanji[2]).examples[0].reading,
    lesson.sentences[0].ru, catalog.find((card: any) => card.kanji === lesson.kanji[3]).examples[0].word];
  const suffixes = ["meaning-0", "kanji-1", "reading-2", "sentence-3", "word-4"];
  for (let i = 0; i < answers.length; i++) {
    await page.locator(`[data-action="n5-answer"][data-id="${lesson.id}-${suffixes[i]}"][data-value=${JSON.stringify(answers[i])}]`).click();
  }
  const check = page.locator(`[data-action="n5-check-input"][data-id="${lesson.id}-active-5"]`);
  await check.locator("xpath=..").locator("input").fill(lesson.kanji[4]);
  await check.click();
  await expect.poll(async () => Boolean((await saved(page)).n5Course.completedLessons[lesson.id])).toBe(true);
  const before = (await saved(page)).cards;
  for (const id of ids) expect(before[id]).toMatchObject({ state: "Learning", reviewCount: 1 });
  await page.reload();
  await expect(page.locator('[data-action="n5-complete-lesson"]')).toBeDisabled();
  for (const id of ids) expect((await saved(page)).cards[id]).toEqual(before[id]);
});

test("passed voiced-kana lessons enroll all introduced signs; base mastery remains separate", async ({ page }) => {
  const hiragana = read("data/kana/hiragana.json");
  const lesson = hiragana.lessons.find((item: any) => item.id === "lesson-6");
  const ids = [...new Set(lesson.focus_characters.map((item: any) => kanaId("hiragana", item.kana)))];
  await seed(page, { kanaCourses: { courses: { hiragana: { lessons: { "lesson-6": { passed: true, completed: true } } } } } });
  await page.goto("./#review");
  await expect(page.locator("[data-review-session-size]")).toBeVisible();
  await expect.poll(async () => Object.keys((await saved(page)).kanaCourses.courses.hiragana.review).sort()).toEqual(ids.sort());
});

test("kana aliases deduplicate; stale glyphs, future cards and New cards are excluded", async ({ page }) => {
  await seed(page, { kanaCourses: { courses: { hiragana: { review: {
    "hiragana:あ": existing, "kana:hiragana:3042": existing,
    "kana:hiragana:1F600": existing, "kana:hiragana:FFFFFFFF": existing,
    "kana:hiragana:3044": { ...existing, state: "New" },
    "kana:hiragana:3046": { ...existing, dueAt: "2099-01-01T00:00:00.000Z" }
  } } } } });
  await page.goto("./#review");
  await expect(page.locator("[data-review-session-size]")).toHaveAttribute("data-review-total-due", "1");
  await expect(page.locator('[data-review-card-id="kana:hiragana:3042"]')).toBeVisible();
});

test("exercise feedback -> Next completes once, never loops, and requires an explicit next batch", async ({ page }) => {
  const ids = ["n5-lesson-1-meaning-0", "n5-lesson-1-kanji-1", "n5-lesson-1-reading-2"];
  await seed(page, { n5Course: { viewedLessons: { "n5-lesson-1": dueAt },
    exerciseSrs: Object.fromEntries(ids.map((id) => [id, { ...existing, lessonId: "n5-lesson-1", exerciseId: id, level: "N5" }])) } });
  await page.goto("./#review");
  const seen = new Set<string>();
  for (let index = 0; index < ids.length; index++) {
    const exercise = page.locator("[data-review-exercise-id]");
    await expect(exercise).toBeVisible();
    const id = (await exercise.getAttribute("data-review-exercise-id"))!;
    expect(seen.has(id)).toBe(false);
    seen.add(id);
    await expect(page.locator("[data-review-session-size]")).toHaveAttribute("data-review-session-size", "1");
    const answer = exercise.locator('[data-action="n5-answer"]').first();
    await answer.click();
    const next = page.locator('[data-action="review-exercise-next"]');
    await expect(next).toBeVisible();
    const before = await saved(page);
    await next.click();
    await expect(page.locator(".review-complete-card")).toBeVisible();
    await expect(page.locator("[data-review-exercise-id]")).toHaveCount(0);
    // A stale repeated Next event must not complete/award anything else.
    await page.evaluate(() => {
      const button = document.createElement("button");
      button.dataset.action = "review-exercise-next";
      document.body.append(button); button.click(); button.remove();
    });
    const after = await saved(page);
    expect(after.n5Course.exerciseSrs[id].reviewCount).toBe(existing.reviewCount + 1);
    expect(after.xp).toBe(before.xp);
    expect(after.moonFragments).toBe(before.moonFragments);
    await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due", String(2 - index));
    if (index < 2) await page.locator('[data-action="review-next-batch"]').click();
  }
  await page.locator('[data-action="route"][data-route="home"]:visible').first().click();
  await expect(page.locator(".home-shell")).toBeVisible();
  await expect(page.locator('[data-tour="home-review"]')).toHaveCount(0);
});

test("Home updates when a stored card becomes due without reload or opening Review", async ({ page }) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await seed(page, { cards: { "1": { ...existing, dueAt: new Date(now.getTime() + 60_000).toISOString() } } });
  await page.goto("./#home");
  await expect(page.locator(".home-shell")).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.locator('[data-tour="home-review"]')).toContainText("Повторить: 1");
  await page.locator('[data-tour="home-review"]').click();
  await page.locator('[data-action="show-answer"]').click();
  await page.locator('[data-action="rate"][data-rating="remember"]').click();
  await page.locator('[data-action="route"][data-route="home"]:visible').first().click();
  await expect(page.locator(".home-shell")).toBeVisible();
  await expect(page.locator('[data-tour="home-review"]')).toHaveCount(0);
});

test("a scheduled settings save cannot cancel an already-crossed review deadline", async ({ page }) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await seed(page, { cards: { "1": { ...existing, dueAt: new Date(now.getTime() + 60_000).toISOString() } } });
  await page.goto("./#home");
  await expect(page.locator(".home-shell")).toBeVisible();
  await expect(page.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText("0");
  // Sound toggle is a real settings save without a Home render. Fast-forwarding
  // runs earlier timers at the new wall clock before the due alarm callback.
  await page.evaluate(() => {
    window.setTimeout(() => {
      (document.querySelector('[data-action="sound"]') as HTMLElement).click();
      document.body.dataset.testSettingsSaveOccurred = "true";
    }, 1000);
  });
  await page.clock.fastForward(61_000);
  await expect(page.locator("body")).toHaveAttribute("data-test-settings-save-occurred", "true");
  await expect(page.locator('[data-home-stage="review"] .home-task-item-count')).toHaveText("1");
  await expect(page.locator('[data-tour="home-review"]')).toBeVisible();
  await expect(page).toHaveURL(/#home$/);
  expect((await saved(page)).cards["1"].reviewCount).toBe(existing.reviewCount);
});

test("cold Review with reading history does not wait for shop, dialogues or dictionary data", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/data\/(?:dialogues|customization-shop)\.json|\/data\/vocabulary\//, async (route) => {
    await blocked;
    await route.continue().catch(() => {});
  });
  try {
    await seed(page, { cards: { "1": existing }, viewedReadingLevels: { N5: dueAt },
      readingExercises: { "jlpt-md-n5-reading-01": { ...existing, exerciseId: "jlpt-md-n5-reading-01", level: "N5" } } });
    await page.goto("./#review", { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-review-session-size]")).toBeVisible();
    await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due", "2");
    await expect(page.locator('[data-action="show-answer"]')).toBeVisible();
    expect(errors).toEqual([]);
  } finally { release(); }
});

test("reading cloze advances once and preserves history after repeated Check and Next", async ({ page }) => {
  const id = "sentence-n5-001";
  await seed(page, { viewedReadingLevels: { N5: dueAt }, readingExercises: {
    [id]: { ...existing, exerciseId: id, level: "N5" }
  } });
  await page.goto("./#review");
  const exercise = page.locator(`[data-review-exercise-id="${id}"]`);
  await expect(exercise).toBeVisible();
  // An incomplete explicit Check must not grade or advance the card.
  await exercise.locator('[data-action="reading-review-check"]').click();
  expect((await saved(page)).readingExercises[id].reviewCount).toBe(existing.reviewCount);
  for (const glyph of ["学", "校"]) await exercise.locator('[data-action="reading-review-tile"]').filter({ hasText: glyph }).click();
  // The last tile already submits the cloze. A second physical click targets
  // a disabled control and would wait forever; exercise the stale event below.
  await expect(exercise.locator('[data-action="reading-review-check"]')).toBeDisabled();
  await expect(exercise.locator('[data-action="review-exercise-next"]')).toBeVisible();
  await expect.poll(async () => (await saved(page)).readingExercises[id].reviewCount).toBe(existing.reviewCount + 1);
  const afterAnswer = await saved(page);
  expect(afterAnswer.readingExercises[id].reviewCount).toBe(existing.reviewCount + 1);
  expect(afterAnswer.readingExercises[id].history[0]).toEqual(existing.history[0]);
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.dataset.action = "reading-review-check";
    document.body.append(button); button.click(); button.remove();
  });
  expect((await saved(page)).readingExercises[id]).toEqual(afterAnswer.readingExercises[id]);
  await page.locator('[data-action="review-exercise-next"]').click();
  await expect(page.locator(".review-complete-card")).toBeVisible();
  await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due", "0");
  expect((await saved(page)).xp).toBe(afterAnswer.xp);
});

// Simulate a busy browser whose idle callbacks never run while the learner advances.
test("accepted answer persists SRS and earned rewards before Next even without idle callbacks", async ({ page }) => {
  const id = "n5-lesson-1-meaning-0";
  await seed(page, { xp: 0, moonFragments: 0,
    n5Course: { viewedLessons: { "n5-lesson-1": dueAt },
    exerciseSrs: { [id]: { ...existing, lessonId: "n5-lesson-1", exerciseId: id, level: "N5" } } } });
  await page.goto("./#review");
  const exercise = page.locator("[data-review-exercise-id]");
  await expect(exercise).toBeVisible();
  const original = await saved(page);
  expect(original.n5Course.exerciseSrs[id].reviewCount).toBe(existing.reviewCount);
  await page.evaluate(() => {
    let id = 1000000;
    window.requestIdleCallback = () => ++id;
    window.cancelIdleCallback = () => {};
  });
  await exercise.locator('[data-action="n5-answer"]').first().click();
  const next = page.locator('[data-action="review-exercise-next"]');
  await expect(next).toBeVisible();
  const before = await saved(page);
  console.log("SRS durable answer snapshot", JSON.stringify({xp:before.xp, reviewCount:before.n5Course.exerciseSrs[id].reviewCount, transactions:before.transactions}));
  expect(before.n5Course.exerciseSrs[id].reviewCount).toBe(existing.reviewCount + 1);
  expect(before.achievements.first_day).toBeTruthy();
  expect(before.transactions.filter((tx: any) => tx.reason === "achievement:first_day")).toHaveLength(1);
  expect(before.xp).toBeGreaterThanOrEqual(20);
  await next.click();
  await expect(page.locator(".review-complete-card")).toBeVisible();
  const after = await saved(page);
  expect(after.n5Course.exerciseSrs[id]).toEqual(before.n5Course.exerciseSrs[id]);
  expect(after.xp).toBe(before.xp);
  expect(after.moonFragments).toBe(before.moonFragments);
  await page.reload();
  await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due", "0");
  await expect(page.locator("[data-review-exercise-id]")).toHaveCount(0);
  const reloaded = await saved(page);
  expect(reloaded.n5Course.exerciseSrs[id]).toEqual(before.n5Course.exerciseSrs[id]);
  expect(reloaded.xp).toBe(before.xp);
});
