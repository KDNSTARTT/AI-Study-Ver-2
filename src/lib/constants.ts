// Shared client/server-safe constants (no server-only dependencies).

/** Upload size cap — matches the server action check. Max file size: 20 MB */
export const MAX_MATERIAL_BYTES = 20 * 1024 * 1024;
export const MAX_PRIVATE_STORAGE_BYTES = 30 * 1024 * 1024;

/** Paste/text input cap for one material (audit F3): roughly 50k words. */
export const MAX_MATERIAL_TEXT = 200_000;

/** Extracted-text ceiling for one material — matches the 0003 raw_text CHECK,
 * so a large-but-valid file stores truncated instead of failing the insert. */
export const MAX_EXTRACT_CHARS = 1_000_000;

/** Parse-time budget for one PDF (audit F4): the request stops waiting after
 * this even though the in-process parse itself cannot be aborted. */
export const MAX_PARSE_MS = 15_000;

/** Page ceiling for one uploaded PDF (audit F4), checked before extraction. */
export const MAX_PDF_PAGES = 300;
export const LIBRARY_PDF_PREVIEW_MAX_PAGES = 20;

/** Course field caps applied at the write action (audit F3). */
export const COURSE_NAME_MAX = 120;
export const COURSE_GOAL_MAX = 2_000;

/** Allows manual additions beyond the 20-question generation cap. */
export const QUIZ_QUESTION_LIMIT = 40;

/** Tutor conversation history (Phase 7): the sliding-window cap on ACTIVE
 * conversations. Archived conversations are exempt — archiving is how a
 * valuable conversation survives the prune. */
export const TUTOR_CONVERSATION_CAP = 10;

/** Auto-title cap: the first user message, cut to this length. */
export const TUTOR_CONVERSATION_TITLE_MAX = 60;

/** Rename cap for a conversation title — matches the 0005 title CHECK (1–200);
 * the 60-char auto-title only applies at creation. */
export const TUTOR_CONVERSATION_RENAME_MAX = 200;

/** Per-turn content ceiling inside a stored conversation — generous, matches
 * the 0005 CHECK (the zod caps bound the user message; the AI reply is
 * clamped server-side before persisting). */
export const TUTOR_TURN_CONTENT_MAX = 8_000;

/** Library presigned GET URL lifetime (phase 9c): the plan's ~5 minutes. The
 * browser starts the fetch/iframe load with the URL; nothing server-side
 * outlives the request that minted it. */
export const LIBRARY_PRESIGN_SECONDS = 300;

/** DOCX preview_html cap (phase 9c): the upload-time HTML conversion is
 * rejected above this (the schema CHECK is belt-and-braces behind it). */
export const LIBRARY_PREVIEW_HTML_MAX = 2_000_000;

/** Anti-farm cap on the library_upload XP award (phase 9c, plan decision):
 * at most 3 accepted uploads per LOCAL day earn +10 each; later uploads the
 * same day still store, just without XP. */
export const LIBRARY_UPLOAD_DAILY_CAP = 3;

/** Minimum extracted words for a library upload (plan: the deterministic
 * gate) — junk scans and empty files never reach the AI review. */
export const LIBRARY_MIN_WORDS = 50;
