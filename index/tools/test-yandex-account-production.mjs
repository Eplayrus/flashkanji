import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium,devices} from 'playwright';
import {expect} from '@playwright/test';

const root=resolve(process.env.FK_YANDEX_DIST || 'dist'), out=resolve('test-results/yandex-production-smoke');
const API='https://api.flashkanji.space';
const KEY='flashKanji.progress.v2', LEGACY='flashKanji.progress.v1';
await mkdir(out,{recursive:true});
const meta=JSON.parse(await readFile(resolve(root,'build-meta.json'),'utf8'));
const changelog=JSON.parse(await readFile(resolve(root,'data/changelog.json'),'utf8')).currentVersion;
const script=meta.entryAssets.find(p=>p.endsWith('.js'));
assert.ok(script,'No built JS entry');
const bytes=await readFile(resolve(root,script));
assert.ok(bytes.includes(Buffer.from(API)),'The exact tested production artifact lacks the approved API origin');
const report={buildId:meta.buildId,entryAsset:script,entrySHA256:createHash('sha256').update(bytes).digest('hex'),passed:false,checks:[],requests:[],blocked:[],offlineServerDenied:[]};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.webm':'video/webm','.pdf':'application/pdf'};
let offline=false, browser, context, page, label='startup';
const server=createServer(async(req,res)=>{
 if(offline){report.offlineServerDenied.push(req.url);res.writeHead(503,{'Cache-Control':'no-store'});res.end('Explicit offline');return;}
 try{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  let p=resolve(root,'.'+pathname);if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403);res.end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  const data=await readFile(p);res.writeHead(200,{'Content-Type':types[extname(p).toLowerCase()]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);
 }catch{res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');}
});
await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
const site='http://127.0.0.1:'+server.address().port;
const card={state:'Review',dueAt:'2099-01-01T00:00:00.000Z',srsStep:4,intervalDays:2,reviewCount:6,correct:5,wrong:1,easeFactor:2.3,lapses:1,successRate:83,history:[{at:'2026-01-01T08:00:00.000Z',rating:'Good'}]};
const fixture={settings:{language:'en',languageManuallySelected:true,sound:false},xp:137,moonFragments:9,cards:{'1':card},qaGuestMarker:'production-guest-legacy'};
const mixed={enabled:true,providers:[{id:'yandex',label:'Yandex'},{id:'google',label:'Google'},{id:'email',label:'Email'},{id:'github',label:'GitHub'}]};
const noYandex={enabled:true,providers:[{id:'google',label:'Google'},{id:'email',label:'Email'}]};
const disabled={enabled:false,providers:[{id:'yandex',label:'Yandex'}]};
async function open(name,config,mobile,sw='block',locale='en-US',viewportOverride=null){
 label=name;offline=false;
 context=await browser.newContext({...devices[mobile?'Pixel 5':'Desktop Chrome'],baseURL:site,locale,serviceWorkers:sw,viewport:viewportOverride||(mobile?{width:390,height:844}:{width:1440,height:900})});
 await context.tracing.start({screenshots:true,snapshots:true,sources:false});
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url()),method=route.request().method();
  if(u.origin===site)return route.continue();
  if(u.origin!==API){report.blocked.push({label,origin:u.origin,path:u.pathname});return route.abort();}
  report.requests.push({label,method,path:u.pathname,query:u.search});
  if(offline)return route.abort();
  const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET,OPTIONS','Access-Control-Allow-Headers':'Accept,Content-Type,X-FK-Account-ID','Cache-Control':'no-store','Vary':'Origin'};
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  if(method==='GET'&&u.pathname==='/api/v1/config'&&!u.search)return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(config)});
  if(method==='GET'&&u.pathname==='/api/v1/me'&&!u.search)return route.fulfill({status:401,headers,contentType:'application/json',body:'{"error":"unauthenticated"}'});
  if(method==='GET'&&u.pathname==='/api/v1/auth/yandex/start'&&!u.search)return route.fulfill({status:200,headers,contentType:'text/html',body:'<!doctype html><title>Isolated intercepted OAuth navigation</title>'});
  // No fallthrough to a real production API, provider, or any network service.
  return route.abort();
 });
 await context.addInitScript(({site,fixture,changelog,legacy})=>{
  if(location.origin!==site)return;
  localStorage.setItem('flashKanjiOnboardingCompleted.v3','true');localStorage.setItem('flashKanji.hasVisited','true');localStorage.setItem('flashKanji.changelog.lastSeenVersion',changelog);
  if(!localStorage.getItem('fk.yandex.qa.seeded')){localStorage.setItem(legacy,JSON.stringify(fixture));localStorage.setItem('fk.yandex.qa.seeded','yes');}
 },{site,fixture:{...fixture,settings:{...fixture.settings,language:locale.startsWith('ru')?'ru':'en'}},changelog,legacy:LEGACY});
 page=await context.newPage();
 page.setDefaultTimeout(30_000);
 await page.goto('/#home');
 await expect(page.locator('.home-v2')).toBeVisible({timeout:45_000});
 await expect.poll(async()=>page.evaluate(s=>[...document.querySelectorAll('script[type=module][src]')].some(x=>new URL(x.src).pathname==='/'+s),script)).toBe(true);
 return page;
}
const modal=()=>page.locator('.account-modal');
async function openAccount(){
 const cta=page.locator('.header-account-cta[data-action="account-open"]');
 await expect(cta).toBeVisible({timeout:20_000});
 const rect=await cta.boundingBox(), viewport=page.viewportSize();
 assert.ok(rect&&viewport&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height,'Direct sign-in button must fit the viewport');
 await cta.click();
 await expect(modal()).toBeVisible();
}
async function guest(){await expect(page.locator('.account-modal[data-account-status], .account-modal [data-account-status]').first()).toHaveAttribute('data-account-status','guest',{timeout:30_000});}
const loginButtons=()=>modal().locator('[data-action="account-login"],[data-action="account-email-open"]');
async function noCredentials(){
 await expect(modal().locator('input[type="password"],input[type="email"],[data-action="account-email-open"]')).toHaveCount(0);
 await expect(modal().locator('[data-provider="google"],[data-provider="email"],[data-provider="github"]')).toHaveCount(0);
}
async function state(){
 return page.evaluate(({key,legacy})=>{const owner=JSON.parse(localStorage.getItem('flashKanji.progressOwner.v1')||'null');const active=owner?.generation?key+'.owner.'+owner.generation:key;return JSON.parse(localStorage.getItem(active)||localStorage.getItem(legacy)||'{}');},{key:KEY,legacy:LEGACY});
}
function assertLegacy(p){assert.equal(p.cards['1'].reviewCount,card.reviewCount);assert.equal(p.cards['1'].correct,card.correct);assert.equal(p.cards['1'].wrong,card.wrong);assert.deepEqual(p.cards['1'].history,card.history);assert.equal(p.cards['1'].dueAt,card.dueAt);assert.ok(p.xp>=fixture.xp);}
async function close(){await context.tracing.stop();await context.close();context=null;page=null;}
try{
 browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
 await open('mixed-provider-mobile',mixed,true);
 await openAccount();await guest();await noCredentials();
 await expect(loginButtons()).toHaveCount(1);
 const yandex=modal().locator('[data-action="account-login"][data-provider="yandex"]');await expect(yandex).toBeEnabled();await expect(yandex).toHaveText('Sign in with Yandex');await expect(yandex.locator('[data-account-provider-icon=yandex]')).toHaveAttribute('src','/assets/brand/yandex-id.svg');await expect.poll(()=>yandex.locator('img').evaluate(el=>el.complete&&el.naturalWidth===32)).toBe(true);
 assertLegacy(await state());
 const navigation=page.waitForRequest(r=>r.url()===API+'/api/v1/auth/yandex/start');
 await yandex.click();const req=await navigation;assert.equal(req.method(),'GET');
 await expect.poll(()=>report.requests.some(r=>r.label===label&&r.path==='/api/v1/auth/yandex/start')).toBe(true);
 report.checks.push({name:'mixed-provider-mobile',yandexOnly:true,directCta:true,oauthNavigation:API+'/api/v1/auth/yandex/start',intercepted:true});await close();
 for(const [name,mobile,viewport] of [
   ['mixed-provider-ru-desktop',false,{width:1440,height:900}],
   ['mixed-provider-ru-narrow',true,{width:320,height:740}]
 ]){
  await open(name,mixed,mobile,'block','ru-RU',viewport);await openAccount();await guest();await noCredentials();
  await expect(loginButtons()).toHaveCount(1);
  const yandex=modal().locator('[data-action="account-login"][data-provider="yandex"]');
  await expect(yandex).toBeVisible();await expect(yandex).toBeEnabled();await expect(yandex.locator('[data-account-provider-icon=yandex]')).toHaveAttribute('src','/assets/brand/yandex-id.svg');await expect(yandex).toHaveText('Войти через Яндекс');
  const box=await yandex.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=viewport.width,'Localized Yandex control overflows viewport');
  assertLegacy(await state());report.checks.push({name,viewport,yandexOnly:true,localized:true,directCta:true});await close();
 }
 for(const [name,config] of [['no-allowed-provider',noYandex],['api-config-disabled',disabled]]){
  await open(name,config,false);await openAccount();await guest();await noCredentials();await expect(loginButtons()).toHaveCount(0);
  await expect(modal().locator('[data-action="account-retry"]')).toBeVisible();
  assertLegacy(await state());report.checks.push({name,loginButtons:0,retry:true});await close();
 }
 await open('offline-legacy-guest',mixed,true,'allow');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:45_000}).toBe(true);
 // Warm actual Home through the activated controller before denying network.
 await page.reload();await expect(page.locator('.home-v2')).toBeVisible({timeout:45_000});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await openAccount();await guest();assertLegacy(await state());
 await modal().locator('[data-action="account-close"]').click();
 const before=await state();
 offline=true;await context.setOffline(true);
 await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('.home-v2')).toBeVisible({timeout:45_000});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 const after=await state();assertLegacy(after);assert.equal(after.xp,before.xp);assert.deepEqual(after.cards['1'].history,before.cards['1'].history);
 await openAccount();await expect(loginButtons()).toHaveCount(0,{timeout:30_000});await noCredentials();
 await expect(modal().locator('[data-action="account-continue-guest"]')).toBeVisible();
 report.checks.push({name:'offline-legacy-guest',offline:true,serviceWorkerControlled:true,legacyXp:after.xp,historyPreserved:true});await close();
 assert.equal(report.requests.filter(r=>r.path==='/api/v1/auth/yandex/start').length,1);
 assert.ok(report.requests.every(r=>['/api/v1/config','/api/v1/me','/api/v1/auth/yandex/start'].includes(r.path)&&['GET','OPTIONS'].includes(r.method)));
 report.passed=true;
 console.log(JSON.stringify({passed:true,buildId:meta.buildId,asset:script,checks:report.checks},null,2));
}catch(error){
 report.error=String(error?.stack||error);console.error(report.error);
 if(page)await page.screenshot({path:resolve(out,'failure.png'),fullPage:true}).catch(()=>{});
 if(context)await context.tracing.stop({path:resolve(out,'trace.zip')}).catch(()=>{});
 process.exitCode=1;
}finally{
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
 await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await new Promise(r=>server.close(r));
}
