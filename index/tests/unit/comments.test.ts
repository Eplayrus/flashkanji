import {describe,expect,it} from "vitest";
import {commentOf,commentPageOf,threadedCommentPageOf,replyPageOf,renderComments,renderCommentsToggle,type CommentDto} from "../../src/features/community/comments";
const uid=(n:number)=>"00000000-0000-4000-8000-"+n.toString(16).padStart(12,"0");
const POST=uid(1),OTHER=uid(2),AUTHOR=uid(3);
const dto=(n=10,extra:Partial<CommentDto>={}):CommentDto=>({id:uid(n),postId:POST,author:{id:AUTHOR,alias:"Aster",official:false,avatarId:"moon"},text:"Helpful note",createdAt:1700000000000-n,own:false,reported:false,...extra});
const parse=(html:string)=>{const box=document.createElement("div");box.innerHTML=html;return box;};
describe("community comment DTO",()=>{
 it("validates exact post identity, UUIDv4, actual booleans and public gallery avatar",()=>{
  expect(commentOf(dto(),POST)).toEqual(dto());
  for(const item of [{...dto(),postId:OTHER},{...dto(),id:"not-uuid"},{...dto(),own:1},{...dto(),reported:"false"},{...dto(),text:""},{...dto(),text:"字".repeat(281)},{...dto(),text:"bad\u0000"},{...dto(),createdAt:NaN},{...dto(),createdAt:8640000000000001},{...dto(),author:{...dto().author,alias:"x".repeat(25)}},{...dto(),author:{...dto().author,avatarId:"https://evil.test/image"}},{...dto(),author:{...dto().author,id:AUTHOR,official:true}},{...dto(),author:{id:"eva",alias:"Eva",official:false}}])expect(commentOf(item,POST)).toBeNull();
  expect(commentOf(dto(10,{text:"😀".repeat(280)}),POST)?.text).toBe("😀".repeat(280));
  expect(commentOf({...dto(),author:{id:"eva",alias:"Eva",official:true}},POST)?.author.id).toBe("eva");
  expect(commentOf({...dto(),author:{id:AUTHOR,alias:"Aster",official:false,avatarId:null}},POST)?.author.avatarId).toBeUndefined();
 });
 it("accepts only bounded authoritative pages with unique newest-first rows and last-row cursor",()=>{
  const comments=[dto(10),dto(11)],good={comments,commentCount:5,nextCursor:comments[1].id};
  expect(commentPageOf(good,POST)).toEqual(good);
  expect(commentPageOf({comments:[],commentCount:0,nextCursor:null},POST)).not.toBeNull();
  for(const value of [{...good,commentCount:301},{...good,commentCount:-1},{...good,commentCount:1},{...good,commentCount:"5"},{...good,commentCount:2.5},{...good,nextCursor:OTHER},{...good,nextCursor:"../bad"},{...good,comments:[dto(10),dto(10)]},{...good,comments:[dto(11),dto(10)]},{...good,comments:[dto(10),dto(11,{postId:OTHER})]},{...good,comments:Array.from({length:21},(_,i)=>dto(i+10)),commentCount:21},{comments:[],commentCount:10,nextCursor:uid(10)},{comments:[{...dto(),status:"pending",own:undefined}],commentCount:1,nextCursor:null}])expect(commentPageOf(value,POST)).toBeNull();
 });
});
describe("community discussion rendering",()=>{
 it("uses accessible real counts, correct IDs, explicit composer and no media fields in both locales",()=>{
  const first=dto(),other=dto(11,{own:true}),page={comments:[first,other],commentCount:8,nextCursor:other.id};
  for(const language of ["ru","en"] as const){
   const toggle=parse(renderCommentsToggle(POST,8,false,language)).querySelector("button")!;
   expect(toggle.getAttribute("aria-expanded")).toBe("false");expect(toggle.dataset.communityAction).toBe("comments-open");expect(toggle.textContent).toContain("8");
   const pane=parse(renderComments(POST,{page,draft:"字😀",pending:true},language));
   expect(pane.querySelector(".community-comments-head h3")?.textContent).toContain("8");
   expect(pane.querySelectorAll("[data-community-comment]")).toHaveLength(2);
   expect(pane.querySelector("[data-community-comment-pending]")).not.toBeNull();
   expect(pane.querySelector(".community-comments-order")?.textContent).toBe(language==="ru"?"Сначала новые":"Newest first");
   const form=pane.querySelector<HTMLFormElement>("form[data-community-form=comment]")!;
   expect(form.dataset.postId).toBe(POST);expect(new FormData(form).get("comment")).toBe("字😀");
   expect(form.querySelector("[data-community-comment-count]")?.textContent).toBe("2/280");
   expect(form.querySelector("button[type=submit]")?.textContent).toBe(language==="ru"?"Отправить":"Send");
   expect(pane.querySelector("input[type=file],input[type=url],a[href]")).toBeNull();
   expect(pane.querySelector("img")?.getAttribute("src")).toBe("/assets/community/avatars/moon.svg");
   expect(pane.querySelector('[data-community-action="comments-more"]')).not.toBeNull();
   expect(pane.querySelector(`[data-community-action="comment-delete"][data-comment-id="${other.id}"]`)).not.toBeNull();
   expect(pane.querySelector(`[data-community-action="comment-report"][data-comment-id="${first.id}"]`)).not.toBeNull();
  }
  expect(renderCommentsToggle("bad",2,false,"en")).toBe("");expect(renderCommentsToggle(POST,-1,false,"en")).toBe("");
  expect(parse(renderCommentsToggle(POST,8,true,"en")).querySelector("button")?.dataset.communityAction).toBe("comments-close");
 });
 it("escapes all rendered author/draft/comment text; does not show invalid DTOs, links or remote images",()=>{
  const c=dto(10,{author:{id:AUTHOR,alias:"<img>",official:false},text:'<img src=x onerror=alert(1)> <a href="https://evil.test">link</a>'});
  const html=parse(renderComments(POST,{page:{comments:[c,{...dto(),id:'"><script>'}],commentCount:1,nextCursor:null},draft:"</textarea><script>alert(1)</script>"},"en"));
  expect(html.querySelectorAll("[data-community-comment]")).toHaveLength(1);
  expect(html.querySelector("[data-community-comment] strong")?.textContent).toBe("<img>");
  expect(html.querySelector(".community-comment-text")?.textContent).toBe(c.text);
  expect(html.querySelector("textarea")?.value).toBe("</textarea><script>alert(1)</script>");
  expect(html.querySelector("img,script,a")).toBeNull();
 });
 it("shows owner deletion confirmation, report reason/cancel, reported state and honest loading/error",()=>{
  const own=dto(10,{own:true}),report=dto(11),reported=dto(12,{reported:true}),page={comments:[own,report,reported],commentCount:3,nextCursor:null};
  const html=parse(renderComments(POST,{page,reportId:report.id,reportReason:"private_info",deleteId:own.id},"en"));
  expect(html.querySelector('[data-community-action="comment-delete-confirm"]')).not.toBeNull();
  expect(html.querySelector('[data-community-action="comment-delete-cancel"]')).not.toBeNull();
  const form=html.querySelector<HTMLFormElement>("form[data-community-form=comment-report]")!;
  expect(form.dataset.commentId).toBe(report.id);expect(new FormData(form).get("reason")).toBe("private_info");expect(form.querySelector('[data-community-action="comment-report-cancel"]')).not.toBeNull();
  expect(html.querySelector(`[data-comment-id="${reported.id}"] [data-community-comment-reported]`)?.textContent).toBe("Reported");
  const error=parse(renderComments(POST,{commentCount:9,error:"<script>",loading:true,busy:true},"en"));
  expect(error.querySelector('[data-community-comments]')?.getAttribute("aria-busy")).toBe("true");expect(error.querySelector("[role=alert]")?.textContent).toContain("Could not complete");expect(error.querySelector("script")).toBeNull();
  expect(error.querySelector<HTMLTextAreaElement>("textarea")?.disabled).toBe(true);
 });
});
 
