import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium,devices} from 'playwright';
import {expect} from '@playwright/test';

const root=resolve(process.env.FK_EMAIL_DIST || 'dist'), out=resolve('test-results/email-beta-production-smoke');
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
const noAllowed={enabled:true,providers:[{id:'google',label:'Google'},{id:'github',label:'GitHub'}]};
const emailOnly={enabled:true,providers:[{id:'email',label:'Email'},{id:'google',label:'Google'}]};
const QA_EMAIL='learner@example.test', QA_CODE='246810', QA_ID='email-production-synthetic';let emailAuthenticated=false,starts=0,verifies=0;
const disabled={enabled:false,providers:[{id:'yandex',label:'Yandex'}]};
async function open(name,config,mobile,sw='block',locale='en-US',viewportOverride=null){
 label=name;offline=false;emailAuthenticated=false;starts=0;verifies=0;
 context=await browser.newContext({...devices[mobile?'Pixel 5':'Desktop Chrome'],baseURL:site,locale,serviceWorkers:sw,viewport:viewportOverride||(mobile?{width:390,height:844}:{width:1440,height:900})});
 await context.tracing.start({screenshots:true,snapshots:true,sources:false});
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url()),method=route.request().method();
  if(u.origin===site)return route.continue();
  if(u.origin!==API){report.blocked.push({label,origin:u.origin,path:u.pathname});return route.abort();}
  report.requests.push({label,method,path:u.pathname,query:u.search});
  if(offline)return route.abort();
  const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Accept,Content-Type,X-FK-Account-ID','Cache-Control':'no-store','Vary':'Origin'};
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  if(method==='GET'&&u.pathname==='/api/v1/config'&&!u.search)return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(config)});
  if(method==='GET'&&u.pathname==='/api/v1/me'&&!u.search)return route.fulfill({status:emailAuthenticated?200:401,headers,contentType:'application/json',body:JSON.stringify(emailAuthenticated?{id:QA_ID,provider:'email',name:'Synthetic Email Learner'}:{error:'unauthenticated'})});
  if(method==='GET'&&u.pathname==='/api/v1/progress'&&!u.search){assert.equal(emailAuthenticated,true);assert.equal((await route.request().allHeaders())['x-fk-account-id'],QA_ID);return route.fulfill({status:200,headers,contentType:'application/json',body:'{"version":0,"progress":null}'});}
  if(method==='POST'&&u.pathname==='/api/v1/auth/email/start'&&!u.search){assert.deepEqual(route.request().postDataJSON(),{email:QA_EMAIL});starts++;return route.fulfill({status:202,headers,contentType:'application/json',body:'{"ok":true}'});}
  if(method==='POST'&&u.pathname==='/api/v1/auth/email/verify'&&!u.search){const body=route.request().postDataJSON();assert.equal(body.email,QA_EMAIL);verifies++;const ok=body.code===QA_CODE;if(ok)emailAuthenticated=true;return route.fulfill({status:ok?200:401,headers,contentType:'application/json',body:JSON.stringify(ok?{ok:true}:{error:'invalid_code'})});}
  if(method==='POST'&&u.pathname==='/api/v1/logout'&&!u.search){emailAuthenticated=false;return route.fulfill({status:200,headers,contentType:'application/json',body:'{"ok":true}'});}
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
 for(const [name,width,locale] of [['beta-ru-320',320,'ru-RU'],['beta-en-390',390,'en-US'],['beta-ru-1440',1440,'ru-RU']]){
  await open(name,mixed,width<600,'block',locale,{width,height:width<600?740:900});await openAccount();await guest();await expect(loginButtons()).toHaveCount(2);
  const yandex=modal().locator('[data-action=account-login][data-provider=yandex]'),email=modal().locator('[data-action=account-email-open]');await expect(yandex).toBeVisible();await expect(email).toBeVisible();await expect(yandex.locator('[data-account-provider-icon=yandex]')).toHaveAttribute('src','/assets/brand/yandex-id.svg');await expect.poll(()=>yandex.locator('img').evaluate(el=>el.complete&&el.naturalWidth===32)).toBe(true);await expect(email.locator('[data-account-provider-icon=email]')).toBeVisible();await expect(modal().locator('[data-account-email-beta]')).toBeVisible();await expect(modal().locator('[data-provider=google],[data-provider=github],input[type=password],input[type=email]')).toHaveCount(0);
  const box=await email.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width,'Email control overflow');assertLegacy(await state());
  await email.click();await expect(modal().locator('#accountEmailAddress')).toBeVisible();await expect(modal().locator('input[type=password]')).toHaveCount(0);await expect(modal().locator('[data-account-email-beta]')).toBeVisible();await modal().locator('#accountEmailAddress').fill(QA_EMAIL);await modal().locator('[data-account-email-form=account-email-send] button[type=submit]').click();await expect(modal().locator('#accountEmailCode')).toBeVisible();assert.equal(starts,1);await expect(modal().locator('#accountEmailCode')).toHaveAttribute('autocomplete','one-time-code');await expect(modal().locator('input[type=password]')).toHaveCount(0);
  await modal().locator('#accountEmailCode').fill('000000');await modal().locator('[data-account-email-form=account-email-verify] button[type=submit]').click();await expect(modal().locator('[role=alert]')).toBeVisible();assert.equal(emailAuthenticated,false);assert.equal(verifies,1);assertLegacy(await state());
  await modal().locator('#accountEmailCode').fill(QA_CODE);await modal().locator('[data-account-email-form=account-email-verify] button[type=submit]').click();await expect(modal().locator('[data-account-status]')).toHaveAttribute('data-account-status','needs-bind');await expect(modal().locator('[data-account-display-name]')).toHaveText('Synthetic Email Learner');await expect(modal().locator('[data-action=account-bind][data-choice=local]')).toBeVisible();assert.equal(verifies,2);assert.equal(report.requests.filter(x=>x.label===name&&x.method==='PUT').length,0);assertLegacy(await state());
  await page.screenshot({path:resolve(out,`${name}.png`)});await modal().locator('[data-action=account-logout]').click();await expect(modal().locator('[data-account-status]')).toHaveAttribute('data-account-status','guest');assertLegacy(await state());report.checks.push({name,width,locale,betaVisible:true,googleHidden:true,validIcon:true,wrongCodeRejected:true,syntheticCodeVerified:true,explicitBind:true,noProgressUpload:true,guestRetained:true});await close();
 }
 for(const [name,config,expected] of [['provider-email-only',emailOnly,1],['no-allowed-provider',noAllowed,0],['api-config-disabled',disabled,0]]){await open(name,config,false);await openAccount();await guest();await expect(loginButtons()).toHaveCount(expected);await expect(modal().locator('[data-provider=google],[data-provider=github],input[type=password]')).toHaveCount(0);if(expected===1)await expect(modal().locator('[data-action=account-email-open]')).toBeEnabled();else await expect(modal().locator('[data-action=account-retry]')).toBeVisible();assert.equal(starts,0);assert.equal(verifies,0);report.checks.push({name,expected,historyPreserved:true});await close();}
 assert.ok(report.requests.every(r=>['/api/v1/config','/api/v1/me','/api/v1/progress','/api/v1/auth/email/start','/api/v1/auth/email/verify','/api/v1/logout'].includes(r.path)&&['GET','POST','OPTIONS'].includes(r.method)));report.passed=true;console.log(JSON.stringify({passed:true,buildId:meta.buildId,asset:script,checks:report.checks},null,2));
}catch(error){report.error=String(error?.stack||error);console.error(report.error);if(page)await page.screenshot({path:resolve(out,'failure.png'),fullPage:true}).catch(()=>{});if(context)await context.tracing.stop({path:resolve(out,'trace.zip')}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await new Promise(r=>server.close(r));}
