import changelog from "./helpers/changelog-data";
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", timezoneId: "UTC" });

const renderer = (url:string) => /\/assets\/(n[1-4]|kana)-[A-Za-z0-9_-]+\.js(?:\?|$)/i.test(url);
const rendererLevel = (url:string, level:string) => new RegExp(`/assets/${level.toLowerCase()}-[A-Za-z0-9_-]+\\.js(?:\\?|$)`, 'i').test(url);
const setup = (changelogVersion:string) => {
  localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
  localStorage.setItem("flashKanji.hasVisited", "true");
  localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
  if (!localStorage.getItem("flashKanji.progress.v2")) localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:"en",languageManuallySelected:true},xp:321}));
};

test("cold Home and ordinary review do not request advanced textbook renderer chunks", async ({page})=>{
  await page.addInitScript(setup,changelog.currentVersion);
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
    await page.addInitScript(setup,changelog.currentVersion);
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
  await page.addInitScript(setup,changelog.currentVersion);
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
  // Fix daytime independently of CI host or user time zone: night is a real separate reward.
  await page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
  await page.addInitScript((changelogVersion)=>{
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
    localStorage.setItem("flashKanji.hasVisited", "true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion", changelogVersion);
    if (!localStorage.getItem("flashKanji.progress.v2")) {
      const at = "2026-01-01T00:00:00.000Z";
      localStorage.setItem("flashKanji.progress.v2", JSON.stringify({
        settings:{language:"en",languageManuallySelected:true},xp:321,moonFragments:3,totalMoonFragmentsEarned:15,
        // Existing real N5 review; its already-earned achievements are claimed.
        cards:{"1":{state:"Review",dueAt:at,lastReviewedAt:at,reviewCount:1,correct:1,wrong:0,intervalDays:1,srsStep:1,easeFactor:2.5,lapses:0,successRate:100,history:[{at,rating:"Good"}]}},
        achievements:{
          first_kanji:{unlockedAt:at,rewardXp:25,rewardFragments:5},
          first_memory:{unlockedAt:at,rewardXp:25,rewardFragments:5},
          first_fragment:{unlockedAt:at,rewardXp:30,rewardFragments:5}
        }
      }));
    }
  },changelog.currentVersion);
  const snapshot = () => page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')||'{}'));
  const rewardTransactions = (progress: any) => (progress.transactions || []).filter((entry: any)=>entry.reason === 'achievement:n4_next_step');
  let rejected=false;
  await page.route(/\/assets\/n4-[A-Za-z0-9_-]+\.js(?:\?|$)/i,async route=>{
    if(!rejected){rejected=true;await route.abort('failed');}else await route.continue();
  });
  await page.goto('./#textbooks/N4');
  const failure=page.locator('[data-renderer-error="N4"]');
  await expect(failure).toBeVisible({timeout:45000});
  await expect(failure.getByRole('button',{name:'Retry'})).toBeVisible();
  await expect.poll(async()=> (await snapshot()).n4Course?.opened).toBe(false);
  const prior = await snapshot();
  expect(prior.xp).toBe(321);
  expect(prior.moonFragments).toBe(3);
  expect(prior.achievements.n4_next_step).toBeUndefined();
  expect(rewardTransactions(prior)).toHaveLength(0);
  expect(prior.cards["1"].reviewCount).toBe(1);
  expect(prior.cards["1"].history).toHaveLength(1);
  await failure.getByRole('button',{name:'Retry'}).click();
  const content = page.locator('#app .n4-course-page .n5-lesson-grid');
  await expect.poll(async()=>await content.isVisible()||await failure.isVisible(),{timeout:15000}).toBe(true);
  if(await failure.isVisible()) await failure.getByRole('button',{name:'Reload page'}).click();
  await expect(content).toBeVisible({timeout:45000});
  // Opening N4 for the first time legitimately earns 25 XP and 5 Moon.
  // Wait for the actual persisted achievement rather than racing the idle save.
  await expect.poll(async()=> (await snapshot()).achievements?.n4_next_step?.rewardXp,{timeout:15000}).toBe(25);
  const after = await snapshot();
  expect(after.n4Course.opened).toBe(true);
  expect(after.xp).toBe(prior.xp + 25);
  expect(after.moonFragments).toBe(prior.moonFragments + 5);
  expect(after.achievements.n4_next_step).toMatchObject({rewardXp:25,rewardFragments:5});
  expect(Object.keys(after.achievements).filter(id=>!prior.achievements[id])).toEqual(['n4_next_step']);
  expect(rewardTransactions(after)).toHaveLength(1);
  expect(rewardTransactions(after)[0]).toMatchObject({xp:25,coins:5});
  expect(after.cards["1"]).toEqual(prior.cards["1"]);
  expect(after.n4Course.completedLessons).toEqual(prior.n4Course.completedLessons);
  // Reload the successful route; ensure its new app-open save has settled too.
  // The same achievement and transaction must not be awarded a second time.
  await page.reload();
  await expect(content).toBeVisible({timeout:45000});
  await expect.poll(async()=> (await snapshot()).appOpens,{timeout:15000}).toBeGreaterThan(after.appOpens);
  const again = await snapshot();
  expect(again.xp).toBe(after.xp);
  expect(again.moonFragments).toBe(after.moonFragments);
  expect(again.achievements).toEqual(after.achievements);
  expect(rewardTransactions(again)).toEqual(rewardTransactions(after));
  expect(again.cards["1"]).toEqual(prior.cards["1"]);
  expect(again.n4Course.completedLessons).toEqual(prior.n4Course.completedLessons);
});

test('night visit reward is genuine after study navigation and paid once across reload',async ({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-30T23:00:00Z'));
  await page.addInitScript(setup,changelog.currentVersion);
  const snapshot = () => page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')||'{}'));
  const rewards = (p:any) => (p.transactions || []).filter((t:any)=>t.reason==='achievement:leya_nearby');
  // NightVisit is recorded at boot; the current app settles earned rewards on study progress interactions.
  await page.goto('./#achievements');
  await expect.poll(async()=> (await snapshot()).secrets?.nightVisit).toBe(true);
  await expect(page.getByText('Leya nearby',{exact:true})).toBeVisible();
  await page.evaluate(()=>location.hash='textbooks/N4');
  await expect(page.locator('#app .n4-course-page .n5-lesson-grid')).toBeVisible();
  await expect.poll(async()=> (await snapshot()).achievements?.leya_nearby?.rewardXp,{timeout:15000}).toBe(70);
  const first = await snapshot();
  expect(first.achievements.leya_nearby).toMatchObject({rewardXp:70,rewardFragments:20});
  expect(rewards(first)).toHaveLength(1);
  expect(rewards(first)[0]).toMatchObject({xp:70,coins:20});
  await page.reload();
  await expect.poll(async()=> (await snapshot()).appOpens,{timeout:15000}).toBeGreaterThan(first.appOpens);
  const again=await snapshot();
  expect(rewards(again)).toEqual(rewards(first));
  expect(again.achievements.leya_nearby).toEqual(first.achievements.leya_nearby);
});