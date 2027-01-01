import { describe, it, expect, vi, beforeEach } from "vitest";
import { BrowserAccountSync, safeAccountApiBase, sameProgress, parseProviderAllowlist, type SyncStorage } from "../../src/services/accountSync";
import type { SyncProgress } from "../../src/services/accountSyncMerge";

class MemoryMeta implements SyncStorage {
  values = new Map<string, unknown>();
  async get<T>(key: string) { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T) { this.values.set(key, JSON.parse(JSON.stringify(value))); }
}
const json = (body: unknown, status=200) => new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const localSeed = () => ({xp:100,moonFragments:4,settings:{language:"ru",sound:false},cards:{},transactions:[],totalCorrect:0,totalWrong:0});
function fixture(cloud: SyncProgress|null=null, version=0, meta=new MemoryMeta(), guard?:{valid:boolean;owner:string|null;claims:number}) {
  let local:SyncProgress=localSeed(); let remote=cloud; let rev=version; let user="acct-a"; let logged=true; let puts=0; let firstPutConflict=false; let switchOnPut:string|null=null; let mismatchCount=0;
  const fetcher=vi.fn(async (url: RequestInfo|URL, init?:RequestInit) => {
    const path=new URL(String(url)).pathname;
    if(path.endsWith("/config"))return json({enabled:true,providers:[{id:"test",label:"Local test"}]});
    if(path.endsWith("/me"))return logged?json({id:user,provider:"test",name:"Learner"}):json({},401);
    const accountScoped=/\/(progress|account\/(export|delete)|logout)$/.test(path);
    if(path.endsWith("/progress")&&init?.method==="PUT"&&switchOnPut){user=switchOnPut;switchOnPut=null;}
    if(accountScoped&&logged&&new Headers(init?.headers).get("X-FK-Account-ID")!==user){mismatchCount++;return json({error:"account_mismatch"},409);}
    if(path.endsWith("/logout")){logged=false;return json({ok:true});}
    if(path.endsWith("/account/export"))return json({account:{id:user},version:rev,progress:remote});
    if(path.endsWith("/account/delete")){logged=false;remote=null;return json({deleted:true});}
    if(path.endsWith("/progress")&&init?.method==="PUT"){
      puts++;const body=JSON.parse(String(init.body));
      if(firstPutConflict){firstPutConflict=false;rev++;remote={...(remote||{}),favorites:{remote:true}};return json({version:rev,progress:remote},409);}
      if(body.baseVersion!==rev)return json({version:rev,progress:remote},409);
      rev++;remote=body.progress;return json({version:rev,progress:remote});
    }
    if(path.endsWith("/progress"))return json({version:rev,progress:remote});
    throw Error(path);
  });
  const controller = new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:meta,fetchImpl:fetcher as typeof fetch,getProgress:()=>local,applyProgress:value=>{local=value;return true;},canApplyProgress:()=>true,...(guard?{canUseProgress:(id?:string)=>guard.valid&&(!id||guard.owner===id),claimProgress:(id:string,value:SyncProgress)=>{if(!guard.valid)return false;guard.owner=id;guard.claims++;local=value;return true;}}:{})});
  return {controller,meta,fetcher,get local(){return local},get remote(){return remote},get version(){return rev},get puts(){return puts},setLocal:(p:SyncProgress)=>{local=p;},setUser:(id:string)=>{user=id;logged=true;},conflictNext:()=>{firstPutConflict=true},switchOnPut:(id:string)=>{switchOnPut=id;},get mismatches(){return mismatchCount}};
}

