import {expect, test} from "@playwright/test";
import changelog from "./helpers/changelog-data";
for(const locale of ["ru","en"]){
  test("second manga lesson is discoverable, independent, and interactive, "+locale,async({page})=>{
    const ru=locale==="ru";
    await page.addInitScript(({locale,version})=>{
      localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
      localStorage.setItem("flashKanji.hasVisited","true");
      localStorage.setItem("flashKanji.changelog.lastSeenVersion",version);
      localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:locale,languageManuallySelected:true}}));
    },{locale,version:changelog.currentVersion});
    const errors:string[]=[];page.on("pageerror",error=>errors.push(String(error)));
    await page.goto("./#home");
    await page.locator("[data-manga-entry]").click();
    await expect(page.locator('[data-manga-lesson="exit"]')).toBeVisible();
    const before=page.locator('[data-manga-lesson="exit"] [data-utterance="u1"]');
    await before.locator("summary").click();
    await expect(before.locator(".manga-translation")).toBeVisible();
    await page.locator('.manga-lesson-list a[href="#manga/cafe"]').click();
    await expect(page).toHaveURL(/#manga\/cafe$/);
    const lesson=page.locator('[data-manga-lesson="cafe"]');
    await expect(lesson).toBeVisible();
    await expect(lesson.locator(".manga-intro h2")).toHaveText(ru?"Один кофе, пожалуйста":"One coffee, please");
    const line=lesson.locator('[data-utterance="u1"]');
    await expect(line.locator(".manga-translation")).toBeHidden();
    await line.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(line.locator(".manga-translation")).toHaveText(ru?"Извините. Один кофе, пожалуйста.":"Excuse me. One coffee, please.");
    await expect(line.locator("rt")).toHaveText("ひと");
    await expect(lesson.locator('[data-utterance="u4"] rt')).toHaveText(["ごひゃく","えん"]);
    await lesson.locator('label[for=manga-furigana]').click();
    await expect(line.locator("rt")).toHaveCSS("visibility","hidden");
    await lesson.locator('label[for=manga-furigana]').click();
    await expect(line.locator("rt")).toHaveCSS("visibility","visible");
    await expect(lesson.locator(".manga-panel")).toHaveCount(4);
    await expect(lesson.locator(".manga-art-draft")).toHaveCount(0);
    await expect(lesson.locator(".manga-art img")).toHaveCount(4);
    await expect(lesson.locator(".manga-downloads a")).toHaveCount(2);
      for(const img of await lesson.locator(".manga-art img").all()){
        await img.scrollIntoViewIfNeeded();
        await expect.poll(()=>img.evaluate(e=>(e as HTMLImageElement).naturalWidth)).toBe(512);
      }
      for(const link of await lesson.locator(".manga-downloads a").all()){
        const href=await link.getAttribute("href");const res=await page.request.get(new URL(href!,page.url()).href);
        expect(res.ok()).toBe(true);expect((await res.body()).subarray(0,4).toString()).toBe("%PDF");
      }
    const question=lesson.locator(".manga-question").first();
    await question.locator("input[data-correct=false]").first().check();
    await question.locator("summary").click();
    await expect(question.locator(".manga-feedback.incorrect")).toBeVisible();
    await question.locator("input[data-correct=true]").check();
    await expect(question.locator(".manga-feedback.correct")).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(await page.evaluate(()=>innerWidth));
    await page.reload();await expect(lesson).toBeVisible();
    await page.locator('.manga-lesson-list a[href="#manga"]').click();
    await expect(page.locator('[data-manga-lesson="exit"]')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