describe("one-level threaded comment display",()=>{
 const root=dto(10,{replyCount:2}),child=dto(11,{replyToId:root.id}),other=dto(12,{replyToId:root.id,own:true});
 it("strictly separates opt-in root and reply pages, validates real counts and canonical parent",()=>{
  const roots={comments:[root],commentCount:3,nextCursor:null};
  expect(threadedCommentPageOf(roots,POST)).toEqual(roots);
  expect(threadedCommentPageOf({comments:[child],commentCount:3,nextCursor:null},POST)).toBeNull();
  expect(threadedCommentPageOf({comments:[root],commentCount:2,nextCursor:null},POST)).toBeNull();
  expect(threadedCommentPageOf({comments:[dto()],commentCount:3,nextCursor:null},POST)).toBeNull();
  const replies={comments:[child,other],commentCount:3,nextCursor:null,rootId:root.id,replyCount:2};
  expect(replyPageOf(replies,POST,root.id)).toEqual(replies);
  for(const value of [{...replies,rootId:OTHER},{...replies,replyCount:1},{...replies,commentCount:1},{...replies,comments:[dto()]},{...replies,comments:[{...child,replyToId:OTHER}]},{...replies,comments:[{...child,replyCount:2}]},{...replies,comments:[{...child,replyToId:child.id}]}])expect(replyPageOf(value,POST,root.id)).toBeNull();
  expect(commentPageOf({comments:[root,child,other],commentCount:3,nextCursor:null},POST)).not.toBeNull();
 });
 it("shows compact reply controls only on opted-in roots and visible one-level children, preserves composer draft",()=>{
  const page={comments:[root],commentCount:3,nextCursor:null},threads=new Map([[root.id,{expanded:true,page:{comments:[child,other],commentCount:3,nextCursor:null,rootId:root.id,replyCount:2}}]]);
  for(const language of ["ru","en"] as const){
   const closed=parse(renderComments(POST,{threaded:true,page},language));
   expect(closed.querySelectorAll("[data-community-action=comment-reply]")).toHaveLength(1);
   expect(closed.querySelector("[data-community-action=comment-replies-open]")?.getAttribute("data-reply-count")).toBe("2");
   expect(closed.querySelector("[data-community-replies]")).toBeNull();
   const opened=parse(renderComments(POST,{threaded:true,page,threads,draft:"Keep me",replyTarget:{rootId:root.id,commentId:child.id}},language));
   expect(opened.querySelectorAll("[data-community-action=comment-reply]")).toHaveLength(3);
   expect(opened.querySelectorAll("[data-community-replies]")).toHaveLength(1);
   expect(opened.querySelectorAll("[data-community-replies] [data-community-comment]")).toHaveLength(2);
   const childReply=opened.querySelector(`[data-community-action=comment-reply][data-comment-id="${child.id}"]`) as HTMLElement;
   expect(childReply.dataset.rootId).toBe(root.id);
   expect(opened.querySelector("[data-community-replying-to]")?.textContent).toContain(child.author.alias);
   expect(opened.querySelector("[data-community-action=comment-reply-cancel]")).not.toBeNull();
   expect(opened.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Keep me");
   expect(opened.querySelector("[data-community-action=comment-replies-close]")?.getAttribute("aria-expanded")).toBe("true");
  }
  const stale=parse(renderComments(POST,{threaded:true,page,replyTarget:{rootId:root.id,commentId:child.id},draft:"Safe"}, "en"));
  expect(stale.querySelector("[data-community-replying-to]")).toBeNull();expect(stale.querySelector("textarea")?.value).toBe("Safe");
  const legacy=parse(renderComments(POST,{page:{comments:[root,child],commentCount:3,nextCursor:null},threads,replyTarget:{rootId:root.id,commentId:child.id}},"en"));
  expect(legacy.querySelector("[data-community-action=comment-reply]")).toBeNull();expect(legacy.querySelectorAll("[data-community-comment]")).toHaveLength(2);
 });
 it("makes root deletion cascade explicit while child deletion stays single",()=>{
  const owned={...root,own:true},page={comments:[owned],commentCount:3,nextCursor:null};
  const threads=new Map([[root.id,{expanded:true,page:{comments:[child,other],commentCount:3,nextCursor:null,rootId:root.id,replyCount:2}}]]);
  const rootConfirm=parse(renderComments(POST,{threaded:true,page,threads,deleteId:root.id},"en"));
  expect(rootConfirm.querySelector(".community-comment-confirm")?.textContent).toContain("all its replies? Visible replies: 2");
  const childConfirm=parse(renderComments(POST,{threaded:true,page,threads,deleteId:other.id},"en"));
  expect(childConfirm.querySelector(".community-comment-confirm")?.textContent).toContain("Delete this comment?");
  expect(childConfirm.querySelector(".community-comment-confirm")?.textContent).not.toContain("all its replies");
 });
});
