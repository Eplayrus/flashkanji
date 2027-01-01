import {afterEach,describe,expect,it,vi} from "vitest";
import {CommunityController} from "../../src/features/community/community";
const profile={id:"public-A",alias:"AsterQA",official:false};
const official={id:"eva",alias:"Eva",official:true};
const overview={enabled:true,profile,official,canManageOfficial:false};
const posts={posts:[{id:"post-1",author:profile,text:"Private old account feed",createdAt:1700000000000,own:true,reported:false}]};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
afterEach(()=>vi.unstubAllGlobals());
describe("Community fail-closed responses",()=>{
  it.each([[401,"unauthenticated"],[404,"community_disabled"],[409,"account_mismatch"]])("clears existing feed on HTTP %s / %s",async(status,error)=>{
    const request=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json(posts)).mockResolvedValueOnce(json({error},status as number));vi.stubGlobal("fetch",request);
    const invalid=vi.fn(),change=vi.fn();const controller=new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>true,onChange:change,onIdentityMismatch:invalid});
    await controller.start();expect(controller.render("en")).toContain("Private old account feed");
    await controller.action({dataset:{communityAction:"retry"}} as unknown as HTMLElement);
    expect(invalid).toHaveBeenCalledTimes(1);const rendered=controller.render("en");expect(rendered).not.toContain("Private old account feed");expect(rendered).not.toContain('data-community-form="post"');expect(rendered).not.toContain("AsterQA");
  });
  it("discards a delayed authorized feed if session guard invalidates and aborts it",async()=>{
    let release!: (response:Response)=>void;const held=new Promise<Response>(resolve=>{release=resolve;});const fetcher=vi.fn().mockResolvedValueOnce(json(overview)).mockReturnValueOnce(held);vi.stubGlobal("fetch",fetcher);
    let current=true;const change=vi.fn();const controller=new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>current,onChange:change,onIdentityMismatch:vi.fn()});
    const start=controller.start();await vi.waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(2));current=false;controller.dispose();const before=change.mock.calls.length;release(json(posts));await start;expect(change).toHaveBeenCalledTimes(before);expect(controller.render("en")).not.toContain("Private old account feed");expect(fetcher.mock.calls[1][1].signal.aborted).toBe(true);
  });
});

const heldItem={id:"held-1",author:profile,text:"Flagged <script>text</script>",createdAt:1700000000000,revision:1,status:"pending",signals:[{code:"directed_threat"}],reason:null};
function form(kind:string,text:string,field="text"){const f=document.createElement("form");f.dataset.communityForm=kind;const input=document.createElement("input");input.name=field;input.value=text;f.append(input);return f;}
function act(controller:CommunityController,action:string,extra:Record<string,string>={}){return controller.action({dataset:{communityAction:action,...extra}} as unknown as HTMLElement);}
function makeController(){return new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>true,onChange:vi.fn(),onIdentityMismatch:vi.fn()});}
describe("Community moderation and confirmed mutations",()=>{
  it.each(["posted","pending"])("preserves successful %s notice if follow-up GET is rate-limited",async(kind)=>{
    const response=kind==="posted"?json({post:posts.posts[0]}):json({pending:heldItem},202);const fetcher=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(response).mockResolvedValueOnce(json({error:"rate_limited"},429));vi.stubGlobal("fetch",fetcher);const controller=makeController();await controller.start();await controller.submit(form("post","My study note"));const html=controller.render("en");expect(html).toContain(`data-community-notice="${kind}"`);expect(html).toContain('data-code="refresh_failed"');expect(html).not.toContain('>My study note</textarea>');expect(fetcher.mock.calls.filter(call=>call[1].method==="POST")).toHaveLength(1);
  });
  it("keeps rejected resubmission pending with exact revision and escaped own content",async()=>{
    const rejected={...heldItem,status:"rejected",revision:2,reason:"abuse"};const revised={...heldItem,revision:3,text:"Revised educational text",signals:[]};const fetcher=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[rejected]})).mockResolvedValueOnce(json({pending:revised},202)).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[revised]}));vi.stubGlobal("fetch",fetcher);const controller=makeController();await controller.start();await act(controller,"tab",{tab:"profile"});expect(controller.render("en")).toContain("Abuse or harassment");expect(controller.render("en")).toContain("&lt;script&gt;");expect(controller.render("en")).not.toContain("<script>");await act(controller,"edit-post",{id:heldItem.id});await controller.submit(form("edit-post",revised.text));expect(JSON.parse(fetcher.mock.calls[4][1].body)).toEqual({text:revised.text,revision:2});expect(controller.render("en")).toContain('data-status="pending"');expect(controller.render("en")).toContain('data-revision="3"');expect(controller.render("en")).not.toContain('data-status="rejected"');
  });
  it("binds moderator decision to displayed revision, clears stale controls without retry",async()=>{
    const adminOverview={...overview,profile:null,canManageOfficial:true};const fetcher=vi.fn().mockResolvedValueOnce(json(adminOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({reports:[]})).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({items:[heldItem]})).mockResolvedValueOnce(json({error:"moderation_changed"},409));vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"admin"});expect(c.render("en")).toContain('data-community-review-post');expect(c.render("en")).toContain('Possible directed threat');await act(c,"review-approve",{id:heldItem.id});expect(fetcher.mock.calls).toHaveLength(5);await act(c,"review-approve-confirm",{id:heldItem.id});expect(JSON.parse(fetcher.mock.calls[5][1].body)).toEqual({decision:"approve",revision:1});expect(c.render("en")).toContain('data-code="moderation_changed"');expect(c.render("en")).not.toContain('data-community-review-post');expect(fetcher.mock.calls.filter(call=>call[1].method==="POST")).toHaveLength(1);
  });
  it("does not render moderator controls or fetch admin queue for ordinary authors",async()=>{const fetcher=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]}));vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"admin"});await act(c,"review-approve",{id:heldItem.id});expect(fetcher.mock.calls).toHaveLength(2);expect(c.render("en")).not.toContain('data-tab="admin"');});
});

