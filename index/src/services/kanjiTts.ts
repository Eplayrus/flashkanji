export type KanjiSpeechKind = "onyomi" | "kunyomi" | "hiragana" | "kanji";

export interface KanjiSpeechInput {
  kanji?: unknown;
  onyomi?: unknown;
  kunyomi?: unknown;
  hiragana?: unknown;
}

export interface KanjiSpeechItem {
  kind: KanjiSpeechKind;
  kana: string;
  label: string;
}

export interface PickKanjiSpeechResult {
  item: KanjiSpeechItem | null;
  cursor: number;
}

const READING_SPLIT_RE = /[\/／,、;；\s]+/u;
const KATAKANA_RE = /[\u30a1-\u30f6]/g;
const READING_DECORATION_RE = /[()[\]{}.\-‐-―]/gu;

export function toHiragana(value: unknown): string {
  return String(value || "")
    .normalize("NFKC")
    .replace(KATAKANA_RE, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

export function splitKanjiReadingText(value: unknown): string[] {
  const source = Array.isArray(value) ? value.join(" / ") : String(value || "");
  return source
    .split(READING_SPLIT_RE)
    .map((part) => toHiragana(part).replace(READING_DECORATION_RE, "").trim())
    .filter(Boolean);
}

export function buildKanjiSpeechItems(input: KanjiSpeechInput | null | undefined): KanjiSpeechItem[] {
  if (!input)
    return [];
  const items = [
    ...readingsForKind("onyomi", "On", input.onyomi),
    ...readingsForKind("kunyomi", "Kun", input.kunyomi)
  ];
  const seenKana = new Set<string>();
  const unique = items.filter((item) => {
    const key = item.kana;
    if (!key || seenKana.has(key))
      return false;
    seenKana.add(key);
    return true;
  });
  if (unique.length)
    return unique;
  const fallback = splitKanjiReadingText(input.hiragana)[0];
  if (fallback)
    return [{ kind: "hiragana", kana: fallback, label: "Kana" }];
  const kanji = String(input.kanji || "").trim();
  return kanji ? [{ kind: "kanji", kana: kanji, label: "Kanji" }] : [];
}

export function pickKanjiSpeechItem(items: KanjiSpeechItem[], cursor = -1, preferredKind = ""): PickKanjiSpeechResult {
  const available = preferredKind && preferredKind !== "cycle"
    ? items.filter((item) => item.kind === preferredKind)
    : items;
  if (!available.length)
    return { item: null, cursor: -1 };
  const nextCursor = (Number(cursor) + 1) % available.length;
  return { item: available[nextCursor], cursor: nextCursor };
}

const speechRequest = new WeakMap<SpeechSynthesis, number>();

export function speakJapaneseReading(text: string, options: {
  rate?: number;
  synth?: SpeechSynthesis;
  Utterance?: typeof SpeechSynthesisUtterance;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: unknown) => void;
  startTimeoutMs?: number;
} = {}): boolean {
  const trimmed = String(text || "").trim();
  const browserWindow = typeof window !== "undefined" ? window : undefined;
  const synth = options.synth || browserWindow?.speechSynthesis;
  const Utterance = options.Utterance || browserWindow?.SpeechSynthesisUtterance;
  if (!trimmed || !synth || !Utterance)
    return false;
  const id = (speechRequest.get(synth) || 0) + 1;
  speechRequest.set(synth, id);
  const isCurrent = () => speechRequest.get(synth) === id;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let finished = false;
  let started = false;
  const clearStartup = () => {
    if (timeout !== null) clearTimeout(timeout);
    timeout = null;
  };
  const error = (reason: unknown) => {
    clearStartup();
    if (finished || !isCurrent()) return;
    finished = true;
    options.onError?.(reason);
  };
  try {
    synth.cancel();
    const voice = japaneseVoice(synth);
    if (!voice) {
      error(new Error("Japanese voice unavailable"));
      return false;
    }
    const utterance = new Utterance(trimmed);
    utterance.lang = "ja-JP";
    utterance.rate = options.rate ?? 0.92;
    utterance.voice = voice;
    utterance.onstart = () => {
      clearStartup();
      if (finished || !isCurrent()) return;
      started = true;
      options.onStart?.();
    };
    utterance.onend = () => {
      clearStartup();
      if (finished || !isCurrent()) return;
      finished = true;
      options.onEnd?.();
    };
    utterance.onerror = error;
    synth.speak(utterance);
    if (!finished && !started) timeout = setTimeout(() => {
      if (!isCurrent() || finished || started) return;
      // Some browser engines acknowledge speak() but never start playback.
      error(new Error("Japanese speech did not start"));
      // Only cancel this specific request; a new request must not be interrupted.
      if (isCurrent()) synth.cancel();
    }, options.startTimeoutMs ?? 1600);
    return true;
  } catch (reason) {
    error(reason);
    return false;
  }
}

function readingsForKind(kind: "onyomi" | "kunyomi", label: string, value: unknown): KanjiSpeechItem[] {
  return splitKanjiReadingText(value).map((kana) => ({ kind, kana, label }));
}

function japaneseVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const voices = typeof synth.getVoices === "function" ? synth.getVoices().filter(voice => voice.localService === true) : [];
  return voices.find((voice) => /^ja[-_]?JP$/iu.test(voice.lang))
    || voices.find((voice) => /^ja/iu.test(voice.lang))
    || null;
}
