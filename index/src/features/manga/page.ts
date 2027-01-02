import exitLesson from "./exit.json";
import cafeLesson from "./cafe.json";
import {MANGA_LESSON_IDS, validMangaLesson, type MangaLessonId} from "./catalog";
import "./manga.css";
type Locale = "ru" | "en";
type Localized = { ru: string; en: string };
type Token = { text: string; reading?: string };
const escape = (v: string) => String(v).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));
const l = (copy: Localized, locale: Locale) => escape(copy[locale]);
const ruby = (tokens: Token[]) => tokens.map(t => t.reading ? `<ruby>${escape(t.text)}<rp>(</rp><rt>${escape(t.reading)}</rt><rp>)</rp></ruby>` : escape(t.text)).join("");
const jp = (tokens: Token[]) => `<span lang="ja">${ruby(tokens)}</span>`;

type LessonEntry = { content: typeof exitLesson | typeof cafeLesson; number: string; artworkReady: boolean; pdfReady: boolean };
const lessons: Record<MangaLessonId, LessonEntry> = {
  exit: { content: exitLesson, number: "01", artworkReady: true, pdfReady: true },
  // Release gate: turn on only after original Gemini panels and both validated PDFs are in place.
  cafe: { content: cafeLesson, number: "02", artworkReady: true, pdfReady: true }
};
const routeHref = (id: MangaLessonId) => id==="exit" ? "#manga" : "#manga/"+id;

