import {expect,test} from "@playwright/test";
import changelog from "./helpers/changelog-data";
test.use({serviceWorkers:"block"});
for(const width of [320,390,768,1440])test(`primary navigation and guest profile on ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:840});
 await page.addInitScript(version=>{localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");localStorage.setItem("flashKanji.hasVisited","true");localStorage.setItem("flashKanji.changelog.lastSeenVersion",version);localStorage.setItem("flashKanji.progress.v2",JSON.stringify({settings:{language:"en",languageManuallySelected:true,sound:false}}));},changelog.currentVersion);
 const calls:string[]=[];page.on("request",r=>{if(new URL(r.url()).pathname.includes("/api/v1/community"))calls.push(r.url());});
 await page.goto("./#home");await expect(page.locator(".home-v2")).toBeVisible();
 const nav=page.locator(width<768?".bottom-nav":".sidebar-nav-list");await expect(nav.locator(".nav-btn:visible")).toHaveCount(5);
 await expect(nav.locator('[data-route="home"]')).toHaveAttribute("aria-current","page");
 await nav.locator('[data-route="profile"]').click();await expect(page).toHaveURL(/#profile$/);await expect(nav.locator('[data-route="profile"]')).toHaveAttribute("aria-current","page");await expect(page.locator(".profile-tools")).toBeVisible();
 await expect(page.locator('.profile-tools [data-route="stats"]:not([data-focus])')).toBeVisible();await expect(page.locator('.profile-tools [data-route="eva-room"]')).toBeVisible();
 for(const route of ["dictionary","writing","achievements","download","about"])await expect(page.locator(`.profile-tools [data-route="${route}"]`)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(calls).toEqual([]);
});
