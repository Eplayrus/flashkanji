import "./comments.css";
import {galleryAvatarMarkup,validGalleryAvatarId,type GalleryAvatarId} from "./avatarGallery";

export type CommentLanguage="ru"|"en";
export const commentReportReasons=["spam","abuse","private_info","other"] as const;
export type CommentReportReason=typeof commentReportReasons[number];
export type CommentDto={id:string;postId:string;author:{id:string;alias:string;official:boolean;avatarId?:GalleryAvatarId};text:string;createdAt:number;own:boolean;reported:boolean};
export type CommentPage={comments:CommentDto[];commentCount:number;nextCursor:string|null};
export type CommentOptions={page?:CommentPage|null;commentCount?:number;draft?:string;loading?:boolean;busy?:boolean;error?:string|null;reportId?:string|null;reportReason?:CommentReportReason;deleteId?:string|null;pending?:boolean;avatarsEnabled?:boolean};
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
 return {id:r.id,postId,author:{id:a.id,alias:a.alias,official:a.official,...(avatarId?{avatarId}:{})},text:r.text,createdAt:r.createdAt,own:r.own,reported:r.reported};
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
 const reportId=options.reportId===commentId&&!c.own&&!c.reported;
 const deleteId=options.deleteId===commentId&&c.own;
 const reason=commentReportReasons.includes(options.reportReason as CommentReportReason)?options.reportReason!:"spam";
 return `<article class="community-comment" data-community-comment data-comment-id="${commentId}">
 <div class="community-comment-head">${authorMarkup(c,language,options.avatarsEnabled!==false)}<time datetime="${new Date(c.createdAt).toISOString()}">${escape(timestamp(c.createdAt,language))}</time></div>
 <p class="community-comment-text">${escape(c.text)}</p>
 ${deleteId?`<div class="community-comment-confirm" role="group"><p>${escape(pick(language,"Удалить этот комментарий?","Delete this comment?"))}</p>${action("comment-delete-confirm",pick(language,"Удалить","Delete"),postId,commentId,disabled)}${action("comment-delete-cancel",pick(language,"Отмена","Cancel"),postId,commentId,disabled)}</div>`:reportId?`<form class="community-form community-comment-report" data-community-form="comment-report" data-post-id="${postId}" data-comment-id="${commentId}"><label>${escape(pick(language,"Причина жалобы","Report reason"))}<select name="reason"${disabled?" disabled":""}>${commentReportReasons.map(r=>`<option value="${r}"${r===reason?" selected":""}>${escape(reasonLabel(r,language))}</option>`).join("")}</select></label><div class="community-comment-actions"><button class="btn primary" type="submit"${disabled?" disabled":""}>${escape(pick(language,"Отправить жалобу","Send report"))}</button>${action("comment-report-cancel",pick(language,"Отмена","Cancel"),postId,commentId,disabled)}</div></form>`:`<div class="community-comment-actions">${c.own?action("comment-delete",pick(language,"Удалить","Delete"),postId,commentId,disabled):c.reported?`<small data-community-comment-reported>${escape(pick(language,"Жалоба отправлена","Reported"))}</small>`:action("comment-report",pick(language,"Пожаловаться","Report"),postId,commentId,disabled)}</div>`}
 </article>`;
}
/** Render-only pane; caller owns drafts, request state and idempotent API mutation. */
export function renderComments(postId:string,options:CommentOptions,language:CommentLanguage):string{
 if(!id(postId))return "";
 const page=options.page,total=count(page?.commentCount)?page!.commentCount:count(options.commentCount)?options.commentCount:undefined;
 const draft=String(options.draft||""),disabled=Boolean(options.busy),comments=(page?.comments||[]).slice(0,maxCount).map(c=>commentOf(c,postId)).filter((c):c is CommentDto=>c!==null);
 return `<section class="community-comments" data-community-comments data-post-id="${postId}" id="community-comments-${postId}" aria-label="${escape(pick(language,"Обсуждение","Discussion"))}" aria-busy="${Boolean(options.loading)}">
 <header class="community-comments-head"><h3>${escape(total===undefined?pick(language,"Комментарии","Comments"):labelCount(total,language))}</h3>${action("comments-close",pick(language,"Закрыть","Close"),postId,"",disabled)}</header>
 ${options.loading?`<p class="community-comment-status" role="status">${escape(pick(language,"Загрузка комментариев…","Loading comments…"))}</p>`:""}
 ${options.error?`<div class="community-comment-status" role="alert"><p>${escape(errorLabel(options.error,language))}</p>${action(page?.nextCursor?"comments-more":"comments-open",pick(language,"Повторить","Retry"),postId,"",disabled)}</div>`:""}
 ${comments.length?`<p class="community-comments-order">${escape(pick(language,"Сначала новые","Newest first"))}</p><div class="community-comment-list">${comments.slice(0,maxCount).map(c=>renderComment(c,options,language)).join("")}</div>`:page&&!options.loading&&!options.error?`<p class="community-comment-status">${escape(pick(language,"Пока нет комментариев.","No comments yet."))}</p>`:""}
 ${id(page?.nextCursor)?`<div class="community-comment-more">${action("comments-more",pick(language,"Загрузить ещё","Load more"),postId,"",disabled||Boolean(options.loading))}</div>`:""}
 ${options.pending?`<p class="community-comment-status" data-community-comment-pending role="status">${escape(pick(language,"Комментарий отправлен на проверку и пока не опубликован.","Comment sent for review and not published yet."))}</p>`:""}
 <form class="community-form community-comment-compose" data-community-form="comment" data-post-id="${postId}">
 <label>${escape(pick(language,"Написать комментарий","Write a comment"))}<textarea name="comment" rows="2" required maxlength="560" aria-describedby="community-comment-count-${postId}"${disabled?" disabled":""}>${escape(draft)}</textarea></label>
 <div class="community-comment-compose-actions"><small id="community-comment-count-${postId}" data-community-comment-count>${[...draft].length}/${maxComment}</small><button class="btn primary" type="submit"${disabled?" disabled":""}>${escape(pick(language,"Отправить","Send"))}</button></div>
 </form></section>`;
}
