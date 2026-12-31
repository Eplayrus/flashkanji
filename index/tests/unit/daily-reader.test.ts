import { describe, expect, it } from "vitest";
import { readerLevels, readerStories, readerSegments, dailyReaderExercises, getReaderPassage, makeReaderExercises } from "../../src/features/dailyReader";
describe("parallel reader", () => {
  it("offers one meaningful story at every level and matches every marked lexical token", () => {
    expect(readerStories.length).toBe(2);
    for (const story of readerStories) for (const level of readerLevels) {
      const passage = getReaderPassage(story.id, level)?.passage;
      expect(passage).toBeDefined();
      if (!passage) continue;
      const segments = readerSegments(passage);
      expect(segments.map(s => s.text).join("")).toBe(passage.jp.replace(/[\[\]]/g, ""));
      expect(segments.filter(s => s.word).map(s => s.word?.id)).toEqual(passage.words.map(w => w.id));
      for (const word of passage.words)
        expect([word.reading, word.meaning.ru, word.meaning.en].every(Boolean)).toBe(true);
    }
    expect(getReaderPassage("unknown", "N5")).toBeNull();
    expect(getReaderPassage("station", "N6")).toBeNull();
  });
  it("constructs distinct SRS exercises, with a unique correct localized choice", () => {
    expect(dailyReaderExercises).toHaveLength(40);
    expect(new Set(dailyReaderExercises.map(e => e.id)).size).toBe(40);
    for (const exercise of dailyReaderExercises) {
      const q = exercise.question;
      expect(exercise.sourceKind).toBe("daily-reader");
      expect(q.options.filter(o => o.value === q.answer)).toHaveLength(1);
      expect(new Set(q.options.map(o => o.label.en)).size).toBe(q.options.length);
      expect(new Set(q.options.map(o => o.label.ru)).size).toBe(q.options.length);
    }
    expect(makeReaderExercises("other","N5")).toEqual([]);
  });
});
