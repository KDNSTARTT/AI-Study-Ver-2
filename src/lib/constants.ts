// Shared client/server-safe constants (no server-only dependencies).

/** Upload size cap — matches the server action check. Max file size: 20 MB */
export const MAX_MATERIAL_BYTES = 20 * 1024 * 1024;

/** Paste/text input cap for one material: roughly 50k words. */
export const MAX_MATERIAL_TEXT = 200_000;

/** Extracted-text ceiling for one material — matches the 0003 raw_text CHECK,
 * so a large-but-valid file stores truncated instead of failing the insert. */
export const MAX_EXTRACT_CHARS = 1_000_000;

/** Parse-time budget for one PDF: the request stops waiting after
 * this even though the in-process parse itself cannot be aborted. */
export const MAX_PARSE_MS = 15_000;

/** Page ceiling for one uploaded PDF, checked before extraction. */
export const MAX_PDF_PAGES = 300;

/** Course field caps applied at the write action. */
export const COURSE_NAME_MAX = 120;
export const COURSE_GOAL_MAX = 2_000;
