import "./comments.css";
import {galleryAvatarMarkup,validGalleryAvatarId,type GalleryAvatarId} from "./avatarGallery";

export type CommentLanguage="ru"|"en";
export const commentReportReasons=["spam","abuse","private_info","other"] as const;
export type CommentReportReason=typeof commentReportReasons[number];
export type CommentDto={id:string;postId:string;author:{id:string;alias:string;official:boolean;avatarId?:GalleryAvatarId};text:string;createdAt:number;own:boolean;reported:boolean;replyToId?:string;replyCount?:number};
export type CommentPage={comments:CommentDto[];commentCount:number;nextCursor:string|null};
export type ReplyPage=CommentPage&{rootId:string;replyCount:number};
export type ReplyThreadState={expanded:boolean;page?:ReplyPage|null;loading?:boolean;error?:string|null};
export type ReplyTarget={commentId:string;rootId:string};
export type CommentOptions={page?:CommentPage|null;commentCount?:number;draft?:string;loading?:boolean;busy?:boolean;error?:string|null;reportId?:string|null;reportReason?:CommentReportReason;deleteId?:string|null;pending?:boolean;avatarsEnabled?:boolean;threaded?:boolean;threads?:ReadonlyMap<string,ReplyThreadState>;replyTarget?:ReplyTarget|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const maxComment=280,maxPage=20,maxCount=300;
const id=(value:unknown):value is string=>typeof value==="string"&&uuid.test(value);
const record=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0&&value<=maxCount;
const safeText=(value:unknown,max:number):value is string=>typeof value==="string"&&value.trim().length>0&&[...value].length<=max&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(value);
const escape=(value:unknown)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const pick=(language:CommentLanguage,ru:string,en:string)=>language==="ru"?ru:en;
export function commentOf(value:unknown,postId:string):CommentDto|null{
 const r=record(value),a=record(r?.author);
 if(!r||!a||!id(postId)||!id(r.id)||r.postId!==postId||
  !(id(a.id)||a.id==="eva")||typeof a.official!=="boolean"||(a.id==="eva")!==a.official||
  !safeText(a.alias,24)||!safeText(r.text,maxComment)||typeof r.createdAt!=="number"||
  !Number.isSafeInteger(r.createdAt)||r.createdAt<0||!Number.isFinite(new Date(r.createdAt).getTime())||
  typeof r.own!=="boolean"||typeof r.reported!=="boolean")return null;
 const avatarId=validGalleryAvatarId(a.avatarId);
 if(a.avatarId!==undefined&&a.avatarId!==null&&!avatarId)return null;
 if(r.replyToId!==undefined&&(!id(r.replyToId)||r.replyToId===r.id||r.replyCount!==undefined))return null;
 if(r.replyCount!==undefined&&!count(r.replyCount))return null;
 return {id:r.id,postId,author:{id:a.id,alias:a.alias,official:a.official,...(avatarId?{avatarId}:{})},text:r.text,createdAt:r.createdAt,own:r.own,reported:r.reported,...(id(r.replyToId)?{replyToId:r.replyToId}:{}),...(count(r.replyCount)?{replyCount:r.replyCount}:{})};
}
/** Only the server's bounded page projection; never derive public counts from local rows. */
export function commentPageOf(value:unknown,postId:string):CommentPage|null{
 const r=record(value);if(!r||!id(postId)||!Array.isArray(r.comments)||r.comments.length>maxPage||!count(r.commentCount)||
    !(r.nextCursor===null||id(r.nextCursor)))return null;
 const comments=r.comments.map(item=>commentOf(item,postId));
 if(comments.some(c=>c===null)||new Set(comments.map(c=>c?.id)).size!==comments.length||r.commentCount<comments.length||comments.some((c,i)=>i>0&&c!.createdAt>comments[i-1]!.createdAt))return null;
 if(r.nextCursor!==null&&(!comments.length||r.nextCursor!==comments[comments.length-1]?.id))return null;
 return {comments:comments as CommentDto[],commentCount:r.commentCount,nextCursor:r.nextCursor as string|null};
}
/** The new opt-in representation is roots-only; legacy flat pages remain accepted separately. */
export function threadedCommentPageOf(value:unknown,postId:string):CommentPage|null{
 const page=commentPageOf(value,postId);
 if(!page||page.comments.some(c=>c.replyToId!==undefined||!count(c.replyCount))||
   page.comments.reduce((n,c)=>n+1+c.replyCount!,0)>page.commentCount)return null;
 return page;
}
export function replyPageOf(value:unknown,postId:string,rootId:string):ReplyPage|null{
 const page=commentPageOf(value,postId),r=record(value);
 if(!page||!r||!id(rootId)||r.rootId!==rootId||!count(r.replyCount)||r.replyCount>page.commentCount||
   page.comments.length>r.replyCount||page.comments.some(c=>c.replyToId!==rootId||c.replyCount!==undefined||c.id===rootId))return null;
 return {...page,rootId,replyCount:r.replyCount};
}
function labelCount(n:number,language:CommentLanguage){return pick(language,`Комментарии · ${n}`,`Comments · ${n}`);}
function action(name:string,label:string,postId:string,commentId="",disabled=false,extra=""){
 return `<button class="btn ghost community-comment-action" type="button" data-community-action="${escape(name)}" data-post-id="${escape(postId)}"${commentId?` data-comment-id="${escape(commentId)}"`:""}${disabled?" disabled":""}${extra}>${escape(label)}</button>`;
}
export function renderCommentsToggle(postId:string,commentCount:number,opened:boolean,language:CommentLanguage):string{
 if(!id(postId)||!count(commentCount))return "";
 return `<button class="btn ghost community-comment-toggle" type="button" data-community-action="${opened?"comments-close":"comments-open"}" data-post-id="${postId}" data-community-comment-toggle aria-expanded="${opened}" aria-controls="community-comments-${postId}">${escape(labelCount(commentCount,language))}</button>`;
}
function timestamp(createdAt:number,language:CommentLanguage):string{
 return new Intl.DateTimeFormat(language==="ru"?"ru-RU":"en",{dateStyle:"medium",timeStyle:"short"}).format(new Date(createdAt));
}
function reasonLabel(reason:CommentReportReason,language:CommentLanguage):string{
 const labels:Record<CommentReportReason,[string,string]>={spam:["Спам","Spam"],abuse:["Оскорбления или угрозы","Abuse or threats"],private_info:["Личные данные","Private information"],other:["Другая причина","Other"]};
 return labels[reason][language==="ru"?0:1];
}
function errorLabel(error:string,language:CommentLanguage):string{
 const labels:Record<string,[string,string]>={
  rate_limited:["Слишком много запросов. Попробуйте позже.","Too many requests. Try again later."],
  invalid_comment:["Введите комментарий от 1 до 280 символов без ссылок.","Write a comment of 1–280 characters without links."],
  not_found:["Обсуждение больше недоступно.","This discussion is no longer available."],
  client_id_conflict:["Не удалось сохранить комментарий. Обновите обсуждение перед повтором.","Could not save the comment. Refresh the discussion before retrying."],
  comment_limit:["Достигнут предел комментариев.","The comment limit has been reached."]
 };
 return (labels[error]||["Не удалось выполнить действие. Попробуйте ещё раз.","Could not complete the action. Try again."])[language==="ru"?0:1];
}
function authorMarkup(comment:CommentDto,language:CommentLanguage,avatarsEnabled:boolean):string{
 const a=comment.author;
 const avatar=a.official&&a.id==="eva"?'<span class="community-avatar official" aria-hidden="true"><img src="/assets/brand/eva-mentor.webp" loading="lazy" decoding="async" alt=""></span>':galleryAvatarMarkup(avatarsEnabled?a.avatarId:undefined,a.alias);
 return `<span class="community-comment-author">${avatar}<span><strong>${escape(a.alias)}</strong>${a.official?` <span class="community-official" data-community-official="true">${escape(pick(language,"Официальная Ева","Official Eva"))}</span>`:""}</span></span>`;
}
function renderComment(c:CommentDto,options:CommentOptions,language:CommentLanguage):string{
 const postId=c.postId,commentId=c.id,disabled=Boolean(options.busy);
 const rootId=c.replyToId||c.id;
 const replyAction=options.threaded?action("comment-reply",pick(language,"Ответить","Reply"),postId,commentId,disabled,` data-root-id="${rootId}" aria-label="${escape(pick(language,`Ответить: ${c.author.alias}`,`Reply to ${c.author.alias}`))}" aria-controls="community-comment-compose-${postId}"`):"";
 const reportId=options.reportId===commentId&&!c.own&&!c.reported;
 const deleteId=options.deleteId===commentId&&c.own;
 const reason=commentReportReasons.includes(options.reportReason as CommentReportReason)?options.reportReason!:"spam";
 return `<article class="community-comment${options.threaded&&c.replyToId?" community-comment-reply":""}" data-community-comment data-comment-id="${commentId}"${options.threaded?` data-root-id="${rootId}"${c.replyToId?` data-reply-to-id="${c.replyToId}"`:""}`:""}>
 <div class="community-comment-head">${authorMarkup(c,language,options.avatarsEnabled!==false)}<time datetime="${new Date(c.createdAt).toISOString()}">${escape(timestamp(c.createdAt,language))}</time></div>
 <p class="community-comment-text">${escape(c.text)}</p>
 ${deleteId?`<div class="community-comment-confirm" role="group"><p>${escape(options.threaded&&!c.replyToId?pick(language,`Удалить этот комментарий и все ответы? Видимых ответов: ${c.replyCount??0}.`,`Delete this comment and all its replies? Visible replies: ${c.replyCount??0}.`):pick(language,"Удалить этот комментарий?","Delete this comment?"))}</p>${action("comment-delete-confirm",pick(language,"Удалить","Delete"),postId,commentId,disabled)}${action("comment-delete-cancel",pick(language,"Отмена","Cancel"),postId,commentId,disabled)}</div>`:reportId?`<form class="community-form community-comment-report" data-community-form="comment-report" data-post-id="${postId}" data-comment-id="${commentId}"><label>${escape(pick(language,"Причина жалобы","Report reason"))}<select name="reason"${disabled?" disabled":""}>${commentReportReasons.map(r=>`<option value="${r}"${r===reason?" selected":""}>${escape(reasonLabel(r,language))}</option>`).join("")}</select></label><div class="community-comment-actions"><button class="btn primary" type="submit"${disabled?" disabled":""}>${escape(pick(language,"Отправить жалобу","Send report"))}</button>${action("comment-report-cancel",pick(language,"Отмена","Cancel"),postId,commentId,disabled)}</div></form>`:`<div class="community-comment-actions">${replyAction}${c.own?action("comment-delete",pick(language,"Удалить","Delete"),postId,commentId,disabled):c.reported?`<small data-community-comment-reported>${escape(pick(language,"Жалоба отправлена","Reported"))}</small>`:action("comment-report",pick(language,"Пожаловаться","Report"),postId,commentId,disabled)}</div>`}
 </article>`;
}
function visibleReplies(root:CommentDto,options:CommentOptions):CommentDto[]{
 const branch=options.threads?.get(root.id),page=branch?.page;
 if(!branch?.expanded||!page||page.rootId!==root.id)return [];
 return page.comments.slice(0,maxCount).map(c=>commentOf(c,root.postId)).filter((c):c is CommentDto=>c!==null&&c.replyToId===root.id);
}
function renderThread(root:CommentDto,options:CommentOptions,language:CommentLanguage):string{
 const branch=options.threads?.get(root.id),expanded=branch?.expanded===true;
 const replyCount=count(branch?.page?.replyCount)&&branch?.page?.rootId===root.id?branch.page.replyCount:root.replyCount;
 const children=visibleReplies(root,options),disabled=Boolean(options.busy);
 const toggle=typeof replyCount==="number"&&(replyCount>0||expanded)?action(expanded?"comment-replies-close":"comment-replies-open",pick(language,`${expanded?"Скрыть":"Ответы"} · ${replyCount}`,`${expanded?"Hide replies":"Replies"} · ${replyCount}`),root.postId,root.id,disabled,` data-root-id="${root.id}" data-reply-count="${replyCount}" aria-expanded="${expanded}" aria-controls="community-replies-${root.id}"`):"";
 return `<div class="community-comment-thread" data-community-comment-thread data-root-id="${root.id}">${renderComment(root,options,language)}${toggle?`<div class="community-reply-toggle">${toggle}</div>`:""}${expanded?`<section class="community-replies" id="community-replies-${root.id}" data-community-replies data-root-id="${root.id}" aria-label="${escape(pick(language,"Ответы","Replies"))}" aria-busy="${Boolean(branch?.loading)}">
 ${branch?.loading?`<p class="community-comment-status" role="status">${escape(pick(language,"Загрузка ответов…","Loading replies…"))}</p>`:""}
 ${branch?.error?`<div class="community-comment-status" role="alert"><p>${escape(errorLabel(branch.error,language))}</p>${action("comment-replies-more",pick(language,"Повторить","Retry"),root.postId,root.id,disabled,` data-root-id="${root.id}"`)}</div>`:""}
 ${children.length?children.map(c=>renderComment(c,options,language)).join(""):branch?.page&&!branch.loading&&!branch.error?`<p class="community-comment-status">${escape(pick(language,"Пока нет ответов.","No replies yet."))}</p>`:""}
 ${id(branch?.page?.nextCursor)?action("comment-replies-more",pick(language,"Ещё ответы","Load more replies"),root.postId,root.id,disabled||Boolean(branch?.loading),` data-root-id="${root.id}"`):""}
 </section>`:""}</div>`;
}
/** Render-only pane; caller owns drafts, request state and idempotent API mutation. */
export function renderComments(postId:string,options:CommentOptions,language:CommentLanguage):string{
 if(!id(postId))return "";
 const page=options.page,total=count(page?.commentCount)?page!.commentCount:count(options.commentCount)?options.commentCount:undefined;
 const draft=String(options.draft||""),disabled=Boolean(options.busy),comments=(page?.comments||[]).slice(0,maxCount).map(c=>commentOf(c,postId)).filter((c):c is CommentDto=>c!==null&&(!options.threaded||c.replyToId===undefined));
 const root=options.threaded?comments.find(c=>c.id===options.replyTarget?.rootId):undefined;
 const target=root?[root,...visibleReplies(root,options)].find(c=>c.id===options.replyTarget?.commentId):undefined;
 return `<section class="community-comments" data-community-comments data-post-id="${postId}" id="community-comments-${postId}" aria-label="${escape(pick(language,"Обсуждение","Discussion"))}" aria-busy="${Boolean(options.loading)}">
 <header class="community-comments-head"><h3>${escape(total===undefined?pick(language,"Комментарии","Comments"):labelCount(total,language))}</h3>${action("comments-close",pick(language,"Закрыть","Close"),postId,"",disabled)}</header>
 ${options.loading?`<p class="community-comment-status" role="status">${escape(pick(language,"Загрузка комментариев…","Loading comments…"))}</p>`:""}
 ${options.error?`<div class="community-comment-status" role="alert"><p>${escape(errorLabel(options.error,language))}</p>${action(page?.nextCursor?"comments-more":"comments-open",pick(language,"Повторить","Retry"),postId,"",disabled)}</div>`:""}
 ${comments.length?`<p class="community-comments-order">${escape(pick(language,"Сначала новые","Newest first"))}</p><div class="community-comment-list">${comments.slice(0,maxCount).map(c=>options.threaded?renderThread(c,options,language):renderComment(c,options,language)).join("")}</div>`:page&&!options.loading&&!options.error?`<p class="community-comment-status">${escape(pick(language,"Пока нет комментариев.","No comments yet."))}</p>`:""}
 ${id(page?.nextCursor)?`<div class="community-comment-more">${action("comments-more",pick(language,"Загрузить ещё","Load more"),postId,"",disabled||Boolean(options.loading))}</div>`:""}
 ${options.pending?`<p class="community-comment-status" data-community-comment-pending role="status">${escape(pick(language,"Комментарий отправлен на проверку и пока не опубликован.","Comment sent for review and not published yet."))}</p>`:""}
 <form class="community-form community-comment-compose" id="community-comment-compose-${postId}" data-community-form="comment" data-post-id="${postId}">
 ${target?`<div class="community-replying-to" data-community-replying-to data-root-id="${root!.id}" data-comment-id="${target.id}"><span>${escape(pick(language,`Ответ для ${target.author.alias}`,`Replying to ${target.author.alias}`))}</span>${action("comment-reply-cancel",pick(language,"Отмена","Cancel reply"),postId,target.id,disabled,` data-root-id="${root!.id}"`)}</div>`:""}
 <label>${escape(target?pick(language,"Написать ответ","Write a reply"):pick(language,"Написать комментарий","Write a comment"))}<textarea name="comment" rows="2" required maxlength="560" aria-describedby="community-comment-count-${postId}"${disabled?" disabled":""}>${escape(draft)}</textarea></label>
 <div class="community-comment-compose-actions"><small id="community-comment-count-${postId}" data-community-comment-count>${[...draft].length}/${maxComment}</small><button class="btn primary" type="submit"${disabled?" disabled":""}>${escape(pick(language,"Отправить","Send"))}</button></div>
 </form></section>`;
}
