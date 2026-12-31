// Lazy route renderer. State and synchronous study helpers are injected by app.js.
export function createN3Renderer({
    buildN3FinalQuestions, buildN3LessonExercises, cardMeaning, displayHiragana, ensureN3CourseProgress, escapeAttr,
    escapeHtml, evaluateAchievements, exampleTranslation, finalTestQuestionStats, formatDue, getCardProgress,
    jlptLessonStudySectionId, jlptLessonStudySession, lang, localized, localizedGrammarAnswer, localizedGrammarOptions,
    markJlptLessonKanjiSeen, markJlptReadingViewed, n3AllCards, n3CardExamples, n3CardHint, n3CardsForLesson,
    n3Course, n3CurrentLesson, n3ExerciseResult, n3GrammarByPattern, n3Labels, n3LessonById,
    n3LessonStatus, n3LessonStatusLabel, n3Lessons, n3ProgressSummary, n3ReviewCards, progressWidth,
    rememberJlptLessonVisit, renderJlptLessonStudyPlayer, renderJlptNextLevelButton, renderJlptReadingBlock, renderKanjiReadingDefinition, renderMascot,
    renderMetric, renderN3Exercise, saveProgress, seedReadingExerciseSrs, sessionCompletedLessons, state,
    t,
}) {
    function renderN3CoursePage(textbook) {
        state.activeTextbookLevel = "N3";
        state.activeJlptLesson = "N3";
        const course = ensureN3CourseProgress();
        if (!course.opened) {
            course.opened = true;
            evaluateAchievements({ silent: true });
            saveProgress();
        }
        const subroute = String(state.activeTextbookSubroute || "");
        if (subroute === "final-test" || subroute === "final")
            return renderN3FinalTestPage(textbook);
        if (subroute === "review")
            return renderN3ReviewPage(textbook);
        if (subroute === "kanji")
            return renderN3KanjiListPage(textbook);
        if (subroute === "grammar")
            return renderN3GrammarPage(textbook);
        if (subroute === "reading")
            return renderN3ReadingPage(textbook);
        if (subroute === "listening")
            return renderN3ListeningPage(textbook);
        const lesson = n3LessonById(subroute);
        if (lesson) {
            n3Course().currentLessonId = lesson.id;
            rememberJlptLessonVisit("N3", lesson.id, "n3_lesson_page");
            markJlptLessonKanjiSeen("N3", lesson, "n3_lesson_page");
            return renderN3LessonPage(textbook, lesson);
        }
        return renderN3OverviewPage(textbook);
    }
    function renderN3OverviewPage(textbook) {
        const progress = n3ProgressSummary();
        const labels = n3Labels();
        const lessons = n3Lessons();
        const current = n3CurrentLesson();
        const meta = state.n3Meta || {};
        const principle = localized(meta.principle || {});
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head n5-course-head">
          <div>
            <p class="eyebrow">JLPT N3 · Flash Kanji</p>
            <h1>${escapeHtml(labels.title)}</h1>
            <p>${escapeHtml(localized(meta.description || textbook.description || {}))}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="route" data-route="textbooks">${escapeHtml(labels.allTextbooks)}</button>
            <a class="btn ghost" href="${escapeAttr(meta.pdfUrl || textbook.pdfUrl || textbook.pdfFile || "")}" download="flashkanji_N3_textbook_flashkanji_space.pdf" target="_blank" rel="noopener">${escapeHtml(labels.pdf)}</a>
          </div>
        </div>

        <article class="n5-hero n3-hero">
          <div class="n5-hero-copy">
            <span class="pill">370 ${escapeHtml(labels.kanji)} · 80 ${escapeHtml(labels.grammar)}</span>
            <h2>${escapeHtml(labels.courseMap)}</h2>
            <p>${escapeHtml(principle)}</p>
            <div class="textbook-actions">
              <a class="btn primary" href="#jlpt/n3/${escapeAttr(current?.id || "n3-lesson-1")}" data-action="n3-open-lesson" data-id="${escapeAttr(current?.id || "n3-lesson-1")}">${escapeHtml(labels.continue)}</a>
              <button class="btn" type="button" data-action="n3-review" data-mode="due">${escapeHtml(labels.review)}</button>
              <button class="btn ghost" type="button" data-action="n3-kanji">${escapeHtml(labels.openKanji)}</button>
              <button class="btn ghost" type="button" data-action="n3-grammar">${escapeHtml(labels.grammarN3)}</button>
              <button class="btn ghost" type="button" data-action="n3-reading">${escapeHtml(labels.readingN3)}</button>
              <button class="btn ghost" type="button" data-action="n3-listening">${escapeHtml(labels.listeningN3)}</button>
              <button class="btn ghost" type="button" data-action="n3-final">${escapeHtml(labels.finalTest)}</button>
            </div>
          </div>
          ${renderMascot("eva", "happy", "lessonComplete", "n5-hero-mascot")}
        </article>

        <div class="metric-grid">
          ${renderMetric(labels.studiedKanji, `${progress.studied}/${progress.total}`, labels.kanji, progressWidth(progress.studied, progress.total))}
          ${renderMetric(labels.completedLessons, `${progress.completedLessons}/${lessons.length}`, labels.lessons, progressWidth(progress.completedLessons, lessons.length))}
          ${renderMetric(labels.completedGrammar, `${progress.completedGrammar}/${state.n3Meta?.grammarCount || state.n3Grammar.length}`, labels.grammar, progressWidth(progress.completedGrammar, state.n3Meta?.grammarCount || state.n3Grammar.length))}
          ${renderMetric(labels.completedReading, `${progress.completedReading}/${state.n3Meta?.readingCount || state.n3Reading.length}`, labels.readingN3, progressWidth(progress.completedReading, state.n3Meta?.readingCount || state.n3Reading.length))}
          ${renderMetric(labels.completedListening, `${progress.completedListening}/${state.n3Meta?.listeningCount || state.n3Listening.length}`, labels.listeningN3, progressWidth(progress.completedListening, state.n3Meta?.listeningCount || state.n3Listening.length))}
          ${renderMetric(labels.reviews, progress.reviews, labels.srs, progressWidth(progress.reviews, Math.max(progress.total, 1)))}
        </div>

        <section class="n5-panel n3-bridge">
          <div>
            <h2>${escapeHtml(labels.n5Bridge)}</h2>
            <p>${escapeHtml(labels.n5BridgeText)}</p>
          </div>
          <div class="n3-bridge-grid">
            ${((lang() === "en" && meta.n5BridgeEn?.length ? meta.n5BridgeEn : meta.n5Bridge) || []).map((item) => `<span class="pill">${escapeHtml(item)}</span>`).join("")}
          </div>
          <div class="textbook-actions">
            <a class="btn ghost" href="#jlpt/n4">${escapeHtml(labels.reviewN5Base)}</a>
          </div>
        </section>

        <section class="n5-panel">
          <div>
            <h2>${escapeHtml(labels.lessonsTitle)}</h2>
            <p>${escapeHtml(labels.lessonsDescription)}</p>
          </div>
          <div class="n5-lesson-grid">
            ${lessons.map((lesson) => renderN3LessonTile(lesson)).join("")}
          </div>
        </section>

        <section class="n5-panel n5-review-plan">
          <div>
            <h2>${escapeHtml(labels.reviewPlan)}</h2>
            <p>${escapeHtml(localized((state.n3Textbook?.textbook || {}).recommendedCycle || meta.recommendedCycle || {}))}</p>
          </div>
          <div class="n5-plan-row">
            ${(meta.reviewPlan || []).map((item) => `<span class="pill">${escapeHtml(labels.day)} ${escapeHtml(item.day)} · ${escapeHtml(localized(item.label || {}))}</span>`).join("")}
          </div>
        </section>

        ${renderJlptReadingBlock("N3")}
      </section>
    `;
    }
    function renderN3LessonTile(lesson) {
        const status = n3LessonStatus(lesson.id);
        const labels = n3Labels();
        let learned = lesson.kanji.filter((kanji) => n3Course().studiedKanji[kanji]).length;
        if (status === "completed") {
            learned = lesson.kanji.length;
        }
        return `
      <a class="n5-lesson-tile ${status}" href="#jlpt/n3/${escapeAttr(lesson.id)}" data-action="n3-open-lesson" data-id="${escapeAttr(lesson.id)}">
        <span class="pill">${escapeHtml(labels.lesson)} ${lesson.order}</span>
        <h3>${escapeHtml(localized(lesson.title))}</h3>
        <p>${escapeHtml(localized(lesson.goal))}</p>
        <div class="n5-kanji-strip n3-kanji-strip">${lesson.kanji.map((kanji) => `<b>${escapeHtml(kanji)}</b>`).join("")}</div>
        <div class="achievement-progress" aria-label="${escapeAttr(`${learned}/${lesson.kanji.length}`)}"><i style="width:${progressWidth(learned, lesson.kanji.length)}%"></i></div>
        <small>${escapeHtml(learned)}/${escapeHtml(lesson.kanji.length)} · ${escapeHtml(n3LessonStatusLabel(status))}</small>
      </a>
    `;
    }
    function renderN3LessonPage(textbook, lesson) {
        const labels = n3Labels();
        const cards = n3CardsForLesson(lesson);
        const exercises = buildN3LessonExercises(lesson);
        const status = n3LessonStatus(lesson.id);
        const study = jlptLessonStudySession("N3", lesson, cards);
        let complete = status === "completed";
        // Local session isLessonCompleted (never resets in this page load). Combined with persisted for lock.
        const n3SessKey = `n3:${lesson.id}`;
        if (sessionCompletedLessons.has(n3SessKey))
            complete = true;
        const isLessonCompleted = complete; // explicit name per requirements. If true => button must be disabled + no complete calls possible.
        const correct = exercises.filter((exercise) => n3ExerciseResult(exercise.id)?.correct).length;
        const allExercisesCorrect = exercises.length > 0 && correct === exercises.length;
        const studiedCount = cards.filter((card) => n3Course().studiedKanji[card.kanji]).length;
        const totalKanji = lesson.kanji.length;
        const allKanjiStudied = studiedCount >= totalKanji;
        const readyToComplete = !complete && allExercisesCorrect && allKanjiStudied;
        const difficult = lesson.kanji.filter((kanji) => n3Course().difficultKanji[kanji]).join(" · ");
        const nextLesson = n3Lessons().find((item) => item.order === lesson.order + 1);
        const miniReadingItem = n3LessonReadingItem(lesson);
        const miniReadingComplete = miniReadingItem ? Boolean(n3Course().completedReading[miniReadingItem.id]) : false;
        const playerId = jlptLessonStudySectionId("N3", lesson.id, "player");
        const testId = jlptLessonStudySectionId("N3", lesson.id, "test");
        return `
      <section class="page textbooks-page n5-course-page n3-course-page n5-lesson-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · ${escapeHtml(labels.lesson)} ${lesson.order}/37</p>
            <h1>${escapeHtml(localized(lesson.title))}</h1>
            <p>${escapeHtml(localized(lesson.goal))}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn" type="button" data-action="n3-review" data-mode="difficult">${escapeHtml(labels.difficult)}</button>
            <button class="btn ghost" type="button" data-action="n3-final">${escapeHtml(labels.finalTest)}</button>
          </div>
        </div>

        <article class="n5-lesson-summary">
          <div>
            <span class="pill">${escapeHtml(localized(lesson.theme))}</span>
            <h2>${escapeHtml(labels.lessonChain)}</h2>
            <p>${escapeHtml(labels.lessonChainText)}</p>
            <div class="tag-row">
              <span class="pill">${escapeHtml(labels.duration)}: ${escapeHtml(lesson.durationMinutes || 30)} ${escapeHtml(labels.minutes)}</span>
              ${lesson.grammarFocus.map((item) => `<span class="pill">${escapeHtml(item)}</span>`).join("")}
            </div>
          </div>
          <div class="mini-stat-row">
            ${renderMetric(labels.studiedKanji, `${Math.min(study.answeredCount, lesson.kanji.length)}/${lesson.kanji.length}`, labels.kanji, progressWidth(study.answeredCount, lesson.kanji.length))}
            ${renderMetric(labels.exercises, `${correct}/${exercises.length}`, labels.correct, progressWidth(correct, exercises.length))}
          </div>
        </article>

        ${renderJlptLessonStudyPlayer("N3", lesson, cards, labels, {
            playerId,
            answerAction: "jlpt-lesson-answer",
            examples: (card) => n3CardExamples(card),
            sentence: (card) => renderN3CardSentence(card, lesson)
        })}

        ${renderN3LessonGrammar(lesson)}

        ${renderN3LessonMiniReading(lesson)}

        <section class="n5-panel">
          <div>
            <h2>${escapeHtml(labels.sentences)}</h2>
            <p>${escapeHtml(labels.sentencesText)}</p>
          </div>
          <div class="n5-sentence-list">
            ${lesson.sentences.map((sentence) => `
              <article>
                <strong>${escapeHtml(sentence.jp)}</strong>
                <span>${escapeHtml(displayHiragana(sentence.reading || ""))}</span>
                <small>${escapeHtml(localized({ ru: sentence.ru, en: sentence.en }))}</small>
              </article>
            `).join("")}
          </div>
        </section>

        <section class="n5-panel" id="${escapeAttr(testId)}">
          <div>
            <h2>${escapeHtml(labels.exercises)}</h2>
            <p>${escapeHtml(labels.exercisesText)}</p>
          </div>
          <div class="n5-exercise-list">
            ${exercises.map((exercise) => renderN3Exercise(exercise)).join("")}
          </div>
        </section>

        <section class="n5-result-panel ${complete ? "is-complete" : ""}">
          <div>
            <h2>${escapeHtml(complete ? labels.lessonComplete : labels.lessonResult)}</h2>
            <p>${escapeHtml(complete ? labels.lessonCompleteText : labels.lessonResultText)}</p>
            <div class="tag-row">
              <span class="pill">${escapeHtml(labels.studiedKanji)}: ${cards.filter((card) => n3Course().studiedKanji[card.kanji]).length}/${lesson.kanji.length}</span>
              <span class="pill">${escapeHtml(labels.correct)}: ${correct}/${exercises.length}</span>
              ${miniReadingItem ? `<span class="pill">${escapeHtml(labels.miniReadingTitle)}: ${escapeHtml(miniReadingComplete ? labels.completed : labels.none)}</span>` : ""}
              <span class="pill">${escapeHtml(labels.difficult)}: ${escapeHtml(difficult || labels.none)}</span>
            </div>
            ${!complete && !readyToComplete ? `<p class="n5-feedback">${escapeHtml(lang() === "ru" ? "Завершите все кандзи и упражнения урока." : "Complete all kanji and exercises in the lesson.")}</p>` : ""}
          </div>
          <div class="actions">
            <button class="btn primary" type="button" data-action="n3-complete-lesson" data-id="${escapeAttr(lesson.id)}" ${(isLessonCompleted || !readyToComplete) ? 'disabled' : ''}>${escapeHtml(isLessonCompleted ? (lang() === "ru" ? "Урок завершён" : "Lesson completed") : labels.completeLesson)}</button>
            <button class="btn" type="button" data-action="n3-review" data-mode="difficult">${escapeHtml(labels.repeatMistakes)}</button>
            ${nextLesson ? `<a class="btn ghost" href="#jlpt/n3/${escapeAttr(nextLesson.id)}" data-action="n3-open-lesson" data-id="${escapeAttr(nextLesson.id)}">${escapeHtml(labels.nextLesson)}</a>` : `<button class="btn ghost" type="button" data-action="n3-final">${escapeHtml(labels.finalTest)}</button>`}
          </div>
        </section>
      </section>
    `;
    }
    function n3LessonReadingItem(lesson) {
        if (!lesson?.miniReadingId)
            return null;
        return state.n3Reading.find((item) => item.id === lesson.miniReadingId) || null;
    }
    function renderN3LessonMiniReading(lesson) {
        const labels = n3Labels();
        const item = n3LessonReadingItem(lesson);
        if (!item)
            return "";
        return `
      <section class="n5-panel">
        <div>
          <h2>${escapeHtml(labels.miniReadingTitle)}</h2>
          <p>${escapeHtml(labels.miniReadingText)}</p>
        </div>
        ${renderN3ReadingCard(item, "reading")}
      </section>
    `;
    }
    function renderN3KanjiStudyCard(card, lesson, index) {
        const labels = n3Labels();
        const progress = getCardProgress(card.id);
        const examples = n3CardExamples(card);
        const hint = n3CardHint(card, examples[0]);
        const written = Boolean(n3Course().writingPractice[card.kanji]);
        const difficult = Boolean(n3Course().difficultKanji[card.kanji]);
        return `
      <article class="n5-kanji-card ${difficult ? "is-difficult" : ""}">
        <div class="n5-kanji-topline">
          <span class="pill">${escapeHtml(labels.step)} ${index + 1}</span>
          <span class="pill">${escapeHtml(progress.state)}</span>
        </div>
        <div class="n5-big-kanji">${escapeHtml(card.kanji)}</div>
        <h3>${escapeHtml(cardMeaning(card))}</h3>
        <dl class="n5-readings">
          ${renderKanjiReadingDefinition(card, "onyomi", labels.onyomi, card.onyomi)}
          ${renderKanjiReadingDefinition(card, "kunyomi", labels.kunyomi, card.kunyomi || card.hiragana)}
        </dl>
        <div class="n5-word-list">
          ${examples.map((example) => `
            <p><b>${escapeHtml(example.word || card.kanji)}</b><span>${escapeHtml(displayHiragana(example.reading || ""))} · ${escapeHtml(exampleTranslation(example))}</span></p>
          `).join("")}
        </div>
        <p class="n5-hint">${escapeHtml(hint)}</p>
        ${renderN3CardSentence(card, lesson)}
        <div class="textbook-actions">
          <button class="btn primary" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="good" data-source="lesson">${escapeHtml(labels.addToSrs)}</button>
          <button class="btn success" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="easy">${escapeHtml(labels.know)}</button>
          <button class="btn warning" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="again" data-source="lesson">${escapeHtml(labels.hard)}</button>
          <button class="btn ghost" type="button" data-action="n3-writing-done" data-id="${escapeAttr(card.id)}">${escapeHtml(written ? labels.written : labels.markWritten)}</button>
        </div>
      </article>
    `;
    }
    function renderN3CardSentence(card, lesson) {
        const sentence = lesson.sentences.find((item) => item.jp.includes(card.kanji)) || lesson.sentences[0];
        if (!sentence)
            return "";
        const grammar = (lesson.grammarFocus || []).find((item) => sentence.jp.includes(String(item).replace(/[“~〜].*/, ""))) || lesson.grammarFocus?.[0] || "";
        return `
      <div class="n5-card-sentence">
        <strong>${escapeHtml(sentence.jp)}</strong>
        <span>${escapeHtml(displayHiragana(sentence.reading || ""))}</span>
        <small>${escapeHtml(localized({ ru: sentence.ru, en: sentence.en }))}</small>
        ${grammar ? `<small>${escapeHtml(n3Labels().grammar)}: ${escapeHtml(grammar)}</small>` : ""}
      </div>
    `;
    }
    function renderN3LessonGrammar(lesson) {
        const labels = n3Labels();
        const grammarItems = (lesson.grammarFocus || []).map((pattern) => n3GrammarByPattern(pattern)).filter(Boolean).slice(0, 3);
        if (!grammarItems.length)
            return "";
        return `
      <section class="n5-panel n3-grammar-panel">
        <div>
          <h2>${escapeHtml(labels.miniGrammar)}</h2>
          <p>${escapeHtml(labels.miniGrammarText)}</p>
        </div>
        <div class="n3-section-grid">
          ${grammarItems.map((item) => `
            <article class="n3-grammar-card">
              <span class="pill">${escapeHtml(item.pattern)}</span>
              <h3>${escapeHtml(localized(item.title))}</h3>
              <p>${escapeHtml(localized(item.explanation))}</p>
              ${item.formula ? `<code>${escapeHtml(lang() === "en" ? item.formulaEn || item.formula : item.formula)}</code>` : ""}
              ${item.examples?.[0] ? `<div class="n5-card-sentence"><strong>${escapeHtml(item.examples[0].jp)}</strong><span>${escapeHtml(item.examples[0].reading || "")}</span><small>${escapeHtml(localized({ ru: item.examples[0].ru, en: item.examples[0].en }))}</small></div>` : ""}
              <button class="btn ghost" type="button" data-action="n3-grammar-complete" data-id="${escapeAttr(item.id)}" data-value="${escapeAttr(localizedGrammarAnswer(item))}">${escapeHtml(n3Course().completedGrammar[item.id] ? labels.completed : labels.markGrammar)}</button>
            </article>
          `).join("")}
        </div>
      </section>
    `;
    }
    function renderN3ReviewPage(textbook) {
        const labels = n3Labels();
        const mode = n3Course().activeReviewMode || "due";
        const cards = n3ReviewCards(mode);
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · ${escapeHtml(t("review"))}</p>
            <h1>${escapeHtml(labels.reviewTitle)}</h1>
            <p>${escapeHtml(labels.reviewDescription)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn ghost" type="button" data-action="n3-final">${escapeHtml(labels.finalTest)}</button>
          </div>
        </div>
        <div class="jlpt-filter-bar" role="tablist" aria-label="N3 review modes">
          ${(state.n3Exercises?.reviewModes || []).map((item) => `
            <button class="btn ${mode === item.id ? "primary" : "ghost"}" type="button" data-action="n3-review" data-mode="${escapeAttr(item.id)}">${escapeHtml(localized(item.title))}</button>
          `).join("")}
        </div>
        <div class="n5-kanji-grid">
          ${cards.map((card, index) => renderN3ReviewCard(card, index)).join("") || `<article class="empty-state"><h3>${escapeHtml(labels.noReviewCards)}</h3></article>`}
        </div>
      </section>
    `;
    }
    function renderN3ReviewCard(card, index) {
        const labels = n3Labels();
        const progress = getCardProgress(card.id);
        return `
      <article class="n5-kanji-card n5-review-card">
        <div class="n5-kanji-topline">
          <span class="pill">${index + 1}</span>
          <span class="pill">${escapeHtml(progress.state)} · ${escapeHtml(formatDue(progress.dueAt))}</span>
        </div>
        <div class="n5-big-kanji">${escapeHtml(card.kanji)}</div>
        <h3>${escapeHtml(cardMeaning(card))}</h3>
        <p>${escapeHtml(n3CardExamples(card)[0]?.word || card.hiragana || "")} · ${escapeHtml(n3CardExamples(card)[0]?.reading || card.romaji || "")}</p>
        <div class="textbook-actions">
          <button class="btn success" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="easy">${escapeHtml(labels.know)}</button>
          <button class="btn warning" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="again">${escapeHtml(labels.hard)}</button>
        </div>
      </article>
    `;
    }
    function renderN3KanjiListPage(textbook) {
        const labels = n3Labels();
        const cards = n3AllCards();
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · 370</p>
            <h1>${escapeHtml(labels.kanjiListTitle)}</h1>
            <p>${escapeHtml(labels.kanjiListText)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn" type="button" data-action="n3-review" data-mode="all">${escapeHtml(labels.reviewAll)}</button>
          </div>
        </div>
        <div class="n5-kanji-grid n3-kanji-catalog">
          ${cards.map((card, index) => `
            <article class="n5-kanji-card">
              <div class="n5-kanji-topline"><span class="pill">${index + 1}/370</span><span class="pill">${escapeHtml(getCardProgress(card.id).state)}</span></div>
              <div class="n5-big-kanji">${escapeHtml(card.kanji)}</div>
              <h3>${escapeHtml(cardMeaning(card))}</h3>
              <p>${escapeHtml(n3CardExamples(card)[0]?.word || "")} · ${escapeHtml(n3CardExamples(card)[0]?.reading || "")}</p>
              <div class="textbook-actions">
                <button class="btn primary" type="button" data-action="n3-srs" data-id="${escapeAttr(card.id)}" data-rating="good">${escapeHtml(labels.addToSrs)}</button>
              </div>
            </article>
          `).join("")}
        </div>
      </section>
    `;
    }
    function renderN3GrammarPage(textbook) {
        const labels = n3Labels();
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · Grammar</p>
            <h1>${escapeHtml(labels.grammarTitle)}</h1>
            <p>${escapeHtml(labels.grammarText)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn ghost" type="button" data-action="n3-reading">${escapeHtml(labels.readingN3)}</button>
          </div>
        </div>
        <div class="metric-grid">
          ${renderMetric(labels.completedGrammar, `${Object.keys(n3Course().completedGrammar || {}).length}/${state.n3Grammar.length}`, labels.grammar, progressWidth(Object.keys(n3Course().completedGrammar || {}).length, state.n3Grammar.length))}
          ${renderMetric(labels.questions, state.n3Grammar.length, labels.grammar, 100)}
        </div>
        <div class="n3-section-grid">
          ${state.n3Grammar.map((item) => {
            const result = n3Course().grammarResults?.[item.id];
            return `
              <article class="n3-grammar-card ${result ? (result.correct ? "is-correct" : "is-wrong") : ""}">
                <span class="pill">${escapeHtml(item.order)} · ${escapeHtml(item.pattern)}</span>
                <h3>${escapeHtml(localized(item.title))}</h3>
                <p>${escapeHtml(localized(item.explanation))}</p>
                ${item.formula ? `<code>${escapeHtml(lang() === "en" ? item.formulaEn || item.formula : item.formula)}</code>` : ""}
                ${(item.examples || []).slice(0, 2).map((example) => `<div class="n5-card-sentence"><strong>${escapeHtml(example.jp)}</strong><span>${escapeHtml(displayHiragana(example.reading || ""))}</span><small>${escapeHtml(localized({ ru: example.ru, en: example.en }))}</small></div>`).join("")}
                ${item.question ? `<h4>${escapeHtml(localized(item.question))}</h4>` : ""}
                <div class="n5-option-grid">
                  ${(localizedGrammarOptions(item).length ? localizedGrammarOptions(item) : [localizedGrammarAnswer(item)]).map((option) => `
                    <button class="btn ${result?.selected === option ? (result.correct ? "success" : "warning") : "ghost"}" type="button" data-action="n3-grammar-complete" data-id="${escapeAttr(item.id)}" data-value="${escapeAttr(option)}">${escapeHtml(option)}</button>
                  `).join("")}
                </div>
                ${result ? `<p class="n5-feedback">${escapeHtml(result.correct ? labels.correctAnswer : `${labels.wrongAnswer}: ${localizedGrammarAnswer(item)}`)}</p>` : ""}
              </article>
            `;
        }).join("")}
        </div>
      </section>
    `;
    }
    function renderN3ReadingPage(textbook) {
        const labels = n3Labels();
        const viewedChanged = markJlptReadingViewed("N3", "n3_reading_page");
        const seededChanged = seedReadingExerciseSrs("N3");
        if (viewedChanged || seededChanged)
            saveProgress();
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · Reading</p>
            <h1>${escapeHtml(labels.readingTitle)}</h1>
            <p>${escapeHtml(labels.readingText)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn ghost" type="button" data-action="n3-listening">${escapeHtml(labels.listeningN3)}</button>
          </div>
        </div>
        <div class="n3-section-grid">
          ${state.n3Reading.map((item) => renderN3ReadingCard(item, "reading")).join("")}
        </div>
      </section>
    `;
    }
    function renderN3ListeningPage(textbook) {
        const labels = n3Labels();
        return `
      <section class="page textbooks-page n5-course-page n3-course-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · Listening</p>
            <h1>${escapeHtml(labels.listeningTitle)}</h1>
            <p>${escapeHtml(labels.listeningText)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn ghost" type="button" data-action="n3-final">${escapeHtml(labels.finalTest)}</button>
          </div>
        </div>
        <div class="n3-section-grid">
          ${state.n3Listening.map((item) => renderN3ReadingCard(item, "listening")).join("")}
        </div>
      </section>
    `;
    }
    function renderN3ReadingCard(item, mode) {
        const labels = n3Labels();
        const completed = mode === "reading" ? n3Course().completedReading[item.id] : n3Course().completedListening[item.id];
        const answerStore = mode === "reading" ? n3Course().readingAnswers : n3Course().listeningAnswers;
        const action = mode === "reading" ? "n3-reading-complete" : "n3-listening-complete";
        return `
      <article class="n3-reading-card ${completed ? "is-correct" : ""}">
        <span class="pill">${escapeHtml(localized(item.title))}</span>
        ${Array.isArray(item.dialogue) ? `<div class="n5-sentence-list">${item.dialogue.map((line) => `<article><strong>${escapeHtml(line)}</strong></article>`).join("")}</div>` : `<p class="n3-jp-text">${escapeHtml(item.jp || "")}</p>`}
        ${localized({ru:item.ru,en:item.en}) ? `<p>${escapeHtml(localized({ru:item.ru,en:item.en}))}</p>` : ""}
        ${(item.questions || []).map((question, index) => {
            const key = `${item.id}:${index}`;
            const result = answerStore?.[key];
            const options = Array.isArray(question.options) ? question.options : [];
            return `
            <div class="n3-question-block">
              <h3>${escapeHtml(localized(question.prompt || item.question || {}))}</h3>
              <div class="n5-option-grid">
                ${options.map((option) => `<button class="btn ${result?.selected === option.value ? (result.correct ? "success" : "warning") : "ghost"}" type="button" data-action="${escapeAttr(action)}" data-id="${escapeAttr(item.id)}" data-question="${escapeAttr(index)}" data-value="${escapeAttr(option.value)}">${escapeHtml(localized(option.label || option))}</button>`).join("")}
              </div>
              ${result ? `<p class="n5-feedback">${escapeHtml(result.correct ? labels.correctAnswer : labels.wrongAnswer)}</p>` : ""}
            </div>
          `;
        }).join("")}
      </article>
    `;
    }
    function renderN3FinalTestPage(textbook) {
        const labels = n3Labels();
        const config = state.n3FinalTest || {};
        const questions = buildN3FinalQuestions();
        const test = n3Course().finalTest;
        const stats = finalTestQuestionStats(test, questions);
        const answered = stats.answered;
        const ready = stats.ready;
        // AGGRESSIVE FIX for final test result display bug (same as N5):
        if (test && typeof test.score === 'number' && test.score > 0 && test.totalQuestions > 0) {
            const calc = Math.round((test.score / test.totalQuestions) * 100);
            if (!test.percent || test.percent === 0 || test.percent !== calc) {
                test.percent = calc;
            }
            if (!test.completedAt) {
                test.completedAt = new Date().toISOString();
            }
            saveProgress();
        }
        const completed = Boolean(test.completedAt) || (typeof test.percent === "number" && test.percent > 0) || (typeof test.score === "number" && test.score > 0);
        const displayPercent = (typeof test.percent === "number" && test.percent > 0) ? test.percent : (Number(test.score || 0) && test.totalQuestions ? Math.round((test.score / test.totalQuestions) * 100) : 0);
        return `
      <section class="page textbooks-page n5-course-page n3-course-page n5-final-page">
        <div class="section-head">
          <div>
            <p class="eyebrow">JLPT N3 · Final</p>
            <h1>${escapeHtml(localized(config.title || {}))}</h1>
            <p>${escapeHtml(localized(config.description || {}))}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="n3-overview">${escapeHtml(labels.backToN3)}</button>
            <button class="btn" type="button" data-action="n3-final-reset">${escapeHtml(labels.resetTest)}</button>
          </div>
        </div>

        <div class="metric-grid">
          ${renderMetric(labels.questions, `${answered}/${questions.length}`, labels.finalTest, progressWidth(answered, questions.length))}
          ${renderMetric(labels.score, completed || displayPercent > 0 ? `${displayPercent}%` : "—", `${config.passingPercent || 80}%`, completed || displayPercent > 0 ? displayPercent : 0)}
          ${renderMetric(labels.mistakes, completed ? (test.mistakes || []).length : 0, labels.difficult, completed ? progressWidth((test.mistakes || []).length, questions.length) : 0)}
        </div>

        ${completed ? `
          <section class="n5-result-panel ${test.passed ? "is-complete" : ""}">
            <div>
              <h2>${escapeHtml(test.passed ? labels.finalPassed : labels.finalNeedsReview)}</h2>
              <p>${escapeHtml(test.passed ? labels.finalPassedText : labels.finalNeedsReviewText)}</p>
            </div>
            <button class="btn primary" type="button" data-action="n3-review" data-mode="difficult">${escapeHtml(labels.repeatMistakes)}</button>
            ${renderJlptNextLevelButton("N3", "btn primary")}
          </section>
        ` : ""}

        <div class="n5-exercise-list">
          ${questions.map((question, index) => renderN3FinalQuestion(question, index)).join("")}
        </div>
        ${ready ? "" : `<p class="n5-feedback">${escapeHtml(lang() === "ru" ? "Ответь на все вопросы перед завершением теста." : "Answer all questions before finishing the test.")}</p>`}
        <div class="n5-final-actions">
          <button class="btn primary" type="button" data-action="n3-final-submit" ${state.finalTestBusy ? "disabled" : ""}>${escapeHtml(labels.submitFinal)}</button>
          ${renderJlptNextLevelButton("N3", "btn ghost")}
          <button class="btn ghost" type="button" data-action="n3-review" data-mode="all">${escapeHtml(labels.reviewAll)}</button>
        </div>
      </section>
    `;
    }
    function renderN3FinalQuestion(question, index) {
        const answer = n3Course().finalTest.answers?.[question.id];
        const complete = Boolean(n3Course().finalTest.completedAt);
        return `
      <article class="n5-exercise-card ${complete ? (answer === question.answer ? "is-correct" : "is-wrong") : ""}">
        <span class="pill">${index + 1} · ${escapeHtml(question.type)}</span>
        <h3>${escapeHtml(question.prompt)}</h3>
        <div class="n5-option-grid">
          ${question.options.map((option) => {
            const selectedOption = answer === option.value;
            const answerOption = complete && option.value === question.answer;
            return `<button class="btn ${answerOption ? "success" : selectedOption ? "primary" : "ghost"}" type="button" data-action="n3-final-answer" data-id="${escapeAttr(question.id)}" data-value="${escapeAttr(option.value)}">${escapeHtml(option.label)}</button>`;
        }).join("")}
        </div>
        ${complete && answer !== question.answer ? `<p class="n5-feedback">${escapeHtml(n3Labels().wrongAnswer)}: ${escapeHtml(question.answerLabel)}</p>` : ""}
      </article>
    `;
    }
    return { renderCoursePage: renderN3CoursePage };
}
