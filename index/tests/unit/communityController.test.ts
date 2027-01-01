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

describe("Real reactions and static gallery",()=>{
 const peer={id:"01234567-89ab-4def-8123-456789abcdef",alias:"PeerLike",official:false,avatarId:"fox"};
 const otherPost={id:"other-1",author:peer,text:"Peer note",createdAt:1700000000000,own:false,reported:false,likeCount:2,liked:false};
 const ownPost={...posts.posts[0],likeCount:0,liked:false};
 const reactionOverview={...overview,socialProfiles:true,likesEnabled:true,avatarsEnabled:true};
 it("uses desired state on visible other and own posts, updates actual response count",async()=>{
  const request=vi.fn().mockResolvedValueOnce(json(reactionOverview)).mockResolvedValueOnce(json({posts:[otherPost,ownPost]})).mockResolvedValueOnce(json({likeCount:3,liked:true})).mockResolvedValueOnce(json({likeCount:2,liked:false}));vi.stubGlobal("fetch",request);const c=makeController();await c.start();let html=c.render("en");expect(html).toContain('data-community-action="like"');expect(html).toContain('data-community-avatar-id="fox"');expect(html).toContain('data-id="'+ownPost.id+'" aria-pressed="false"');await act(c,"like",{id:otherPost.id});expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({postId:otherPost.id,liked:true});let host=document.createElement("div");host.innerHTML=c.render("en");const heart=host.querySelector('[data-community-action="like"]')!;expect(heart.getAttribute("aria-pressed")).toBe("true");expect(heart.querySelector('[data-like-count]')!.textContent).toBe("3");await act(c,"like",{id:otherPost.id});expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({postId:otherPost.id,liked:false});host.innerHTML=c.render("en");expect(host.querySelector('[data-community-action="like"]')!.getAttribute("aria-pressed")).toBe("false");expect(host.querySelector('[data-community-action="like"] [data-like-count]')!.textContent).toBe("2");
 });
 it("does not fabricate reaction state after incorrect response and hides disabled capabilities",async()=>{
  const req=vi.fn().mockResolvedValueOnce(json(reactionOverview)).mockResolvedValueOnce(json({posts:[otherPost]})).mockResolvedValueOnce(json({liked:false,likeCount:99}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"like",{id:otherPost.id});const host=document.createElement("div");host.innerHTML=c.render("en");expect(host.querySelector('[data-community-action="like"]')!.getAttribute("aria-pressed")).toBe("false");expect(host.querySelector('[data-like-count]')!.textContent).toBe("2");expect(c.render("en")).toContain('data-code="invalid_response"');
  const disabled=vi.fn().mockResolvedValueOnce(json({...reactionOverview,likesEnabled:false,avatarsEnabled:false})).mockResolvedValueOnce(json({posts:[otherPost]}));vi.stubGlobal("fetch",disabled);const d=makeController();await d.start();expect(d.render("en")).not.toContain('data-community-action="like"');expect(d.render("en")).not.toContain('data-community-avatar-id=');await act(d,"like",{id:otherPost.id});expect(disabled.mock.calls).toHaveLength(2);
 });

 it("only sends allowlisted avatar IDs on explicit save, uses server confirmation and supports clearing",async()=>{
 const p={id:"22234567-89ab-4def-8123-456789abcdef",alias:"OwnerQA",official:false};const own={profile:p,own:true,following:false,blocked:false,followersCount:0,followingCount:0,posts:[]};const active={...reactionOverview,profile:p};const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json(own)).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({...active,profile:{...p,avatarId:"cat"}})).mockResolvedValueOnce(json(active));vi.stubGlobal("fetch",req);const c=new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>true,onChange:vi.fn(),onIdentityMismatch:vi.fn(),mode:"profile"});await c.start();expect(c.render("en")).not.toContain('data-community-avatar-gallery');await act(c,"profile-edit");expect(c.render("en")).toContain('data-community-avatar-gallery');expect(c.render("en")).not.toContain('type="file"');await c.submit(form("avatar-gallery","https://evil.invalid/avatar.svg","avatarId"));expect(req.mock.calls.length).toBe(3);await c.submit(form("avatar-gallery","cat","avatarId"));expect(JSON.parse(req.mock.calls[3][1].body)).toEqual({avatarId:"cat"});expect(c.render("en")).toContain('data-community-avatar-id="cat"');await c.submit(form("avatar-gallery","","avatarId"));expect(JSON.parse(req.mock.calls[4][1].body)).toEqual({avatarId:null});expect(c.render("en")).not.toContain('data-community-avatar-id="cat"');
 });
});