export function renderMangaPage(localeInput = "ru", requestedLesson = "exit"): string {
  const id = validMangaLesson(requestedLesson) ? requestedLesson : "exit";
  const entry = lessons[id], lesson = entry.content;
  const locale: Locale = localeInput === "ru" ? "ru" : "en", ru = locale === "ru";
  const label = (r:string,e:string)=>escape(ru?r:e);
  const speaker = (speakerId:string)=>speakerId === "eva" ? label("Ева","Eva") : id === "cafe" ? label("Кассирша","Cashier") : label("Сотрудник","Employee");
  return `<section class="page manga-page" data-manga-lesson="${lesson.id}">
    <a class="text-button manga-back" href="#textbooks">← ${label("К учебникам","Back to textbooks")}</a>
    <div class="manga-heading"><div><p class="eyebrow">FLASH KANJI · MANGA</p><h1>${label("Японский в комиксах","Japanese through manga")}</h1><p>${label("Сюжеты с Евой, реальные выражения и практика","Stories with Eva, real expressions and practice")}</p></div><span class="pill">${label("Пилот","Pilot")} · N5</span></div>
    <nav class="manga-levels" aria-label="${label("Уровни курса","Course levels")}">${lesson.levels.map(level=>`<div class="manga-level ${level.status==="pilot"?"is-available":""}"><strong>${level.id}</strong><span>${l(level.title,locale)}</span><small>${level.status==="pilot"?label("Пилот доступен","Pilot available"):label("В разработке","Planned")}</small></div>`).join("")}</nav>
    <nav class="manga-lesson-list" aria-label="${label("Комиксы уровня N5","N5 manga lessons")}">${MANGA_LESSON_IDS.map(item=>`<a class="manga-lesson-link ${id===item?"is-current":""}" href="${routeHref(item)}" ${id===item?'aria-current="page"':""}><small>N5 · ${lessons[item].number}</small><strong>${l(lessons[item].content.title,locale)}</strong><span>${lessons[item].artworkReady&&lessons[item].pdfReady?label("Читать","Read"):label("Черновик · иллюстрации готовятся","Draft · artwork pending")}</span></a>`).join("")}</nav>
    <article class="manga-intro study-card"><p class="eyebrow">${label("Урок","Lesson")} ${entry.number} · ${label("N5 (ориентир)","N5-oriented")}</p><h2>${l(lesson.title,locale)}</h2><p>${l(lesson.story,locale)}</p><p><strong>${label("Цель","Goal")}:</strong> ${l(lesson.goal,locale)}</p>${entry.pdfReady?`<div class="manga-downloads"><a class="btn ghost" download href="assets/manga/${id}/lesson-${entry.number}-ru.pdf">PDF · Русский</a><a class="btn ghost" download href="assets/manga/${id}/lesson-${entry.number}-en.pdf">PDF · English</a></div>`:`<p class="manga-draft-note" role="status">${label("Черновик: реплики и задания готовы. Иллюстрации и PDF ещё не утверждены.","Draft: dialogue and exercises are ready. Artwork and PDFs await review.")}</p>`}</article>
    <p class="manga-instruction">${label("Нажми на японскую реплику, чтобы открыть перевод и пояснение. Сначала попробуй понять её в контексте.","Tap a Japanese line to reveal its translation and explanation. Try to understand it in context first.")}</p>
    <div class="manga-reading"><input id="manga-furigana" type="checkbox" checked class="manga-furigana"><label for="manga-furigana">${label("Показывать фуригану","Show furigana")}</label>
    <div class="manga-panels">${lesson.panels.map((panel,i)=>`<article class="manga-panel" aria-label="${label("Кадр","Panel")} ${i+1}"><div class="manga-art">${entry.artworkReady?`<img src="assets/manga/${id}/${escape(panel.image)}" alt="${l(panel.alt,locale)}" width="512" height="288" loading="lazy" decoding="async">`:`<div class="manga-art-draft"><strong>${label("Эскиз сцены","Storyboard")}</strong><p>${l(panel.alt,locale)}</p></div>`}<span class="manga-panel-no">${String(i+1).padStart(2,"0")}</span></div><div class="manga-lines">${panel.lines.map(line=>`<details class="manga-line" data-utterance="${escape(line.id)}"><summary aria-label="${speaker(line.speaker)}: ${escape(line.jp.map(t=>t.text).join(""))} — ${label("перевод и грамматика","translation and grammar")}"><span class="manga-speaker">${speaker(line.speaker)}</span><strong class="manga-jp">${jp(line.jp)}</strong><span aria-hidden="true" class="manga-chevron">⌄</span></summary><div class="manga-gloss"><p class="manga-translation">${l(line.translation,locale)}</p><p><strong>${label("Грамматика","Grammar")}:</strong> ${l(line.grammar,locale)}</p></div></details>`).join("")}</div></article>`).join("")}</div>
    <section class="study-card manga-study"><h2>${label("Словарь","Vocabulary")}</h2><dl class="manga-vocab">${lesson.vocabulary.map(v=>`<div><dt>${jp(v.jp)}</dt><dd>${escape(v[locale])}</dd></div>`).join("")}</dl></section>
    <section class="study-card manga-study"><h2>${label("Разбор грамматики","Grammar notes")}</h2>${lesson.notes.map(note=>`<article><h3>${l(note.title,locale)}</h3><p class="manga-example">${jp(note.example)}</p><p>${l(note.body,locale)}</p></article>`).join("")}</section>
    <section class="study-card manga-study manga-quiz"><h2>${label("Проверь себя","Check yourself")}</h2><p>${label("Выбери вариант, затем открой ответ.","Choose an option, then check the answer.")}</p>${lesson.questions.map((q,i)=>`<fieldset class="manga-question"><legend>${i+1}. ${l(q.prompt,locale)}</legend>${q.options.map(option=>`<label class="manga-option"><input type="radio" name="manga-${q.id}" value="${option.id}" data-correct="${option.id===q.answer}"><span>${jp(option.jp)}</span></label>`).join("")}<details class="manga-answer"><summary>${label("Проверить ответ","Check answer")}</summary><p class="manga-feedback unselected">${label("Сначала выбери вариант.","Choose an option first.")}</p><p class="manga-feedback correct" role="status">${label("✓ Верно!","✓ Correct!")}</p><p class="manga-feedback incorrect" role="status">${label("Попробуй ещё раз.","Try again.")}</p><p><strong>${jp(q.options.find(x=>x.id===q.answer)!.jp)}</strong></p><p>${l(q.why,locale)}</p></details></fieldset>`).join("")}</section>
    <section class="study-card manga-study"><h2>${label("Практика речи","Speaking practice")}</h2><p>${l(lesson.task,locale)}</p><details class="manga-answer"><summary>${label("Посмотреть пример ответа","See a sample response")}</summary><p>${jp(lesson.sample)}</p></details></section>
    </div><p class="manga-disclaimer">${entry.artworkReady?label("Авторский пилот Flash Kanji. Иллюстрация создана Gemini; текст, упражнения и переводы оригинальные. Урок не является официальным материалом JLPT.","An original Flash Kanji pilot. Illustration created with Gemini; original dialogue, exercises and translations. This is not official JLPT material."):label("Авторский черновик Flash Kanji: оригинальные реплики, упражнения и переводы. Не официальный материал JLPT.","An original Flash Kanji draft: original dialogue, exercises and translations. Not official JLPT material.")}</p></section>`;
}
