import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localMp3Paths, opusUnavailablePaths } from "../../src/audio/audio-assets.generated";

const mp3 = localMp3Paths.find(path => !new Set<string>(opusUnavailablePaths).has(path));
if (!mp3) throw new Error("At least one verified Opus pair required");
const original = `./${mp3}`;
const opus = original.replace(/\.mp3$/i, ".ogg");

class FakeAudio {
  static instances: FakeAudio[] = [];
  preload = "";
  currentTime = 0;
  volume = 1;
  onerror: (() => void) | null = null;
  onended: (() => void) | null = null;
  error: { code: number } | null = null;
  pause = vi.fn();
  removeAttribute = vi.fn();
  load = vi.fn();
  resolve!: () => void;
  reject!: (reason: unknown) => void;
  play = vi.fn(() => new Promise<void>((resolve, reject) => { this.resolve = resolve; this.reject = reject; }));
  constructor(public src: string) { FakeAudio.instances.push(this); }
}

let codec: string;
let createElement: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetModules();
  FakeAudio.instances = [];
  codec = "probably";
  createElement = vi.fn(() => ({ canPlayType: vi.fn((type: string) => {
    expect(type).toBe('audio/ogg; codecs="opus"');
    return codec;
  }) }));
  vi.stubGlobal("document", { createElement });
  vi.stubGlobal("Audio", FakeAudio);
});
afterEach(() => vi.unstubAllGlobals());

function playedPaths() { return FakeAudio.instances.map(player => player.src); }

describe("prepared local audio selection", () => {
  it("does not probe or instantiate media until a known recording is played", async () => {
    const audio = await import("../../src/audio/preparedAudio");
    expect(createElement).not.toHaveBeenCalled();
    expect(audio.knownLocalAudioPath(original)).toBe(original);
    expect(audio.knownLocalAudioPath("./audio/kanji/definitely-missing.mp3")).toBe("");
    expect(audio.knownLocalAudioPath("https://example.test/a.mp3")).toBe("");
    expect(FakeAudio.instances).toHaveLength(0);
    expect(createElement).not.toHaveBeenCalled();
    const played = audio.playPreparedMedia(original, { isCurrent: () => true });
    expect(playedPaths()).toEqual([opus]);
    expect(FakeAudio.instances[0].preload).toBe("none");
    FakeAudio.instances[0].resolve();
    expect(await played).toBe(true);
    expect(playedPaths()).toEqual([opus]);
  });
  it("finds only the actual same-card alternative reading, never another card's recording", async () => {
    const audio = await import("../../src/audio/preparedAudio");
    const card = { id: 10961, jlpt: "N1", lessonId: "bulk-n1-01" };
    expect(audio.matchingLocalReadingPath(card, "shi")).toBe("./audio/kanji/n1/bulk-n1-01/10961-shi.mp3");
    expect(audio.matchingLocalReadingPath(card, "uji")).toBe("");
    expect(audio.matchingLocalReadingPath({ ...card, id: 99999 }, "shi")).toBe("");
    expect(audio.matchingLocalReadingPath({ ...card, lessonId: "bulk-n1-02" }, "shi")).toBe("");
    expect(createElement).not.toHaveBeenCalled();
  });
  it("chooses MP3 immediately if browser cannot play Opus", async () => {
    codec = "";
    const audio = await import("../../src/audio/preparedAudio");
    const played = audio.playPreparedMedia(original, { isCurrent: () => true });
    expect(playedPaths()).toEqual([original]);
    FakeAudio.instances[0].resolve();
    expect(await played).toBe(true);
  });
  it("retries exactly once after a real source/decode failure even if error and rejection both fire", async () => {
    const audio = await import("../../src/audio/preparedAudio");
    const played = audio.playPreparedMedia(original, { isCurrent: () => true, volume: 0.4 });
    const first = FakeAudio.instances[0];
    first.error = { code: 3 };
    first.onerror?.();
    first.reject({ name: "NotSupportedError" });
    expect(playedPaths()).toEqual([opus, original]);
    expect(first.pause).toHaveBeenCalledOnce();
    const second = FakeAudio.instances[1];
    expect(second.volume).toBe(0.4);
    second.resolve();
    expect(await played).toBe(true);
    expect(playedPaths()).toEqual([opus, original]);
  });
  it("does not download another codec after browser autoplay refusal", async () => {
    const audio = await import("../../src/audio/preparedAudio");
    const onFailure = vi.fn();
    const played = audio.playPreparedMedia(original, { isCurrent: () => true, onFailure });
    FakeAudio.instances[0].reject({ name: "NotAllowedError" });
    expect(await played).toBe(false);
    expect(onFailure).toHaveBeenCalledOnce();
    expect(playedPaths()).toEqual([opus]);
  });
  it("does not start fallback on a superseded request or missing recording", async () => {
    const audio = await import("../../src/audio/preparedAudio");
    let current = true;
    const played = audio.playPreparedMedia(original, { isCurrent: () => current });
    current = false;
    FakeAudio.instances[0].error = { code: 2 };
    FakeAudio.instances[0].onerror?.();
    expect(await played).toBe(false);
    expect(await audio.playPreparedMedia("./audio/missing.mp3", { isCurrent: () => true })).toBe(false);
    expect(playedPaths()).toEqual([opus]);
  });
});