describe("Separate recommendation review and immediate clean member post",()=>{
 const clean={id:"clean-same-id",author:profile,text:"A clean member note",createdAt:1700000000000,own:true,reported:false,recommendationStatus:"pending",recommendationRevision:1};
 const active={...overview,recommendationReviewSplit:true,socialProfiles:true,likesEnabled:true,avatarsEnabled:true};
 function publicForm(text:string){const f=form("post",text);const checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.name="publicRecommendation";checkbox.checked=true;f.append(checkbox);return f;}
 it("publishes clean text immediately, separately announces public consent and uses stable UUID",async()=>{
  const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({post:clean,recommendationPending:true})).mockResolvedValueOnce(json({posts:[clean]}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await c.submit(publicForm(clean.text));const body=JSON.parse(req.mock.calls[2][1].body);expect(body).toMatchObject({text:clean.text,publicRecommendation:true});expect(body.clientId).toMatch(/^[a-f0-9-]{36}$/);const html=c.render("en");expect(html).toContain('data-community-notice="recommendation-pending"');expect(html).toContain('data-community-recommendation-status="pending"');expect(html).toContain(clean.text);expect(req.mock.calls[3][0]).toContain('/feed');
 });
 it("capacity failure never pretends member post is held, and explicit revoke retains the same ID",async()=>{
  const pending={...clean,recommendationStatus:"not_queued"};const none={...clean,recommendationStatus:"none",recommendationRevision:2};const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[clean]})).mockResolvedValueOnce(json({post:none,recommendationPending:false})).mockResolvedValueOnce(json({post:pending,recommendationPending:false,recommendationError:"rate_limited"})).mockResolvedValueOnce(json({posts:[pending]}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"recommendation-revoke",{id:clean.id});await act(c,"recommendation-revoke-confirm",{id:clean.id});expect(JSON.parse(req.mock.calls[2][1].body)).toEqual({postId:clean.id,publicRecommendation:false});expect(c.render("en")).toContain('data-community-notice="recommendation-revoked"');expect(c.render("en")).toContain(clean.text);await c.submit(publicForm(clean.text));expect(c.render("en")).toContain('data-community-notice="recommendation-not-queued"');expect(c.render("en")).toContain('data-community-recommendation-status="not_queued"');
 });
 it("uses separate admin review path and exact recommendation decision, never full-post approval",async()=>{
  const admin={...active,profile:null,canManageOfficial:true};const item={...clean,own:false,scope:"recommendation",status:"pending",reason:null,revision:1,signals:[],publicRecommendation:true};const req=vi.fn().mockResolvedValueOnce(json(admin)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({reports:[]})).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({items:[]})).mockResolvedValueOnce(json({items:[item]})).mockResolvedValueOnce(json({ok:true,post:clean,recommendationPending:false})).mockResolvedValueOnce(json({items:[]}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"tab",{tab:"admin"});expect(req.mock.calls.length).toBe(5);await act(c,"recommendation-review-open");expect(req.mock.calls[5][0]).toContain('/moderation/queue?recommendations=1');expect(c.render("ru")).toContain('data-community-recommendation-item');await act(c,"recommendation-approve",{id:clean.id});await act(c,"recommendation-approve-confirm",{id:clean.id});expect(JSON.parse(req.mock.calls[6][1].body)).toEqual({recommendationDecision:"approve",revision:1});expect(c.render("en")).toContain('data-community-notice="recommendation-approved"');
 });
 it("old backend remains backward compatible with old request schema and whole-post pending",async()=>{
  const item={...heldItem,author:profile,publicRecommendation:true};const req=vi.fn().mockResolvedValueOnce(json(overview)).mockResolvedValueOnce(json({posts:[]})).mockResolvedValueOnce(json({pending:item},202)).mockResolvedValueOnce(json({items:[item]}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();await c.submit(publicForm(clean.text));expect(JSON.parse(req.mock.calls[2][1].body)).toEqual({text:clean.text,publicRecommendation:true});expect(c.render("en")).toContain('data-community-notice="pending"');expect(c.render("en")).not.toContain('data-community-recommendation-review');
 });
});

describe("Comments controller explicit lazy requests and idempotent retry",()=>{
 const author={id:"11111111-1111-4111-8111-111111111111",alias:"Other",official:false};
 const learner={id:"22222222-2222-4222-8222-222222222222",alias:"Learner",official:false};
 const postId="33333333-3333-4333-8333-333333333333",commentId="44444444-4444-4444-8444-444444444444";
 const post={id:postId,author,text:"Study note",createdAt:1700000000000,own:false,reported:false,commentCount:0};
 const active={...overview,profile:learner,commentsEnabled:true,socialProfiles:true,avatarsEnabled:true};
 const comment={id:commentId,postId,author:learner,text:"A new comment",createdAt:1700000001000,own:true,reported:false};
 it("makes no comments request until open; retry reuses clientId and real count; clear on close",async()=>{
  const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[post]})).mockResolvedValueOnce(json({comments:[],commentCount:0,nextCursor:null})).mockRejectedValueOnce(new TypeError("network" )).mockResolvedValueOnce(json({comment,commentCount:1})).mockResolvedValueOnce(json({comments:[comment],commentCount:1,nextCursor:null}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();expect(req.mock.calls.length).toBe(2);expect(c.render("en")).toContain("data-community-comment-toggle");expect(c.render("en")).not.toContain('data-community-form="comment"');await act(c,"comments-open",{postId});expect(req.mock.calls[2][0]).toContain('/discover?comments='+postId);const f=form("comment",comment.text,"comment");f.dataset.postId=postId;await c.submit(f);const first=JSON.parse(req.mock.calls[3][1].body);expect(first).toMatchObject({postId,comment:comment.text});expect(first.clientId).toMatch(/^[a-f0-9-]{36}$/);await c.submit(f);const second=JSON.parse(req.mock.calls[4][1].body);expect(second).toEqual(first);expect(c.render("en")).toContain(comment.text);expect(c.render("en")).toContain("Comments · 1");await act(c,"comments-close",{postId});expect(c.render("en")).not.toContain('data-community-form="comment"');
 });
 it("disabled and forged post IDs never request comments",async()=>{
  const req=vi.fn().mockResolvedValueOnce(json({...active,commentsEnabled:false})).mockResolvedValueOnce(json({posts:[post]}));vi.stubGlobal("fetch",req);const c=makeController();await c.start();expect(c.render("en")).not.toContain('data-community-comment-toggle');await act(c,"comments-open",{postId});const f=form("comment","Forged","comment");f.dataset.postId=postId;await c.submit(f);expect(req.mock.calls.length).toBe(2);
 });
});

