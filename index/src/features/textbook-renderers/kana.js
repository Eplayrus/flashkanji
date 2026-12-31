// Lazy route renderer. State and synchronous study helpers are injected by app.js.
export function createKanaRenderer({
    ensureKanaCourseData, escapeAttr, escapeHtml, exampleWord, formatDue, hasFlashKanjiReturningSignals,
    kanaCardNamespace, kanaCatalogEntry, kanaCourseData, kanaCourseProgress, kanaDisplayBody, kanaExerciseDraftKey,
    kanaExerciseProgress, kanaExerciseTotal, kanaLabels, kanaLessonCharacterIndex, kanaLessonExampleForCharacter, kanaLessonSummary,
    kanaProgressRoot, kanaReviewCards, lang, loadBootAncillaryData, migrateCardProgress, normalizeKanaReviewStorage,
    notFound, parseKanaLessonBody, progressWidth, rememberKanaRoute, render, renderKanaLoadingPage,
    renderMetric, renderNotFoundPage, renderRouteError, renderShareButton, renderStatePill, srsButtonLabels,
    state,
}) {
    function renderKanaCoursePage(slug) {
        const key = String(slug || "").toLowerCase();
        const entry = kanaCatalogEntry(key);
        const labels = kanaLabels();
        if (!entry && !state.bootAncillaryLoaded) {
            void loadBootAncillaryData({ hadPriorVisit: hasFlashKanjiReturningSignals(state.progress) }).catch((error) => console.warn("Boot ancillary data failed to load.", error));
            return renderKanaLoadingPage({ title: key, pdf_url: "" }, labels);
        }
        if (!entry)
            return renderRouteError(new Error(labels.noCourse));
        const course = kanaCourseData(key);
        if (!course) {
            void ensureKanaCourseData(key).then(() => render()).catch(() => render());
            if (state.kanaCourseErrors[key])
                return renderRouteError(state.kanaCourseErrors[key]);
            return renderKanaLoadingPage(entry, labels);
        }
        const subroute = String(state.activeTextbookSubroute || "").toLowerCase();
        if (subroute === "reference")
            return renderKanaReferencePage(course, labels);
        if (subroute === "sources")
            return renderKanaSourcesPage(course, labels);
        if (subroute === "review")
            return renderKanaReviewPage(course, labels);
        if (subroute === "final" || subroute === "final-test")
            return renderKanaFinalPage(course, labels);
        if (/^practice-\d+$/i.test(subroute)) {
            const practice = course.reading_practice?.find((item) => item.id === subroute);
            return practice ? renderKanaPracticePage(course, practice, labels) : renderNotFoundPage(notFound("hash", "entity-not-found", `textbooks/${key}/${subroute}`, ["textbooks", key, subroute]));
        }
        if (/^lesson-\d+$/i.test(subroute)) {
            const lesson = course.lessons?.find((item) => item.id === subroute);
            return lesson ? renderKanaLessonPage(course, lesson, labels) : renderNotFoundPage(notFound("hash", "entity-not-found", `textbooks/${key}/${subroute}`, ["textbooks", key, subroute]));
        }
        return renderKanaOverviewPage(course, labels);
    }
    function renderKanaOverviewPage(course, labels) {
        const progress = kanaCourseProgress(course.slug);
        const firstLesson = course.lessons?.[0]?.id || "";
        const currentRoute = progress.currentRoute || firstLesson;
        rememberKanaRoute(course.slug, currentRoute);
        const completedLessons = course.lessons.filter((lesson) => kanaLessonSummary(course.slug, lesson).passed).length;
        return `
      <section class="page textbooks-page n5-course-page kana-course-page">
        <div class="section-head n5-course-head">
          <div>
            <p class="eyebrow">Flash Kanji · ${escapeHtml(labels.russianCourse)}</p>
            <h1>${escapeHtml(course.title)} <span lang="ja">${escapeHtml(course.native_title)}</span></h1>
            <p>${escapeHtml(course.description)}</p>
          </div>
          <div class="actions">
            <button class="btn ghost" type="button" data-action="route" data-route="textbooks">${escapeHtml(labels.allTextbooks)}</button>
            <a class="btn primary" href="#textbooks/${escapeAttr(course.slug)}/${escapeAttr(currentRoute)}">${escapeHtml(progress.currentRoute ? labels.continue : labels.start)}</a>
            <a class="btn ghost" href="${escapeAttr(course.source.pdf_file)}" download="${escapeAttr((course.source.pdf_file || "").split("/").pop() || `${course.slug}.pdf`)}" target="_blank" rel="noopener" data-action="kana-download-pdf" data-course="${escapeAttr(course.slug)}">${escapeHtml(lang()==="en" ? course.source?.pdf_label_en || "Original PDF (Russian edition)" : labels.downloadPdf)}</a>
          </div>
        </div>
        <article class="jlpt-textbook-hero kana-course-hero">
          <div class="kana-hero-symbol" aria-hidden="true">${escapeHtml(course.native_title)}</div>
          <div class="jlpt-textbook-body">
            <span class="pill">${escapeHtml(labels.russianCourse)}</span>
            <h2>${escapeHtml(course.title)}</h2>
            <p>${escapeHtml(kanaDisplayBody(course.reference || {},lang()).slice(0,3).join(" ") || course.description)}</p>
            <div class="tag-row">
              <span class="pill">${escapeHtml(course.stats.lesson_count)} ${escapeHtml(labels.lessonsCount)}</span>
              <span class="pill">${escapeHtml(course.stats.base_character_count)} ${escapeHtml(labels.characters)}</span>
              <span class="pill">${escapeHtml(course.stats.task_count)} ${escapeHtml(labels.taskCount)}</span>
            </div>
          </div>
        </article>
        <div class="metric-grid">
          ${renderMetric(labels.lessons, completedLessons, `${course.lessons.length}`, progressWidth(completedLessons, Math.max(1, course.lessons.length)))}
          ${renderMetric(labels.practice, course.reading_practice.length, labels.russianCourse, 100)}
          ${renderMetric(labels.final, progress.finalTest?.score || 0, `${progress.finalTest?.total || 0}`, progressWidth(progress.finalTest?.score || 0, Math.max(1, progress.finalTest?.total || 1)))}
          ${renderMetric(labels.review, kanaReviewCards(course, "due").length, labels.characters, progressWidth(kanaReviewCards(course, "due").length, Math.max(1, course.base_characters.length)))}
        </div>
        <div class="actions kana-course-tabs">
          <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}/reference">${escapeHtml(labels.reference)}</a>
          <button class="btn ghost" type="button" data-action="route" data-route="review">${escapeHtml(labels.review)}</button>
          <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}/final">${escapeHtml(labels.final)}</a>
          <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}/sources">${escapeHtml(labels.sources)}</a>
          <button class="btn ghost" type="button" data-action="kana-toggle-romaji">${escapeHtml(kanaProgressRoot().settings.showRomaji ? labels.hideRomaji : labels.showRomaji)}</button>
        </div>
        <div class="section-head">
          <div>
            <h2>${escapeHtml(labels.lessons)}</h2>
            <p>${escapeHtml(lang() === "ru" ? "Курсы азбук независимы: хирагана не блокирует катакану и наоборот." : "Kana courses are independent: hiragana does not lock katakana and vice versa.")}</p>
          </div>
        </div>
        <div class="lesson-grid kana-lesson-grid">
          ${course.lessons.map((lesson) => renderKanaLessonTile(course, lesson, labels)).join("")}
        </div>
        <div class="section-head">
          <div>
            <h2>${escapeHtml(labels.practice)}</h2>
            <p>${escapeHtml(lang() === "ru" ? "Пять блоков чтения из PDF без обязательного ромадзи." : "Five PDF reading practice blocks without mandatory romaji.")}</p>
          </div>
        </div>
        <div class="lesson-grid kana-practice-grid">
          ${course.reading_practice.map((practice) => renderKanaPracticeTile(course, practice, labels)).join("")}
        </div>
      </section>
    `;
    }
    function renderKanaLessonTile(course, lesson, labels) {
        const summary = kanaLessonSummary(course.slug, lesson);
        const status = summary.passed ? labels.passed : summary.completed ? labels.notPassed : labels.start;
        const percent = summary.completed ? Math.round((summary.latestScore / Math.max(1, kanaExerciseTotal(lesson.exercises))) * 100) : 0;
        return `
        <article class="lesson-card kana-lesson-card">
          <div class="lesson-card-main">
            <span class="pill">#${escapeHtml(lesson.order)}</span>
            <h3>${escapeHtml(lesson.title)}</h3>
            <p class="kana-character-row" lang="ja">${lesson.focus_characters.slice(0, 16).map((item) => `<span>${escapeHtml(item.kana)}</span>`).join("")}</p>
            <div class="progress mini"><span style="width:${progressWidth(percent, 100)}%"></span></div>
            <p>${escapeHtml(status)} · ${escapeHtml(percent)}%</p>
          </div>
          <a class="btn primary" href="#textbooks/${escapeAttr(course.slug)}/${escapeAttr(lesson.id)}">${escapeHtml(summary.completed ? labels.continue : labels.start)}</a>
        </article>
      `;
    }
    function renderKanaPracticeTile(course, practice, labels) {
        const progress = kanaCourseProgress(course.slug).practices[practice.id];
        const total = kanaExerciseTotal(practice.exercises);
        const score = Number(progress?.latestScore || 0);
        return `
        <article class="lesson-card kana-lesson-card">
          <div class="lesson-card-main">
            <span class="pill">${escapeHtml(labels.practice)} ${escapeHtml(practice.order)}</span>
            <h3>${escapeHtml(practice.title)}</h3>
            <p>${escapeHtml(kanaDisplayBody(practice,lang()).slice(0,2).join(" "))}</p>
            <div class="progress mini"><span style="width:${progressWidth(score, Math.max(1, total))}%"></span></div>
          </div>
          <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}/${escapeAttr(practice.id)}">${escapeHtml(labels.practice)}</a>
        </article>
      `;
    }
    function renderKanaLessonPage(course, lesson, labels) {
        const courseProgress = kanaCourseProgress(course.slug);
        rememberKanaRoute(course.slug, lesson.id);
        const summary = kanaLessonSummary(course.slug, lesson);
        const total = kanaExerciseTotal(lesson.exercises);
        const sections = parseKanaLessonBody(lesson);
        const writingDone = Boolean(courseProgress.writing?.[lesson.id]);
        return `
      <section class="page textbooks-page n5-course-page n5-lesson-page kana-course-page kana-lesson-page">
        <div class="kana-lesson-shell">
          ${renderKanaLessonHero(course, lesson, labels, sections, summary, total)}
          ${renderKanaLessonCharacterFlow(course, lesson, labels, sections)}
          ${renderKanaExplanationSection(sections.explanations, labels)}
          ${renderKanaExamplesSection(sections.examples, labels)}
          <section class="kana-lesson-step kana-practice-step" aria-labelledby="kanaPracticeTitle">
            <div class="kana-step-heading">
              <span class="pill">05</span>
              <h2 id="kanaPracticeTitle">${escapeHtml(labels.practiceBlock)}</h2>
              <p>${escapeHtml(labels.practiceHint)}</p>
            </div>
            <div class="kana-practice-stack">
              ${lesson.exercises.map((exercise) => renderKanaExerciseForm(course.slug, lesson.id, "lesson", exercise, labels)).join("")}
            </div>
          </section>
          <section class="kana-lesson-step kana-self-check-step" aria-labelledby="kanaSelfCheckTitle">
            <div class="kana-step-heading">
              <span class="pill">06</span>
              <h2 id="kanaSelfCheckTitle">${escapeHtml(labels.selfCheck)}</h2>
              <p>${escapeHtml(labels.selfCheckHint)}</p>
            </div>
            <article class="jlpt-section-card kana-writing-card" id="kana-writing-practice">
              <h3>${escapeHtml(labels.manualWriting)}</h3>
              <p>${escapeHtml(lesson.writing?.prompt || labels.noAutoWriting)}</p>
              <p class="muted">${escapeHtml(labels.noAutoWriting)}</p>
              <button class="btn ${writingDone ? "ghost" : "primary"}" type="button" data-action="kana-writing-done" data-course="${escapeAttr(course.slug)}" data-lesson="${escapeAttr(lesson.id)}">${escapeHtml(writingDone ? labels.writeDone : labels.markWriting)}</button>
            </article>
          </section>
        </div>
      </section>
    `;
    }
    function renderKanaLessonHero(course, lesson, labels, sections, summary, total) {
        const score = Number(summary?.latestScore || 0);
        const percent = progressWidth(score, Math.max(1, total));
        const goal = sections.goal.length ? sections.goal.join(" ") : kanaDisplayBody(lesson,lang()).slice(0,2).join(" ");
        return `
        <article class="kana-lesson-hero-card" aria-labelledby="kanaLessonTitle">
          <div class="kana-lesson-hero-copy">
            <p class="eyebrow">Flash Kanji · ${escapeHtml(course.title)} · ${escapeHtml(labels.lesson)} ${escapeHtml(lesson.order || "")}</p>
            <h1 id="kanaLessonTitle">${escapeHtml(lesson.title)} <span lang="ja">${escapeHtml(course.native_title)}</span></h1>
            <p>${escapeHtml(goal)}</p>
            <div class="kana-lesson-progress-row">
              <span>${escapeHtml(labels.lessonProgress)}: ${escapeHtml(score)}/${escapeHtml(total)}</span>
              <div class="achievement-progress" aria-hidden="true"><i style="width:${percent}%"></i></div>
            </div>
          </div>
          <div class="kana-lesson-hero-aside" aria-label="${escapeAttr(labels.newSigns)}">
            <span class="pill">${escapeHtml(labels.newSigns)} · ${escapeHtml(lesson.focus_characters.length)}</span>
            <div class="kana-hero-signs" lang="ja">
              ${lesson.focus_characters.map((item) => `<span>${escapeHtml(item.kana)}</span>`).join("")}
            </div>
            <div class="actions">
              <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}">${escapeHtml(course.title)}</a>
              <button class="btn ghost" type="button" data-action="route" data-route="textbooks">${escapeHtml(labels.allTextbooks)}</button>
              <button class="btn ghost" type="button" data-action="kana-toggle-romaji">${escapeHtml(kanaProgressRoot().settings.showRomaji ? labels.hideRomaji : labels.showRomaji)}</button>
              ${renderShareButton("textbook", { level: course.slug, subroute: lesson.id })}
            </div>
          </div>
        </article>
      `;
    }
    function renderKanaLessonCharacterFlow(course, lesson, labels, sections) {
        const characters = lesson.focus_characters || [];
        if (!characters.length)
            return "";
        const index = kanaLessonCharacterIndex(course.slug, lesson);
        const isComplete = index >= characters.length;
        const current = characters[Math.min(index, characters.length - 1)];
        const progressLabel = `${Math.min(index + 1, characters.length)} / ${characters.length}`;
        const percent = progressWidth(Math.min(index, characters.length), Math.max(1, characters.length));
        if (isComplete) {
            return `
        <section class="kana-lesson-step kana-character-flow" data-section="kana-character-study-card" aria-labelledby="kanaCharacterFlowTitle">
          <div class="kana-step-heading">
            <span class="pill">01</span>
            <h2 id="kanaCharacterFlowTitle">${escapeHtml(labels.characterCard)}</h2>
            <p>${escapeHtml(labels.characterCardHint)}</p>
          </div>
          <article class="study-card kana-character-study-card is-complete" data-kana-character-card>
            <div class="study-topline">
              <div class="tag-row compact-tags">
                <span class="pill">${escapeHtml(course.title)}</span>
                <span class="pill">${escapeHtml(labels.cardProgress)} ${escapeHtml(`${characters.length} / ${characters.length}`)}</span>
              </div>
            </div>
            <h3>${escapeHtml(labels.cardComplete)}</h3>
            <p>${escapeHtml(labels.cardCompleteHint)}</p>
            <div class="kana-card-strip" lang="ja" aria-label="${escapeAttr(labels.newSigns)}">
              ${characters.map((item) => `<span class="is-done">${escapeHtml(item.kana)}</span>`).join("")}
            </div>
            <div class="actions">
              <button class="btn ghost" type="button" data-action="kana-lesson-card-reset" data-course="${escapeAttr(course.slug)}" data-lesson="${escapeAttr(lesson.id)}">${escapeHtml(labels.backToFirstCard)}</button>
              <a class="btn primary" href="#kanaPracticeTitle">${escapeHtml(labels.practiceBlock)}</a>
            </div>
          </article>
        </section>
      `;
        }
        const review = normalizeKanaReviewStorage(course.slug);
        const cardId = kanaCardNamespace(course.slug, current.kana);
        const progress = migrateCardProgress(review[cardId] || null);
        const example = kanaLessonExampleForCharacter(sections.examples, current.kana);
        const showRomaji = kanaProgressRoot().settings.showRomaji;
        const labelsSrs = srsButtonLabels();
        return `
        <section class="kana-lesson-step kana-character-flow" data-section="kana-character-study-card" aria-labelledby="kanaCharacterFlowTitle">
          <div class="kana-step-heading">
            <span class="pill">01</span>
            <h2 id="kanaCharacterFlowTitle">${escapeHtml(labels.characterCard)}</h2>
            <p>${escapeHtml(labels.characterCardHint)}</p>
          </div>
          <article class="study-card kana-character-study-card" data-kana-character-card data-kana-card-id="${escapeAttr(cardId)}">
            <div class="study-topline">
              <div class="tag-row compact-tags">
                <span class="pill">${escapeHtml(course.title)}</span>
                ${renderStatePill(progress.state)}
                <span class="pill">${escapeHtml(labels.cardProgress)} ${escapeHtml(progressLabel)}</span>
              </div>
              <button class="audio-trigger" type="button" data-action="play-kana-tts" data-text="${escapeAttr(current.kana)}" aria-label="${escapeAttr(labels.tts)}">🔊</button>
            </div>
            <div class="kanji-focus kana-lesson-focus" lang="ja" aria-label="${escapeAttr(current.kana)}">${escapeHtml(current.kana)}</div>
            <h3>${escapeHtml(labels.reading)}: ${escapeHtml(showRomaji && current.romaji ? current.romaji : current.kana)}</h3>
            <p class="label">${escapeHtml(course.title)} · ${escapeHtml(current.strokes ? `${current.strokes} ${labels.strokes.toLowerCase()}` : labels.characters)} · ${escapeHtml(formatDue(progress.dueAt))}</p>
            <div class="kana-character-details">
              <div>
                <span>${escapeHtml(labels.reading)}</span>
                <strong>${escapeHtml(current.romaji || "—")}</strong>
              </div>
              <div>
                <span>${escapeHtml(labels.strokes)}</span>
                <strong>${escapeHtml(current.strokes || "—")}</strong>
              </div>
              <div>
                <span>${escapeHtml(labels.strokeOrder)}</span>
                <a href="#kana-writing-practice">${escapeHtml(labels.manualWriting)}</a>
              </div>
            </div>
            ${example ? `
              <div class="lesson-player-sentence kana-character-example">
                <small>${escapeHtml(labels.exampleWord)}</small>
                <strong lang="ja">${escapeHtml(exampleWord(example))}</strong>
                <p>${escapeHtml(example.reading)} · ${escapeHtml(example.meaning)}</p>
              </div>
            ` : ""}
            <div class="kana-card-strip" lang="ja" aria-label="${escapeAttr(labels.newSigns)}">
              ${characters.map((item, itemIndex) => `<span class="${itemIndex < index ? "is-done" : itemIndex === index ? "is-current" : ""}">${escapeHtml(item.kana)}</span>`).join("")}
            </div>
            <div class="progress mini" aria-hidden="true"><span style="width:${percent}%"></span></div>
            <div class="rating-grid srs-binary-grid">
              <button class="btn danger" type="button" data-action="kana-lesson-card" data-course="${escapeAttr(course.slug)}" data-lesson="${escapeAttr(lesson.id)}" data-kana="${escapeAttr(current.kana)}" data-rating="forgot">${escapeHtml(labelsSrs.forgot)} <small>${escapeHtml(labelsSrs.forgotHint)}</small></button>
              <button class="btn success" type="button" data-action="kana-lesson-card" data-course="${escapeAttr(course.slug)}" data-lesson="${escapeAttr(lesson.id)}" data-kana="${escapeAttr(current.kana)}" data-rating="remember">${escapeHtml(labelsSrs.remember)} <small>${escapeHtml(labelsSrs.rememberHint)}</small></button>
            </div>
          </article>
        </section>
      `;
    }
    function renderKanaNewSignsSection(lesson, labels) {
        return `
        <section class="kana-lesson-step" aria-labelledby="kanaNewSignsTitle">
          <div class="kana-step-heading">
            <span class="pill">01</span>
            <h2 id="kanaNewSignsTitle">${escapeHtml(labels.newSigns)}</h2>
            <p>${escapeHtml(labels.newSignsHint)}</p>
          </div>
          <div class="kana-new-sign-grid">
            ${lesson.focus_characters.map((item) => `
              <article class="kana-new-sign-card">
                <span lang="ja">${escapeHtml(item.kana)}</span>
                ${kanaProgressRoot().settings.showRomaji && item.romaji ? `<small>${escapeHtml(item.romaji)}</small>` : ""}
              </article>
            `).join("")}
          </div>
        </section>
      `;
    }
    function renderKanaReadWriteSection(lesson, labels) {
        return `
        <section class="kana-lesson-step" aria-labelledby="kanaReadWriteTitle">
          <div class="kana-step-heading">
            <span class="pill">02</span>
            <h2 id="kanaReadWriteTitle">${escapeHtml(labels.readWrite)}</h2>
            <p>${escapeHtml(labels.readWriteHint)}</p>
          </div>
          <div class="kana-readwrite-grid">
            ${lesson.focus_characters.map((item) => `
              <article class="kana-readwrite-card">
                <div>
                  <span class="kana-readwrite-symbol" lang="ja">${escapeHtml(item.kana)}</span>
                  <p>${escapeHtml(labels.reading)}: <strong>${escapeHtml(item.romaji || "—")}</strong></p>
                  <p>${escapeHtml(labels.strokes)}: <strong>${escapeHtml(item.strokes || "—")}</strong></p>
                </div>
                <div class="actions">
                  <button class="btn ghost" type="button" data-action="play-kana-tts" data-text="${escapeAttr(item.kana)}">🔊 ${escapeHtml(labels.tts)}</button>
                  <a class="btn ghost" href="#kana-writing-practice">${escapeHtml(labels.strokeOrder)}</a>
                </div>
              </article>
            `).join("")}
          </div>
        </section>
      `;
    }
    function renderKanaExplanationSection(explanations, labels) {
        if (!explanations.length)
            return "";
        return `
        <section class="kana-lesson-step" aria-labelledby="kanaExplanationTitle">
          <div class="kana-step-heading">
            <span class="pill">03</span>
            <h2 id="kanaExplanationTitle">${escapeHtml(labels.explanation)}</h2>
            <p>${escapeHtml(labels.explanationHint)}</p>
          </div>
          <div class="kana-explanation-grid">
            ${explanations.map((section) => `
              <article class="jlpt-section-card kana-explanation-card">
                <h3>${escapeHtml(section.title)}</h3>
                ${section.body.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}
              </article>
            `).join("")}
          </div>
        </section>
      `;
    }
    function renderKanaExamplesSection(examples, labels) {
        if (!examples?.rows?.length)
            return "";
        const headers = examples.headers.length === 3 ? examples.headers : [labels.example, labels.reading, labels.meaning];
        return `
        <section class="kana-lesson-step" aria-labelledby="kanaExamplesTitle">
          <div class="kana-step-heading">
            <span class="pill">04</span>
            <h2 id="kanaExamplesTitle">${escapeHtml(labels.examples)}</h2>
            <p>${escapeHtml(examples.title || labels.examplesHint)}</p>
          </div>
          <div class="kana-examples-table-wrap">
            <table class="kana-examples-table">
              <thead>
                <tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join("")}</tr>
              </thead>
              <tbody>
                ${examples.rows.map((row) => `
                  <tr>
                    ${row.map((cell, index) => `<td data-label="${escapeAttr(headers[index] || "")}"${index === 0 ? ' lang="ja"' : ""}>${escapeHtml(cell)}</td>`).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </section>
      `;
    }
    function renderKanaPracticePage(course, practice, labels) {
        rememberKanaRoute(course.slug, practice.id);
        return `
      <section class="page textbooks-page n5-course-page kana-course-page kana-practice-page">
        ${renderKanaPageHead(course, practice.title, labels, practice.id)}
        <article class="jlpt-lesson-hero">
          <div>
            <span class="pill">${escapeHtml(labels.practice)} ${escapeHtml(practice.order)}</span>
            <h2>${escapeHtml(practice.title)}</h2>
            ${renderKanaBodySections(kanaDisplayBody(practice,lang()))}
          </div>
        </article>
        ${practice.exercises.map((exercise) => renderKanaExerciseForm(course.slug, practice.id, "practice", exercise, labels)).join("")}
      </section>
    `;
    }
    function renderKanaFinalPage(course, labels) {
        rememberKanaRoute(course.slug, "final");
        return `
      <section class="page textbooks-page n5-course-page n5-final-page kana-course-page kana-final-page">
        ${renderKanaPageHead(course, labels.final, labels, "final")}
        <article class="jlpt-lesson-hero">
          <div>
            <span class="pill">${escapeHtml(labels.final)}</span>
            <h2>${escapeHtml(course.final_test.title)}</h2>
            <p>${escapeHtml(kanaDisplayBody(course.final_test,lang()).slice(0,4).join(" "))}</p>
          </div>
        </article>
        ${(course.final_test.sections || []).map((exercise) => renderKanaExerciseForm(course.slug, "final", "final", exercise, labels)).join("")}
      </section>
    `;
    }
    function renderKanaReferencePage(course, labels) {
        return `
      <section class="page textbooks-page n5-course-page kana-course-page">
        ${renderKanaPageHead(course, labels.reference, labels, "reference")}
        <article class="jlpt-section-card">
          <h2>${escapeHtml(course.reference.title)}</h2>
          ${renderKanaBodySections(kanaDisplayBody(course.reference,lang()))}
        </article>
        <div class="kana-table-grid">
          ${course.base_characters.map((item) => renderKanaCharacterButton(item)).join("")}
        </div>
      </section>
    `;
    }
    function renderKanaSourcesPage(course, labels) {
        return `
      <section class="page textbooks-page n5-course-page kana-course-page">
        ${renderKanaPageHead(course, labels.sources, labels, "sources")}
        <article class="jlpt-section-card">
          <h2>${escapeHtml(labels.sourcePdf)}</h2>
          <p>SHA-256: <code>${escapeHtml(course.source.sha256)}</code></p>
          <p>${escapeHtml(course.source.publisher)} · ${escapeHtml(course.source.revision)} · ${escapeHtml(course.source.site)}</p>
          <a class="btn primary" href="${escapeAttr(course.source.pdf_file)}" download="${escapeAttr((course.source.pdf_file || "").split("/").pop() || `${course.slug}.pdf`)}" target="_blank" rel="noopener">${escapeHtml(lang()==="en" ? course.source?.pdf_label_en || "Original PDF (Russian edition)" : labels.downloadPdf)}</a>
        </article>
        <article class="jlpt-section-card">
          <h2>${escapeHtml(labels.sources)}</h2>
          <ul>${(course.sources || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </article>
      </section>
    `;
    }
    function renderKanaReviewPage(course, labels) {
        return `
      <section class="page textbooks-page n5-course-page kana-course-page kana-review-page">
        ${renderKanaPageHead(course, labels.review, labels, "review")}
        <article class="empty-state kana-review-entry">
          <span class="kanji-char" lang="ja">${escapeHtml(course.native_title)}</span>
          <h2>${escapeHtml(lang() === "ru" ? "Повторение теперь общее" : "Review is unified now")}</h2>
          <p>${escapeHtml(lang() === "ru"
            ? "Хирагана, катакана и кандзи идут через один экран SRS Flash Kanji: одна карточка за раз, общие кнопки «Не помню» и «Помню», раздельная статистика по ID."
            : "Hiragana, katakana and kanji now use the same Flash Kanji SRS screen: one card at a time, shared Forgot/Remember actions, independent card IDs.")}</p>
          <div class="actions">
            <button class="btn primary" type="button" data-action="route" data-route="review">${escapeHtml(labels.review)}</button>
            <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}">${escapeHtml(course.title)}</a>
          </div>
        </article>
      </section>
    `;
    }
    function renderKanaPageHead(course, title, labels, subroute) {
        return `
        <div class="section-head n5-course-head">
          <div>
            <p class="eyebrow">Flash Kanji · ${escapeHtml(course.title)}</p>
            <h1>${escapeHtml(title)} <span lang="ja">${escapeHtml(course.native_title)}</span></h1>
          </div>
          <div class="actions">
            <a class="btn ghost" href="#textbooks/${escapeAttr(course.slug)}">${escapeHtml(course.title)}</a>
            <button class="btn ghost" type="button" data-action="route" data-route="textbooks">${escapeHtml(labels.allTextbooks)}</button>
            <button class="btn ghost" type="button" data-action="kana-toggle-romaji">${escapeHtml(kanaProgressRoot().settings.showRomaji ? labels.hideRomaji : labels.showRomaji)}</button>
            ${renderShareButton("textbook", { level: course.slug, subroute })}
          </div>
        </div>
      `;
    }
    function renderKanaBodySections(lines = []) {
        const chunks = [];
        for (const line of lines.slice(0, 40)) {
            if (/^(Цель раздела|Знаки урока|Произношение|Типичная ошибка|Слова|Пример|Модельные|Набор|Три служебных|Одна мора|Пауза|Гласный|Средняя точка)/i.test(line)) {
                chunks.push(`<h3>${escapeHtml(line)}</h3>`);
            }
            else {
                chunks.push(`<p>${escapeHtml(line)}</p>`);
            }
        }
        return chunks.join("");
    }
    function renderKanaCharacterButton(item) {
        return `
        <button class="kana-char-chip" type="button" data-action="play-kana-tts" data-text="${escapeAttr(item.kana)}">
          <span lang="ja">${escapeHtml(item.kana)}</span>
          ${kanaProgressRoot().settings.showRomaji && item.romaji ? `<small>${escapeHtml(item.romaji)}</small>` : ""}
        </button>
      `;
    }
    function renderKanaExerciseForm(courseSlug, ownerId, ownerType, exercise, labels) {
        const result = kanaExerciseProgress(courseSlug, ownerId, ownerType, exercise.id);
        const draft = state.kanaExerciseDrafts[kanaExerciseDraftKey(courseSlug, ownerId, ownerType, exercise.id)] || {};
        return `
        <form class="jlpt-section-card kana-exercise-card" data-kana-exercise-form data-course="${escapeAttr(courseSlug)}" data-owner="${escapeAttr(ownerId)}" data-owner-type="${escapeAttr(ownerType)}" data-exercise="${escapeAttr(exercise.id)}">
          <h3>${escapeHtml(exercise.label)}</h3>
          <p>${escapeHtml(exercise.instruction || "")}</p>
          <div class="kana-exercise-items">
            ${exercise.items.map((item) => renderKanaExerciseItem(item, result, labels, draft)).join("")}
          </div>
          ${result?.completed ? `<p class="exercise-feedback ${result.passed ? "is-correct" : "is-wrong"}" aria-live="polite">${escapeHtml(labels.score)}: ${escapeHtml(result.score)}/${escapeHtml(result.total)} · ${escapeHtml(result.passed ? labels.passed : labels.notPassed)}</p>` : ""}
          <button class="btn primary" type="button" data-action="kana-submit-exercise">${escapeHtml(labels.check)}</button>
        </form>
      `;
    }
    function renderKanaExerciseItem(item, result, labels, draft = {}) {
        const value = Object.prototype.hasOwnProperty.call(draft, item.number) ? draft[item.number] : (result?.answers?.[item.number] || "");
        const checked = result?.completed ? result.correct?.[item.number] : null;
        return `
        <label class="kana-answer-row ${checked === true ? "is-correct" : checked === false ? "is-wrong" : ""}">
          <span>${escapeHtml(item.number)}. ${escapeHtml(item.prompt)}</span>
          <input type="text" name="kana-${escapeAttr(item.number)}" value="${escapeAttr(value)}" autocomplete="off" inputmode="text" />
          ${checked === null ? "" : `<small>${escapeHtml(checked ? labels.correct : `${labels.wrong}: ${item.solution || item.accepted_answers?.[0] || ""}`)}</small>`}
        </label>
      `;
    }
    return { renderCoursePage: renderKanaCoursePage };
}
