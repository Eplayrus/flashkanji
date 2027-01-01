import {describe,expect,it} from "vitest";
import {appendOfficialJapanese,officialJapaneseParts,renderOfficialJapanese} from "../../src/features/community/officialJapanese";

function base(node:HTMLElement):string{
 const copy=node.cloneNode(true) as HTMLElement;copy.querySelectorAll("rt,rp").forEach(n=>n.remove());return copy.textContent||"";
}
describe("official Japanese display projection",()=>{
 it("shows a pure kana phrase once, preserving punctuation and written script",()=>{
  expect(officialJapaneseParts("よろしく！","よろしく")).toEqual({status:"plain",parts:[{text:"よろしく！"}]});
  expect(renderOfficialJapanese("コンニチハ！","こんにちは")).toBe("コンニチハ！");
  expect(renderOfficialJapanese("よろしく！","よろしく！")).toBe("よろしく！");
 });
 it("annotates the whole Han word, not invented single-character readings",()=>{
  expect(renderOfficialJapanese("日本語","にほんご")).toBe("<ruby>日本語<rt>にほんご</rt></ruby>");
  expect(renderOfficialJapanese("食べる","たべる")).toBe("<ruby>食<rt>た</rt></ruby>べる");
  expect(renderOfficialJapanese("今日は日本語を勉強しました。","きょう は にほんご を べんきょう しました。")).toBe("<ruby>今日<rt>きょう</rt></ruby>は<ruby>日本語<rt>にほんご</rt></ruby>を<ruby>勉強<rt>べんきょう</rt></ruby>しました。");
  expect(renderOfficialJapanese("食べる","タベル")).toBe("<ruby>食<rt>タ</rt></ruby>べる");
 });
 it("uses whole phrase only for consistent ambiguous alignment without interior punctuation",()=>{
  expect(officialJapaneseParts("漢あ字！","かああじ").status).toBe("phrase");
  expect(renderOfficialJapanese("漢あ字！","かああじ")).toBe("<ruby>漢あ字<rt>かああじ</rt></ruby>！");
  expect(officialJapaneseParts("漢、あ字","かああじ").status).toBe("unverified");
 });
 it("does not invent reading when no literal anchor alignment or unsupported source exists",()=>{
  for(const [jp,rt] of [["食べる","たのむ"],["食べる","食べる"],["日本語","nihongo"],["今日","きょう/こんにち"],["N5日本語","にほんご"],["よろしく","こんにちは"],["日本語",""]]){
   expect(officialJapaneseParts(jp,rt)).toEqual({status:"unverified",parts:[{text:jp}]});
   expect(renderOfficialJapanese(jp,rt)).not.toContain("<ruby>");
  }
 });
 it("keeps all text escaped and HTML and DOM projections equivalent",()=>{
  expect(renderOfficialJapanese("<img src=x onerror=alert(1)>","あ")).toBe("&lt;img src=x onerror=alert(1)&gt;");
  const host=document.createElement("p");appendOfficialJapanese(host,"今日は日本語","きょうはにほんご");
  expect(base(host)).toBe("今日は日本語");expect([...host.querySelectorAll("rt")].map(x=>x.textContent)).toEqual(["きょう","にほんご"]);
  expect(host.innerHTML).toBe(renderOfficialJapanese("今日は日本語","きょうはにほんご"));
  const kana=document.createElement("p");appendOfficialJapanese(kana,"よろしく！","よろしく");expect(kana.textContent).toBe("よろしく！");expect(kana.querySelector("rt")).toBeNull();
 });
 it("bounds potentially ambiguous pathological input",()=>{
  const text="漢あ".repeat(69)+"字",reading="あ".repeat(140);
  expect(officialJapaneseParts(text,reading).status).toBe("phrase");
  expect(officialJapaneseParts(text+"漢漢",reading).status).toBe("unverified");
 });
});
