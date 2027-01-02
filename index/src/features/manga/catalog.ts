/** Add an id here when a new manga lesson has content and its page is registered.
 * Artwork/PDF availability is separately verified by the page catalogue. */
export const MANGA_LESSON_IDS = ["exit", "cafe"] as const;
export type MangaLessonId = (typeof MANGA_LESSON_IDS)[number];
export const validMangaLesson = (id: string): id is MangaLessonId =>
  (MANGA_LESSON_IDS as readonly string[]).includes(id);