beforeEach(()=>{
  const values=new Map<string,string>();
  vi.stubGlobal("localStorage", {getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
  vi.stubGlobal("navigator",{onLine:true});
});

describe("community feature discovery",()=>{
  it.each([undefined,false,"true",1,true])("does not contact community and enables only explicit boolean true (%s)",async(flag)=>{
    const fetcher=vi.fn(async(url:RequestInfo|URL)=>{
      const path=new URL(String(url)).pathname;
      if(path.endsWith("/config"))return json({enabled:true,providers:[],communityEnabled:flag});
      if(path.endsWith("/me"))return json({},401);
      throw Error(`Unexpected request: ${path}`);
    });
    const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true});
    expect(controller.getView().communityEnabled).toBe(false);await controller.initialize();
    expect(controller.getView().communityEnabled).toBe(flag===true);expect(controller.getView().publicCommunityEnabled).toBe(flag===true);
    expect(controller.getView().account).toBeNull();
    expect(fetcher.mock.calls.map(([url])=>new URL(String(url)).pathname)).toEqual(["/api/v1/config","/api/v1/me"]);
  });
  it("discovers public availability without an account or progress read when the local owner is stale",async()=>{
    const fetcher=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
      const path=new URL(String(url)).pathname;
      expect(path).toBe("/api/v1/config");expect(init?.credentials).toBe("omit");
      return json({enabled:true,providers:[],communityEnabled:true});
    });
    const read=vi.fn(localSeed),apply=vi.fn(()=>true);
    const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:read,applyProgress:apply,canApplyProgress:()=>true,canUseProgress:()=>false});
    await controller.initialize();
    expect(controller.getView()).toMatchObject({status:"error",problem:"local-owner-changed",communityEnabled:false,publicCommunityEnabled:true});
    expect(fetcher).toHaveBeenCalledTimes(1);expect(read).not.toHaveBeenCalled();expect(apply).not.toHaveBeenCalled();
  });
  it("fails closed when config discovery is unavailable or disabled on a subsequent initialization",async()=>{
    let mode="enabled";
    const fetcher=vi.fn(async(url:RequestInfo|URL)=>{
      const path=new URL(String(url)).pathname;
      if(path.endsWith("/config"))return mode==="unavailable"?json({},503):json({enabled:mode==="enabled",communityEnabled:true,providers:[]});
      if(path.endsWith("/me"))return json({},401);
      throw Error(path);
    });
    const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true});
    await controller.initialize();expect(controller.getView().communityEnabled).toBe(true);
    mode="unavailable";await controller.initialize();expect(controller.getView().communityEnabled).toBe(false);
    mode="disabled";await controller.initialize();expect(controller.getView().communityEnabled).toBe(false);expect(controller.getView().publicCommunityEnabled).toBe(false);
  });
});

