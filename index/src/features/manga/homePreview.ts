import "./homePreview.css";

export function renderMangaHomePreview(ru: boolean): string {
  return `<fk-manga-preview class="study-card manga-home-card" data-preview-lang="${ru ? "ru" : "en"}" role="region" aria-label="${ru ? "Превью комикса Евы" : "Eva manga preview"}">
    <div class="manga-preview-art" aria-hidden="true">
      <span class="manga-preview-placeholder">漫画</span>
      <img width="512" height="288" alt="" decoding="async" data-preview-layer="0">
      <img width="512" height="288" alt="" decoding="async" data-preview-layer="1">
      <span class="manga-preview-badge">N5 · 01</span>
    </div>
    <div class="manga-preview-copy"><p class="eyebrow">FLASH KANJI · MANGA</p>
      <h2>${ru ? "Комиксы с Евой" : "Manga with Eva"}</h2>
      <p>${ru ? "Где выход? Реплики, фуригана и перевод по нажатию." : "Where is the exit? Tap dialogue for furigana and translations."}</p>
      <a class="btn ghost manga-preview-cta" href="#manga" data-manga-entry>${ru ? "Открыть комикс" : "Open manga"} <span aria-hidden="true">›</span></a>
    </div>
    <div class="manga-preview-controls" role="group" aria-label="${ru ? "Управление превью" : "Preview controls"}">
      <button type="button" class="manga-preview-btn" data-preview-control="previous" aria-label="${ru ? "Предыдущий кадр" : "Previous panel"}">‹</button>
      <span class="manga-preview-count" data-preview-count aria-label="${ru ? "Кадр 1 из 4" : "Panel 1 of 4"}">1 / 4</span>
      <button type="button" class="manga-preview-btn" data-preview-control="next" aria-label="${ru ? "Следующий кадр" : "Next panel"}">›</button>
      <button type="button" class="manga-preview-btn manga-preview-pause" data-preview-control="pause" aria-label="${ru ? "Приостановить перелистывание" : "Pause preview"}" aria-pressed="false">Ⅱ</button>
      <span class="manga-preview-sr" data-preview-status aria-live="polite"></span>
    </div>
  </fk-manga-preview>`;
}


let bootstrapObserver: IntersectionObserver | undefined;
let bootstrapEvents: AbortController | undefined;
let observed: Element | null = null;
let loading: Promise<unknown> | undefined;
const component = "fk-manga-preview";

function loadPreview(): Promise<unknown> {
  if (customElements.get(component)) return Promise.resolve();
  bootstrapObserver?.disconnect();
  loading ??= import("./homePreviewRuntime").catch(error => {
    loading = undefined;
    // Manual controls can retry after a transient chunk-load failure.
    console.warn("Manga preview unavailable", error);
    throw error;
  });
  return loading;
}

export function observeMangaHomePreview(el: Element | null): void {
  if (customElements.get(component)) {
    bootstrapObserver?.disconnect(); bootstrapEvents?.abort(); observed = null; return;
  }
  if (observed === el) return;
  bootstrapObserver?.disconnect(); bootstrapEvents?.abort(); observed = el;
  if (!el) return;
  bootstrapEvents = new AbortController();
  // Preserve the first deliberate click if the small carousel chunk has not loaded yet.
  el.addEventListener("click", event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-preview-control]");
    if (!button || customElements.get(component)) return;
    event.preventDefault(); event.stopPropagation();
    void loadPreview().then(() => { if(button.isConnected)button.click(); }).catch(() => {});
  }, {signal: bootstrapEvents.signal});
  if ("IntersectionObserver" in window) {
    bootstrapObserver = new IntersectionObserver(entries => {
      if(entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.1))
        void loadPreview().catch(() => {});
    }, {threshold:[0,0.1]});
    bootstrapObserver.observe(el);
  }
}
