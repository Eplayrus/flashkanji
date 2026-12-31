import releaseData from "../../public/data/changelog.json";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CHANGELOG_LAST_SEEN_VERSION_KEY,
  FLASH_KANJI_HAS_VISITED_KEY,
  decideChangelogVisibility,
  markChangelogHandled,
  normalizeChangelogPayload,
  resetChangelogSessionForTests
} from "../../src/services/changelog";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    data
  };
}

const payload = normalizeChangelogPayload({
  currentVersion: "2026.08.09",
  entries: [
    {
      version: "2026.08.09",
      date: "2026-08-09",
      title: { ru: "Озвучка стала аккуратнее", en: "Audio playback is cleaner" },
      items: {
        ru: ["Озвучка кандзи больше не накладывается сама на себя"],
        en: ["Kanji pronunciation no longer overlaps itself"]
      }
    }
  ]
});

describe("changelog visibility", () => {
  beforeEach(() => {
    resetChangelogSessionForTests();
  });

  it("does not show to a completely new user and marks current version handled", () => {
    const storage = memoryStorage();
    const decision = decideChangelogVisibility(payload, {}, storage);

    expect(decision.shouldShow).toBe(false);
    expect(decision.shouldMarkHandled).toBe(true);

    markChangelogHandled(decision.currentVersion, storage);
    expect(storage.data[FLASH_KANJI_HAS_VISITED_KEY]).toBe("true");
    expect(storage.data[CHANGELOG_LAST_SEEN_VERSION_KEY]).toBe("2026.08.09");
  });

  it("shows once to an existing user without lastSeenVersion", () => {
    const storage = memoryStorage();
    const decision = decideChangelogVisibility(payload, { cards: { "1": { state: "Review" } } }, storage);

    expect(decision.shouldShow).toBe(true);
    expect(decision.entry?.items.ru).toEqual(["Озвучка кандзи больше не накладывается сама на себя"]);

    markChangelogHandled(decision.currentVersion, storage);
    expect(decideChangelogVisibility(payload, { cards: { "1": {} } }, storage).shouldShow).toBe(false);
  });

  it("can ignore hydrated default progress signals for a first run", () => {
    const storage = memoryStorage();
    const decision = decideChangelogVisibility(
      payload,
      { cards: { "1": { state: "New" } }, appOpens: 1 },
      storage,
      { hadPriorVisit: false, useProgressSignals: false }
    );

    expect(decision.shouldShow).toBe(false);
    expect(decision.shouldMarkHandled).toBe(true);
  });

  it("still shows when the boot snapshot confirms a returning user", () => {
    const storage = memoryStorage();
    const decision = decideChangelogVisibility(payload, {}, storage, {
      hadPriorVisit: true,
      useProgressSignals: false
    });

    expect(decision.shouldShow).toBe(true);
  });

  it("does not show when current version was already seen", () => {
    const storage = memoryStorage({ [CHANGELOG_LAST_SEEN_VERSION_KEY]: "2026.08.09" });
    const decision = decideChangelogVisibility(payload, { appOpens: 8 }, storage);

    expect(decision.shouldShow).toBe(false);
  });

  it("shows again when changelog currentVersion changes", () => {
    const storage = memoryStorage({ [CHANGELOG_LAST_SEEN_VERSION_KEY]: "2026.07.01" });
    const decision = decideChangelogVisibility(payload, { appOpens: 8 }, storage);

    expect(decision.shouldShow).toBe(true);
    expect(decision.currentVersion).toBe("2026.08.09");
  });

  it("treats a previous version marker as proof of a prior visit even if other data are gone", () => {
    const storage = memoryStorage({ [CHANGELOG_LAST_SEEN_VERSION_KEY]: "2026.07.01" });
    const decision = decideChangelogVisibility(payload, {}, storage, { useProgressSignals: false });
    expect(decision.shouldShow).toBe(true);
    expect(decision.shouldMarkHandled).toBe(false);
  });

  it("survives unavailable storage without throwing", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      }
    };

    const decision = decideChangelogVisibility(payload, { appOpens: 2 }, storage);
    expect(decision.shouldShow).toBe(true);
    expect(() => markChangelogHandled(decision.currentVersion, storage)).not.toThrow();
  });
});


describe("release changelog", () => {
  beforeEach(() => resetChangelogSessionForTests());
  it("retains bilingual history, with 3–5 factual items for the current version", () => {
    const release = normalizeChangelogPayload(releaseData);
    const current = release?.entries.find(entry => entry.version === release.currentVersion);
    expect(current).toBeDefined();
    expect(release?.entries.some(entry => entry.version === "2026.08.27")).toBe(true);
    for (const locale of ["ru", "en"] as const) {
      expect(current?.items[locale].length).toBeGreaterThanOrEqual(3);
      expect(current?.items[locale].length).toBeLessThanOrEqual(5);
    }
  });
  it("preserves old progress and dismisses an update only on the current device", () => {
    const oldProgress = JSON.stringify({ appOpens: 4, xp: 123, cards: { "1": { state: "Review" } } });
    const storage = memoryStorage({ [CHANGELOG_LAST_SEEN_VERSION_KEY]: "2026.08.27", "flashKanji.progress.v2": oldProgress });
    const release = normalizeChangelogPayload(releaseData);
    const decision = decideChangelogVisibility(release, JSON.parse(oldProgress), storage);
    expect(decision.shouldShow).toBe(true);
    markChangelogHandled(decision.currentVersion, storage);
    expect(storage.data["flashKanji.progress.v2"]).toBe(oldProgress);
    expect(storage.data[CHANGELOG_LAST_SEEN_VERSION_KEY]).toBe(releaseData.currentVersion);
    resetChangelogSessionForTests();
    expect(decideChangelogVisibility(release, JSON.parse(oldProgress), storage).shouldShow).toBe(false);
    expect(decideChangelogVisibility(release, JSON.parse(oldProgress), memoryStorage()).shouldShow).toBe(true);
  });
});