describe("account sync controller",()=>{
  it("rejects unsafe configuration and does not call API for unconfigured guest",async()=>{
    expect(safeAccountApiBase("http://example.org")).toBe("");
    expect(safeAccountApiBase("https://example.org/path")).toBe("");
    expect(safeAccountApiBase("https://user:pass@example.org")).toBe("");
    expect(safeAccountApiBase("http://127.0.0.1:4231",true)).toBe("http://127.0.0.1:4231");
    const f=vi.fn();const c=new BrowserAccountSync({baseUrl:"",getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true,fetchImpl:f as typeof fetch});await c.initialize();expect(f).not.toHaveBeenCalled();expect(c.getView().configured).toBe(false);
  });
  it("does not upload guest progress merely by authenticating; explicit local choice saves backup first",async()=>{
    const x=fixture();await x.controller.initialize();expect(x.controller.getView().status).toBe("needs-bind");expect(x.puts).toBe(0);expect(x.remote).toBeNull();
    await x.controller.bind("local");expect(x.controller.getView().status).toBe("synced");expect(x.puts).toBe(1);expect(x.remote?.xp).toBe(100);expect(x.remote?.settings).toBeUndefined();expect(x.local.settings).toEqual({language:"ru",sound:false});expect(x.meta.values.get("backup:first:acct-a")).toBeTruthy();
  });
  it("adopts cloud only after explicit choice and preserves local settings and backup",async()=>{
    const x=fixture({xp:240,moonFragments:8,cards:{},transactions:[]},2);await x.controller.initialize();expect(x.local.xp).toBe(100);expect(x.controller.getView().status).toBe("needs-bind");
    await x.controller.bind("cloud");expect(x.local.xp).toBe(240);expect(x.local.settings).toEqual({language:"ru",sound:false});expect(x.puts).toBe(0);const backup=await x.controller.downloadBackup();expect(backup?.originalGuest?.local.xp).toBe(100);
  });
  it("merges a deterministic CAS conflict instead of replacing unrelated progress",async()=>{
    const x=fixture();await x.controller.initialize();await x.controller.bind("local");x.setLocal({...x.local,favorites:{local:true}});x.conflictNext();await x.controller.syncNow(true);
    expect(x.controller.getView().status).toBe("synced");expect(x.remote?.favorites).toMatchObject({local:true,remote:true});expect(x.local.favorites).toMatchObject({local:true,remote:true});expect(x.puts).toBe(3);
  });
  it("logout and different account never transfer old device progress automatically",async()=>{
    const x=fixture();await x.controller.initialize();await x.controller.bind("local");const before=JSON.parse(JSON.stringify(x.local));await x.controller.logout();expect(x.controller.getView().status).toBe("guest");expect(sameProgress(x.local,before)).toBe(true);
    const y=fixture(null,0,x.meta);y.setLocal(before);y.setUser("acct-b");await y.controller.initialize();expect(y.controller.getView().previousAccount).toBe(true);expect(y.controller.getView().status).toBe("needs-bind");expect(y.puts).toBe(0);expect(sameProgress(y.local,before)).toBe(true);
  });
  it("rejects stale tab cookie changes before sync and explicitly rebinds without exposing another account backup",async()=>{
    const x=fixture();await x.controller.initialize();await x.controller.bind("local");
    const previous=JSON.parse(JSON.stringify(x.local));
    x.setUser("acct-b");
    // Another tab persisted a new binding: it must not make this stale controller auto-adopt it.
    await x.meta.put("binding",{accountId:"acct-b",version:x.version,base:x.remote,lastSyncAt:"now"});
    await x.controller.syncNow(true);
    await vi.waitFor(()=>expect(x.controller.getView()).toMatchObject({status:"needs-bind",account:{id:"acct-b"},previousAccount:true,hasBackup:false}));
    expect(x.mismatches).toBe(1);expect(x.puts).toBe(1);expect(x.local).toEqual(previous);
    expect(await x.controller.downloadBackup()).toBeNull();
    expect(x.meta.values.get("backup:latest:acct-a")).toBeTruthy();
  });
  it("enforces captured expected identity across GET-to-PUT cookie switch; no stale write",async()=>{
    const x=fixture();await x.controller.initialize();await x.controller.bind("local");
    const oldRemote=JSON.parse(JSON.stringify(x.remote));x.setLocal({...x.local,xp:101});x.switchOnPut("acct-b");
    await x.controller.syncNow(true);
    await vi.waitFor(()=>expect(x.controller.getView()).toMatchObject({status:"needs-bind",account:{id:"acct-b"}}));
    expect(x.mismatches).toBe(1);expect(x.puts).toBe(1);expect(x.remote).toEqual(oldRemote);expect(x.local.xp).toBe(101);
  });
  it.each(["export","delete","logout"] as const)("stale tab %s cannot access or mutate the new cookie account",async(action)=>{
    const x=fixture();await x.controller.initialize();await x.controller.bind("local");
    const oldRemote=JSON.parse(JSON.stringify(x.remote));x.setUser("acct-b");
    if(action==="export")await expect(x.controller.exportAccount()).rejects.toThrow("http-409");
    else if(action==="delete")await x.controller.deleteAccount();
    else await x.controller.logout();
    await vi.waitFor(()=>expect(x.controller.getView()).toMatchObject({status:"needs-bind",account:{id:"acct-b"}}));
    expect(x.mismatches).toBe(1);expect(x.remote).toEqual(oldRemote);expect(x.local.xp).toBe(100);
  });
  it("requires explicit claim of a legacy unowned snapshot, even when equal",async()=>{
    const guard={valid:true,owner:null as string|null,claims:0};const x=fixture(null,0,new MemoryMeta(),guard);
    await x.controller.initialize();expect(x.controller.getView().status).toBe("needs-bind");
    await x.controller.bind("local");expect(guard.owner).toBe("acct-a");expect(guard.claims).toBe(1);expect(x.controller.getView().status).toBe("synced");
    await x.controller.logout();expect(guard.owner).toBe("acct-a");
  });
  it("stale local owner blocks auto-sync before API requests, retains local snapshot",async()=>{
    const guard={valid:true,owner:null as string|null,claims:0};const x=fixture(null,0,new MemoryMeta(),guard);
    await x.controller.initialize();await x.controller.bind("local");x.setLocal({...x.local,xp:101});guard.valid=false;
    const before=x.fetcher.mock.calls.length;await x.controller.syncNow(true);
    expect(x.fetcher.mock.calls.length).toBe(before);expect(x.controller.getView()).toMatchObject({status:"error",problem:"local-owner-changed"});
    expect(x.local.xp).toBe(101);expect(x.remote?.xp).toBe(100);expect(await x.controller.downloadBackup()).toBeNull();
  });
});

