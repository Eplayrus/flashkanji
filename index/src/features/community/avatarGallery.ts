import "./avatarGallery.css";

/** Established local assets only: external URLs and user media are not part of this feature. */
export const galleryAvatarIds=["sakura","moon","fox","cat","crane","koi","mountain","wave","lantern","book","student","wanderer"] as const;
export type GalleryAvatarId=typeof galleryAvatarIds[number];
export type GalleryLanguage="ru"|"en";
const labels:Record<GalleryAvatarId,[string,string]>={
 sakura:["Сакура","Sakura"],moon:["Луна","Moon"],fox:["Лис","Fox"],cat:["Кот","Cat"],crane:["Журавль","Crane"],koi:["Карп кои","Koi"],mountain:["Горы","Mountain"],wave:["Волна","Wave"],lantern:["Фонарь","Lantern"],book:["Книга","Book"],student:["Ученик","Student"],wanderer:["Путник","Wanderer"]
};
const allowed=new Set<string>(galleryAvatarIds);
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const pick=(language:GalleryLanguage,ru:string,en:string)=>language==="ru"?ru:en;
export function validGalleryAvatarId(value:unknown):GalleryAvatarId|undefined{
 return typeof value==="string"&&allowed.has(value)?value as GalleryAvatarId:undefined;
}
export function galleryAvatarUrl(value:unknown):string{
 const id=validGalleryAvatarId(value);return id?`/assets/community/avatars/${id}.svg`:"";
}
export function galleryAvatarLabel(value:unknown,language:GalleryLanguage):string{
 const id=validGalleryAvatarId(value);return id?labels[id][language==="ru"?0:1]:pick(language,"Инициалы","Initials");
}
function initials(alias:string):string{return [...String(alias||"").trim()].slice(0,2).join("").toUpperCase()||"?";}
function picture(id:GalleryAvatarId,cssClass:string):string{
 return `<img class="${cssClass}" src="${galleryAvatarUrl(id)}" alt="" width="56" height="56" loading="lazy" decoding="async" draggable="false">`;
}
/** Decorative profile/timeline avatar; invalid or absent ID falls back to escaped initials. */
export function galleryAvatarMarkup(avatarId:unknown,alias:string):string{
 const selected=validGalleryAvatarId(avatarId),letters=escape(initials(alias));
 return `<span class="community-avatar${selected?" community-avatar-gallery":""}" aria-hidden="true"${selected?` data-community-avatar-id="${selected}"`:""}><span class="community-avatar-initials">${letters}</span>${selected?picture(selected,"community-avatar-gallery-image"):""}</span>`;
}
/** Mount only in the opened editor; saving the radio value is the caller's explicit form action. */
export function renderAvatarGallery(selected:unknown,language:GalleryLanguage,disabled=false):string{
 const current=validGalleryAvatarId(selected)||"";
 const options:(GalleryAvatarId|"")[]=["",...galleryAvatarIds];
 return `<section data-community-avatar-gallery><form class="community-form avatar-gallery" data-community-form="avatar-gallery">
 <fieldset class="avatar-gallery-fieldset"${disabled?" disabled":""}>
 <legend>${escape(pick(language,"Выберите аватар","Choose an avatar"))}</legend>
 <p class="avatar-gallery-help">${escape(pick(language,"Выберите один из готовых аватаров или оставьте инициалы. Изменение сохранится после нажатия кнопки.","Choose a built-in avatar or keep your initials. Your choice is saved only when you press Save."))}</p>
 <div class="avatar-gallery-grid">${options.map(id=>{
  const label=galleryAvatarLabel(id,language),isCurrent=id===current;
  return `<label class="avatar-gallery-option">
   <input type="radio" name="avatarId" value="${id}"${isCurrent?" checked":""}>
   <span class="avatar-gallery-tile">${id?picture(id,"avatar-gallery-thumb"):`<span class="avatar-gallery-initials" aria-hidden="true">Aa</span>`}
   <span class="avatar-gallery-label">${escape(label)}</span><span class="avatar-gallery-check" aria-hidden="true">✓</span></span>
  </label>`;
 }).join("")}</div></fieldset>
 <div class="avatar-gallery-actions">
 <button class="btn primary" type="submit"${disabled?" disabled":""}>${escape(pick(language,"Сохранить","Save"))}</button>
 <button class="btn ghost" type="button" data-community-action="avatar-gallery-close"${disabled?" disabled":""}>${escape(pick(language,"Отмена","Cancel"))}</button>
 </div></form></section>`;
}
