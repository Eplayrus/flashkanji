const frames = ["01", "02", "03", "04"];
const imageUrl = (index: number) => `assets/manga/exit/panel-${frames[index]}.webp`;
const PERIOD = 4200;
const state = { index: 0, paused: false };

class MangaHomePreview extends HTMLElement {
  private viewport = false;
  private observer?: IntersectionObserver;
  private events?: AbortController;
  private motion?: MediaQueryList;
  private timer?: ReturnType<typeof setTimeout>;
  private active = -1;
  private displayed = -1;
  private requested = -1;
  private generation = 0;
  private loading = false;
  private hover = false;
  private focusWithin = false;
  private failed = new Set<number>();

  connectedCallback(): void {
    this.events?.abort();
    this.events = new AbortController();
    const opts = {signal: this.events.signal};
    this.motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.motion.addEventListener("change", () => {this.updateControls();this.schedule();}, opts);
    document.addEventListener("visibilitychange", () => this.reconcile(), opts);
    this.addEventListener("click", this.handleClick, opts);
    this.addEventListener("pointerenter", e => { if(e.pointerType==="mouse"){this.hover=true;this.schedule();} }, opts);
    this.addEventListener("pointerleave", () => {this.hover=false;this.schedule();}, opts);
    this.addEventListener("focusin", () => {this.focusWithin=true;this.schedule();}, opts);
    this.addEventListener("focusout", () => queueMicrotask(() => {this.focusWithin=this.contains(document.activeElement);this.schedule();}), opts);
    this.updateControls();
    // With no IntersectionObserver, keep the static placeholder until a manual action.
    // Modern browsers load exactly one requested panel only once the card is visible.
    if ("IntersectionObserver" in window) {
      this.observer = new IntersectionObserver(entries => {
        this.viewport = entries.some(e => e.isIntersecting && e.intersectionRatio >= 0.1);
        this.reconcile();
      }, {threshold:[0,0.1]});
      this.observer.observe(this);
    }
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
    this.events?.abort();
    this.viewport=false;this.hover=false;this.focusWithin=false;
    this.clearTimer();
    // Keep an already decoded frame across an app rerender; invalidate only in-flight callbacks.
    this.generation++;
    this.loading=false;
    this.requested=this.displayed;
  }

  private handleClick = (event: Event): void => {
    const control = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-preview-control]");
    if (!control || !this.contains(control)) return;
    if (control.dataset.previewControl === "pause") {
      state.paused = !state.paused;
      this.updateControls();this.schedule();
      return;
    }
    const step = control.dataset.previewControl === "previous" ? -1 : 1;
    const next = (state.index + step + frames.length) % frames.length;
    state.index = next;
    // A user clicking a preview control is an explicit request; no preloading.
    if (!("IntersectionObserver" in window)) this.viewport=true;
    this.show(next, true);
  };

  private clearTimer(): void {if(this.timer !== undefined){clearTimeout(this.timer);this.timer=undefined;}}
  private canLoad(): boolean {return this.isConnected && this.viewport && !document.hidden;}
  private canPlay(): boolean {
    return this.canLoad() && !state.paused && !this.motion?.matches && !this.hover && !this.focusWithin && !this.loading;
  }

  private reconcile(): void {
    this.clearTimer();
    if (!this.canLoad()) return;
    if (this.displayed !== state.index && !this.loading) this.show(state.index, false);
    else this.schedule();
  }

  private schedule(): void {
    this.clearTimer();
    if (!this.canPlay() || this.displayed < 0 || this.failed.size) return;
    this.timer = setTimeout(() => {
      if (!this.canPlay()) return;
      state.index = (state.index + 1) % frames.length;
      this.show(state.index, false);
    }, PERIOD);
  }

  private updateControls(): void {
    const ru=this.dataset.previewLang==="ru";
    const count=this.querySelector<HTMLElement>("[data-preview-count]");
    const index=this.displayed < 0 ? state.index : this.displayed;
    if(count){count.textContent=`${index+1} / ${frames.length}`;count.setAttribute("aria-label",ru?`Кадр ${index+1} из ${frames.length}`:`Panel ${index+1} of ${frames.length}`);}
    const toggle=this.querySelector<HTMLButtonElement>('[data-preview-control="pause"]');
    if(toggle){
      const reduced=Boolean(this.motion?.matches);
      toggle.disabled=reduced;
      toggle.textContent=state.paused||reduced?"▶":"Ⅱ";
      toggle.setAttribute("aria-pressed",String(state.paused||reduced));
      toggle.setAttribute("aria-label",reduced?(ru?"Автоперелистывание отключено настройкой движения":"Autoplay off due to reduced motion"):state.paused?(ru?"Возобновить перелистывание":"Resume preview"):(ru?"Приостановить перелистывание":"Pause preview"));
    }
  }

  private show(index: number, manual: boolean): void {
    this.clearTimer();
    if(!this.canLoad()) return;
    if(index===this.displayed&&!this.loading){this.updateControls();this.schedule();return;}
    if(index===this.requested&&this.loading) return;
    const layer=this.active===0?1:0;
    const img=this.querySelector<HTMLImageElement>(`[data-preview-layer="${layer}"]`);
    if(!img) return;
    const token=++this.generation;
    this.loading=true;this.requested=index;
    const finished=()=>{
      if(token!==this.generation||!this.isConnected)return;
      this.loading=false;
      if(!this.canLoad()){this.requested=this.displayed;return;}
      this.querySelectorAll("[data-preview-layer]").forEach(el=>el.classList.toggle("is-shown",el===img));
      this.active=layer;this.displayed=index;this.failed.delete(index);this.updateControls();
      if(manual){const msg=this.querySelector<HTMLElement>("[data-preview-status]");if(msg)msg.textContent=this.querySelector("[data-preview-count]")?.getAttribute("aria-label")||"";}
      this.schedule();
    };
    const failed=()=>{
      if(token!==this.generation||!this.isConnected)return;
      this.loading=false;this.requested=this.displayed;this.failed.add(index);
      state.index=this.displayed<0?0:this.displayed;this.updateControls();
      // No automatic repeat loop on network failure; manual navigation retries.
    };
    img.onload=finished;img.onerror=failed;
    const src=imageUrl(index);
    if(img.getAttribute("src")!==src)img.setAttribute("src",src);
    else if(img.complete){if(img.naturalWidth>0)finished();else{img.removeAttribute("src");img.setAttribute("src",src);}}
  }
}

if (typeof customElements !== "undefined" && !customElements.get("fk-manga-preview")) {
  customElements.define("fk-manga-preview", MangaHomePreview);
}

export {};
