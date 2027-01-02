import {expect, test} from "@playwright/test";
import changelog from "./helpers/changelog-data";
for(const locale of ["ru","en"]){
  test("manga pilot from textbook entry, "+locale,async({page})=>{
    const ru=locale==="ru";
    await page.addInitScript(({locale,version})=>{
      localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
      localStorage.setItem("flashKanji.hasVisited","true");
      localStorage.setItem("flashKanji.changelog.lastSeenVersion",version);
      localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:locale,languageManuallySelected:true}}));
    },{locale,version:changelog.currentVersion});
    const requests:string[]=[];
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(String(error)));
    page.on("request",r=>requests.push(r.url()));
    await page.goto("./#home");
    await expect(page.locator(".home-v2")).toBeVisible();
    expect(requests.some(url=>url.includes("/manga/exit/lesson-01-"))).toBe(false);
    await expect(page.locator("[data-manga-entry]")).toBeVisible();
    await page.locator("[data-manga-entry]").click();
    await expect(page).toHaveURL(/#manga$/);
    await expect(page.locator("[data-manga-lesson]")).toBeVisible();
    await page.locator(".manga-back").click();
    await expect(page).toHaveURL(/#textbooks$/);
    await page.locator("[data-manga-entry]").click();
    await expect(page).toHaveURL(/#manga$/);
    const section=page.locator("[data-manga-lesson]");
    await expect(section).toBeVisible();
    await expect(section.locator("h1")).toHaveText(ru?"Японский в комиксах":"Japanese through manga");
    await expect(section.locator(".manga-panel")).toHaveCount(4);
    const first=section.locator("[data-utterance=u1]");
    await expect(first.locator(".manga-translation")).toBeHidden();
    await first.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(first.locator(".manga-translation")).toBeVisible();
    await expect(first.locator(".manga-translation")).toHaveText(ru?"Извините. Где выход?":"Excuse me. Where is the exit?");
    await page.screenshot({path:test.info().outputPath("manga-open.png")});
    await expect(first.locator("ruby rt")).toHaveText("でぐち");
    await section.locator('label[for=manga-furigana]').click();
    await expect(first.locator("ruby rt")).toHaveCSS("visibility","hidden");
    await section.locator('label[for=manga-furigana]').click();
    await expect(first.locator("ruby rt")).toHaveCSS("visibility","visible");
    await first.locator("summary").click();
    await expect(first.locator(".manga-translation")).toBeHidden();
    for(const img of await section.locator(".manga-art img").all()){
      await img.scrollIntoViewIfNeeded();
      await expect.poll(()=>img.evaluate(e=>(e as HTMLImageElement).naturalWidth)).toBe(512);
    }
    const question=section.locator(".manga-question").first();
    await question.locator("input[data-correct=false]").first().check();
    await question.locator("summary").click();
    await expect(question.locator(".manga-feedback.incorrect")).toBeVisible();
    await question.locator("input[data-correct=true]").check();
    await expect(question.locator(".manga-feedback.correct")).toBeVisible();
    for(const link of await section.locator(".manga-downloads a").all()){
      const href=await link.getAttribute("href"); const res=await page.request.get(new URL(href!,page.url()).href);
      expect(res.ok()).toBe(true);
      expect((await res.body()).subarray(0,4).toString()).toBe("%PDF");
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(await page.evaluate(()=>innerWidth));
    expect(errors).toEqual([]);
    await section.locator(".manga-back").click();
    await expect(page).toHaveURL(/#textbooks$/);
  });
}
