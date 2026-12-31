import { playPreparedMedia, stopPreparedMedia } from "./preparedAudio";

export type UxSoundName =
  | "achievement_unlock"
  | "answer_correct"
  | "answer_wrong"
  | "button_click"
  | "button_hover"
  | "card_flip"
  | "daily_bonus"
  | "item_unlock"
  | "level_up"
  | "lesson_complete"
  | "menu_close"
  | "menu_open"
  | "moon_fragment_gain"
  | "notification_reminder"
  | "notification_reward"
  | "notification_soft"
  | "page_turn"
  | "purchase_failed"
  | "purchase_success"
  | "streak_reward"
  | "tab_switch"
  | "xp_gain";

type SoundSettings = {
  enabled: boolean;
  volume: number;
};

const STORAGE_KEY = "flashKanji.uxSound.v1";
const BASE_PATH = "./audio/ux_sounds/";
const COOLDOWN_MS = 110;

const SOUND_FILES: Record<string, string> = {
  achievement_unlock: "achievement_unlock.mp3",
  answer_correct: "answer_correct.mp3",
  answer_wrong: "answer_wrong.mp3",
  button_click: "button_click.mp3",
  button_hover: "button_hover.mp3",
  card_flip: "card_flip.mp3",
  daily_bonus: "daily_bonus.mp3",
  item_unlock: "item_unlock.mp3",
  level_up: "level_up.mp3",
  menu_close: "menu_close.mp3",
  menu_open: "menu_open.mp3",
  moon_fragment_gain: "moon_fragment_gain.mp3",
  notification_reminder: "notification_reminder.mp3",
  notification_reward: "notification_reward.mp3",
  notification_soft: "notification_soft.mp3",
  page_turn: "page_turn.mp3",
  purchase_failed: "purchase_failed.mp3",
  purchase_success: "purchase_success.mp3",
  streak_reward: "streak_reward.mp3",
  tab_switch: "tab_switch.mp3",
  xp_gain: "xp_gain.mp3"
};

const FALLBACKS: Record<string, string> = {
  lesson_complete: "achievement_unlock",
  achievement_unlock: "level_up",
  item_unlock: "button_click",
  moon_fragment_gain: "notification_reward",
  purchase_failed: "answer_wrong",
  purchase_success: "answer_correct",
  tab_switch: "button_click",
  xp_gain: "notification_soft"
};

const sounds = new Map<string, HTMLAudioElement>();
const playbackTokens = new Map<string, number>();
let nextPlaybackToken = 0;
const missing = new Set<string>();
const lastPlayed = new Map<string, number>();
let settings: SoundSettings = loadSettings();

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: true, volume: 0.75 };
    const saved = JSON.parse(raw);
    return {
      enabled: saved.enabled !== false,
      volume: clampVolume(saved.volume)
    };
  } catch {
    return { enabled: true, volume: 0.75 };
  }
}

function saveSettings(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn("Cannot save UX sound settings.", error);
  }
}

function clampVolume(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0.75;
  return Math.max(0, Math.min(1, numeric));
}

function resolveSoundName(name: string): string {
  return SOUND_FILES[name] ? name : FALLBACKS[name] || name;
}

function warnMissing(name: string): void {
  if (missing.has(name)) return;
  missing.add(name);
  console.warn(`UX sound is not available: ${name}`);
}

export function preloadSounds(): void {
  // Compatibility API: audio assets are loaded only on actual interaction.
}

export function playSound(name: UxSoundName | string): boolean {
  if (!settings.enabled || settings.volume <= 0 || navigator.userActivation?.hasBeenActive === false) return false;
  const resolved = resolveSoundName(String(name));
  const file = SOUND_FILES[resolved];
  if (!file) { warnMissing(resolved); return false; }
  const now = performance.now();
  if (now - (lastPlayed.get(resolved) ?? -Infinity) < COOLDOWN_MS) return false;
  lastPlayed.set(resolved, now);
  const token = ++nextPlaybackToken;
  playbackTokens.set(resolved, token);
  stopPreparedMedia(sounds.get(resolved));
  sounds.delete(resolved);
  const isCurrent = () => settings.enabled && settings.volume > 0 && playbackTokens.get(resolved) === token;
  void playPreparedMedia(`${BASE_PATH}${file}`, {
    isCurrent, volume: settings.volume,
    onElement: audio => sounds.set(resolved, audio),
    onEnd: audio => { if (sounds.get(resolved) === audio) sounds.delete(resolved); },
    onFailure: (error, audio) => {
      if (!isCurrent()) return;
      if (sounds.get(resolved) === audio) sounds.delete(resolved);
      if ((error as Error | null)?.name !== "NotAllowedError") console.warn(`Cannot play UX sound: ${resolved}`, error);
      (window as Window & { FlashKanjiUxToneFallback?: (name: string) => boolean }).FlashKanjiUxToneFallback?.(resolved);
    }
  });
  return true;
}

export function setSoundEnabled(value: boolean): void {
  settings.enabled = Boolean(value);
  if (!settings.enabled) {
    sounds.forEach(stopPreparedMedia);
    sounds.clear();
    playbackTokens.clear();
  }
  saveSettings();
}

export function isSoundEnabled(): boolean {
  return settings.enabled;
}

export function setSoundVolume(value: number): void {
  settings.volume = clampVolume(value);
  if (settings.volume <= 0) {
    sounds.forEach(stopPreparedMedia);
    sounds.clear();
    playbackTokens.clear();
  } else sounds.forEach(audio => { audio.volume = settings.volume; });
  saveSettings();
}

export function getSoundVolume(): number {
  return settings.volume;
}

declare global {
  interface Window {
    FlashKanjiSound?: {
      preloadSounds: typeof preloadSounds;
      playSound: typeof playSound;
      setSoundEnabled: typeof setSoundEnabled;
      isSoundEnabled: typeof isSoundEnabled;
      setSoundVolume: typeof setSoundVolume;
      getSoundVolume: typeof getSoundVolume;
    };
  }
}

if (typeof window !== "undefined") {
  window.FlashKanjiSound = {
    preloadSounds,
    playSound,
    setSoundEnabled,
    isSoundEnabled,
    setSoundVolume,
    getSoundVolume
  };
}