describe("email code controller",()=>{
 it("uses configured email POST endpoints and only authenticates on valid code, not uploading progress",async()=>{
   let logged=false;
   const fetcher=vi.fn(async (url:RequestInfo|URL,init?:RequestInit)=>{
     const path=new URL(String(url)).pathname;
     if(path.endsWith("/config"))return json({enabled:true,providers:[{id:"email",label:"Email"}]});
     if(path.endsWith("/me"))return logged?json({id:"email-account",provider:"email",name:"Email user"}):json({},401);
     if(path.endsWith("/auth/email/start")){expect(init?.method).toBe("POST");expect(init?.cache).toBe("no-store");expect(init?.credentials).toBe("include");expect(JSON.parse(String(init?.body))).toEqual({email:"alice@example.test"});return json({accepted:true},202);}
     if(path.endsWith("/auth/email/verify")){const {code}=JSON.parse(String(init?.body));if(code!=="123456")return json({error:"invalid_code"},401);logged=true;return json({ok:true});}
     if(path.endsWith("/progress")&&init?.method!=="PUT")return json({version:0,progress:null});
     throw Error(path);
   });
   const meta=new MemoryMeta();
   const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:meta,fetchImpl:fetcher as typeof fetch,getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true});
   await controller.initialize();expect(controller.getView().status).toBe("guest");
   expect(()=>controller.loginUrl("email")).toThrow("provider-unavailable");
   await controller.requestEmailCode("alice@example.test");
   await expect(controller.verifyEmailCode("alice@example.test","999999")).rejects.toThrow("invalid-code");
   expect(controller.getView().status).toBe("guest");
   await controller.verifyEmailCode("alice@example.test","123456");
   expect(controller.getView()).toMatchObject({status:"needs-bind",account:{id:"email-account",provider:"email"}});
   expect(meta.values.has("binding")).toBe(false);expect(JSON.stringify([...meta.values])).not.toContain("alice@example.test");
   expect(fetcher.mock.calls.every(([,init])=>init?.method!=="PUT")).toBe(true);
 });
 it("refuses email when backend does not advertise the provider",async()=>{
   const x=fixture();await x.controller.initialize();
   await expect(x.controller.requestEmailCode("alice@example.test")).rejects.toThrow("provider-unavailable");
   await expect(x.controller.verifyEmailCode("alice@example.test","123456")).rejects.toThrow("provider-unavailable");
 });
});


