import changelog from "./helpers/changelog-data";
import { expect, test, type Page } from "@playwright/test";

type MediaRecord = { event: string; src: string; duration: number; time: number; detail?: string };
type AudioProbe = { constructed: string[]; loads: string[]; decodes: number; speech: string[]; events: MediaRecord[] };
declare global { interface Window { __nativeAudioProbe?: AudioProbe } }
const UX = "/audio/ux_sounds/button_click";
const KANJI = "/audio/kanji/n5/lesson-1/1-hi";
const isAudioPath = (path: string) => /\/audio\/[^?#]+\.(?:ogg|mp3)$/i.test(path);

async function installProbe(page: Page, options: { unsupportedOgg?: boolean; noJapaneseVoice?: boolean; review?: boolean; muted?: boolean } = {}) {
  await page.addInitScript((flags) => {
    localStorage.setItem("flashKanjiOnboardingCompleted.v3", "true");
    localStorage.setItem("flashKanji.hasVisited", "true");
    localStorage.setItem("flashKanji.changelog.lastSeenVersion", flags.changelogVersion);
    // Deliberately omit the sound setting: the real app default is enabled.
    if (!localStorage.getItem("flashKanji.progress.v2")) {
      const at = "2026-01-01T00:00:00.000Z";
      localStorage.setItem("flashKanji.progress.v2", JSON.stringify({settings:{language:"en",languageManuallySelected:true,...(flags.muted ? {sound:false} : {})},
        ...(flags.review ? {cards:{"1":{state:"Review",dueAt:at,reviewCount:1,correct:1,wrong:0,intervalDays:1,srsStep:1,history:[]}}} : {})}));
    }
    const probe: AudioProbe = {constructed:[],loads:[],decodes:0,speech:[],events:[]};
    window.__nativeAudioProbe = probe;
    // Wrap native methods without replacing playback/decoding or inventing events.
    const NativeAudio = window.Audio;
    window.Audio = new Proxy(NativeAudio,{construct(target,args){
      probe.constructed.push(String(args[0] || ""));
      return Reflect.construct(target,args);
    }});
    const proto = HTMLMediaElement.prototype;
    const canPlayType = proto.canPlayType;
    if (flags.unsupportedOgg) proto.canPlayType = function(type) {
      return /ogg|opus/i.test(type) ? "" : canPlayType.call(this,type);
    };
    const load = proto.load;
    proto.load = function() { probe.loads.push(this.currentSrc || this.src); return load.call(this); };
    const play = proto.play;
    proto.play = function() {
      const media = this;
      const record=(event:string,detail?:string)=>probe.events.push({event,src:media.currentSrc||media.src,
        duration:Number.isFinite(media.duration)?media.duration:0,time:media.currentTime,detail});
      record("play-call");
      for(const event of ["loadedmetadata","loadeddata","canplay","playing","ended","error"])
        media.addEventListener(event,()=>record(event,media.error?.message),{once:true});
      const result = play.call(media);
      void result.then(()=>record("play-resolved"),err=>record("play-rejected",String(err?.name||err)));
      return result;
    };
    if (typeof BaseAudioContext !== "undefined") {
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = function(...args: Parameters<typeof decode>) {
        probe.decodes++; return decode.apply(this,args);
      };
    }
    if (window.speechSynthesis) {
      const speech = window.speechSynthesis;
      const speak = speech.speak.bind(speech);
      speech.speak = utterance => { probe.speech.push(utterance.text); return speak(utterance); };
      // Test-only simulated lack of a Japanese system voice. Media remains native.
      if (flags.noJapaneseVoice) speech.getVoices = () => [];
    }
  }, {...options,changelogVersion:changelog.currentVersion});
}
function watchRequests(page: Page) {
  const requests: {path:string;range:string}[] = [];
  page.on("request",req=>{const path = new URL(req.url()).pathname;if(isAudioPath(path))requests.push({path,range:req.headers()["range"]||""});});
  return requests;
}
const probe = (page:Page)=>page.evaluate(()=>window.__nativeAudioProbe!);
async function waitForRealPlayback(page:Page, path:string) {
  await expect.poll(async()=> (await probe(page)).events.some(event=>event.event==="playing"&&event.src.includes(path)),{timeout:10000}).toBe(true);
  await expect.poll(async()=> (await probe(page)).events.some(event=>event.event==="ended"&&event.src.includes(path)&&event.duration>0&&event.time>0),{timeout:15000}).toBe(true);
}
async function clickTheme(page:Page) {
  const panel=page.locator("#headerSettings");
  if (!(await panel.evaluate(el=>(el as HTMLDetailsElement).open))) await panel.locator("summary").click();
  await page.locator('[data-action="theme"]:visible').first().click();
}
async function homeReady(page:Page) {
  await page.goto("./#home");await expect(page.locator(".home-v2")).toBeVisible();
  await page.waitForFunction(()=>!!window.FlashKanjiSound);
}
function sameRangeWasDuplicated(requests:{path:string;range:string}[], path:string) {
  const signatures=requests.filter(r=>r.path===path).map(r=>r.range);
  return new Set(signatures).size!==signatures.length;
}

// Real Chromium media playback with Service Worker disabled isolates selection/fallback.
test.describe("native Opus and MP3 selection",()=>{
  test.use({ serviceWorkers:"block" });
  test("default enabled cold Home does not fetch/decode audio, then explicit click really plays OGG",async ({page})=>{
    await installProbe(page);const requests=watchRequests(page);
    await homeReady(page);
    expect(await page.evaluate(()=>new Audio().canPlayType('audio/ogg; codecs="opus"'))).not.toBe("");
    await page.waitForTimeout(1800);
    expect(requests).toEqual([]);
    const before=await probe(page);
    expect(before.constructed.filter(Boolean)).toEqual([]);expect(before.loads.filter(Boolean)).toEqual([]);
    expect(before.decodes).toBe(0);expect(before.events).toEqual([]);expect(before.speech).toEqual([]);
    await clickTheme(page);await waitForRealPlayback(page,`${UX}.ogg`);
    expect(requests.some(r=>r.path===`${UX}.ogg`)).toBe(true);
    expect(requests.filter(r=>r.path===`${UX}.mp3`)).toEqual([]);
    expect(sameRangeWasDuplicated(requests,`${UX}.ogg`)).toBe(false);
  });
  test("synthetic unsupported OGG capability selects native MP3 playback only",async ({page})=>{
    // This simulates the capability check of an older browser, not a physical iPhone.
    await installProbe(page,{unsupportedOgg:true});const requests=watchRequests(page);
    await homeReady(page);
    expect(await page.evaluate(()=>new Audio().canPlayType('audio/ogg; codecs="opus"'))).toBe("");
    expect(await page.evaluate(()=>new Audio().canPlayType('audio/mpeg'))).not.toBe("");
    await clickTheme(page);await waitForRealPlayback(page,`${UX}.mp3`);
    expect(requests.some(r=>r.path===`${UX}.mp3`)).toBe(true);
    expect(requests.filter(r=>r.path===`${UX}.ogg`)).toEqual([]);
    expect(sameRangeWasDuplicated(requests,`${UX}.mp3`)).toBe(false);
  });
  test("real OGG HTTP failure falls back once to playable MP3",async ({page})=>{
    await installProbe(page);const requests=watchRequests(page);let failures=0;
    await page.route(`**${UX}.ogg`,route=>{failures++;return route.fulfill({status:404,body:"Not found"});});
    await homeReady(page);await clickTheme(page);
    await waitForRealPlayback(page,`${UX}.mp3`);
    expect(failures).toBe(1);
    expect(requests.filter(r=>r.path===`${UX}.ogg`).length).toBe(1);
    expect(requests.some(r=>r.path===`${UX}.mp3`)).toBe(true);
    const events=(await probe(page)).events;
    expect(events.some(e=>e.src.includes(`${UX}.ogg`)&&(e.event==="error"||e.event==="play-rejected"))).toBe(true);
    expect(events.some(e=>e.src.includes(`${UX}.ogg`)&&e.event==="playing")).toBe(false);
    expect(sameRangeWasDuplicated(requests,`${UX}.mp3`)).toBe(false);
  });
  test("cold Review stays silent until explicit reading click, then prepared kanji plays natively",async ({page})=>{
    await installProbe(page,{noJapaneseVoice:true,review:true});const requests=watchRequests(page);
    await page.goto("./#review");await expect(page.locator("#app .study-card")).toBeVisible({timeout:45000});
    await page.waitForFunction(()=>!!window.FlashKanjiSound);
    await page.waitForTimeout(1500);
    expect(requests).toEqual([]);expect((await probe(page)).events).toEqual([]);expect((await probe(page)).speech).toEqual([]);
    const button=page.locator('#app .audio-trigger[data-action="play-kanji-audio"][data-id="1"]').first();
    await expect(button).toBeVisible();await button.click();
    await waitForRealPlayback(page,`${KANJI}.ogg`);
    expect(requests.some(r=>r.path===`${KANJI}.ogg`)).toBe(true);
    expect(requests.filter(r=>r.path===`${KANJI}.mp3`)).toEqual([]);
    expect(sameRangeWasDuplicated(requests,`${KANJI}.ogg`)).toBe(false);
  });
  test("explicit prepared kanji with UX muted falls back to MP3 after OGG decode failure",async ({page})=>{
    await installProbe(page,{noJapaneseVoice:true,review:true,muted:true});const requests=watchRequests(page);let failures=0;
    await page.route(`**${KANJI}.ogg`,route=>{failures++;return route.fulfill({status:200,contentType:"audio/ogg",body:"not a valid Ogg media stream"});});
    await page.goto("./#review");await expect(page.locator("#app .study-card")).toBeVisible({timeout:45000});
    await page.locator('#app .audio-trigger[data-action="play-kanji-audio"][data-id="1"]').first().click();
    await waitForRealPlayback(page,`${KANJI}.mp3`);
    expect(failures).toBe(1);
    expect(requests.some(r=>r.path===`${KANJI}.ogg`)).toBe(true);
    expect(requests.some(r=>r.path===`${KANJI}.mp3`)).toBe(true);
    expect(requests.filter(r=>r.path.includes("/audio/ux_sounds/")).length).toBe(0);
    const events=(await probe(page)).events;
    expect(events.some(e=>e.src.includes(`${KANJI}.ogg`)&&(e.event==="error"||e.event==="play-rejected"))).toBe(true);
    expect(events.some(e=>e.src.includes(`${KANJI}.ogg`)&&e.event==="playing")).toBe(false);
  });
});

test.describe("actual Service Worker audio cache and offline playback",()=>{
  test.use({serviceWorkers:"allow"});
  test("one played OGG is cached whole, serves actual offline byte ranges and plays after reload",async ({page,context})=>{
    test.setTimeout(90000);
    await installProbe(page);const requests=watchRequests(page);
    await homeReady(page);
    await page.evaluate(async()=>{await navigator.serviceWorker.ready});
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    // Reload once under the active worker so the hashed shell assets are cached
    // before deliberate offline use. Still no audio until the learner clicks.
    await page.reload();await expect(page.locator(".home-v2")).toBeVisible();
    await page.waitForFunction(()=>!!window.FlashKanjiSound);
    await page.waitForTimeout(1200);expect(requests).toEqual([]);
    await clickTheme(page);await waitForRealPlayback(page,`${UX}.ogg`);
    expect(requests.filter(r=>r.path===`${UX}.mp3`)).toEqual([]);
    const cached = async()=>page.evaluate(async(path)=>{
      const cache=await caches.open("flash-kanji-audio-v1");
      const response=await cache.match(new URL(path,location.origin).href);
      if(!response)return null;
      const bytes=new Uint8Array(await response.arrayBuffer());
      return {status:response.status,range:response.headers.get("content-range"),length:bytes.length,prefix:Array.from(bytes.slice(0,8)),keys:(await cache.keys()).map(key=>new URL(key.url).pathname)};
    },`${UX}.ogg`);
    await expect.poll(async()=> (await cached())?.status).toBe(200);
    const full=(await cached())!;
    expect(full.range).toBeNull();expect(full.length).toBeGreaterThan(8);expect(full.prefix.slice(0,4)).toEqual([79,103,103,83]); // OggS
    expect(full.keys).toContain(`${UX}.ogg`);expect(full.keys).not.toContain(`${UX}.mp3`);
    await context.setOffline(true);
    try {
      await page.reload();await expect(page.locator(".home-v2")).toBeVisible({timeout:20000});
      await page.waitForFunction(()=>!!window.FlashKanjiSound);
      await clickTheme(page);await waitForRealPlayback(page,`${UX}.ogg`);
      const ranges=await page.evaluate(async(path)=>{
        const get=async(range:string,url=path)=>{
          const response=await fetch(url,{headers:{Range:range}});
          const bytes=Array.from(new Uint8Array(await response.arrayBuffer()));
          return {status:response.status,range:response.headers.get("content-range"),length:response.headers.get("content-length"),bytes};
        };
        return {first:await get("bytes=0-7"),tail:await get("bytes=-4"),invalid:await get("bytes=999999999-"),missing:await get("bytes=0-7","/audio/ux_sounds/purchase_failed.ogg")};
      },`${UX}.ogg`);
      expect(ranges.first).toMatchObject({status:206,range:`bytes 0-7/${full.length}`,length:"8",bytes:full.prefix});
      expect(ranges.tail.status).toBe(206);expect(ranges.tail.range).toBe(`bytes ${full.length-4}-${full.length-1}/${full.length}`);expect(ranges.tail.bytes).toHaveLength(4);
      expect(ranges.invalid.status).toBe(416);expect(ranges.invalid.range).toBe(`bytes */${full.length}`);
      expect(ranges.missing.status).toBe(503); // unvisited media is honestly unavailable offline
      const after=(await cached())!;expect(after.status).toBe(200);expect(after.range).toBeNull();expect(after.length).toBe(full.length);
      expect(after.keys).not.toContain(`${UX}.mp3`);expect(after.keys).not.toContain("/audio/ux_sounds/purchase_failed.ogg");
    } finally {await context.setOffline(false);}
  });
});