describe("Threaded replies controller",()=>{
 const uid=(n:number)=>"00000000-0000-4000-8000-"+n.toString(16).padStart(12,"0");
 const postId=uid(300),rootId=uid(301),childId=uid(302),newId=uid(303),otherRoot=uid(304),author={id:uid(310),alias:"Visitor",official:false},learner={id:uid(311),alias:"Learner",official:false};
 const active={...overview,profile:learner,commentsEnabled:true,threadedReplies:true,socialProfiles:true};
 const post={id:postId,author,text:"Thread study note",createdAt:1700000000000,own:false,reported:false,commentCount:2};
 const root={id:rootId,postId,author,text:"Root comment",createdAt:1700000001000,own:false,reported:false,replyCount:1};
 const child={id:childId,postId,author:learner,text:"Visible child",createdAt:1700000002000,own:true,reported:false,replyToId:rootId};
 const added={...child,id:newId,text:"A reply to the child",createdAt:1700000003000};
 const roots=(replyCount=1,commentCount=2)=>({comments:[{...root,replyCount}],commentCount,nextCursor:null});
 const replies=(comments=[child],replyCount=1,commentCount=2,nextCursor:string|null=null)=>({comments,replyCount,commentCount,rootId,nextCursor});
 const start=()=>[json(active),json({posts:[post]}),json(roots())];
 const params={postId,commentId:rootId,rootId},childParams={postId,commentId:childId,rootId};
 function composer(text:string){const f=form("comment",text,"comment");f.dataset.postId=postId;return f;}
 function view(c:CommunityController){const box=document.createElement("div");box.innerHTML=c.render("en");return box;}
 it("loads root-only on demand, child branch only on expand, sends actual child target and validates canonical root with idempotent retry",async()=>{
  const req=vi.fn().mockResolvedValueOnce(start()[0]).mockResolvedValueOnce(start()[1]).mockResolvedValueOnce(start()[2]).mockResolvedValueOnce(json(replies())).mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(json({comment:added,commentCount:3})).mockResolvedValueOnce(json(roots(2,3))).mockResolvedValueOnce(json(replies([added,child],2,3)));
  vi.stubGlobal("fetch",req);const c=makeController();await c.start();expect(req).toHaveBeenCalledTimes(2);
  await act(c,"comments-open",{postId});expect(req.mock.calls[2][0]).toContain("comments="+postId+"&threaded=1");
  expect(view(c).querySelectorAll("[data-community-comment]")).toHaveLength(1);expect(req).toHaveBeenCalledTimes(3);
  await act(c,"comment-replies-open",params);expect(req.mock.calls[3][0]).toContain("parentCommentId="+rootId);expect(view(c).querySelectorAll("[data-community-replies] [data-community-comment]")).toHaveLength(1);
  await act(c,"comment-reply",childParams);expect(view(c).querySelector("[data-community-replying-to]")?.textContent).toContain(learner.alias);
  const f=composer(added.text);await c.submit(f);const first=JSON.parse(req.mock.calls[4][1].body);expect(first).toMatchObject({postId,comment:added.text,replyToId:childId});
  await act(c,"comment-reply",childParams);await c.submit(f);expect(JSON.parse(req.mock.calls[5][1].body)).toEqual(first);
  expect(req.mock.calls[6][0]).toContain("&threaded=1");expect(req.mock.calls[7][0]).toContain("parentCommentId="+rootId);
  const html=view(c);expect(html.querySelectorAll("[data-community-replies] [data-community-comment]")).toHaveLength(2);expect(html.querySelector("[data-community-replying-to]")).toBeNull();expect(html.querySelector<HTMLTextAreaElement>("textarea[name=comment]")?.value).toBe("");expect(html.querySelector("[data-community-comment-toggle]")?.textContent).toContain("3");
 });
 it("keeps typed draft on reply cancellation, rejects forged/hidden child targets and uses flat API when capability absent",async()=>{
  const req=vi.fn().mockResolvedValueOnce(start()[0]).mockResolvedValueOnce(start()[1]).mockResolvedValueOnce(start()[2]).mockResolvedValueOnce(json(replies()));
  vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"comments-open",{postId});
  await act(c,"comment-reply",childParams);expect(view(c).querySelector("[data-community-replying-to]")).toBeNull();
  await act(c,"comment-replies-open",params);await act(c,"comment-reply",childParams);
  const f=composer("Keep my draft");c.setField(f.querySelector("input")!);
  await act(c,"comment-reply-cancel",childParams);expect(view(c).querySelector("[data-community-replying-to]")).toBeNull();expect(view(c).querySelector<HTMLTextAreaElement>("textarea[name=comment]")?.value).toBe("Keep my draft");
  await act(c,"comment-reply",childParams);await act(c,"comment-replies-close",params);expect(view(c).querySelector("[data-community-replying-to]")).toBeNull();expect(c.render("en")).not.toContain(child.text);expect(view(c).querySelector<HTMLTextAreaElement>("textarea[name=comment]")?.value).toBe("Keep my draft");
  await act(c,"comment-reply",{postId,commentId:rootId,rootId:otherRoot});expect(view(c).querySelector("[data-community-replying-to]")).toBeNull();expect(req).toHaveBeenCalledTimes(4);
  const legacy=vi.fn().mockResolvedValueOnce(json({...active,threadedReplies:false})).mockResolvedValueOnce(json({posts:[post]})).mockResolvedValueOnce(json({comments:[child,root],commentCount:2,nextCursor:null}));vi.stubGlobal("fetch",legacy);const old=makeController();await old.start();await act(old,"comments-open",{postId});expect(legacy.mock.calls[2][0]).not.toContain("threaded=1");expect(view(old).querySelector("[data-community-action=comment-reply]")).toBeNull();expect(view(old).querySelectorAll("[data-community-comment]")).toHaveLength(2);
 });
 it("opens another page of child replies using exact cursor, reports visible child and refreshes the branch",async()=>{
  const visitorChild={...child,author,own:false},older={...visitorChild,id:newId,text:"Older reply",createdAt:1700000001500};
  const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[{...post,commentCount:3}]})).mockResolvedValueOnce(json(roots(2,3))).mockResolvedValueOnce(json(replies([visitorChild],2,3,childId))).mockResolvedValueOnce(json(replies([older],2,3))).mockResolvedValueOnce(json({ok:true})).mockResolvedValueOnce(json(roots(2,3))).mockResolvedValueOnce(json(replies([{...visitorChild,reported:true},older],2,3)));
  vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"comments-open",{postId});await act(c,"comment-replies-open",params);await act(c,"comment-replies-more",params);
  expect(req.mock.calls[4][0]).toContain("parentCommentId="+rootId+"&before="+childId);expect(view(c).querySelectorAll("[data-community-replies] [data-community-comment]")).toHaveLength(2);
  await act(c,"comment-report",childParams);const rf=form("comment-report","spam","reason");rf.dataset.postId=postId;rf.dataset.commentId=childId;await c.submit(rf);expect(JSON.parse(req.mock.calls[5][1].body)).toEqual({commentId:childId,reason:"spam"});expect(view(c).querySelector(`[data-community-comment][data-comment-id="${childId}"] [data-community-comment-reported]`)).not.toBeNull();
 });
 it("keeps a pending reply outside published count and rejects incorrect canonical parent in mutation response",async()=>{
  const pending={...added,status:"pending",revision:1,signals:[],own:undefined,reported:undefined};
  const req=vi.fn().mockResolvedValueOnce(start()[0]).mockResolvedValueOnce(start()[1]).mockResolvedValueOnce(start()[2]).mockResolvedValueOnce(json({comment:{...added,replyToId:otherRoot},commentCount:3})).mockResolvedValueOnce(json({pending,commentCount:2},202)).mockResolvedValueOnce(json(roots())).mockResolvedValueOnce(json(replies()));
  vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"comments-open",{postId});await act(c,"comment-reply",params);const f=composer(added.text);await c.submit(f);expect(view(c).querySelector("[data-community-replying-to]")).not.toBeNull();expect(view(c).querySelector("[data-community-comment-toggle]")?.textContent).toContain("2");
  await c.submit(f);expect(view(c).querySelector("[data-community-comment-pending]")).not.toBeNull();expect(view(c).querySelector("[data-community-comment-toggle]")?.textContent).toContain("2");expect(c.render("en")).not.toContain(added.text);
 });
 it("deletes only an owned child, then refreshes real count; deleting owned root removes thread and reply target",async()=>{
  const ownRoot={...root,author:learner,own:true},page={comments:[ownRoot],commentCount:2,nextCursor:null};
  const req=vi.fn().mockResolvedValueOnce(json(active)).mockResolvedValueOnce(json({posts:[post]})).mockResolvedValueOnce(json(page)).mockResolvedValueOnce(json(replies())).mockResolvedValueOnce(json({ok:true,commentCount:1})).mockResolvedValueOnce(json({comments:[{...ownRoot,replyCount:0}],commentCount:1,nextCursor:null})).mockResolvedValueOnce(json(replies([],0,1))).mockResolvedValueOnce(json({ok:true,commentCount:0})).mockResolvedValueOnce(json({comments:[],commentCount:0,nextCursor:null}));
  vi.stubGlobal("fetch",req);const c=makeController();await c.start();await act(c,"comments-open",{postId});await act(c,"comment-replies-open",params);
  await act(c,"comment-delete",childParams);await act(c,"comment-delete-confirm",childParams);expect(JSON.parse(req.mock.calls[4][1].body)).toEqual({postId,commentId:childId,delete:true});expect(c.render("en")).not.toContain(child.text);
  await act(c,"comment-reply",params);await act(c,"comment-delete",params);expect(view(c).querySelector(".community-comment-confirm")?.textContent).toContain("all its replies");await act(c,"comment-delete-confirm",params);expect(JSON.parse(req.mock.calls[7][1].body)).toEqual({postId,commentId:rootId,delete:true});expect(view(c).querySelectorAll("[data-community-comment]")).toHaveLength(0);expect(view(c).querySelector("[data-community-replying-to]")).toBeNull();
 });
 it("drops delayed child response on account invalidation, never leaking stale content",async()=>{
  let release!:(r:Response)=>void;const held=new Promise<Response>(resolve=>{release=resolve;});
  const req=vi.fn().mockResolvedValueOnce(start()[0]).mockResolvedValueOnce(start()[1]).mockResolvedValueOnce(start()[2]).mockReturnValueOnce(held);
  vi.stubGlobal("fetch",req);let current=true;const changed=vi.fn(),c=new CommunityController({baseUrl:"http://localhost",accountId:"account-A",isCurrent:()=>current,onChange:changed,onIdentityMismatch:vi.fn()});
  await c.start();await act(c,"comments-open",{postId});const work=act(c,"comment-replies-open",params);await vi.waitFor(()=>expect(req).toHaveBeenCalledTimes(4));
  current=false;c.dispose();const before=changed.mock.calls.length;release(json(replies()));await work;expect(changed).toHaveBeenCalledTimes(before);expect(c.render("en")).not.toContain(child.text);expect(req.mock.calls[3][1].signal.aborted).toBe(true);
 });
});
