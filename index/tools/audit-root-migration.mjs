import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const current = path.resolve("dist");
const old = path.resolve("../tmp/migration/legacy-20260927");
const origin = "http://127.0.0.1:4197";
const out = path.resolve("../tmp/migration/root-migration.json");
let root = old;
const types = { ".html":"text/html", ".js":"text/javascript", ".json":"application/json", ".css":"text/css", ".webmanifest":"application/manifest+json", ".png":"image/png", ".webp":"image/webp", ".svg":"image/svg+xml", ".mp3":"audio/mpeg", ".ogg":"audio/ogg", ".woff2":"font/woff2" };
const server = http.createServer((req,res)=>{
  let pathname=decodeURIComponent(new URL(req.url,origin).pathname);
  let file=path.resolve(root,"."+pathname);
  if (!file.startsWith(root+path.sep) && file!==root) return res.writeHead(404).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!pathname.endsWith("/")) return res.writeHead(301,{Location:pathname+"/"+new URL(req.url,origin).search}).end();
    file=path.join(file,"index.html");
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end("Not found");
  res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});
  fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(4197,"127.0.0.1",r));
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:844}});
const fixture={settings:{sound:false,language:"ru",languageManuallySelected:true},cards:{"1":{state:"Review",dueAt:"2026-01-01T00:00:00Z",reviewCount:6,correct:5,wrong:1,intervalDays:2,srsStep:4,easeFactor:2.3,history:[{at:"2026-01-01T00:00:00Z",rating:"Good"}]}}};
await context.addInitScript(progress=>{
  if(sessionStorage.getItem("migration-seeded")) return;
  sessionStorage.setItem("migration-seeded","yes");
  localStorage.setItem("flashKanji.progress.v2",JSON.stringify(progress));
  localStorage.setItem("flashKanjiOnboardingCompleted.v3","true");
  localStorage.setItem("flashKanji.changelog.lastSeenVersion","2026.08.27");
},fixture);
const page=await context.newPage();
const errors=[];
page.on("pageerror",err=>errors.push(err.message));
const cdp=await context.newCDPSession(page);
const snapshot=()=>page.evaluate(async()=>({url:location.href,scope:(await navigator.serviceWorker.getRegistration())?.scope||null,controller:navigator.serviceWorker.controller?.scriptURL||null,card:JSON.parse(localStorage.getItem("flashKanji.progress.v2")).cards["1"],lang:JSON.parse(localStorage.getItem("flashKanji.progress.v2")).settings.language}));
const appId=async()=>{try{return await cdp.send("Page.getAppId")}catch(err){return {unsupported:err.message}}};
const report={};
try{
  await page.goto(origin+"/?source=migration#review");
  await page.waitForURL(/\/index\/dist\/\?source=migration#review$/);
  await page.locator("[data-review-session-size]").waitFor({timeout:40000});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  report.old={...await snapshot(),appId:await appId()};
  assert.equal(report.old.scope,origin+"/index/dist/");
  const historicalManifest = await (await context.request.get(origin+"/index/dist/manifest.webmanifest")).json();
  report.manifestIdentityBefore=new URL(historicalManifest.id,origin).href;
  root=current;
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForURL(origin+"/?source=migration#review",{timeout:30000});
  await page.locator("[data-review-session-size]").waitFor({timeout:40000});
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL===location.origin+"/service-worker.js",{},{timeout:30000});
  report.new={...await snapshot(),appId:await appId()};
  assert.equal(report.new.scope,origin+"/");
  assert.deepEqual(report.new.card,report.old.card);
  assert.equal(report.new.lang,report.old.lang);
  if(report.old.appId.appId && report.new.appId.appId) assert.equal(report.new.appId.appId,report.old.appId.appId);
  else if(report.old.appId.recommendedId && report.new.appId.recommendedId) assert.equal(report.new.appId.recommendedId,report.old.appId.recommendedId);
  report.otherLegacy=[];
  for(const entry of ["/index/?source=alias#review","/index/dist/index.html?source=alias#review"]){
    await page.goto(origin+entry,{waitUntil:"domcontentloaded"});
    await page.waitForURL(origin+"/?source=alias#review",{timeout:30000});
    await page.locator("[data-review-session-size]").waitFor({timeout:40000});
    assert.deepEqual((await snapshot()).card,report.old.card);
    report.otherLegacy.push(entry);
  }
  report.legacyManifestStatus=(await context.request.get(origin+"/index/dist/manifest.webmanifest")).status();
  report.legacyWorkerStatus=(await context.request.get(origin+"/index/dist/service-worker.js")).status();
  assert.equal(report.legacyManifestStatus,200);
  assert.equal(report.legacyWorkerStatus,200);
  const updatedManifest=await (await context.request.get(origin+"/index/dist/manifest.webmanifest")).json();
  report.manifestIdentityAfter=new URL(updatedManifest.id,origin).href;
  assert.equal(report.manifestIdentityAfter,report.manifestIdentityBefore);
  assert.equal(updatedManifest.start_url,"/"); assert.equal(updatedManifest.scope,"/");
  // Request update of the actual old registration, if still present.
  report.registrations=await page.evaluate(async()=>{
    const regs=await navigator.serviceWorker.getRegistrations();
    const legacy=regs.find(r=>r.scope.endsWith("/index/dist/"));
    if(legacy) {
      await legacy.update();
      const worker=legacy.installing||legacy.waiting;
      if(worker && worker.state!=="activated") await new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(new Error("legacy worker did not activate")),10000);
        const listener=()=>{if(worker.state==="activated"){clearTimeout(id);worker.removeEventListener("statechange",listener);resolve()}};
        worker.addEventListener("statechange",listener); listener();
      });
    }
    return regs.map(r=>r.scope);
  });
  await page.goto(origin+"/#home");
  await page.locator(".home-shell").waitFor();
  await context.setOffline(true);
  for (const entry of ["/index/?offline=1#home","/index/dist/?offline=1#home"]){
    await page.goto(origin+entry,{waitUntil:"domcontentloaded"});
    await page.waitForURL(u=>u.pathname==="/" && u.hash==="#home",{timeout:30000});
    await page.locator(".home-shell").waitFor({timeout:40000});
    assert.deepEqual((await snapshot()).card,report.old.card);
  }
  report.warmOfflineLegacyHome=true;
  await context.setOffline(false);
  report.pageErrors=errors;
  assert.deepEqual(errors,[]);
  report.progressPreserved=true;
  console.log(JSON.stringify(report,null,2));
} catch(err){report.error=err.stack; report.failedUrl=page.url(); console.error(err); process.exitCode=1}
finally{
  fs.writeFileSync(out,JSON.stringify(report,null,2));
  await browser.close(); await new Promise(r=>server.close(r));
}