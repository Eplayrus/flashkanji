import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {ANALYTICS_SESSION_MARKER,AnonymousAnalytics,analyticsPageEvent,analyticsSession,approvedAnalyticsBase,classifyAnalyticsSource,type AnalyticsConsent} from "../../src/services/anonymousAnalytics";
const API="https://api.flashkanji.space";
function memory(){const map=new Map<string,string>();return {map,getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};}
const clients:AnonymousAnalytics[]=[];
function setup(extra:Partial<ConstructorParameters<typeof AnonymousAnalytics>[0]>={}){
 const store=memory();const fetcher=vi.fn().mockResolvedValue(new Response("{}",{status:200}));let consent:AnalyticsConsent="yes",enabled=true,visible=true,online=true;
 const failure=vi.fn();
 const client=new AnonymousAnalytics({baseUrl:API,consent:()=>consent,enabled:()=>enabled,sessionStorage:()=>store,sessionInfo:()=>analyticsSession("https://www.google.com/search?q=PRIVATE","https://flashkanji.space","ru",390),onStorageFailure:failure,fetchImpl:fetcher as typeof fetch,isVisible:()=>visible,isOnline:()=>online,...extra});
 clients.push(client);
 return {client,store,fetcher,failure,setConsent:(v:AnalyticsConsent)=>{consent=v;},setEnabled:(v:boolean)=>{enabled=v;},setVisible:(v:boolean)=>{visible=v;document.dispatchEvent(new Event("visibilitychange"));},setOnline:(v:boolean)=>{online=v;}};
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));});
afterEach(()=>{for(const c of clients.splice(0))c.stop();vi.useRealTimers();vi.unstubAllGlobals();});
const tick=(ms:number)=>vi.advanceTimersByTimeAsync(ms);
describe("strict anonymous analytics categories",()=>{
 it("classifies only locally allowlisted domains, never URL, query, hostname or user agent",()=>{
  expect(classifyAnalyticsSource("", "https://flashkanji.space")).toBe("direct");
  expect(classifyAnalyticsSource("https://www.flashkanji.space/path?token=private","https://flashkanji.space")).toBe("internal");
  expect(classifyAnalyticsSource("https://www.google.co.jp/search?q=secret","https://flashkanji.space")).toBe("search");
  expect(classifyAnalyticsSource("https://ya.ru/?q=secret","https://flashkanji.space")).toBe("search");
  expect(classifyAnalyticsSource("https://l.instagram.com/?u=secret","https://flashkanji.space")).toBe("social");
  expect(classifyAnalyticsSource("https://google.com.evil.example/search","https://flashkanji.space")).toBe("other");
  expect(classifyAnalyticsSource("https://vk.ru.evil.example/","https://flashkanji.space")).toBe("other");
  expect(classifyAnalyticsSource("https://google.com@evil.example/","https://flashkanji.space")).toBe("other");
  expect(classifyAnalyticsSource("not-a-url","https://flashkanji.space")).toBe("other");
  expect(analyticsSession("https://t.me/secret","https://flashkanji.space","zh",1440)).toEqual({source:"social",language:"other",device:"desktop"});
  expect(analyticsPageEvent("learn")).toBe("page_learn");expect(analyticsPageEvent("community")).toBe("page_community");expect(analyticsPageEvent("profile")).toBe("page_community");expect(analyticsPageEvent("kanji/PRIVATE-ID")).toBe("page_other");
 });
 it("accepts only exact production API base and explicit loopback test",()=>{
  expect(approvedAnalyticsBase(API)).toBe(API);expect(approvedAnalyticsBase("https://evil.test")).toBe("");expect(approvedAnalyticsBase(API+"/path")).toBe("");expect(approvedAnalyticsBase("http://127.0.0.1:1234")).toBe("");expect(approvedAnalyticsBase("http://127.0.0.1:1234",true)).toBe("http://127.0.0.1:1234");
 });
});
describe("opt-in, bounded and abortable anonymous analytics",()=>{
 it.each(["unset","no","error"] as const)("never collects or sends before persisted yes (%s)",async(choice)=>{
  const x=setup();x.setConsent(choice);expect(x.client.record("page_home")).toBe(false);expect(x.client.start()).toBe(false);await tick(600000);
  expect(x.fetcher).not.toHaveBeenCalled();expect(x.store.map.size).toBe(0);
 });
 it("requires feature enabled and verified storage before session marker or network",async()=>{
  const x=setup();x.setEnabled(false);expect(x.client.start()).toBe(false);await tick(600000);expect(x.fetcher).not.toHaveBeenCalled();expect(x.store.map.size).toBe(0);
  const broken=setup({sessionStorage:()=>({getItem:()=>null,setItem:()=>{throw Error("denied");},removeItem:()=>{}})});expect(broken.client.start()).toBe(false);expect(broken.failure).toHaveBeenCalledOnce();await tick(600000);expect(broken.fetcher).not.toHaveBeenCalled();
 });
 it("one bounded anonymous batch after explicit consent, exact credentials/referrer rules, no parameters",async()=>{
  const x=setup();expect(x.client.start()).toBe(true);expect(x.store.map.get(ANALYTICS_SESSION_MARKER)).toBe("1");
  expect(x.client.record("lesson_complete","PRIVATE-LESSON-ID")).toBe(true);expect(x.client.record("lesson_complete","PRIVATE-LESSON-ID")).toBe(false);
  expect(x.client.record("card:PRIVATE-ID")).toBe(false);
  for(let i=0;i<60;i++)x.client.record("card_answer");
  for(let i=0;i<60;i++)x.client.record("page_home");
  expect(x.client.record("page_review")).toBe(false);
  await tick(7999);expect(x.fetcher).not.toHaveBeenCalled();await tick(1);expect(x.fetcher).toHaveBeenCalledTimes(1);
  const [url,opts]=x.fetcher.mock.calls[0];expect(url).toBe(API+"/api/v1/analytics/events");
  expect(opts).toMatchObject({method:"POST",mode:"cors",cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});expect(opts.keepalive).toBeUndefined();expect(new Headers(opts.headers).has("X-FK-Account-ID")).toBe(false);
  expect(JSON.parse(opts.body)).toEqual({v:1,consent:true,counts:{lesson_complete:1,card_answer:50,page_home:49},session:{source:"search",language:"ru",device:"mobile"}});
  expect(opts.body).not.toContain("PRIVATE");expect(opts.body).not.toContain("google");expect(opts.body).not.toContain("http");
  await tick(600000);expect(x.fetcher).toHaveBeenCalledTimes(1);
 });
 it("at least five minutes between batches; no heartbeat and no second tab-session marker on feature restart",async()=>{
  const x=setup();x.client.start();await tick(8000);expect(x.fetcher).toHaveBeenCalledTimes(1);expect(JSON.parse(x.fetcher.mock.calls[0][1].body).counts).toEqual({});
  x.client.record("page_review");await tick(299999);expect(x.fetcher).toHaveBeenCalledTimes(1);await tick(1);expect(x.fetcher).toHaveBeenCalledTimes(2);expect(JSON.parse(x.fetcher.mock.calls[1][1].body)).toEqual({v:1,consent:true,counts:{page_review:1}});
  x.client.stop(false);expect(x.store.map.get(ANALYTICS_SESSION_MARKER)).toBe("1");
  const y=setup({sessionStorage:()=>x.store});y.client.start();await tick(600000);expect(y.fetcher).not.toHaveBeenCalled();y.client.record("page_home");await tick(8000);expect(JSON.parse(y.fetcher.mock.calls[0][1].body)).toEqual({v:1,consent:true,counts:{page_home:1}});
 });
 it("pauses when hidden and does not send offline, resumes only existing visible activity",async()=>{
  const x=setup();x.setVisible(false);x.client.start();x.client.record("page_home");await tick(500000);expect(x.fetcher).not.toHaveBeenCalled();
  x.setVisible(true);await tick(8000);expect(x.fetcher).toHaveBeenCalledOnce();
  const off=setup();off.setOnline(false);off.client.start();await tick(8000);expect(off.fetcher).not.toHaveBeenCalled();off.setOnline(true);off.client.record("page_home");await tick(600000);expect(off.fetcher).not.toHaveBeenCalled();
 });
 it("cross-tab decline before flush and immediate active revocation discard counters and erase marker",async()=>{
  const x=setup();x.client.start();x.client.record("page_home");x.setConsent("no");await tick(8000);expect(x.fetcher).not.toHaveBeenCalled();expect(x.store.map.has(ANALYTICS_SESSION_MARKER)).toBe(false);
  let resolve!:(r:Response)=>void;const fetcher=vi.fn().mockReturnValue(new Promise<Response>(r=>resolve=r));
  const y=setup({fetchImpl:fetcher as typeof fetch});y.client.start();await tick(8000);expect(fetcher).toHaveBeenCalledOnce();y.client.record("page_review");y.client.stop(true);expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);expect(y.store.map.size).toBe(0);
  resolve(new Response("{}",{status:200}));await tick(600000);expect(fetcher).toHaveBeenCalledOnce();expect(y.client.record("page_home")).toBe(false);
 });
 it.each([429,503])("drops failed batch and does not retry or buffer more events after %s",async(status)=>{
  const fetcher=vi.fn().mockResolvedValue(new Response("{}",{status}));const x=setup({fetchImpl:fetcher as typeof fetch});x.client.start();await tick(8000);expect(fetcher).toHaveBeenCalledOnce();expect(x.client.record("page_home")).toBe(false);await tick(600000);expect(fetcher).toHaveBeenCalledOnce();
 });
 it("aborts a timed-out request and drops all pending data even if mock ignores abort",async()=>{
  const fetcher=vi.fn().mockReturnValue(new Promise<Response>(()=>{}));const x=setup({fetchImpl:fetcher as typeof fetch});x.client.start();await tick(8000);expect(fetcher).toHaveBeenCalledOnce();x.client.record("page_home");await tick(12000);expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);expect(x.client.record("page_review")).toBe(false);await tick(600000);expect(fetcher).toHaveBeenCalledOnce();
 });
});
