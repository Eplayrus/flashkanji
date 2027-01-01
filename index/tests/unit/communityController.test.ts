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

describe("Explicit room sharing and read-only visits",()=>{
 const roomOverview={...overview,roomShared:false};
 const peer={id:"01234567-89ab-4def-8123-456789abcdef",alias:"RoomQA",official:false,following:false,blocked:false};
 it("does not show room controls against legacy backend; opt-in is separate and default unchecked",async()=>{
  const f=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({items:[]}));vi.stubGlobal("fetch",f);const old=makeController();await old.start();await act(old,"tab",{tab:"profile"});expect(old.render("en")).not.toContain("data-community-room-settings");
  const req=vi.fn().mockResolvedValueOnce(json(roomOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json(roomOverview)).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({...roomOverview,roomShared:true})).mockResolvedValueOnce(json(roomOverview));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"tab",{tab:"profile"});const host=document.createElement("div");host.innerHTML=c.render("en");const form=host.querySelector<HTMLFormElement>('[data-community-form="room-share"]')!;const consent=form.querySelector<HTMLInputElement>('[name="roomShareConsent"]')!;expect(consent.checked).toBe(false);await c.submit(form);expect(req.mock.calls).toHaveLength(4);consent.checked=true;await c.submit(form);expect(JSON.parse(req.mock.calls[4][1].body)).toEqual({shareRoom:true});expect(c.render("en")).toContain('data-room-shared="true"');await act(c,"room-share-disable");expect(JSON.parse(req.mock.calls[5][1].body)).toEqual({shareRoom:false});expect(c.render("en")).toContain('data-room-shared="false"');
 });
 it("loads a known peer only on view, refreshes revocation and clears room on close without writes",async()=>{
  const result={profile:peer,room:{background:"bg_study_hub",outfit:"outfit_fis_mentor",decoration:null,achievements:[]}};
  const req=vi.fn().mockResolvedValueOnce(json(roomOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({profiles:[peer]})).mockResolvedValueOnce(json(result)).mockResolvedValueOnce(json({profile:peer,room:null}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"tab",{tab:"discover"});expect(req.mock.calls).toHaveLength(3);await act(c,"room-view",{id:"unknown"});expect(req.mock.calls).toHaveLength(3);await act(c,"room-view",{id:peer.id});expect(req.mock.calls[3][0]).toContain("/discover?room="+peer.id);expect(c.render("en")).toContain('data-community-room-view="shared"');await act(c,"room-refresh");expect(c.render("en")).toContain('data-community-room-view="private"');expect(c.render("en")).not.toContain("data-public-room-stage");await act(c,"room-close");expect(c.render("en")).not.toContain("data-community-room-view");expect(req.mock.calls.every(call=>call[1].method==="GET")).toBe(true);
 });
});

describe("Compact social composer",()=>{
 const socialOverview={...overview,socialProfiles:true,roomShared:false};
 it("only opens editor on explicit intent, retains cancelled draft but resets recommendation consent",async()=>{
  const request=vi.fn().mockResolvedValueOnce(json(socialOverview)).mockResolvedValueOnce(json({posts:[]}));vi.stubGlobal("fetch",request);const c=makeController();await c.start();expect(c.render("en")).toContain('data-community-action="compose-open"');expect(c.render("en")).not.toContain('data-community-form="post"');await act(c,"compose-open");const host=document.createElement("div");host.innerHTML=c.render("en");const f=host.querySelector<HTMLFormElement>('[data-community-form="post"]')!;const input=f.querySelector("textarea")!;input.value="Draft note";c.setField(input);const consent=f.querySelector<HTMLInputElement>('[name=publicRecommendation]')!;consent.checked=true;c.setField(consent);await act(c,"compose-close");expect(c.render("en")).toContain("Continue draft");expect(c.render("en")).not.toContain("Draft note");await act(c,"compose-open");host.innerHTML=c.render("en");expect(host.querySelector("textarea")!.value).toBe("Draft note");expect(host.querySelector<HTMLInputElement>('[name=publicRecommendation]')!.checked).toBe(false);expect(request.mock.calls).toHaveLength(2);
 });
 it("successful publication collapses the editor and never requests recommendation without explicit consent",async()=>{
  const accepted={...posts.posts[0],text:"A new study note"};const request=vi.fn().mockResolvedValueOnce(json(socialOverview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({post:accepted})).mockResolvedValueOnce(json({posts:[accepted]}));vi.stubGlobal("fetch",request);const c=makeController();await c.start();await act(c,"compose-open");await c.submit(form("post",accepted.text));const html=c.render("en");expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({text:accepted.text});expect(html).toContain('data-community-notice="posted"');expect(html).toContain('data-community-action="compose-open"');expect(html).not.toContain('data-community-form="post"');expect(html).toContain(accepted.text);expect(html).toContain("community-post-overflow");
 });
});

describe("Social own profile review refresh",()=>{
 const active={...overview,socialProfiles:true,roomShared:false};
 const own={profile,own:true,following:false,blocked:false,followersCount:0,followingCount:1,posts:[]};
 it("reloads the own review queue after a confirmed resubmission rather than showing the old revision",async()=>{
  const rejected={...heldItem,status:"rejected",revision:2,reason:"abuse"};const revised={...heldItem,status:"pending",revision:3,text:"Corrected text",signals:[]};
  const fetcher=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json(own)).mockResolvedValueOnce(json({items:[rejected]})).mockResolvedValueOnce(json({pending:revised},202)).mockResolvedValueOnce(json(own)).mockResolvedValueOnce(json({items:[revised]}));vi.stubGlobal("fetch",fetcher);
  const c=new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>true,onChange:vi.fn(),onIdentityMismatch:vi.fn(),mode:"profile"});await c.start();expect(c.render("en")).toContain('data-revision="2"');await act(c,"edit-post",{id:heldItem.id});await c.submit(form("edit-post",revised.text));expect(c.render("en")).toContain('data-revision="3"');expect(c.render("en")).not.toContain('data-status="rejected"');expect(c.render("en")).toContain("Corrected text");expect(fetcher.mock.calls[4][0]).toContain('/discover?profile=');expect(fetcher.mock.calls[5][0]).toContain('/my-posts');
 });
 it("does not fetch own or target private review queue when visiting another profile or refreshing it",async()=>{
  const peer={id:"public-B",alias:"PeerQA",official:false,following:false,blocked:false};const visit={profile:peer,own:false,following:false,blocked:false,followersCount:0,followingCount:0,posts:[]};
  const fetcher=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({profiles:[peer]})).mockResolvedValueOnce(json(visit)).mockResolvedValueOnce(json(visit));vi.stubGlobal("fetch",fetcher);const c=makeController();await c.start();await act(c,"tab",{tab:"discover"});await act(c,"profile-view",{id:peer.id});await act(c,"retry");expect(c.render("en")).toContain('data-profile-own="false"');expect(fetcher.mock.calls.filter(call=>String(call[0]).includes('/my-posts'))).toHaveLength(0);expect(fetcher.mock.calls).toHaveLength(5);
 });
});
