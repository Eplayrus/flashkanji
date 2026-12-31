import { localMp3Paths, opusUnavailablePaths } from "./audio-assets.generated";

// Generated from the actual shipped assets, not guessed card paths or HEAD probes.
const mp3Paths = new Set<string>(localMp3Paths);
const excludedOpusPaths = new Set<string>(opusUnavailablePaths);
let opusPlayable: boolean | undefined;

export function knownLocalAudioPath(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  const relative = value.replace(/^\.\//, "").replace(/^\//, "");
  return mp3Paths.has(relative) ? `./${relative}` : "";
}

// Only an exact reading of this same card, under its own lesson, may be
// substituted for the primary recording. Never search another card by slug.
export function matchingLocalReadingPath(card: { id?: unknown; jlpt?: unknown; lessonId?: unknown }, romaji: unknown): string {
  const id = String(card?.id || ""), level = String(card?.jlpt || "").toLowerCase(), lesson = String(card?.lessonId || "");
  if (!id || !/^n[1-5]$/.test(level) || !lesson || /[\/\\]/.test(id + lesson)) return "";
  const slug = String(romaji || "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/g, "");
  if (!slug) return "";
  const prefix = `audio/kanji/${level}/${lesson}/${id}-`;
  const exact = `${prefix}${slug}.mp3`;
  if (mp3Paths.has(exact)) return `./${exact}`;
  const normalized = slug.replace(/-/g, "");
  const matches = [...mp3Paths].filter(path => path.startsWith(prefix) &&
    path.slice(prefix.length, -4).replace(/-/g, "") === normalized);
  return matches.length === 1 ? `./${matches[0]}` : "";
}

function supportsOpus(): boolean {
  if (opusPlayable === undefined) {
    try {
      const answer = document.createElement("audio").canPlayType('audio/ogg; codecs="opus"');
      opusPlayable = answer === "probably" || answer === "maybe";
    } catch { opusPlayable = false; }
  }
  return opusPlayable;
}

export function preparedAudioCandidates(raw: unknown): string[] {
  const mp3 = knownLocalAudioPath(raw);
  if (!mp3) return [];
  const relative = mp3.slice(2);
  return !excludedOpusPaths.has(relative) && supportsOpus()
    ? [mp3.replace(/\.mp3$/i, ".ogg"), mp3] : [mp3];
}

// Only codec/source/network/decode failures merit trying the second format.
// Autoplay policy and user cancellation cannot be fixed by another download.
function canFallback(reason: unknown, mediaError: MediaError | null): boolean {
  if (mediaError && [2, 3, 4].includes(mediaError.code)) return true;
  const name = (reason as { name?: string } | null)?.name;
  return ["NotSupportedError", "NetworkError", "EncodingError", "NotReadableError"].includes(name || "");
}

export function stopPreparedMedia(audio: HTMLAudioElement | null | undefined): void {
  if (!audio) return;
  audio.onerror = null;
  audio.onended = null;
  try { audio.pause(); } catch { /* detached media */ }
  try { audio.currentTime = 0; } catch { /* metadata not ready */ }
  // Abort obsolete in-flight downloads; don't instantiate another format.
  try { audio.removeAttribute?.("src"); audio.load?.(); } catch { /* detached media */ }
}

type PlaybackOptions = {
  isCurrent: () => boolean;
  volume?: number;
  onElement?: (audio: HTMLAudioElement) => void;
  onEnd?: (audio: HTMLAudioElement) => void;
  onFailure?: (reason: unknown, audio: HTMLAudioElement | null) => void;
};

// Create just one player at a time. Both play() rejection and a media error
// can report the same failure, so an attempt is consumed exactly once.
export function playPreparedMedia(raw: unknown, options: PlaybackOptions): Promise<boolean> {
  const candidates = preparedAudioCandidates(raw);
  return new Promise<boolean>(resolve => {
    let generation = 0;
    const attempt = (index: number) => {
      if (!options.isCurrent()) { resolve(false); return; }
      const src = candidates[index];
      if (!src) { options.onFailure?.(new Error("Recording unavailable"), null); resolve(false); return; }
      const token = ++generation;
      let audio: HTMLAudioElement | null = null;
      let consumed = false;
      const current = () => !consumed && token === generation && options.isCurrent();
      const fail = (reason: unknown) => {
        if (consumed || token !== generation) return;
        if (!options.isCurrent()) { resolve(false); return; }
        consumed = true;
        const fallback = index + 1 < candidates.length && canFallback(reason, audio?.error || null);
        stopPreparedMedia(audio);
        if (fallback && options.isCurrent()) attempt(index + 1);
        else { options.onFailure?.(reason, audio); resolve(false); }
      };
      try {
        audio = new Audio(src);
        audio.preload = "none";
        if (options.volume !== undefined) audio.volume = options.volume;
        const player = audio;
        audio.onended = () => {
          if (!current()) return;
          consumed = true;
          options.onEnd?.(player);
        };
        audio.onerror = () => fail(player.error);
        options.onElement?.(audio);
        void audio.play().then(() => {
          if (current()) resolve(true);
          else if (token === generation) resolve(false);
        }).catch(fail);
      } catch (reason) { fail(reason); }
    };
    attempt(0);
  });
}
