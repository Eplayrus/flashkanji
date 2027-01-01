/** Display-only projection of author-supplied Japanese and reading.
 * Never changes the stored fields, guesses a pronunciation, or treats a reading as a dictionary source.
 */
export type OfficialJapanesePart={text:string;rt?:string};
export type OfficialJapaneseDisplay={parts:OfficialJapanesePart[];status:"plain"|"aligned"|"phrase"|"unverified"};
const kana=/^[\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;
const han=/^[\p{Script=Han}々]$/u;
// A slash can mean alternative readings, so it is intentionally not ignored.
const punctuation=/^[ \u3000。、！？!?，,．.「」『』（）()・…‥]$/u;
const fold=(char:string)=>{const n=char.codePointAt(0)!;return n>=0x30a1&&n<=0x30f6?String.fromCodePoint(n-0x60):char;};
const kind=(char:string)=>han.test(char)?"han":kana.test(char)?"kana":punctuation.test(char)?"punct":"unknown";
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));

export function officialJapaneseParts(japanese:string,readings:string):OfficialJapaneseDisplay{
 const plain=(status:OfficialJapaneseDisplay["status"]):OfficialJapaneseDisplay=>({parts:[{text:japanese}],status});
 if(!japanese||!readings||[...japanese].length>140||[...readings].length>140)return plain("unverified");
 // Preserve original glyphs. Do not silently normalize a decomposed spelling into displayed text.
 const base=[...japanese], supplied=[...readings.normalize("NFC")];
 if(base.some(c=>kind(c)==="unknown")||supplied.some(c=>!kana.test(c)&&!punctuation.test(c)))return plain("unverified");
 const pronunciation=supplied.filter(c=>kana.test(c));
 if(!pronunciation.length)return plain("unverified");
 const sound=pronunciation.map(fold);
 if(!base.some(c=>han.test(c))){
  const written=base.filter(c=>kana.test(c)).map(fold);
  return plain(written.join("")===sound.join("")?"plain":"unverified");
 }
 // Only contiguous Han runs receive a reading; do not make up per-character boundaries.
 const tokens:{text:string;kind:ReturnType<typeof kind>}[]=[];
 for(const c of base){const k=kind(c),last=tokens.at(-1);if(k==="han"&&last?.kind==="han")last.text+=c;else tokens.push({text:c,kind:k});}
 type Path={count:number;parts?:OfficialJapanesePart[]};
 const memo=new Map<string,Path>();
 function solve(i:number,j:number):Path{
  if(i===tokens.length)return {count:j===sound.length?1:0,parts:j===sound.length?[]:undefined};
  const key=i+":"+j,cached=memo.get(key);if(cached)return cached;
  const token=tokens[i];let result:Path={count:0};
  const add=(next:Path,part:OfficialJapanesePart)=>{
   if(!next.count)return;
   if(result.count===0&&next.count===1)result.parts=[part,...next.parts!];
   result.count=Math.min(2,result.count+next.count);
   if(result.count>1)result.parts=undefined;
  };
  if(token.kind==="punct")add(solve(i+1,j),{text:token.text});
  else if(token.kind==="kana"){if(sound[j]===fold(token.text))add(solve(i+1,j+1),{text:token.text});}
  else if(token.kind==="han"){for(let end=j+1;end<=sound.length&&result.count<2;end++)add(solve(i+1,end),{text:token.text,rt:pronunciation.slice(j,end).join("")});}
  memo.set(key,result);return result;
 }
 const result=solve(0,0);
 if(result.count===1)return {parts:result.parts!,status:"aligned"};
 // An ambiguous alignment may annotate a single uninterrupted Japanese phrase, but cannot split across punctuation or clauses.
 if(result.count>1){
  let start=0,end=base.length;
  while(start<end&&punctuation.test(base[start]))start++;
  while(end>start&&punctuation.test(base[end-1]))end--;
  const core=base.slice(start,end);
  if(core.length&&core.every(c=>han.test(c)||kana.test(c)))return {status:"phrase",parts:[...(start?[{text:base.slice(0,start).join("")}]:[]),{text:core.join(""),rt:pronunciation.join("")},...(end<base.length?[{text:base.slice(end).join("")}]:[])]};
 }
 return plain("unverified");
}
export function renderOfficialJapanese(japanese:string,readings:string):string{
 return officialJapaneseParts(japanese,readings).parts.map(p=>p.rt?`<ruby>${escape(p.text)}<rt>${escape(p.rt)}</rt></ruby>`:escape(p.text)).join("");
}
export function appendOfficialJapanese(parent:HTMLElement,japanese:string,readings:string):void{
 for(const part of officialJapaneseParts(japanese,readings).parts){
  if(!part.rt){parent.append(parent.ownerDocument.createTextNode(part.text));continue;}
  const ruby=parent.ownerDocument.createElement("ruby"),rt=parent.ownerDocument.createElement("rt");ruby.append(parent.ownerDocument.createTextNode(part.text));rt.textContent=part.rt;ruby.append(rt);parent.append(ruby);
 }
}
