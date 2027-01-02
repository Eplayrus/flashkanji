import {describe,expect,it} from "vitest";
import lesson from "../../src/features/manga/exit.json";
import {renderMangaPage} from "../../src/features/manga/page";
import {parseHash} from "../../src/router";
describe("interactive manga pilot",()=>{
 it("registers the lesson and preserves complete localized learning data",()=>{
  expect(parseHash("#manga").route).toBe("manga");
  expect(parseHash("#manga/unknown").status).toBe("not-found");
  expect(lesson.panels).toHaveLength(4);
  expect(lesson.panels.flatMap(p=>p.lines)).toHaveLength(5);
  expect(lesson.vocabulary).toHaveLength(9);
  expect(lesson.questions.map(q=>q.answer)).toEqual(["b","c","a"]);
  expect(lesson.levels.map(l=>l.status)).toEqual(["pilot","planned","planned","planned","planned"]);
 });
 it("keeps all Japanese lines identical across locale while localizing translations",()=>{
  const text=(html:string)=>Array.from(html.matchAll(/<strong class="manga-jp">([\s\S]*?)<\/strong>/g),m=>m[1]);
  const ru=renderMangaPage("ru"), en=renderMangaPage("en");
  expect(text(ru)).toEqual(text(en));
  expect(text(ru)[0]).toContain("<ruby>出口<rp>(</rp><rt>でぐち</rt>");
  expect(text(ru)[1]).not.toContain("<ruby>");
  expect(ru).toContain("Извините. Где выход?");
  expect(en).toContain("Excuse me. Where is the exit?");
 });
 it("renders native accessible controls, lazy images, PDFs and quiz feedback",()=>{
  const html=renderMangaPage("ru");
  expect((html.match(/loading="lazy"/g)||[])).toHaveLength(4);
  expect((html.match(/data-utterance=/g)||[])).toHaveLength(5);
  expect(html).toContain('id="manga-furigana"');
  expect(html).toContain('lesson-01-ru.pdf');
  expect(html).toContain('lesson-01-en.pdf');
  expect((html.match(/data-correct="true"/g)||[])).toHaveLength(3);
 });
});
