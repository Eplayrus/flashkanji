
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const code=html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
function scenario(hostname="flashkanji.space"){
  const handlers={},winHandlers={},inserted=[],store=new Map(),queue=[];
  let reload=0;
  const anchor={parentNode:{insertBefore:k=>inserted.push(k.src)}};
  const document={readyState:'complete',scripts:[],referrer:'https://test.invalid/path?secret=ignored',createElement:()=>({}),getElementsByTagName:()=>[anchor],querySelectorAll:()=>[],addEventListener:(key,f)=>handlers[key]=f};
  const window={location:{hostname,protocol:'https:',hash:'#home',pathname:'/',reload:()=>reload++},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},setTimeout:f=>queue.push(f),requestIdleCallback:f=>f(),addEventListener:(key,f)=>winHandlers[key]=f};
  const run=()=>{while(queue.length)queue.shift()();};
  const click=value=>handlers.click({target:{closest:()=>({getAttribute:()=>value})}});
  return {window,document,inserted,store,run,click,winHandlers,get reload(){return reload;}};
}
const c=scenario();vm.runInNewContext(code,c);c.run();assert.equal(c.inserted.length,0);assert.equal(c.window.ym,undefined);
c.click('no');c.run();assert.equal(c.inserted.length,0);assert.equal(c.window.ym,undefined);
c.click('yes');c.run();assert.equal(c.inserted.length,1);const init=c.window.ym.a[0][2];assert.equal(init.webvisor,false);assert.equal(init.clickmap,false);assert.equal(init.trackLinks,false);assert.equal(init.referrer,'');
c.click('no');assert.equal(c.reload,1);assert.equal(c.store.get('fk_analytics_consent_v1'),'no');
const c2=scenario();c2.store.set('fk_analytics_consent_v1','yes');vm.runInNewContext(code,c2);c2.run();assert.equal(c2.inserted.length,1);c2.store.set('fk_analytics_consent_v1','no');c2.winHandlers.storage({key:'fk_analytics_consent_v1'});assert.equal(c2.reload,1);
const c3=scenario();vm.runInNewContext(code,c3);c3.click('yes');c3.click('no');c3.run();assert.equal(c3.inserted.length,0);assert.equal(c3.window.ym,undefined);
const local=scenario("127.0.0.1");vm.runInNewContext(code,local);local.click("yes");local.run();assert.equal(local.store.get("fk_analytics_consent_v1"),"yes");assert.equal(local.inserted.length,0);assert.equal(local.window.ym,undefined);local.click("no");assert.equal(local.store.get("fk_analytics_consent_v1"),"no");assert.equal(local.reload,0);
const failed=scenario();failed.window.localStorage.setItem=()=>{throw new Error("storage denied")};vm.runInNewContext(code,failed);failed.click("yes");failed.run();assert.equal(failed.inserted.length,0);assert.equal(failed.window.__FK_ANALYTICS_CONSENT__().failed,true);assert.equal(failed.window.__FK_ANALYTICS_CONSENT__().choice,null);
assert(!html.includes('mc.yandex.ru/watch/'));
console.log('PASS: no consent, decline, explicit allow, disabled recording, cross-tab revoke, pending-load revoke, and no tracking pixel.');
