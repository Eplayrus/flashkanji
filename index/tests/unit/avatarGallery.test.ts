import {describe,expect,it} from "vitest";
import {galleryAvatarIds,galleryAvatarLabel,galleryAvatarMarkup,galleryAvatarUrl,renderAvatarGallery,validGalleryAvatarId} from "../../src/features/community/avatarGallery";
const parse=(html:string)=>{const box=document.createElement("div");box.innerHTML=html;return box;};
describe("local avatar gallery",()=>{
 it("accepts exactly the twelve server catalog IDs and emits fixed local SVG paths",()=>{
  expect(galleryAvatarIds).toEqual(["sakura","moon","fox","cat","crane","koi","mountain","wave","lantern","book","student","wanderer"]);
  for(const id of galleryAvatarIds){expect(validGalleryAvatarId(id)).toBe(id);expect(galleryAvatarUrl(id)).toBe(`/assets/community/avatars/${id}.svg`);}
  for(const id of [null,undefined,5,{},[],new String("moon"),"Moon","moon ","","../moon","moon.svg","/assets/community/avatars/moon.svg","https://evil.test/moon.svg","data:image/svg+xml,test","<svg onload=alert(1)>","constructor","__proto__","sakura?x=1"]){
   expect(validGalleryAvatarId(id)).toBeUndefined();expect(galleryAvatarUrl(id)).toBe("");
  }
 });
 it("shows a safe selected native radio and explicit Save, localized labels, no upload fields",()=>{
  for(const language of ["ru","en"] as const){
   const box=parse(renderAvatarGallery("fox",language)),form=box.querySelector<HTMLFormElement>("form[data-community-form=avatar-gallery]")!;
   expect(box.querySelector("[data-community-avatar-gallery]")).not.toBeNull();
   const radios=[...form.querySelectorAll<HTMLInputElement>("input[type=radio][name=avatarId]")];
   expect(radios).toHaveLength(13);expect(radios.map(x=>x.value)).toEqual(["",...galleryAvatarIds]);expect(radios.filter(x=>x.checked).map(x=>x.value)).toEqual(["fox"]);
   expect(new FormData(form).get("avatarId")).toBe("fox");
   expect(form.querySelector("legend")?.textContent).toBe(language==="ru"?"Выберите аватар":"Choose an avatar");
   expect(form.querySelector("button[type=submit]")?.textContent).toBe(language==="ru"?"Сохранить":"Save");
   expect(form.querySelector("button[data-community-action=avatar-gallery-close]")?.textContent).toBe(language==="ru"?"Отмена":"Cancel");
   expect(form.querySelectorAll("input[type=file],input[type=url],textarea")).toHaveLength(0);
   expect(form.querySelectorAll("img")).toHaveLength(12);
   for(const img of form.querySelectorAll("img")){expect(img.getAttribute("loading")).toBe("lazy");expect(img.getAttribute("decoding")).toBe("async");expect(img.alt).toBe("");expect(img.getAttribute("src")).toMatch(/^\/assets\/community\/avatars\/[a-z]+\.svg$/);}
  }
 });
 it("selects initials for absent or invalid IDs and supports a disabled editor",()=>{
  for(const value of [undefined,null,"","../moon"]){const form=parse(renderAvatarGallery(value,"en")).querySelector("form")!;expect(new FormData(form).get("avatarId")).toBe("");expect(form.querySelectorAll("input:checked")).toHaveLength(1);}
  const form=parse(renderAvatarGallery("student","en",true)).querySelector("form")!;
  expect(form.querySelector("fieldset")?.disabled).toBe(true);expect(form.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
 });
 it("preserves decorative initials and never places user-controlled markup or image paths in the DOM",()=>{
  expect(galleryAvatarLabel("sakura","ru")).toBe("Сакура");expect(galleryAvatarLabel("sakura","en")).toBe("Sakura");
  expect(galleryAvatarLabel("invalid","en")).toBe("Initials");
  const valid=parse(galleryAvatarMarkup("moon","Alice")).firstElementChild!;
  expect(valid.classList.contains("community-avatar")).toBe(true);expect(valid.getAttribute("aria-hidden")).toBe("true");expect(valid.getAttribute("data-community-avatar-id")).toBe("moon");
  expect(valid.querySelector("img")?.getAttribute("src")).toBe("/assets/community/avatars/moon.svg");expect(valid.querySelector(".community-avatar-initials")?.textContent).toBe("AL");
  const unsafe=parse(galleryAvatarMarkup('"><img src=x onerror=alert(1)>',"<&evil"));
  expect(unsafe.querySelector("img,script")).toBeNull();expect(unsafe.querySelector(".community-avatar")?.getAttribute("data-community-avatar-id")).toBeNull();expect(unsafe.textContent).toBe("<&");
 });
});
