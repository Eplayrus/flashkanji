import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium,devices} from 'playwright';
import {expect} from '@playwright/test';

const root=resolve(process.env.FK_ANALYTICS_DIST||'dist');
const out=resolve(process.env.FK_ANALYTICS_REPORT||'test-results/private-analytics-production');
const API='https://api.flashkanji.space',EVENTS='/api/v1/analytics/events';
const KEY='fk_first_party_analytics_consent_v1',EXT='fk_analytics_consent_v1';
const enums=new Set(['page_home','page_learn','page_review','page_community','page_other','learning_start','lesson_open','lesson_complete','review_open','review_session_complete','card_answer','kanji_open','writing_complete','final_test_start','final_test_complete','final_test_pass','error_network','error_app']);
await mkdir(out,{recursive:true});
const meta=JSON.parse(await readFile(resolve(root,'build-meta.json'),'utf8'));
const change=JSON.parse(await readFile(resolve(root,'data/changelog.json'),'utf8')).currentVersion;
const report={buildId:meta.buildId,asset:meta.entryAssets.find(p=>p.endsWith('.js')),checks:[],passed:false};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
const server=createServer(async(req,res)=>{try{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);let p=resolve(root,'.'+pathname);
 if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403);res.end();return;}
 if((await stat(p)).isDirectory())p=resolve(p,'index.html');const data=await readFile(p);
 res.writeHead(200,{'Content-Type':types[extname(p).toLowerCase()]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);
}catch{res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');}});
await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
const site='http://127.0.0.1:'+server.address().port;
let browser,ctx,page;
async function open({width,language,enabled,seedChoice,external='no'}){
 const mobile=width<600,requests=[],posts=[],unexpected=[],moduleLoads=[],outbound=[],errors=[];
 ctx=await browser.newContext({...devices[mobile?'Pixel 5':'Desktop Chrome'],baseURL:site,viewport:{width,height:mobile?800:900},locale:language==='ru'?'ru-RU':'en-US',serviceWorkers:'block',colorScheme:'dark'});
 await ctx.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),method=req.method();
  if(u.origin===site){if(/\/assets\/anonymousAnalytics[^/]*\.js$/.test(u.pathname))moduleLoads.push(u.pathname);return r.continue();}
  if(u.origin!==API){outbound.push(u.origin);return r.abort();}
  requests.push({method,path:u.pathname});const headers={'Access-Control-Allow-Origin':site,'Vary':'Origin','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'Content-Type,X-FK-Account-ID','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Cache-Control':'no-store'};
  if(method==='OPTIONS'&&['/api/v1/config','/api/v1/me',EVENTS].includes(u.pathname))return r.fulfill({status:204,headers:u.pathname===EVENTS?{'Access-Control-Allow-Origin':site,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin','Cache-Control':'no-store'}:headers});
  if(method==='GET'&&u.pathname==='/api/v1/config'&&!u.search)return r.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify({enabled:true,communityEnabled:false,analyticsEnabled:enabled,providers:[{id:'yandex',label:'Yandex'},{id:'email',label:'Email'}]})});
  if(method==='GET'&&u.pathname==='/api/v1/me'&&!u.search)return r.fulfill({status:401,headers,contentType:'application/json',body:'{"error":"unauthenticated"}'});
  if(method==='POST'&&u.pathname===EVENTS&&!u.search){const h=await req.allHeaders(),data=req.postDataJSON();posts.push({headers:h,data});return r.fulfill({status:202,headers:{'Access-Control-Allow-Origin':site,'Vary':'Origin','Cache-Control':'no-store'},contentType:'application/json',body:'{"accepted":true}'});}
  unexpected.push({method,path:u.pathname});return r.abort();
 });
 await ctx.addInitScript(({site,language,seedChoice,external,change,KEY,EXT,api})=>{if(location.origin!==site)return;if(!sessionStorage.getItem('qa-first-party-seeded')){sessionStorage.setItem('qa-first-party-seeded','1');localStorage.setItem('flashKanjiOnboardingCompleted.v3','true');localStorage.setItem('flashKanji.hasVisited','true');localStorage.setItem('flashKanji.changelog.lastSeenVersion',change);localStorage.setItem('flashKanji.progress.v2',JSON.stringify({xp:137,cards:{},settings:{language,languageManuallySelected:true,theme:'dark',sound:false,uxSound:false}}));localStorage.setItem(EXT,external);if(seedChoice)localStorage.setItem(KEY,seedChoice);else localStorage.removeItem(KEY);}
  window.__qaFirstParty=[];const actual=window.fetch.bind(window);window.fetch=(input,init)=>{if((input instanceof Request?input.url:String(input))===api+'/api/v1/analytics/events')window.__qaFirstParty.push({credentials:init?.credentials,referrerPolicy:init?.referrerPolicy,cache:init?.cache,keepalive:init?.keepalive||false});return actual(input,init);};
 },{site,language,seedChoice,external,change,KEY,EXT,api:API});
 page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30_000);
 await page.goto('/#home');await expect(page.locator('.home-v2')).toBeVisible({timeout:45000});await expect.poll(()=>requests.some(r=>r.path==='/api/v1/me')).toBe(true);
 return {requests,posts,unexpected,moduleLoads,outbound,errors};
}
const panel=()=>page.locator('[data-fk-first-party-panel]'),choice=v=>panel().locator('[data-fk-first-party-choice="'+v+'"]'),status=()=>panel().locator('[data-fk-first-party-status]');
const initValue=key=>page.evaluate(k=>localStorage.getItem(k),key);
async function close(r){assert.deepEqual(r.unexpected,[]);assert.deepEqual(r.errors,[]);assert.ok(r.requests.every(x=>['/api/v1/config','/api/v1/me',EVENTS].includes(x.path)));await ctx.close();ctx=null;page=null;}
try{
 browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
 {
 const r=await open({width:390,language:'ru',enabled:true});
 await expect(panel()).toBeVisible();await expect(status()).toHaveAttribute('data-fk-first-party-status','unset');assert.equal(r.moduleLoads.length,0);assert.equal(r.posts.length,0);assert.equal(await initValue(EXT),'no');assert.equal(await page.evaluate(()=>sessionStorage.getItem('fk_first_party_analytics_session_v1')),null);
 await choice('no').click();await expect(status()).toHaveAttribute('data-fk-first-party-status','no');assert.equal(r.posts.length,0);assert.equal(r.moduleLoads.length,0);
 await choice('yes').click();await expect(status()).toHaveAttribute('data-fk-first-party-status','yes');await expect.poll(()=>r.posts.length,{timeout:30_000}).toBe(1);const {headers,data}=r.posts[0];
 assert.equal(headers.cookie,undefined);assert.equal(headers['x-fk-account-id'],undefined);assert.equal(headers.authorization,undefined);assert.equal(headers.referer,undefined);
 assert.deepEqual(Object.keys(data).sort(),['consent','counts','session','v']);assert.equal(data.v,1);assert.equal(data.consent,true);assert.deepEqual(Object.keys(data.session).sort(),['device','language','source']);assert.equal(data.session.language,'ru');assert.equal(data.session.device,'mobile');assert.ok(['direct','search','social','internal','other'].includes(data.session.source));
 assert.ok(Object.entries(data.counts).every(([k,n])=>enums.has(k)&&Number.isSafeInteger(n)&&n>=1&&n<=50));assert.ok(Object.values(data.counts).reduce((a,b)=>a+b,0)<=100);
 assert.deepEqual(await page.evaluate(()=>window.__qaFirstParty),[{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:false}]);assert.equal(await initValue(EXT),'no');
 await page.goto('/#review');await expect(page.locator('[data-fk-first-party-panel]')).toBeVisible();await choice('no').click();await expect(status()).toHaveAttribute('data-fk-first-party-status','no');assert.equal(await initValue(KEY),'no');assert.equal(await initValue(EXT),'no');await page.screenshot({path:resolve(out,'ru390-declined.png')});
 await page.reload();await expect(panel()).toBeVisible();await expect(status()).toHaveAttribute('data-fk-first-party-status','no');assert.equal(r.posts.length,1);assert.equal(r.moduleLoads.length,1);assert.equal(await page.evaluate(()=>sessionStorage.getItem('fk_first_party_analytics_session_v1')),null);assert.equal(r.outbound.filter(x=>/metrika|mc\.yandex|googletagmanager|google-analytics/i.test(x)).length,0);report.checks.push({name:'ru390-opt-in-decline',noLoadBeforeGrant:true,oneAnonymousBatch:true,externalIndependent:true,reloadDeclined:true});await close(r);
 }
 {
 const r=await open({width:1440,language:'en',enabled:false,seedChoice:'yes'});
 await expect(panel()).toBeVisible();await expect(choice('no')).toBeEnabled();await expect(choice('yes')).toHaveCount(0);assert.equal(r.moduleLoads.length,0);assert.equal(r.posts.length,0);
 await choice('no').click();await expect.poll(()=>initValue(KEY)).toBe('no');assert.equal(await initValue(EXT),'no');assert.equal(r.posts.length,0);report.checks.push({name:'en1440-disabled-revoke',savedGrantCanBeRevoked:true,noCollector:true});await close(r);
 }
 {
 const r=await open({width:390,language:'en',enabled:false});
 await expect(panel()).toHaveCount(0);assert.equal(r.moduleLoads.length,0);assert.equal(r.posts.length,0);assert.equal(await initValue(KEY),null);report.checks.push({name:'fresh-disabled',noPanel:true,noCollector:true});await close(r);
 }
 report.passed=true;console.log(JSON.stringify({passed:true,buildId:report.buildId,asset:report.asset,checks:report.checks}));
}catch(error){report.error=String(error?.stack||error);console.error(report.error);if(page)await page.screenshot({path:resolve(out,'failure.png'),fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await ctx?.close().catch(()=>{});await browser?.close().catch(()=>{});await new Promise(r=>server.close(r));await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));}