describe("Community live privilege and uncertain submission",()=>{
  it("revokes cached admin capability on admin endpoint 403 and discards late private queue",async()=>{
    const adminOverview={...overview,profile:null,canManageOfficial:true};let release!: (response:Response)=>void;const delayed=new Promise<Response>(resolve=>{release=resolve;});const fetcher=vi.fn().mockResolvedValueOnce(json(adminOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({reports:[]})).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({items:[heldItem]})).mockResolvedValueOnce(json({error:"forbidden"},403)).mockResolvedValueOnce(json({reports:[]})).mockResolvedValueOnce(json({items:[]})).mockReturnValueOnce(delayed);vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"admin"});expect(c.render("en")).toContain("Flagged &lt;script&gt;text&lt;/script&gt;");await act(c,"retry");let html=c.render("en");expect(html).toContain('data-code="admin_revoked"');expect(html).not.toContain('data-tab="admin"');expect(html).not.toContain('data-community-review-post');expect(html).not.toContain('Flagged');expect(fetcher.mock.calls[8][1].signal.aborted).toBe(true);release(json({items:[heldItem]}));await new Promise(resolve=>setTimeout(resolve,0));html=c.render("en");expect(html).not.toContain('Flagged');await act(c,"review-approve",{id:heldItem.id});expect(fetcher.mock.calls.filter(call=>call[1].method==="POST")).toHaveLength(0);
  });
  it.each(["network","invalid-2xx"])("keeps draft and blocks another POST after %s uncertainty until both lists refreshed",async(kind)=>{
    const fetcher=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]}));if(kind==="network")fetcher.mockRejectedValueOnce(new TypeError("connection lost"));else fetcher.mockResolvedValueOnce(json({unexpected:true}));fetcher.mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({items:[]}));vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await c.submit(form("post","My unsent study note"));let html=c.render("en");expect(html).toContain('data-code="submission_uncertain"');expect(html).toContain('>My unsent study note</textarea>');expect(html).not.toContain('data-community-notice="posted"');await c.submit(form("post","My unsent study note"));expect(fetcher.mock.calls.filter(call=>call[1].method==="POST")).toHaveLength(1);await act(c,"retry");html=c.render("en");expect(html).toContain('data-community-notice="submission_checked"');expect(html).toContain('>My unsent study note</textarea>');expect(fetcher.mock.calls[3][0]).toContain('/feed');expect(fetcher.mock.calls[4][0]).toContain('/my-posts');expect(fetcher.mock.calls.filter(call=>call[1].method==="POST")).toHaveLength(1);
  });
  it("ordinary forbidden follow does not revoke cached admin privilege or erase community",async()=>{
    const adminOverview={...overview,canManageOfficial:true};const fetcher=vi.fn().mockResolvedValueOnce(json(adminOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({profiles:[{id:"public-B",alias:"B",official:false,following:false,blocked:false}]})).mockResolvedValueOnce(json({error:"forbidden"},403));vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"discover"});await act(c,"follow",{id:"public-B"});const html=c.render("en");expect(html).toContain('data-code="forbidden"');expect(html).toContain('data-tab="admin"');expect(html).toContain('data-community-profile');
  });
});


