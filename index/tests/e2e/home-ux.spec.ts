import changelog from "./helpers/changelog-data";
import {expect, test} from "@playwright/test";
for(const viewport of [{width:320,height:700},{width:390,height:844},{width:1440,height:900}]) {
  test("simple Home reveals real tools and settings on demand at " + viewport.width, async ({page})=>{
    await page.setViewportSize(viewport);
    await page.addInitScript((changelogVersion)=>{
      localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
      localStorage.setItem("flashKanji.hasVisited","true");
      localStorage.setItem("flashKanji.changelog.lastSeenVersion",changelogVersion);
      if(!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:"ru",languageManuallySelected:true}}));
    }, changelog.currentVersion);
    await page.goto("./#home");
    const home=page.locator(".home-v2");
    const primary=home.locator(".home-v2-primary");
    await expect(primary).toHaveCount(1);
    await expect(primary).toContainText("Продолжить обучение");
    await expect(home).toHaveAttribute("data-home-next","read");
    await expect(home.locator("[data-home-stage]")).toHaveCount(3);
    await expect(home.locator(".daily-reader")).toHaveCount(0);
    await expect(home.locator(".home-v2-extra")).toHaveCount(0);
    await expect(home.locator(".home-v2-mascots img")).toHaveCount(2);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(viewport.width);
    const metrics=await page.evaluate(()=>{
      const hero=document.querySelector(".home-v2-hero")!.getBoundingClientRect();
      const visible=[...document.querySelectorAll(".home-v2 button,.home-v2 a[href]")].filter(element=>element.getClientRects().length);
      const carouselControls=visible.filter(el=>el.matches("fk-manga-preview [data-preview-control]"));
      return {hero:hero.height, controls:visible.length-carouselControls.length, carouselControls:carouselControls.length};
    });
    expect(metrics.hero).toBeLessThan(340);expect(metrics.controls).toBeLessThanOrEqual(7);
    // The requested interactive preview adds exactly previous, next and pause; no other extra controls.
    expect(metrics.carouselControls).toBe(3);
    await page.locator("#headerSettings summary").click();
    await expect(page.locator("[data-action=theme]")).toBeVisible();
    await expect(page.locator("[data-action=export]")).toBeVisible();
    await expect(page.locator("[data-action=import]")).toBeVisible();
    await expect(page.locator("[data-action=language]")).toBeVisible();
    await expect(page.locator("[data-action=sound]")).toBeVisible();
    await page.locator("#headerSettings summary").click();
    await expect(page.locator("[data-action=theme]")).toBeHidden();
    await primary.click();
    const reader=home.locator(".daily-reader");await expect(reader).toBeVisible();
    await reader.locator('[data-action="daily-reader-word"]').first().click();
    await expect(reader.locator(".daily-reader-gloss strong")).toBeVisible();
    await home.locator('[data-action="home-panel-toggle"][data-panel="reader"]').click();
    await expect(reader).toHaveCount(0);
    const more=home.locator('[data-action="home-panel-toggle"][data-panel="tools"]');await more.click();
    await expect(more).toHaveAttribute("aria-expanded","true");
    await expect(home.locator('[data-section="home-kana-courses"]')).toBeVisible();
    await expect(home.locator('.home-download-cta')).toBeVisible();
    await expect(home.locator('[data-route="eva-room"]')).toBeVisible();
    await expect(home.locator('[data-route="stats"]')).toBeVisible();
    await more.click();await expect(home.locator(".home-v2-extra")).toHaveCount(0);
    const footer=page.locator('.home-v2-footer-toggle');
    await footer.click();await expect(page.locator('.home-v2-footer .site-footer-socials')).toBeVisible();
    await expect(page.locator('.home-v2-footer .site-footer-socials a')).toHaveCount(2);
    await footer.click();await expect(page.locator('.home-v2-footer .site-footer-socials')).toBeHidden();
    await expect(page.locator('.scroll-position-toggle')).toBeHidden();
    await home.locator('[data-home-stage="review"]').click();
    await expect(page).toHaveURL(/#review$/);
    await expect(page.locator("[data-review-total-due]")).toBeVisible();
    await page.locator('.nav-btn[data-route="home"]:visible').first().click();
    await expect(home).toBeVisible();
    await home.locator('[data-home-stage="practice"]').click();
    await expect(page).toHaveURL(/#textbooks\/N[1-5]\//);
    await expect(page.locator("#app [data-route-error]")).toHaveCount(0);
  });
}


test("daily Continue follows read, due SRS, then practice without repeating completed passage", async ({page}) => {
  await page.addInitScript((changelogVersion)=>{
    localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
    localStorage.setItem("flashKanji.hasVisited","true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion",changelogVersion);
    if (!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:"ru",languageManuallySelected:true}}));
  }, changelog.currentVersion);
  await page.goto("./#home");
  const home=page.locator(".home-v2");
  await expect(home).toHaveAttribute("data-home-next","read");
  await home.locator(".home-v2-primary").click();
  await home.locator('[data-action="daily-reader-complete"]').click();
  await expect(home).toHaveAttribute("data-home-next","review");
  await home.locator(".home-v2-primary").click();
  await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due","4");
  for(let i=0;i<4;i++) {
    const card=page.locator(".reading-review-card"); await expect(card).toBeVisible();
    const id=(await card.getAttribute("data-review-exercise-id"))!;
    await card.locator('[data-action="reading-review-answer"][data-value="'+id.replace(/^reader-station-n5-/,"")+'"]').click();
    const next=page.locator('[data-action="review-exercise-next"]');await next.click();
    await expect(page.locator("[data-review-total-due]")).toHaveAttribute("data-review-total-due",String(3-i));
    if(i<3) {
      const batch=page.locator('[data-action="review-next-batch"]');
      if(await batch.isVisible())await batch.click();
    }
  }
  await page.locator('.nav-btn[data-route="home"]:visible').first().click();
  await expect(home).toHaveAttribute("data-home-next","practice");
  await expect(home.locator('[data-home-stage="read"]')).toContainText("Готово");
  await page.reload();await expect(home).toHaveAttribute("data-home-next","practice");
  await home.locator(".home-v2-primary").click();
  await expect(page).toHaveURL(/#textbooks\/N[1-5]\//);
});


test("cold Continue does not lose a click when textbook catalogs are slow", async ({page}) => {
  await page.addInitScript((changelogVersion)=>{
    localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
    localStorage.setItem("flashKanji.hasVisited","true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion",changelogVersion);
    localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:"ru",languageManuallySelected:true},dailyReaderCompleted:{"station:N5":new Date().toISOString()}}));
  }, changelog.currentVersion);
  let release!:()=>void; const blocked=new Promise<void>(resolve=>{release=resolve});
  await page.route(/\/data\/(?:jlpt-lessons\.json|jlpt\/n5\/lessons\.json)/,async route=>{await blocked;await route.continue().catch(()=>{});});
  try {
    await page.goto("./#home",{waitUntil:"domcontentloaded"});
    await expect(page.locator(".home-v2")).toHaveAttribute("data-home-next","practice");
    await page.locator(".home-v2-primary").click();
    await expect(page).toHaveURL(/#textbooks\/N5(?:\/|$)/);
    release();
    await expect(page).toHaveURL(/#textbooks\/N5\//,{timeout:30000});
    await expect(page.locator('#app [data-route-error]')).toHaveCount(0);
  } finally {release();}
});
