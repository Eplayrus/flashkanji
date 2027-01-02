import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const id=process.argv[2]||"exit";
if(!["exit","cafe"].includes(id)) throw new Error("Unknown manga lesson id");
const number=id==="cafe"?"02":"01";
const totalPages=id==="cafe"?4:3;
const assetDir=path.join(root,"public/assets/manga",id);
const out=process.env.MANGA_PDF_OUT || assetDir;
await mkdir(out,{recursive:true});
const lesson=JSON.parse(await readFile(path.join(root,"src/features/manga",id+".json"),"utf8"));
const images=Object.fromEntries(await Promise.all(lesson.panels.map(async p=>[p.image,(await readFile(path.join(assetDir,p.image))).toString("base64")])));
const h=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const jp=tokens=>`<span lang="ja">${tokens.map(t=>t.reading?`<ruby>${h(t.text)}<rt>${h(t.reading)}</rt></ruby>`:h(t.text)).join("")}</span>`;
const css=`
@page{size:A4;margin:0}*{box-sizing:border-box}
html{font-family:"Noto Sans CJK JP","Noto Sans",Arial,sans-serif;font-size:10pt;color:#1d1b18}
body{margin:0}.sheet{width:210mm;height:297mm;padding:12mm 13mm 18mm;position:relative;page-break-after:always;overflow:hidden}.sheet:last-child{page-break-after:auto}
.brand{font-size:9pt;letter-spacing:1.6px;font-weight:bold;color:#6b542d;text-transform:uppercase;border-bottom:1px solid #b8a47a;padding-bottom:3mm}
h1{font-size:25pt;line-height:1.15;margin:6mm 0 2mm;letter-spacing:-.7px} h2{font-size:18pt;line-height:1.3;margin:4mm 0 3mm;color:#4e3d21} h3{margin:2mm 0 1.5mm;font-size:12pt}
p{margin:1.8mm 0;line-height:1.45}.goal,.note{background:#f2eee5;border-left:2px solid #b8a47a;padding:2mm 3mm}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:3mm;align-items:start}.panel{border:1px solid #b8a47a;border-radius:3mm;overflow:hidden}
.panel img{width:100%;height:auto;display:block}.panel .lines{padding:2mm 2.5mm}.speaker{color:#765d31;font-size:8pt;font-weight:bold}
.dialogue{font-size:12pt;font-weight:bold;line-height:1.4;margin:1mm 0}rt{font-size:6.5pt;font-weight:normal}.gloss{font-size:9pt;margin:1mm 0 2mm;color:#4d473e}
.vocab{display:grid;grid-template-columns:1fr 1fr;gap:2mm 4mm;margin-bottom:4mm}.vocab-item{display:flex;flex-direction:column;border-bottom:1px solid #d5c8ae;padding-bottom:1mm}
.vocab-jp{font-size:13pt;font-weight:bold;line-height:1.45}.notes{display:grid;gap:2mm}.question{margin:0 0 5mm}.options{display:grid;gap:1mm;margin-top:1mm}.option{display:flex;align-items:center;gap:2mm;font-size:11pt}
.question-grid{display:grid;grid-template-columns:1fr 1fr;gap:2mm 5mm}.question-grid .question{margin-bottom:2mm}
.box{width:3.2mm;height:3.2mm;border:1px solid #51483a;display:inline-block}.answer-key{margin-top:5mm;border-top:1px solid #b59c70;padding-top:2mm;font-size:9pt}
.footer{position:absolute;bottom:10mm;left:13mm;right:13mm;border-top:1px solid #b8a47a;padding-top:2mm;display:flex;justify-content:space-between;font-size:8pt;color:#6b542d}
a{color:#4e3d21}
`;
const make=locale=>{
 const L=o=>h(o[locale]);const t=(ru,en)=>h(locale==="ru"?ru:en);
 const sp=s=>s==="eva"?t("Ева","Eva"):id==="cafe"?t("Кассирша","Cashier"):t("Сотрудник","Employee");
 const breakdown=lesson.panels.flatMap(p=>p.lines).map(line=>`<p><b>${jp(line.jp)}</b> — ${L(line.grammar)}</p>`).join("");
 const questions=lesson.questions.map((q,i)=>`<div class="question"><b>${i+1}. ${L(q.prompt)}</b><div class="options">${q.options.map(o=>`<div class="option"><span class="box"></span>${jp(o.jp)}</div>`).join("")}</div></div>`).join("");
 const answers=lesson.questions.map((q,i)=>`<p>${i+1}. <b>${jp(q.options.find(o=>o.id===q.answer).jp)}</b> — ${L(q.why)}</p>`).join("");
 const sheet=(body,n)=>`<section class="sheet"><div class="brand">Flash Kanji · Manga · N5 · ${number}</div>${body}<footer class="footer"><span>© Алексей Лебедев (ASNAM) · Flash Kanji</span><span>${n} / ${totalPages}</span></footer></section>`;
 return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>Flash Kanji Manga — ${L(lesson.title)}</title><style>${css}</style></head><body>
 ${sheet(`<h1>${L(lesson.title)}</h1><p>${L(lesson.story)}</p><p class="goal"><b>${t("Цель","Goal")}:</b> ${L(lesson.goal)}</p><div class="grid">${lesson.panels.map((p,i)=>`<article class="panel"><img src="data:image/webp;base64,${images[p.image]}" alt="${L(p.alt)}"><div class="lines"><span class="speaker">${String(i+1).padStart(2,"0")} · ${t("Кадр","Panel")}</span>${p.lines.map(line=>`<div><span class="speaker">${sp(line.speaker)}</span><p class="dialogue">${jp(line.jp)}</p><p class="gloss">${L(line.translation)}</p></div>`).join("")}</div></article>`).join("")}</div><p style="font-size:8.5pt;margin-top:3mm">${t("Авторские реплики, перевод и упражнения. Иллюстрация создана Gemini. Пилот для практики N5, не официальный учебник JLPT.","Original dialogue, translation and exercises. Illustration created with Gemini. N5 practice pilot, not an official JLPT textbook.")} · <a href="https://flashkanji.space/#manga${id==="exit"?"":"/"+id}">flashkanji.space</a></p>`,1)}
 ${sheet(`<h2>${t("Слова и грамматика","Vocabulary & grammar")}</h2><div class="vocab">${lesson.vocabulary.map(v=>`<div class="vocab-item"><span class="vocab-jp">${jp(v.jp)}</span><span>${h(v[locale])}</span></div>`).join("")}</div><div class="notes">${lesson.notes.map(n=>`<article class="note"><h3>${L(n.title)}</h3><p class="dialogue">${jp(n.example)}</p><p>${L(n.body)}</p></article>`).join("")}</div>${id==="exit"?`<h3>${t("Разбор реплик","Dialogue breakdown")}</h3>${breakdown}`:""}`,2)}
 ${id==="cafe"?sheet(`<h2>${t("Разбор реплик","Dialogue breakdown")}</h2>${breakdown}<h2>${t("Проверь себя","Check yourself")}</h2><div class="question-grid">${questions}</div>`,3)+sheet(`<h2>${t("Ключ","Answer key")}</h2>${answers}<h2>${t("Практика речи","Speaking practice")}</h2><p>${L(lesson.task)}</p><h3>${t("Пример ответа","Sample response")}</h3><p>${jp(lesson.sample)}</p>`,4):sheet(`<h2>${t("Проверь себя","Check yourself")}</h2>${questions}<h3>${t("Практика речи","Speaking practice")}</h3><p>${L(lesson.task)}</p><div class="answer-key"><h3>${t("Ключ и пример","Answer key and sample")}</h3>${answers}<p>${jp(lesson.sample)}</p></div>`,3)}
 </body></html>`;
};
const executablePath=process.env.CHROME_PATH || (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
try{
 for(const locale of ["ru","en"]){
  const page=await browser.newPage({locale:locale==="ru"?"ru-RU":"en-US"});
  await page.setContent(make(locale),{waitUntil:"load"});
  await page.evaluate(()=>document.fonts.ready);
  await page.pdf({path:path.join(out,`lesson-${number}-${locale}.pdf`),format:"A4",preferCSSPageSize:true,printBackground:true,tagged:true,outline:true});
  await page.close();
 }
}finally{await browser.close()}