it("reports admin revocation, not a network error, when the revoked queue aborts parallel admin fetches",async()=>{
  const adminOverview={...overview,profile:null,canManageOfficial:true};
  const aborted=vi.fn((_url:RequestInfo|URL,init:RequestInit)=>new Promise<Response>((_resolve,reject)=>init.signal?.addEventListener("abort",()=>reject(new DOMException("Aborted","AbortError")),{once:true})));
  const fetcher=vi.fn().mockResolvedValueOnce(json(adminOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({reports:[]})).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({items:[heldItem]})).mockImplementationOnce(aborted).mockImplementationOnce(aborted).mockImplementationOnce(aborted).mockResolvedValueOnce(json({error:"forbidden"},403));
  vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"admin"});expect(c.render("en")).toContain("Flagged");await act(c,"retry");
  const html=c.render("en");expect(aborted).toHaveBeenCalledTimes(3);expect(html).toContain('data-code="admin_revoked"');expect(html).not.toContain('data-code="network_unavailable"');expect(html).not.toContain('data-tab="admin"');expect(html).not.toContain("Flagged");
});


describe("Explicit public recommendation consent",()=>{
  it("is unchecked by default; only selected post requests public visibility",async()=>{
    const publicHeld={...heldItem,publicRecommendation:true,text:"今日の漢字: 山"};
    const request=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({pending:publicHeld},202)).mockResolvedValueOnce(json({items:[publicHeld]}));vi.stubGlobal("fetch",request);
    const c=makeController();await c.start();const html=document.createElement("div");html.innerHTML=c.render("en");const f=html.querySelector<HTMLFormElement>('[data-community-form="post"]')!;const checkbox=f.querySelector<HTMLInputElement>('[name="publicRecommendation"]')!;expect(checkbox.checked).toBe(false);checkbox.checked=true;c.setField(checkbox);f.querySelector("textarea")!.value=publicHeld.text;await c.submit(f);
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({text:publicHeld.text,publicRecommendation:true});expect(c.render("en")).toContain('data-community-notice="pending"');html.innerHTML=c.render("en");expect(html.querySelector<HTMLInputElement>('[name="publicRecommendation"]')!.checked).toBe(false);
  });
  it("allows explicit withdrawal of earlier recommendation consent during revision",async()=>{
    const old={...heldItem,publicRecommendation:true,status:"rejected",revision:2,reason:"other"};const revised={...old,status:"pending",revision:3,text:"Kanji revised",publicRecommendation:false,reason:null};
    const request=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[old]})).mockResolvedValueOnce(json({pending:revised},202)).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[revised]}));vi.stubGlobal("fetch",request);const c=makeController();await c.start();await act(c,"tab",{tab:"profile"});expect(c.render("en")).toContain("Consented to public recommendations");await act(c,"edit-post",{id:old.id});const html=document.createElement("div");html.innerHTML=c.render("en");const f=html.querySelector<HTMLFormElement>('[data-community-form="edit-post"]')!;const checkbox=f.querySelector<HTMLInputElement>('[name="publicRecommendation"]')!;expect(checkbox.checked).toBe(true);checkbox.checked=false;c.setField(checkbox);f.querySelector("textarea")!.value=revised.text;await c.submit(f);expect(JSON.parse(request.mock.calls[4][1].body)).toEqual({text:revised.text,revision:2,publicRecommendation:false});expect(c.render("en")).not.toContain('data-community-public-eligible');
  });
});


it("discloses optional first-join Eva follow before activation, without repeating disclosure for existing profiles",async()=>{
 const guestOverview={...overview,profile:null};const fetcher=vi.fn().mockResolvedValueOnce(json(guestOverview)).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[]}));vi.stubGlobal("fetch",fetcher);const first=makeController();await first.start();expect(first.render("en")).toContain("data-community-welcome-follow");expect(first.render("en")).toContain("may automatically follow official Eva");expect(first.render("ru")).toContain("автоматически добавиться подписка");const existing=makeController();await existing.start();await act(existing,"tab",{tab:"profile"});expect(existing.render("en")).not.toContain("data-community-welcome-follow");
});