describe("release authentication provider allowlist",()=>{
  const providers=[{id:"yandex",label:"Yandex"},{id:"google",label:"Google"},{id:"github",label:"GitHub"},{id:"email",label:"Email"},{id:"test",label:"Local test"}];
  function restricted(raw?:string,existing=false,enabled=true){let local:SyncProgress=localSeed(),version=0,progress:SyncProgress|null=null,logged=existing;
    const fetcher=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{const path=new URL(String(url)).pathname;
      if(path.endsWith("/config"))return json({enabled,providers});if(path.endsWith("/me"))return logged?json({id:"acct-existing",provider:"email",name:"Existing learner"}):json({},401);
      if(path.endsWith("/progress")&&init?.method==="PUT"){progress=JSON.parse(String(init.body)).progress;return json({version:++version,progress});}
      if(path.endsWith("/progress"))return json({version,progress});if(path.endsWith("/account/export"))return json({account:{id:"acct-existing"},version,progress});if(path.endsWith("/logout")){logged=false;return json({ok:true});}throw Error(path);});
    const c=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,providerAllowlist:raw,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:()=>local,applyProgress:value=>{local=value;return true;},canApplyProgress:()=>true});return {c,fetcher,get local(){return local;}};
  }
  it("filters backend config to exactly Yandex and denies hidden methods before network",async()=>{const {c,fetcher}=restricted("yandex");await c.initialize();expect(c.getView().providers).toEqual([{id:"yandex",label:"Yandex"}]);expect(c.loginUrl("yandex")).toBe("http://127.0.0.1:4231/api/v1/auth/yandex/start");for(const provider of ["google","github","email","test","unknown"])expect(()=>c.loginUrl(provider)).toThrow("provider-unavailable");await expect(c.requestEmailCode("fake@example.invalid")).rejects.toThrow("provider-unavailable");await expect(c.verifyEmailCode("fake@example.invalid","123456")).rejects.toThrow("provider-unavailable");expect(fetcher.mock.calls).toHaveLength(2);});
  it.each(["", " ","unknown","yandex,unknown","yandex,","Yandex"])("fails closed on explicit invalid allowlist %j",async(raw)=>{const {c,fetcher}=restricted(raw);await c.initialize();expect(c.getView().providers).toEqual([]);expect(()=>c.loginUrl("yandex")).toThrow("provider-unavailable");await expect(c.requestEmailCode("fake@example.invalid")).rejects.toThrow("provider-unavailable");expect(fetcher.mock.calls).toHaveLength(2);});
  it("preserves unset local QA discovery and rejects explicitly disabled server config",async()=>{const {c}=restricted();await c.initialize();expect(c.getView().providers.map(p=>p.id)).toEqual(providers.map(p=>p.id));expect(c.loginUrl("test")).toContain("/auth/test/start");const disabled=restricted("yandex",false,false);await disabled.c.initialize();expect(disabled.c.getView().providers).toEqual([]);});
  it("does not disable existing sessions, syncing, export or logout from other providers",async()=>{const {c,fetcher,local}=restricted("yandex",true);await c.initialize();expect(c.getView().account).toMatchObject({provider:"email",id:"acct-existing"});expect(c.getView().providers.map(p=>p.id)).toEqual(["yandex"]);expect(c.getView().status).toBe("needs-bind");await c.bind("local");expect(c.getView().status).toBe("synced");await c.syncNow(true);expect((await c.exportAccount() as {account:{id:string}}).account.id).toBe("acct-existing");await c.logout();expect(c.getView().status).toBe("guest");expect(local.xp).toBe(100);expect(fetcher.mock.calls.filter(call=>String(call[0]).includes("/auth/"))).toHaveLength(0);});
  it("validates explicit lists without permitting test provider in production",()=>{expect(parseProviderAllowlist(undefined)).toBeNull();expect([...parseProviderAllowlist(" yandex, google ")!]).toEqual(["yandex","google"]);expect(parseProviderAllowlist("test")?.size).toBe(0);expect([...parseProviderAllowlist("test",true)!]).toEqual(["test"]);expect(parseProviderAllowlist(null)?.size).toBe(0);});
});

describe("first-party analytics config discovery",()=>{
 it.each([undefined,false,"true",1,true])("exposes only explicit boolean true (%s), without analytics API calls",async(flag)=>{
  const fetcher=vi.fn(async(url:RequestInfo|URL)=>{const path=new URL(String(url)).pathname;if(path.endsWith("/config"))return json({enabled:true,providers:[],analyticsEnabled:flag,communityEnabled:false});if(path.endsWith("/me"))return json({},401);throw Error(path);});
  const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true});
  expect(controller.getView().analyticsEnabled).toBe(false);await controller.initialize();expect(controller.getView().analyticsEnabled).toBe(flag===true);expect(controller.getView().status).toBe("guest");expect(fetcher.mock.calls.map(([url])=>new URL(String(url)).pathname)).toEqual(["/api/v1/config","/api/v1/me"]);
 });
 it("removes the flag immediately on disabled/unavailable rediscovery",async()=>{
  let mode="enabled";const fetcher=vi.fn(async(url:RequestInfo|URL)=>{const path=new URL(String(url)).pathname;if(path.endsWith("/config"))return mode==="unavailable"?json({},503):json({enabled:mode==="enabled",analyticsEnabled:true,providers:[]});if(path.endsWith("/me"))return json({},401);throw Error(path);});
  const controller=new BrowserAccountSync({baseUrl:"http://127.0.0.1:4231",allowLoopbackTest:true,storage:new MemoryMeta(),fetchImpl:fetcher as typeof fetch,getProgress:localSeed,applyProgress:()=>true,canApplyProgress:()=>true});
  await controller.initialize();expect(controller.getView().analyticsEnabled).toBe(true);mode="unavailable";await controller.initialize();expect(controller.getView().analyticsEnabled).toBe(false);mode="disabled";await controller.initialize();expect(controller.getView().analyticsEnabled).toBe(false);
 });
});
