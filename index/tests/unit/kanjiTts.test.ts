import { describe, expect, it, vi } from "vitest";
import {
  buildKanjiSpeechItems,
  pickKanjiSpeechItem,
  speakJapaneseReading,
  splitKanjiReadingText
} from "../../src/services/kanjiTts";

describe("kanji TTS helpers", () => {
  it("splits readings and normalizes katakana to hiragana", () => {
    expect(splitKanjiReadingText("ニチ / ジツ, ひ.る")).toEqual(["にち", "じつ", "ひる"]);
  });

  it("builds unique onyomi and kunyomi speech items before fallback kana", () => {
    const items = buildKanjiSpeechItems({
      kanji: "日",
      onyomi: "ニチ / ジツ",
      kunyomi: "ひ / か",
      hiragana: "ひ"
    });
    expect(items.map((item) => `${item.kind}:${item.kana}`)).toEqual([
      "onyomi:にち",
      "onyomi:じつ",
      "kunyomi:ひ",
      "kunyomi:か"
    ]);
  });

  it("cycles through all readings or one reading kind", () => {
    const items = buildKanjiSpeechItems({ onyomi: "にち / じつ", kunyomi: "ひ / か" });
    expect(pickKanjiSpeechItem(items, -1, "cycle").item?.kana).toBe("にち");
    expect(pickKanjiSpeechItem(items, 0, "cycle").item?.kana).toBe("じつ");
    expect(pickKanjiSpeechItem(items, -1, "kunyomi").item?.kana).toBe("ひ");
    expect(pickKanjiSpeechItem(items, 0, "kunyomi").item?.kana).toBe("か");
  });

  it("speaks Japanese text through system speech synthesis", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    const onStart = vi.fn();
    const synth = {
      cancel,
      speak,
      getVoices: () => [{ lang: "ja-JP", name: "Japanese", localService: true } as SpeechSynthesisVoice]
    } as unknown as SpeechSynthesis;
    class Utterance {
      text: string;
      lang = "";
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;

      constructor(text: string) {
        this.text = text;
      }
    }
    expect(speakJapaneseReading("にち", { synth, Utterance: Utterance as typeof SpeechSynthesisUtterance, onStart })).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
    expect(speak).toHaveBeenCalledOnce();
    expect(speak.mock.calls[0][0]).toMatchObject({ text: "にち", lang: "ja-JP", rate: 0.92 });
    speak.mock.calls[0][0].onstart();
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("reports speech synthesis failures so callers can use audio fallback", () => {
    const onError = vi.fn();
    const synth = {
      cancel: vi.fn(),
      speak: vi.fn(() => {
        throw new Error("blocked");
      }),
      getVoices: () => [{ lang: "ja-JP", name: "Japanese", localService: true } as SpeechSynthesisVoice]
    } as unknown as SpeechSynthesis;
    class Utterance {
      text: string;
      lang = "";
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: (() => void) | null = null;
      onerror: ((error: unknown) => void) | null = null;

      constructor(text: string) {
        this.text = text;
      }
    }
    expect(speakJapaneseReading("にち", { synth, Utterance: Utterance as unknown as typeof SpeechSynthesisUtterance, onError })).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
  });
  it("does not use a wrong-language voice when Japanese is missing", () => {
    const onError = vi.fn();
    const speak = vi.fn();
    const synth = { cancel: vi.fn(), speak, getVoices: () => [{lang:"en-US",localService:true}] } as unknown as SpeechSynthesis;
    class Utterance { constructor(public text: string) {} }
    expect(speakJapaneseReading("ほん", { synth, Utterance: Utterance as unknown as typeof SpeechSynthesisUtterance, onError })).toBe(false);
    expect(speak).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("rejects remote-only Japanese speech and prefers a genuinely local voice", () => {
    const speak = vi.fn(), onError = vi.fn();
    const remote = { lang: "ja-JP", localService: false, name: "Cloud" };
    const local = { lang: "ja", localService: true, name: "Device" };
    let voices = [remote];
    const synth = { cancel: vi.fn(), speak, getVoices: () => voices } as unknown as SpeechSynthesis;
    class Utterance { constructor(public text: string) {} }
    const Ctor = Utterance as unknown as typeof SpeechSynthesisUtterance;
    expect(speakJapaneseReading("nihon", { synth, Utterance: Ctor, onError })).toBe(false);
    expect(speak).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    voices = [remote, local];
    expect(speakJapaneseReading("nihon", { synth, Utterance: Ctor })).toBe(true);
    expect(speak.mock.calls[0][0]).toMatchObject({ voice: local });
    speak.mock.calls[0][0].onend();
  });

  it("falls back on silent browser failure and ignores stale watchdogs", () => {
    vi.useFakeTimers();
    try {
      const speak = vi.fn();
      const cancel = vi.fn();
      const synth = { cancel, speak, getVoices: () => [{lang:"ja-JP",localService:true}] } as unknown as SpeechSynthesis;
      class Utterance { constructor(public text: string) {} }
      const Ctor = Utterance as unknown as typeof SpeechSynthesisUtterance;
      const stale = vi.fn(), current = vi.fn();
      expect(speakJapaneseReading("ほん", { synth, Utterance: Ctor, onError: stale, startTimeoutMs: 200 })).toBe(true);
      vi.advanceTimersByTime(100);
      expect(speakJapaneseReading("えき", { synth, Utterance: Ctor, onError: current, startTimeoutMs: 200 })).toBe(true);
      vi.advanceTimersByTime(100);
      expect(stale).not.toHaveBeenCalled();
      expect(cancel).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(100);
      expect(current).toHaveBeenCalledOnce();
      expect(cancel).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });
});
