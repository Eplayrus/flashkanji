import {expect, test} from "@playwright/test";
import changelog from "./helpers/changelog-data";
const panelRequest=(url:string)=>/\/manga\/exit\/panel-\d\d\.webp(?:\?|$)/.test(url);
async function prepare(page:any,locale:string){
  const requests:string[]=[];const errors:string[]=[];
  page.on("pageerror",(e:Error)=>errors.push(String(e)));
  page.on("request",(r:any)=>requests.push(r.url()));
  await page.addInitScript(({locale,version}:{locale:string,version:string})=>{
    localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
    localStorage.setItem("flashKanji.hasVisited","true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion",version);
    localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:locale,languageManuallySelected:true}}));
  },{locale,version:changelog.currentVersion});
  await page.goto("./#home");
  await expect(page.locator("fk-manga-preview")).toBeAttached();
  return {requests,errors,preview:page.locator("fk-manga-preview")};
}
test("preview waits offscreen, auto-advances once visible, suspends, and exposes manual controls (RU guest)",async({page})=>{
  await page.setViewportSize({width:320,height:480});
  const {requests,errors,preview}=await prepare(page,"ru");
  await expect(preview.locator("h2")).toHaveText("Комиксы с Евой");
  await expect.poll(()=>preview.evaluate((e:Element)=>e.getBoundingClientRect().top>=innerHeight)).toBe(true);
  await page.waitForTimeout(1000);
  expect(requests.filter(panelRequest)).toHaveLength(0);
  expect(requests.some(r=>r.includes("homePreviewRuntime-"))).toBe(false);
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(()=>preview.locator("img.is-shown").evaluate((e:HTMLImageElement)=>e.naturalWidth)).toBe(512);
  expect(new Set(requests.filter(panelRequest)).size).toBe(1);
  await expect(preview.locator("[data-preview-count]")).toHaveText("1 / 4");
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4",{timeout:8000});
  expect(new Set(requests.filter(panelRequest)).size).toBe(2);
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect.poll(()=>preview.evaluate((e:Element)=>e.getBoundingClientRect().top>=innerHeight)).toBe(true);
  await page.waitForTimeout(4800);
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4");
  expect(new Set(requests.filter(panelRequest)).size).toBe(2);
  await preview.scrollIntoViewIfNeeded();
  await preview.getByRole("button",{name:"Приостановить перелистывание"}).click();
  await expect(preview.getByRole("button",{name:"Возобновить перелистывание"})).toHaveAttribute("aria-pressed","true");
  await preview.getByRole("button",{name:"Следующий кадр"}).click();
  await expect(preview.locator("[data-preview-count]")).toHaveText("3 / 4");
  await preview.getByRole("button",{name:"Предыдущий кадр"}).click();
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4");
  await page.waitForTimeout(4800);
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4");
  expect(new Set(requests.filter(panelRequest)).size).toBe(3);
  for(const expected of ["3 / 4","4 / 4","1 / 4"]){
    await preview.getByRole("button",{name:"Следующий кадр"}).click();
    await expect(preview.locator("[data-preview-count]")).toHaveText(expected);
  }
  expect(new Set(requests.filter(panelRequest)).size).toBe(4);
  expect(requests.some(r=>r.includes("lesson-01-ru.pdf")||r.includes("lesson-01-en.pdf"))).toBe(false);
  await page.setViewportSize({width:390,height:844});
  await preview.evaluate((el:Element)=>el.scrollIntoView({block:"center"}));
  await preview.screenshot({path:test.info().outputPath("preview-mobile.png")});
  await preview.getByRole("link",{name:/Открыть комикс/}).click();
  await expect(page).toHaveURL(/#manga$/);
  await expect(page.locator("[data-manga-lesson]")).toBeVisible();
  expect(errors).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(await page.evaluate(()=>innerWidth));
});
test("desktop preview has keyboard controls and does not auto-play under reduced motion (EN guest)",async({page})=>{
  await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:"reduce"});
  const {requests,errors,preview}=await prepare(page,"en");
  await preview.scrollIntoViewIfNeeded();
  await expect(preview.locator("img.is-shown")).toBeVisible();
  await expect(preview.locator("[data-preview-count]")).toHaveText("1 / 4");
  expect(new Set(requests.filter(panelRequest)).size).toBe(1);
  await expect(preview.getByRole("button",{name:"Autoplay off due to reduced motion"})).toBeDisabled();
  await page.waitForTimeout(4800);
  await expect(preview.locator("[data-preview-count]")).toHaveText("1 / 4");
  await preview.getByRole("button",{name:"Next panel"}).focus();await page.keyboard.press("Enter");
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4");
  expect(await preview.locator("[data-preview-layer]").first().evaluate((el:Element)=>parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
  await preview.screenshot({path:test.info().outputPath("preview-desktop.png")});
  await preview.getByRole("link",{name:/Open manga/}).click();await expect(page.locator("[data-manga-lesson]")).toBeVisible();
  expect(errors).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(await page.evaluate(()=>innerWidth));
});

test("preview suspends on the document visibility signal and resumes on return",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {preview,requests}=await prepare(page,"en");
  await preview.scrollIntoViewIfNeeded();
  await expect(preview.locator("img.is-shown")).toBeVisible();
  await page.evaluate(()=>{Object.defineProperty(document,"hidden",{configurable:true,value:true});document.dispatchEvent(new Event("visibilitychange"));});
  await page.waitForTimeout(4800);
  await expect(preview.locator("[data-preview-count]")).toHaveText("1 / 4");
  expect(new Set(requests.filter(panelRequest)).size).toBe(1);
  await page.evaluate(()=>{delete (document as unknown as {hidden?:boolean}).hidden;document.dispatchEvent(new Event("visibilitychange"));});
  await expect(preview.locator("[data-preview-count]")).toHaveText("2 / 4",{timeout:8000});
});
