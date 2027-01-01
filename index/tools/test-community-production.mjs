import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium,devices} from 'playwright';
import {expect} from '@playwright/test';

// Standalone smoke of the exact production-shaped frontend. No server sources,
// credentials, provider navigation, or external network access are required.
const root=resolve(process.env.FK_COMMUNITY_DIST || 'dist');
const out=resolve(process.env.FK_COMMUNITY_REPORT || 'test-results/community-production-smoke');
const API='https://api.flashkanji.space', REC='/api/v1/community/recommendations';
const expectEmail=process.env.FK_EXPECT_EMAIL==='1';
await mkdir(out,{recursive:true});
const meta=JSON.parse(await readFile(resolve(root,'build-meta.json'),'utf8'));
const changelog=JSON.parse(await readFile(resolve(root,'data/changelog.json'),'utf8')).currentVersion;
const script=meta.entryAssets.find(p=>p.endsWith('.js'));assert.ok(script,'No built JS entry');
const bytes=await readFile(resolve(root,script));assert.ok(bytes.includes(Buffer.from(API)),'Exact artifact does not contain approved API origin');
const report={buildId:meta.buildId,entryAsset:script,entrySHA256:createHash('sha256').update(bytes).digest('hex'),passed:false,checks:[],requests:[],blocked:[]};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.webm':'video/webm','.pdf':'application/pdf'};
const server=createServer(async(req,res)=>{try{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);let p=resolve(root,'.'+pathname);
 if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403);res.end();return;}
 if((await stat(p)).isDirectory())p=resolve(p,'index.html');const data=await readFile(p);
 res.writeHead(200,{'Content-Type':types[extname(p).toLowerCase()]||'application/octet-stream','Cache-Control':'no-cache','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);
}catch{res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');}});
await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
const site='http://127.0.0.1:'+server.address().port;
const posts=[{id:'qa-eva',author:{id:'eva',alias:'Eva',official:true},text:'Ева: сегодня новая глава.',textRu:'Ева: сегодня новая глава.',textEn:'Eva: a new chapter today.',japanese:'新しい物語',readings:'あたらしいものがたり',createdAt:1700000000000},{id:'qa-legacy-eva',author:{id:'eva',alias:'Eva',official:true},text:'Legacy official notice.',createdAt:1700000001000},{id:'qa-escaped',author:{id:'qa-public-b',alias:'BasilQA',official:false},text:'Plain text <img src=x onerror=alert(1)>',createdAt:1700000002000}];
const providers=[{id:'yandex',label:'Yandex'},{id:'google',label:'Google'},{id:'email',label:'Email'},{id:'github',label:'GitHub'}];
let browser,context,page,label='',mode='ready',recCalls=0,unexpected=[];
const rec=()=>page.locator('[data-home-recommendations]');const modal=()=>page.locator('.account-modal');
async function open(name,width,enabled,language,routeName="home",initialMode="ready",staleSession=false){
 label=name;mode=initialMode;recCalls=0;unexpected=[];const mobile=width<600;
 context=await browser.newContext({...devices[mobile?'Pixel 5':'Desktop Chrome'],baseURL:site,locale:language==='ru'?'ru-RU':'en-US',serviceWorkers:'block',viewport:{width,height:mobile?650:900},colorScheme:'dark'});
 await context.tracing.start({screenshots:true,snapshots:true,sources:false});
 await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url()),method=req.method();
  if(u.origin===site)return route.continue();
  if(u.origin!==API){report.blocked.push({label,origin:u.origin,path:u.pathname});return route.abort();}
  report.requests.push({label,method,path:u.pathname});
  const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET,OPTIONS','Access-Control-Allow-Headers':'Accept,Content-Type,X-FK-Account-ID','Cache-Control':'no-store','Vary':'Origin'};
  if(method==='OPTIONS'&&!u.search&&['/api/v1/config','/api/v1/me',REC].includes(u.pathname))return route.fulfill({status:204,headers});
  if(method==='GET'&&!u.search&&u.pathname==='/api/v1/config')return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify({enabled:true,providers,communityEnabled:enabled})});
  if(method==='GET'&&!u.search&&u.pathname==='/api/v1/me')return route.fulfill({status:401,headers,contentType:'application/json',body:'{"error":"unauthenticated"}'});
  if(method==='GET'&&!u.search&&u.pathname===REC){recCalls++;const reqHeaders=await req.allHeaders();if(reqHeaders['x-fk-account-id']||reqHeaders.cookie)unexpected.push('Anonymous recommendations contained account identity or cookie');const status=mode==='limited'?429:mode==='outage'?503:mode==='unauthorized'?401:200;return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(status===200?{posts}:{error:status===429?'rate_limited':'unavailable'})});}
  unexpected.push(`${method} ${u.pathname}`);return route.abort();
 });
 await context.addInitScript(({site,api,changelog,language,staleSession})=>{if(location.origin!==site)return;
  localStorage.setItem('flashKanjiOnboardingCompleted.v3','true');localStorage.setItem('flashKanji.hasVisited','true');localStorage.setItem('flashKanji.changelog.lastSeenVersion',changelog);
  if(!localStorage.getItem('fk.community.production.seeded')){localStorage.setItem('flashKanji.progress.v2',JSON.stringify({settings:{language,languageManuallySelected:true,theme:'dark',sound:false,uxSound:false},xp:137,cards:{}}));localStorage.setItem('fk.community.production.seeded','yes');}
  if(staleSession&&!sessionStorage.getItem("qa-stale-initialized")){localStorage.setItem("flashKanji.communitySession.v1",JSON.stringify({generation:"qa-interrupted-login",pending:true}));sessionStorage.setItem("qa-stale-initialized","1");}
  window.__communityRecommendationCalls=[];const actual=window.fetch.bind(window);window.fetch=(input,init)=>{const u=input instanceof Request?input.url:String(input);if(u===api+'/api/v1/community/recommendations')window.__communityRecommendationCalls.push({credentials:init?.credentials,accountId:new Headers(init?.headers).get('X-FK-Account-ID')});return actual(input,init);};
 },{site,api:API,changelog,language,staleSession});
 page=await context.newPage();page.setDefaultTimeout(30_000);const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto('/#'+routeName);await expect(page.locator(routeName==='community'?'[data-community-view=guest]':'.home-v2')).toBeVisible({timeout:45_000});await expect.poll(()=>report.requests.some(r=>r.label===label&&r.path==='/api/v1/me')).toBe(true);
 await expect.poll(()=>page.evaluate(s=>[...document.querySelectorAll('script[type=module][src]')].some(x=>new URL(x.src).pathname==='/'+s),script)).toBe(true);
 return errors;
}
async function assertExpectedProviders(){await expect(modal()).toBeVisible();await expect(modal().locator('[data-account-status]').first()).toHaveAttribute('data-account-status','guest');await expect(modal().locator('[data-action=account-login],[data-action=account-email-open]')).toHaveCount(expectEmail?2:1);await expect(modal().locator('[data-action=account-login][data-provider=yandex]')).toBeEnabled();await expect(modal().locator('[data-action=account-email-open]')).toHaveCount(expectEmail?1:0);await expect(modal().locator('input[type=email],input[type=password],[data-provider=google],[data-provider=email],[data-provider=github]')).toHaveCount(0);if(expectEmail){await expect(modal().locator('[data-account-email-beta]')).toBeVisible();await expect(modal().locator('[data-action=account-email-open] [data-account-provider-icon=email]')).toBeVisible();}}
async function close(){assert.deepEqual(unexpected,[],'Unexpected API operation or guest credential');await context.tracing.stop();await context.close();context=null;page=null;}
try{
 browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
 for(const [width,language] of [[320,'ru'],[390,'en'],[1440,'ru']]){
  const name=`enabled-${width}`,errors=await open(name,width,true,language);
  await expect(rec()).toHaveAttribute('data-recommendation-status','collapsed');assert.equal(recCalls,0,'Startup unexpectedly fetched recommendations');assert.deepEqual(await page.evaluate(()=>window.__communityRecommendationCalls),[]);
  assert.equal(await page.evaluate(()=>scrollY),0,'Startup was not at top');
  const pending=page.waitForResponse(r=>r.url()===API+REC&&r.request().method()==='GET');
  if(width===390){
   await expect(rec()).toBeVisible();
   // Startup hydration may replace the host or restore the top. Wait for a
   // real scrollable document, resolve the current host and repeat bounded
   // natural wheel gestures at the actual content surface, never click Reveal.
   await expect.poll(()=>page.evaluate(()=>document.scrollingElement.scrollHeight>innerHeight),{timeout:15000}).toBe(true);
   await expect.poll(async()=>{
     await page.evaluate(()=>document.querySelector('[data-home-recommendations]')?.scrollIntoView({block:'center',behavior:'instant'}));
     if(await page.evaluate(()=>scrollY)===0){const v=page.viewportSize();await page.mouse.move(v.width/2,v.height*.6);await page.mouse.wheel(0,350);}
     return page.evaluate(()=>{const el=document.querySelector('[data-home-recommendations]'),box=el?.getBoundingClientRect();return scrollY>0&&!!box&&box.top<innerHeight&&box.bottom>0;});
   },{timeout:15000,intervals:[250,500,750,1000]}).toBe(true);
  }else await rec().locator('[data-action=recommendations-open]').click();
  assert.equal((await pending).status(),200);await expect(rec()).toHaveAttribute('data-recommendation-status','ready');await expect(rec().locator('[data-recommendation-post]')).toHaveCount(3);await expect(rec().locator('[data-recommendation-official]')).toHaveCount(2);
  const evaPost=rec().locator('[data-recommendation-post="qa-eva"]'),legacyPost=rec().locator('[data-recommendation-post="qa-legacy-eva"]');
  const activeText=language==='ru'?posts[0].textRu:posts[0].textEn,otherText=language==='ru'?posts[0].textEn:posts[0].textRu;
  await expect(evaPost).toContainText(activeText);await expect(evaPost).not.toContainText(otherText);await expect.poll(async()=>evaPost.locator('[data-recommendation-japanese]').evaluate(el=>{const clone=el.cloneNode(true);clone.querySelectorAll('rt,rp').forEach(n=>n.remove());return clone.textContent;})).toBe(posts[0].japanese);assert.deepEqual(await evaPost.locator('[data-recommendation-japanese] rt').allTextContents(),['あたら','ものがたり']);await expect(evaPost.locator('[data-recommendation-readings]')).toHaveCount(0);await expect(legacyPost).toContainText(posts[1].text);
  const idsBefore=await rec().locator('[data-recommendation-post]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-recommendation-post')));
  await page.locator('#headerSettings summary').click();await page.locator('#headerSettings [data-action=language]').click();await expect(evaPost).toContainText(otherText);await expect(evaPost).not.toContainText(activeText);await expect.poll(async()=>evaPost.locator('[data-recommendation-japanese]').evaluate(el=>{const clone=el.cloneNode(true);clone.querySelectorAll('rt,rp').forEach(n=>n.remove());return clone.textContent;})).toBe(posts[0].japanese);assert.deepEqual(await evaPost.locator('[data-recommendation-japanese] rt').allTextContents(),['あたら','ものがたり']);await expect(evaPost.locator('[data-recommendation-readings]')).toHaveCount(0);await expect(legacyPost).toContainText(posts[1].text);assert.deepEqual(await rec().locator('[data-recommendation-post]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-recommendation-post'))),idsBefore);assert.equal(recCalls,1,'Locale switch refetched public recommendations');
  // Restore original locale so the remaining responsive copy assertions stay comparable.
  if(!(await page.locator('#headerSettings').evaluate(el=>el.open)))await page.locator('#headerSettings summary').click();await page.locator('#headerSettings [data-action=language]').click();await expect(evaPost).toContainText(activeText);if(await page.locator('#headerSettings').evaluate(el=>el.open))await page.locator('#headerSettings summary').click();assert.equal(recCalls,1,'Restoring locale refetched recommendations');
  assert.equal(recCalls,1);assert.deepEqual(await page.evaluate(()=>window.__communityRecommendationCalls),[{credentials:'omit',accountId:null}]);await expect(rec()).toContainText(posts[2].text);await expect(rec().locator('img[src=x]')).toHaveCount(0);
  const layout=await rec().evaluate(el=>({width:innerWidth,doc:document.documentElement.scrollWidth,box:el.getBoundingClientRect().toJSON(),theme:document.documentElement.dataset.theme,background:getComputedStyle(el).backgroundColor,badge:getComputedStyle(el.querySelector('[data-recommendation-official]')).backgroundColor}));
  assert.ok(layout.doc<=layout.width+2&&layout.box.left>=-1&&layout.box.right<=layout.width+1,'Recommendation layout overflows viewport');assert.equal(layout.theme,'dark');const bg=layout.background.match(/\d+/g)?.map(Number)||[];assert.ok(bg.length>=3&&Math.max(...bg.slice(0,3))<90,'Recommendation surface is not dark');assert.equal(layout.badge,'rgb(239, 212, 154)','Official badge lost gold styling');
  await expect(rec()).toHaveClass(/ym-hide-content/);await expect(rec()).toHaveClass(/ym-disable-keys/);await rec().scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,`${name}.png`)});
  await rec().locator('[data-recommendation-action=open-community]').click();const guest=page.locator('[data-community-view=guest]');await expect(guest).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status','ready');await expect(rec().locator('[data-recommendation-post]')).toHaveCount(3);assert.equal(recCalls,1,'Home→guest re-fetched a current public snapshot');await expect(rec()).toHaveAttribute('data-community-guest-recommendations','');await expect(rec().locator('[data-recommendation-action=open-community]')).toHaveCount(0);await expect(guest.locator('[data-community-action],[data-community-comment-toggle],[data-community-form],input,textarea')).toHaveCount(0);await expect(guest.locator('[data-action=account-open]')).toBeVisible();await expect(guest).toContainText(language==='ru'?'До 3 одобренных открытых рекомендаций':'Up to 3 approved public recommendations');assert.deepEqual(await rec().locator('[data-recommendation-post]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-recommendation-post'))),idsBefore);assert.ok(await guest.evaluate(el=>document.documentElement.scrollWidth<=innerWidth+2&&el.getBoundingClientRect().right<=innerWidth+1),'Guest Community overflow');if(width<=390){await expect.poll(()=>rec().locator('[data-recommendation-post]').first().evaluate(el=>{const b=el.getBoundingClientRect();return b.top<innerHeight-65&&b.bottom>65;})).toBe(true);}await page.screenshot({path:resolve(out,`${name}-guest-ready.png`)});
  await guest.locator('[data-action=route][data-route=home]').click();await expect(page.locator('.home-v2')).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status','ready');assert.equal(recCalls,1,'Guest→Home re-fetched public snapshot');
  mode='limited';const limit=page.waitForResponse(r=>r.url()===API+REC&&r.request().method()==='GET');await rec().locator('[data-recommendation-action=refresh]').click();assert.equal((await limit).status(),429);await expect(rec()).toHaveAttribute('data-recommendation-status','limited');await expect(rec().locator('[data-recommendation-post]')).toHaveCount(0);await page.waitForTimeout(500);assert.equal(recCalls,2,'Unexpected automatic retry');await expect(page.locator('.home-primary-cta')).toBeEnabled();
  await rec().locator('[data-recommendation-action=open-community]').click();await expect(page.locator('[data-community-view=guest]')).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status','limited');await expect(rec().locator('[data-recommendation-post]')).toHaveCount(0);assert.equal(recCalls,2,'Limited public snapshot retried automatically on route switch');mode='ready';const retry=page.waitForResponse(r=>r.url()===API+REC&&r.request().method()==='GET');await rec().locator('[data-recommendation-action=refresh]').click();assert.equal((await retry).status(),200);await expect(rec()).toHaveAttribute('data-recommendation-status','ready');await expect(rec().locator('[data-recommendation-post]')).toHaveCount(3);assert.equal(recCalls,3,'Guest explicit refresh did not use only one public GET');await expect(rec().locator('[data-community-action],a[href]')).toHaveCount(0);await page.locator('[data-community-view=guest] [data-action=account-open]').click();await assertExpectedProviders();assert.deepEqual(errors,[]);
  report.checks.push({name,width,language,noStartupGet:true,reveal:width===390?'scroll-idle':'explicit',approvedRows:3,anonymous:true,plaintext:true,bilingualSameId:true,sharedJapaneseReadings:true,legacyFallback:true,localeSwitchNoRefetch:true,darkGold:true,quota429NoRetry:true,guestRoute:true,guestSharedReady:true,guestSharedLimited:true,guestExplicitRefresh:true,guestReadOnly:true,yandexOnly:!expectEmail,emailBeta:expectEmail,layout});await close();
 }
 for(const [name,width,language,initialMode] of [['direct-guest-mobile',390,'en','ready'],['direct-guest-outage',1440,'ru','outage'],['direct-guest-unauthorized',390,'ru','unauthorized']]){
  const errors=await open(name,width,true,language,'community',initialMode),guest=page.locator('[data-community-view=guest]');await expect(guest).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status',initialMode==='ready'?'ready':initialMode==='outage'?'error':'unavailable');assert.equal(recCalls,1,'Direct Community route did not make exactly one lazy public GET');await expect(guest.locator('[data-action=account-open]')).toBeVisible();await expect(guest.locator('[data-community-action],[data-community-form],textarea,input')).toHaveCount(0);await expect(rec().locator('[data-recommendation-post]')).toHaveCount(initialMode==='ready'?3:0);await expect(rec().locator('[data-recommendation-action=open-community]')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.__communityRecommendationCalls),[{credentials:'omit',accountId:null}]);const before=report.requests.filter(r=>r.label===name&&r.path!==REC).length;await page.waitForTimeout(500);assert.equal(recCalls,1,'Guest route retried itself');assert.equal(report.requests.filter(r=>r.label===name&&r.path!==REC).length,before,'Guest recommendation failure triggered protected account call');assert.deepEqual(errors,[]);await page.screenshot({path:resolve(out,`${name}.png`)});report.checks.push({name,width,language,directGuest:true,onePublicGet:true,noProtectedCommunity:true,readOnly:true,initialMode});await close();
 }
 for(const [name,width,language] of [['stale-session-mobile',390,'ru'],['stale-session-desktop',1440,'en']]){
  const errors=await open(name,width,true,language,'community','ready',true),guest=page.locator('[data-community-view=guest]');
  await expect(rec()).toHaveAttribute('data-recommendation-status','ready');await expect(guest.locator('[data-community-identity-warning]')).toBeVisible();
  await expect(rec().locator('[data-recommendation-post]')).toHaveCount(3);await expect(guest.locator('[data-community-action],[data-community-form],input,textarea')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.__communityRecommendationCalls),[{credentials:'omit',accountId:null}]);
  await page.screenshot({path:resolve(out,`${name}.png`)});
  await guest.locator('[data-action=route][data-route=home]').click();await expect(page.locator('.home-v2')).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status','ready');
  await rec().locator('[data-recommendation-action=open-community]').click();await expect(guest).toBeVisible();await expect(rec()).toHaveAttribute('data-recommendation-status','ready');assert.equal(recCalls,1);
  await page.goto('/#profile');await expect(page.locator('[data-community-view=error]')).toBeVisible();await expect(page.locator('[data-community-form],[data-community-action]')).toHaveCount(0);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('flashKanji.progress.v2')).xp),137);assert.deepEqual(errors,[]);
  report.checks.push({name,width,language,staleSession:true,publicPostsVisible:true,privateProfileBlocked:true,oneAnonymousGet:true,progressPreserved:true});await close();
 }
 const errors=await open('disabled',1440,false,'en');await expect(page.locator('.header-account-cta')).toHaveAttribute('data-account-sync-status','guest');await expect(rec()).toBeHidden();await expect(page.locator('[data-community-nav]:visible')).toHaveCount(0);assert.equal(recCalls,0);await page.locator('.header-account-cta[data-action=account-open]').click();await assertExpectedProviders();await modal().locator('[data-action=account-close]').first().click();await page.goto('/#community');await expect(page.locator('[data-community-view=unavailable]')).toBeVisible();assert.equal(recCalls,0);assert.deepEqual(errors,[]);report.checks.push({name:'disabled',noRecommendations:true,noCommunityNav:true,unavailableRoute:true,yandexOnly:!expectEmail,emailBeta:expectEmail});await close();
 assert.ok(report.requests.every(r=>['/api/v1/config','/api/v1/me',REC].includes(r.path)&&['GET','OPTIONS'].includes(r.method)));report.passed=true;console.log(JSON.stringify({passed:true,buildId:meta.buildId,asset:script,checks:report.checks},null,2));
}catch(error){report.error=String(error?.stack||error);console.error(report.error);if(page)await page.screenshot({path:resolve(out,'failure.png'),fullPage:true}).catch(()=>{});if(context)await context.tracing.stop({path:resolve(out,'trace.zip')}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await new Promise(r=>server.close(r));}
