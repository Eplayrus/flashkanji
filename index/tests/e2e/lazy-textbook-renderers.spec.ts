import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const renderer = (url:string) => /\/assets\/(n[1-4]|kana)-[A-Za-z0-9_-]+\.js(?:\?|$)/i.test(url);
const rendererLevel = (url:string, level:string) => new RegExp(`/assets/${level.toLowerCase()}-[A-Za-z0-9_-]+\\.js(?:\\?|$)`, 'i').test(url);
const setup = () => {
  localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
  localStorage.setItem("flashKanji.hasVisited", "true");
  localStorage.setItem("flashKanji.changelog.lastSeenVersion", "2026.08.27");
  if (!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:"en",languageManuallySelected:true},xp:321}));
};

test("cold Home and ordinary review do not request advanced textbook renderer chunks", async ({page})=>{
  await page.addInitScript(setup);
  const requests:string[]=[];page.on('request',req=>requests.push(req.url()));
  await page.goto('./#home'); await expect(page.locator('.home-v2')).toBeVisible();
  await page.waitForTimeout(2000);
  expect(requests.filter(renderer)).toEqual([]);
  await page.locator('[data-home-stage="review"]').click();
  await expect(page.locator('[data-review-total-due]')).toHaveAttribute('data-review-total-due','0');
  expect(requests.filter(renderer)).toEqual([]);
});

for (const level of ['N4','N3','N2','N1','kana']) {
  test(`cold direct ${level} route imports its renderer only`,async ({page})=>{
    await page.addInitScript(setup);
    const requests:string[]=[];page.on('request',req=>requests.push(req.url()));
    const url = level==='kana' ? './#textbooks/hiragana' : `./#textbooks/${level}`;
    await page.goto(url);
    const ready = level==='kana' ? '#app .kana-course-page:not([aria-busy="true"]) .kana-lesson-grid' : `#app .${level.toLowerCase()}-course-page .n5-lesson-grid`;
    await expect(page.locator(ready)).toBeVisible({timeout:45000});
    const chunks=requests.filter(renderer);
    expect(chunks.some(url=>rendererLevel(url,level))).toBe(true);
    expect(chunks.every(url=>rendererLevel(url,level))).toBe(true);
    await expect(page.locator('#app [data-route-error],#app [data-renderer-error]')).toHaveCount(0);
  });
}

test('delayed renderer import cannot override Home or a newly selected level',async ({page})=>{
  await page.addInitScript(setup);
  let release!:()=>void; const gate=new Promise<void>(resolve=>{release=resolve});
  let blocked=false;
  await page.route(/\/assets\/n4-[A-Za-z0-9_-]+\.js(?:\?|$)/i,async route=>{blocked=true;await gate;await route.continue().catch(()=>{});});
  try {
    await page.goto('./#textbooks/N4',{waitUntil:'domcontentloaded'});
    await expect.poll(()=>blocked).toBe(true);
    await page.locator('.bottom-nav [data-route="home"]').click();
    await expect(page.locator('.home-v2')).toBeVisible();
    await page.evaluate(()=>{location.hash='textbooks/N3';});
    await expect(page.locator('#app .n3-course-page .n5-lesson-grid')).toBeVisible({timeout:45000});
    release();
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/#textbooks\/N3$/i);
    await expect(page.locator('#app .n3-course-page .n5-lesson-grid')).toBeVisible();
    await expect(page.locator('#app .n4-course-page')).toHaveCount(0);
  } finally {release();}
});

test('failed renderer import shows explicit recovery and preserves saved progress',async ({page})=>{
  await page.addInitScript(setup);
  let rejected=false;
  await page.route(/\/assets\/n4-[A-Za-z0-9_-]+\.js(?:\?|$)/i,async route=>{
    if(!rejected){rejected=true;await route.abort('failed');}else await route.continue();
  });
  await page.goto('./#textbooks/N4');
  const failure=page.locator('[data-renderer-error="N4"]');
  await expect(failure).toBeVisible({timeout:45000});
  await expect(failure.getByRole('button',{name:'Retry'})).toBeVisible();
  const prior = await page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')||'{}').xp);
  await failure.getByRole('button',{name:'Retry'}).click();
  const content = page.locator('#app .n4-course-page .n5-lesson-grid');
  await expect.poll(async()=>await content.isVisible()||await failure.isVisible(),{timeout:15000}).toBe(true);
  if(await failure.isVisible()) await failure.getByRole('button',{name:'Reload page'}).click();
  await expect(content).toBeVisible({timeout:45000});
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')||'{}').xp)).toBe(prior);
});
