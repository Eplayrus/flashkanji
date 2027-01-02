import {describe,expect,it} from "vitest";
import cafe from "../../src/features/manga/cafe.json";
import {renderMangaPage} from "../../src/features/manga/page";
import {parseHash} from "../../src/router";
describe("second original manga lesson",()=>{
 it("registers exactly the expected manga lesson routes",()=>{
   const route=parseHash("#manga/cafe");expect(route).toMatchObject({status:"valid",route:"manga",params:{lessonId:"cafe"}});
   expect(parseHash("#manga/exit")).toMatchObject({status:"valid",route:"manga",params:{lessonId:"exit"}});
   expect(parseHash("#manga/unknown").status).toBe("not-found");
   expect(parseHash("#manga/cafe/other").status).toBe("not-found");
 });
 it("teaches ordering and prices with identical native Japanese and proper furigana in both languages",()=>{
   const raw=cafe.panels.flatMap(p=>p.lines).map(l=>l.jp.map(t=>t.text).join(""));
   expect(raw).toEqual(["すみません。コーヒーを一つください。","はい。ホットですか。","はい。いくらですか。","五百円です。","ありがとうございます。"]);
   const ja=(html:string)=>Array.from(html.matchAll(/<strong class="manga-jp">([\s\S]*?)<\/strong>/g),m=>m[1]);
   const ru=renderMangaPage("ru","cafe"),en=renderMangaPage("en","cafe");
   expect(ja(ru)).toEqual(ja(en));
   expect(ja(ru)[0]).toContain("<ruby>一<rp>(</rp><rt>ひと</rt><rp>)</rp></ruby>つ");
   expect(ja(ru)[3]).toContain("<ruby>五百<rp>(</rp><rt>ごひゃく</rt>");
   expect(ja(ru)[3]).toContain("<ruby>円<rp>(</rp><rt>えん</rt>");
   expect(ja(ru)[2]).not.toContain("<ruby>");
   expect(ru).toContain("Извините. Один кофе, пожалуйста.");
   expect(en).toContain("Excuse me. One coffee, please.");
   expect(cafe.vocabulary).toHaveLength(10);
   expect(cafe.questions.map(q=>q.answer)).toEqual(["b","c","a","c"]);
 });
 it("keeps the first lesson assets and downloads unchanged, and provides complete new artwork",()=>{
   const exit=renderMangaPage("ru","exit"),lesson=renderMangaPage("ru","cafe");
   expect(exit).toContain('href="#manga/cafe"');
   expect(exit).toContain('assets/manga/exit/lesson-01-ru.pdf');
   expect((exit.match(/loading="lazy"/g)||[])).toHaveLength(4);
   expect(lesson).toContain('href="#manga"');
   expect(lesson).toContain('aria-current="page"');
   expect((lesson.match(/data-utterance=/g)||[])).toHaveLength(5);
   expect((lesson.match(/data-correct="true"/g)||[])).toHaveLength(4);
   expect(lesson).not.toContain('class="manga-art-draft"');
   expect((lesson.match(/loading="lazy"/g)||[])).toHaveLength(4);
   expect(lesson).toContain('assets/manga/cafe/lesson-02-ru.pdf');
   expect(lesson).toContain('assets/manga/cafe/lesson-02-en.pdf');
 });
});
