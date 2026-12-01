// D1-backed DataProvider. THE SECURITY MODEL: Supabase RLS is replaced
// by this code. Every statement scopes by the session user (never caller
// input): SELECT/UPDATE/DELETE carry WHERE user_id = ?, every INSERT sets
// user_id from the session, and an insert whose caller-supplied parent id
// (materials.course_id) must pass an ownership probe first — the 0004 policy
// class. upsertAnalysis adds a WHERE guard on the conflict-update path so a
// row belonging to another user is never rewritten. The cross-user isolation
// suite is the permanent proof this scoping holds; every new method lands
// with it green.
import { randomUUID } from "node:crypto";

import type { AnalysisResult, FlashcardsResult, LessonResult, QuizResult } from "../ai/schemas";
import type {
  CourseInput,
  CourseMilestoneInput,
  DataProvider,
  LibraryDocumentUploadInput,
  MaterialInput,
} from "../data-provider";
import { TUTOR_CONVERSATION_CAP, LIBRARY_PDF_PREVIEW_MAX_PAGES, LIBRARY_PRESIGN_SECONDS, LIBRARY_UPLOAD_DAILY_CAP, QUIZ_QUESTION_LIMIT } from "../constants";
import { daysUntil } from "../dates";
import { deriveGaps, GAP_ACCURACY_THRESHOLD, SEVERITY_ORDER } from "../gaps";
import { scoreFocus } from "../focus";
import { docxExcerpt, textExcerpt } from "../library-excerpt";
import { libraryPdfPreviewKey } from "./library-preview-keys";
import { discardLibraryOriginal, LIBRARY_PUBLICATION_WINDOW_MS } from "./library-originals";
import { DASHBOARD_DEADLINE_WINDOW_DAYS, courseTimeZone, dashboardSchedule } from "../milestones";
import {
  XP_PER_LEVEL,
  XP_PER_SOURCE,
  dayIsoOf,
  deriveAchievements,
  levelFromXp,
  startOfLocalWeek,
  streakFromSessionDays,
} from "../gamification";
import {
  DOWNLOAD_CREDITS_CAP,
  LibraryDuplicateError,
  levelUpBundleFor,
  pendingDownloadGrants,
  weeklyDripFor,
} from "../library-wallet";
import { LESSON_READ_MIN_MS, minutesFromElapsed } from "../sessions";
import { applyRating } from "../srs";
import {
  toCourse,
  toCourseMilestone,
  toD1Lesson,
  toD1MaterialAnalysis,
  toD1Quiz,
  toD1QuizAttempt,
  toD1TutorConversation,
  toFlashcard,
  toKnowledgeGap,
  toLibraryDocumentCard,
  dayIso,
  toMaterial,
  toPlanEntry,
  toProfile,
  toSchool,
  toStudySession,
  toSubject,
  toTask,
  type CourseRow,
  type CourseMilestoneRow,
  type D1LessonRow,
  type D1MaterialAnalysisRow,
  type D1QuizAttemptRow,
  type D1QuizRow,
  type D1TutorConversationRow,
  type FlashcardRow,
  type KnowledgeGapRow,
  type LibraryDocumentDetailRow,
  type LibraryDocumentRow,
  type MaterialRow,
  type ProfileRow,
  type SchoolRow,
  type StudyPlanEntryRow,
  type StudySessionRow,
  type SubjectRow,
  type TaskRow,
} from "./mappers";
import type { D1Client } from "./d1-client";
import { r2Env } from "./config";
import { R2Client } from "./r2-client";
import { deleteStudyContent } from "./deletion";
import { PrivateFiles, type PrivateFileStorage } from "./private-files";
import { indexSavedTutorMaterial, searchTutorPassages } from "./tutor-passages";
import { completePlanEntry, savePlanEntry } from "./study-plan";
import type {
  Course,
  CourseDetail,
  CourseMilestone,
  DashboardData,
  DeadlineItem,
  DayHours,
  DownloadWalletInfo,
  Flashcard,
  KnowledgeGap,
  Lesson,
  LibraryDocumentCard,
  LibraryDocumentDetail,
  LibraryDocumentFilter,
  LibraryDocumentPaging,
  LibraryDownloadResult,
  Material,
  MaterialAnalysis,
  ProgressData,
  Quiz,
  QuizAttempt,
  ReviewSuggestion,
  SessionKind,
  SrsRating,
  StudyPlanEntry,
  StudyPlanInput,
  StudyPlanTarget,
  StudySession,
  Task,
  TaskInput,
  TutorConversation,
  TutorConversationList,
  TutorConversationTurn,
  XpSource,
} from "../types";

const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

// D1 rejects a statement binding more than 100 parameters ("too many SQL
// variables", verified live 2026-10-25) — unlike Postgres, where the same
// multi-row insert works. One flashcard row binds 8 (id, user_id, course_id,
// lesson_id, front, back, topic, due_at), and an AI deck is up to 40 cards,
// so bulk inserts must be chunked. 10 rows = 80 parameters.
const FLASHCARD_INSERT_CHUNK = 10;

// Same cap, same math for the recomputeGaps bulk upsert: one gap row binds 8
// (id, user_id, course_id, topic, accuracy_pct, severity, status,
// last_seen_at) and one course can produce many topics per recompute.
const GAP_UPSERT_CHUNK = 10;

function startOfWeek(): Date {
  return startOfLocalWeek(new Date());
}

/** Local-time ISO day (YYYY-MM-DD) for a Date. */
function localDayIso(date: Date): string {
  return dayIsoOf(date.toISOString());
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function isWellShapedTutorTurn(turn: unknown): boolean {
  if (typeof turn !== "object" || turn === null) return false;
  const { role, content, at } = turn as Record<string, unknown>;
  return (
    (role === "user" || role === "assistant") &&
    typeof content === "string" &&
    content.length > 0 &&
    content.length <= 8000 &&
    typeof at === "string"
  );
}

/**
 * The 0005 tutor_messages_shape_ok CHECK could not port to SQLite (a SQLite
 * CHECK cannot contain a subquery — see cloudflare/d1/schema.sql), so the
 * write path enforces the same boundaries before every messages write: an
 * array of at most 400 turns, each with a user/assistant role, non-empty
 * content up to 8000 chars and a string `at` timestamp. The zod caps at the
 * action layer remain the first line of defense.
 */
function assertTutorMessagesShape(messages: TutorConversationTurn[]): void {
  if (messages.length > 400) {
    throw new Error("Tutor conversation exceeds the 400-turn cap");
  }
  if (!messages.every(isWellShapedTutorTurn)) {
    throw new Error("Invalid tutor message turn");
  }
}

/** The session identity the D1 provider scopes every statement with. */
export interface D1SessionUser {
  userId: string;
  /**
   * handle_new_user equivalent, resolved from the auth session; null keeps
   * the '' default. The resolver must port the trigger's fallback chain
   * (full_name -> name -> email-prefix -> 'student', 0001_init.sql:43-51);
   * the provider itself never reads auth metadata.
   */
  displayName: string | null;
}

export interface D1DataProviderDeps {
  client: D1Client;
  resolveUser: () => Promise<D1SessionUser>;
  privateStorage?: PrivateFileStorage;
  /**
   * Uploads a shared-library file. Private uploads use the fenced multipart path.
   */
  uploadMaterialFile?: (
    storagePath: string,
    fileBytes: Uint8Array,
    contentType: string,
  ) => Promise<void>;
  /**
   * Signs a short-lived attachment URL after a credit spend.
   */
  createPresignedGetUrl?: (request: {
    storagePath: string;
    mode: "attachment";
    filename: string;
    expiresInSeconds: number;
  }) => Promise<string>;
  readLibraryPreview?: (key: string) => Promise<ReadableStream<Uint8Array> | null>;
  deleteLibraryOriginal?: (key: string) => Promise<void>;
  /** Library clock (wallet period keys, grant timestamps); real clock by default. */
  now?: () => Date;
}

/** Unmetered shared-library upload to its separate object key. */
export async function defaultUploadMaterialFile(
  storagePath: string,
  fileBytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const env = r2Env();
  if (!env) {
    throw new Error(
      "R2 storage is not configured: set CLOUDFLARE_R2_BUCKET, CLOUDFLARE_R2_ACCESS_KEY_ID and CLOUDFLARE_R2_SECRET_ACCESS_KEY",
    );
  }
  await new R2Client(env).put(storagePath, fileBytes, contentType);
}

/** Real R2 presign for the default wiring (phase 9c read path): same env
 * contract as the upload — the failure surfaces at the first read/download,
 * not at boot. */
export async function defaultPresignedGetUrl(request: {
  storagePath: string;
  mode: "attachment";
  filename: string;
  expiresInSeconds: number;
}): Promise<string> {
  const env = r2Env();
  if (!env) {
    throw new Error(
      "R2 storage is not configured: set CLOUDFLARE_R2_BUCKET, CLOUDFLARE_R2_ACCESS_KEY_ID and CLOUDFLARE_R2_SECRET_ACCESS_KEY",
    );
  }
  return new R2Client(env).presignedGetUrl(request.storagePath, {
    disposition: request.mode,
    filename: request.filename,
    expiresInSeconds: request.expiresInSeconds,
  });
}

const CANONICAL_LESSON_ID = `
  select l.id from lessons l
  where l.material_id = m.id and l.user_id = m.user_id
  order by l.created_at, l.id limit 1`;

const OWNED_LINKED_LESSON = `
  select l.* from materials m join lessons l on l.id = (${CANONICAL_LESSON_ID})
  where m.id = ? and m.user_id = ?`;

/** The full DataProvider surface;
 * the factory hands this to the app as the real backend. */
type ImplementedMethods = Pick<
  DataProvider,
  | "getProfile"
  | "getCourses"
  | "getCourse"
  | "getMaterials"
  | "getPrivateStorageUsage"
  | "deleteMaterial"
  | "deleteCourse"
  | "hasPendingMaterialCleanup"
  | "retryMaterialCleanup"
  | "getMaterialAnalysisInput"
  | "getMaterialAnalyses"
  | "upsertAnalysis"
  | "updateMaterialStatus"
  | "getAchievements"
  | "getDashboard"
  | "createCourse"
  | "createCourseMilestone"
  | "updateCourseMilestone"
  | "deleteCourseMilestone"
  | "createMaterial"
  | "getLesson"
  | "getLinkedLessonIds"
  | "getLessonForMaterial"
  | "createLesson"
  | "updateLesson"
  | "getDueFlashcards"
  | "getLessonFlashcards"
  | "createFlashcards"
  | "createManualFlashcard"
  | "updateFlashcard"
  | "deleteFlashcard"
  | "deleteAiFlashcardsByLesson"
  | "getQuiz"
  | "getQuizForLesson"
  | "createQuiz"
  | "updateQuiz"
  | "appendQuizQuestion"
  | "insertQuizAttempt"
  | "recomputeGaps"
  | "getKnowledgeGaps"
  | "getGap"
  | "setGapStatus"
  | "getReviewSuggestions"
  | "rateFlashcard"
  | "recordStudySession"
  | "awardXp"
  | "getTasks"
  | "setTaskStatus"
  | "saveTask"
  | "deleteTask"
  | "getDownloadWallet"
  | "getStudyPlan"
  | "setPlanEntryStatus"
  | "getStudyPlanTargets"
  | "saveStudyPlanEntry"
  | "getProgress"
  | "getTutorConversations"
  | "getTutorConversation"
  | "searchTutorPassages"
  | "createTutorConversation"
  | "appendTutorTurn"
  | "renameTutorConversation"
  | "setTutorConversationArchived"
  | "deleteTutorConversation"
  | "getLibraryCatalog"
  | "getLibraryDocuments"
  | "getLibraryDocument"
  | "getLibraryPdfPage"
  | "downloadLibraryDocument"
  | "reportLibraryDocument"
  | "findLibraryDocumentByHash"
  | "createLibraryDocument"
>;

export function createD1DataProvider(deps: D1DataProviderDeps): ImplementedMethods {
  const uploadMaterialFile =
    deps.uploadMaterialFile ?? defaultUploadMaterialFile;
  const createPresignedGetUrl =
    deps.createPresignedGetUrl ?? defaultPresignedGetUrl;
  const now = deps.now ?? (() => new Date());
  function getR2() {
    const env = r2Env();
    if (!env) throw new Error("R2 storage is not configured");
    return new R2Client(env);
  }
  const privateFiles = new PrivateFiles(deps.client, deps.privateStorage ?? {
    begin: (key, contentType) => getR2().beginUpload(key, contentType),
    upload: (key, id, bytes) => getR2().completeUpload(key, id, bytes),
    abort: (key, id) => getR2().abortUpload(key, id),
    delete: (key) => getR2().delete(key),
    size: (key) => getR2().objectSize(key),
  }, now);

  // One resolution per provider instance (actions construct per request,
  // matching the supabase provider's per-call getUser); never caller input.
  let userPromise: Promise<D1SessionUser> | null = null;
  function user(): Promise<D1SessionUser> {
    userPromise ??= deps.resolveUser();
    return userPromise;
  }

  async function one<T>(sql: string, params: unknown[]): Promise<T | null> {
    const result = await deps.client.query<T>(sql, params);
    return result[0] ?? null;
  }

  async function all<T>(sql: string, params: unknown[]): Promise<T[]> {
    return deps.client.query<T>(sql, params);
  }

  async function deleteOwnedContent(target: "courses" | "materials", id: string) {
    const { userId } = await user();
    const deleted = await deleteStudyContent(deps.client, userId, target, id);
    if (deleted) {
      try {
        await privateFiles.recover(userId);
      } catch {
        // D1 has committed. The queue survives and can be retried.
        console.error("Could not process the private material cleanup queue");
      }
    }
    return deleted;
  }

  async function loadCourses(userId: string): Promise<Course[]> {
    const [courses, milestones] = await Promise.all([
      all<CourseRow>("select * from courses where user_id = ? order by created_at", [userId]),
      all<CourseMilestoneRow>("select * from course_milestones where user_id = ? order by due_at, id", [userId]),
    ]);
    const byCourse = new Map<string, CourseMilestone[]>();
    for (const row of milestones) {
      const entries = byCourse.get(row.course_id) ?? [];
      entries.push(toCourseMilestone(row));
      byCourse.set(row.course_id, entries);
    }
    return courses.map((row) => toCourse(row, byCourse.get(row.id)));
  }

  /** Total and this-week XP, both summed from the append-only ledger — never
   * read from the profiles cache columns. */
  async function xpTotals(userId: string): Promise<{ total: number; thisWeek: number }> {
    const ledger = await all<{ amount: number; awarded_at: string }>(
      "select amount, awarded_at from xp_ledger where user_id = ?",
      [userId],
    );
    const weekStart = startOfWeek().getTime();
    let total = 0;
    let thisWeek = 0;
    for (const row of ledger) {
      total += row.amount;
      if (new Date(row.awarded_at).getTime() >= weekStart) thisWeek += row.amount;
    }
    return { total, thisWeek };
  }

  /** Streak and last active day derived from the recorded session days; the
   * profiles cache columns are written on award but never the displayed value. */
  async function deriveProfileActivity(
    userId: string,
  ): Promise<{ xp: number; xpThisWeek: number; streakCurrent: number; streakLongest: number; lastActiveDate: string }> {
    const [totals, sessions] = await Promise.all([
      xpTotals(userId),
      all<{ started_at: string }>(
        "select started_at from study_sessions where user_id = ?",
        [userId],
      ),
    ]);
    const days = [
      ...new Set(sessions.map((r) => localDayIso(new Date(r.started_at)))),
    ].sort();
    const streak = streakFromSessionDays(days, localDayIso(new Date()));
    return {
      xp: totals.total,
      xpThisWeek: totals.thisWeek,
      streakCurrent: streak.current,
      streakLongest: streak.longest,
      lastActiveDate: days.length > 0 ? days[days.length - 1] : "",
    };
  }

  /** Ports the supabase refreshProfileCache: recomputes the profiles cache
   * columns from their append-only sources after an award. The cache is never
   * the displayed value (reads sum the ledger again); a profile row that has
   * not been bootstrapped yet just makes this a harmless no-op update. */
  async function refreshProfileCache(userId: string): Promise<void> {
    const [totals, sessions] = await Promise.all([
      xpTotals(userId),
      all<{ started_at: string }>(
        "select started_at from study_sessions where user_id = ?",
        [userId],
      ),
    ]);
    const days = [
      ...new Set(sessions.map((r) => localDayIso(new Date(r.started_at)))),
    ].sort();
    const streak = streakFromSessionDays(days, localDayIso(new Date()));
    await deps.client.query(
      "update profiles set xp = ?, streak_current = ?, streak_longest = ?, last_active_date = ? where id = ?",
      [totals.total, streak.current, streak.longest, localDayIso(new Date()), userId],
    );
  }

  /** Weekly hours, Sunday-first, summed from study_sessions. */
  function weeklyHoursFrom(
    sessions: { minutes: number; started_at: string }[],
  ): DayHours[] {
    const weekStart = startOfWeek();
    return WEEKDAY_LABELS.map((label, i) => {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + i);
      const key = localDayIso(day);
      const minutes = sessions
        .filter((s) => localDayIso(new Date(s.started_at)) === key)
        .reduce((sum, s) => sum + s.minutes, 0);
      return { date: key, label, hours: round1(minutes / 60) };
    });
  }

  /**
   * flashcardCount + quizId extras shared by the two lesson reads. The quiz
   * pick is "earliest wins" (order/limit), a deliberate boundary difference
   * from the supabase side's maybeSingle() (which would error on >1 quiz per
   * lesson): the app keeps one quiz per lesson, and this choice is
   * self-consistent with getQuizForLesson.
   */
  async function lessonExtras(
    userId: string,
    lessonId: string,
  ): Promise<{ flashcardCount: number; quizId?: string }> {
    const [cards, quiz] = await Promise.all([
      all<{ n: number }>(
        "select count(*) as n from flashcards where user_id = ? and lesson_id = ?",
        [userId, lessonId],
      ),
      one<{ id: string }>(
        "select id from quizzes where user_id = ? and lesson_id = ? order by created_at limit 1",
        [userId, lessonId],
      ),
    ]);
    return { flashcardCount: cards[0]?.n ?? 0, quizId: quiz?.id };
  }

  // ---- download-credits wallet (phase 9c): both sides append-only ----

  const downloadBalanceSql = `(select coalesce(sum(amount), 0) from download_grants where user_id = ?)
    - (select count(*) from library_downloads where user_id = ?)`;

  /** balance = SUM(download_grants.amount) - COUNT(library_downloads), derived
   * from the append-only rows — never a mutable column (the xp_ledger taste). */
  async function downloadBalance(userId: string): Promise<number> {
    const row = await one<{ balance: number }>(
      `select ${downloadBalanceSql} as balance`,
      [userId, userId],
    );
    return row?.balance ?? 0;
  }

  /**
   * The lazy grant pass (plan audit finding 3): walks pendingDownloadGrants
   * (level-up bundles for every level ≤ current, ascending, then this week's
   * drip) and inserts each missing one insert-or-ignore. A grant is SKIPPED in
   * full, never truncated — its period key stays unclaimed, so the next access
   * re-issues it in full once downloads free room. The cap is re-checked
   * INSIDE the write against the live balance: concurrent passes share the
   * pre-read headroom, and the pass whose grant loses the UNIQUE race must
   * not spend that stale headroom on the next grant (audit probe: from a
   * balance of 170, two concurrent reads crossed the 200 cap with 30 + 8).
   */
  async function ensureDownloadGrants(userId: string, level: number, balanceBefore: number): Promise<void> {
    const pending = pendingDownloadGrants(level, localDayIso(startOfLocalWeek(now())));
    if (pending.length === 0) return;
    const existing = await all<{ kind: string; period_key: string }>(
      "select kind, period_key from download_grants where user_id = ?",
      [userId],
    );
    const claimed = new Set(existing.map((row) => `${row.kind}:${row.period_key}`));
    let headroom = Math.max(0, DOWNLOAD_CREDITS_CAP - balanceBefore);
    for (const grant of pending) {
      if (claimed.has(`${grant.kind}:${grant.periodKey}`)) continue;
      if (grant.amount > headroom) continue;
      const inserted = await one<{ id: string }>(
        `insert into download_grants (id, user_id, kind, period_key, amount, granted_at)
         select ?, ?, ?, ?, ?, ?
         where (${downloadBalanceSql}) + ? <= ${DOWNLOAD_CREDITS_CAP}
         on conflict (user_id, kind, period_key) do nothing
         returning id`,
        [
          randomUUID(), userId, grant.kind, grant.periodKey, grant.amount, now().toISOString(),
          userId, userId, grant.amount,
        ],
      );
      if (inserted) headroom -= grant.amount;
    }
  }

  async function downloadEligibleXp(userId: string): Promise<number> {
    const row = await one<{ total: number }>(
      "select coalesce(sum(amount), 0) as total from xp_ledger where user_id = ? and source = 'library_upload'",
      [userId],
    );
    return row?.total ?? 0;
  }

  /** The data-only wallet snapshot the rejection carries (i18n templates render it). */
  function walletInfo(total: number, balance: number): DownloadWalletInfo {
    const level = levelFromXp(total);
    return {
      balance,
      level,
      xp: total,
      xpToNextLevel: level < 10 ? level * XP_PER_LEVEL - total : 0,
      nextLevelUpAmount: level < 10 ? levelUpBundleFor(level + 1) ?? 0 : 0,
      weeklyAmount: weeklyDripFor(level),
    };
  }

  /** The one library read the provider owns: the published document joined
   * with its catalog names. Shared content — no user_id scope, `removed`
   * rows never surface. */
  async function publishedDocument(
    id: string,
  ): Promise<{
    card: LibraryDocumentCard;
    storagePath: string;
    rawText: string;
    previewHtml: string | null;
    pdfPageCount: number | null;
  } | null> {
    const row = await one<LibraryDocumentDetailRow>(
      `select d.id, d.school_id, d.subject_id, d.course_code, d.title, d.type,
              d.word_count, d.downloads_count, d.created_at, d.storage_path,
              case when d.type <> 'pdf' then d.raw_text else '' end as raw_text, d.preview_html,
              p.page_count as pdf_page_count,
              s.name as school_name, s.short_name as school_short_name,
              sub.name as subject_name
       from library_documents d
       join schools s on s.id = d.school_id
       join subjects sub on sub.id = d.subject_id
       left join library_pdf_previews p on p.document_id = d.id
         and p.next_page > min(p.page_count, ${LIBRARY_PDF_PREVIEW_MAX_PAGES})
       where d.id = ? and d.status = 'published'`,
      [id],
    );
    if (!row) return null;
    return {
      card: toLibraryDocumentCard(row),
      storagePath: row.storage_path,
      rawText: row.raw_text,
      previewHtml: row.preview_html ?? null,
      pdfPageCount: row.pdf_page_count,
    };
  }

  /**
   * The ledger append shared by the awardXp method and the library_upload
   * award. The double-award guard is the Task-2 unique index
   * xp_ledger_double_award_guard (user_id, source, description), not an
   * app-level select-then-insert — deliberately stronger than the supabase
   * side, which has no such constraint. RETURNING yields a row only when the
   * insert actually landed, so a duplicate event skips the profile cache
   * refresh exactly like the supabase early-return does.
   */
  async function awardXpInternal(userId: string, source: XpSource, eventKey: string): Promise<void> {
    const inserted = await one<{ id: string }>(
      `insert into xp_ledger (id, user_id, amount, source, description, awarded_at)
       values (?, ?, ?, ?, ?, ?)
       on conflict (user_id, source, description) do nothing
       returning id`,
      [
        randomUUID(),
        userId,
        XP_PER_SOURCE[source],
        source,
        eventKey,
        now().toISOString(),
      ],
    );
    if (!inserted) return;
    await refreshProfileCache(userId);
  }

  return {
    async getProfile() {
      const { userId, displayName } = await user();
      // handle_new_user replacement: the Postgres trigger does not exist on
      // the D1 side, so the first read bootstraps the row (the supabase
      // provider treats a missing row as a hard fault). OR IGNORE keeps an
      // existing row — including its display_name — untouched.
      await deps.client.query(
        "insert into profiles (id, display_name) values (?, ?) on conflict (id) do nothing",
        [userId, displayName ?? ""],
      );
      const profile = await one<ProfileRow>("select * from profiles where id = ?", [
        userId,
      ]);
      if (!profile) throw new Error(`Profile not found for user ${userId}`);
      return toProfile(profile, await deriveProfileActivity(userId));
    },

    async getCourses(): Promise<Course[]> {
      const { userId } = await user();
      return loadCourses(userId);
    },

    async getCourse(id: string): Promise<CourseDetail> {
      const { userId } = await user();
      const courseRow = await one<CourseRow>(
        "select * from courses where id = ? and user_id = ?",
        [id, userId],
      );
      if (!courseRow) throw new Error(`Course not found: ${id}`);

      const [materialData, lessonData, cardData, quizData, attemptData, milestoneData] =
        await Promise.all([
          all<MaterialRow>(
            "select * from materials where user_id = ? and course_id = ? order by uploaded_at desc",
            [userId, id],
          ),
          all<D1LessonRow>(
            "select * from lessons where user_id = ? and course_id = ? order by created_at",
            [userId, id],
          ),
          all<{ id: string; lesson_id: string | null; due_at: string }>(
            "select id, lesson_id, due_at from flashcards where user_id = ? and course_id = ?",
            [userId, id],
          ),
          all<{ id: string; lesson_id: string | null }>(
            "select id, lesson_id from quizzes where user_id = ? and course_id = ?",
            [userId, id],
          ),
          all<{ score_pct: number }>(
            "select score_pct from quiz_attempts where user_id = ? and course_id = ?",
            [userId, id],
          ),
          all<CourseMilestoneRow>(
            "select * from course_milestones where user_id = ? and course_id = ? order by due_at, id",
            [userId, id],
          ),
        ]);

      const cards = cardData;
      const quizByLesson = new Map(
        quizData
          .filter((q) => q.lesson_id !== null)
          .map((q) => [q.lesson_id as string, q.id]),
      );
      const lessons = lessonData.map((r) =>
        toD1Lesson(r, {
          flashcardCount: cards.filter((c) => c.lesson_id === r.id).length,
          quizId: quizByLesson.get(r.id),
        }),
      );

      // No attempts yet → null, matching the mock's "no quiz data" contract.
      const scores = attemptData.map((a) => a.score_pct);
      const accuracyPct =
        scores.length > 0
          ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length)
          : null;

      return {
        course: toCourse(courseRow, milestoneData.map(toCourseMilestone)),
        materials: materialData.map(toMaterial),
        lessons,
        accuracyPct,
        dueCards: cards.filter((c) => new Date(c.due_at) <= new Date()).length,
      };
    },

    async getMaterials(courseId?: string): Promise<Material[]> {
      const { userId } = await user();
      const data = await all<MaterialRow>(
        courseId
          ? "select * from materials where user_id = ? and course_id = ? order by uploaded_at desc"
          : "select * from materials where user_id = ? order by uploaded_at desc",
        courseId ? [userId, courseId] : [userId],
      );
      return data.map(toMaterial);
    },

    deleteMaterial(id) { return deleteOwnedContent("materials", id); },
    deleteCourse(id) { return deleteOwnedContent("courses", id); },
    async getPrivateStorageUsage() {
      return privateFiles.usage((await user()).userId);
    },
    async hasPendingMaterialCleanup() {
      return privateFiles.hasCleanup((await user()).userId);
    },
    async retryMaterialCleanup() {
      return privateFiles.recover((await user()).userId);
    },

    async getMaterialAnalysisInput(
      materialId: string,
    ): Promise<{ courseId: string; name: string; rawText: string | null } | null> {
      const { userId } = await user();
      const row = await one<{
        course_id: string;
        name: string;
        raw_text: string | null;
      }>("select course_id, name, raw_text from materials where id = ? and user_id = ?", [
        materialId,
        userId,
      ]);
      if (!row) return null;
      return { courseId: row.course_id, name: row.name, rawText: row.raw_text };
    },

    async getMaterialAnalyses(courseId?: string): Promise<MaterialAnalysis[]> {
      const { userId } = await user();
      if (courseId === undefined) {
        const rows = await all<D1MaterialAnalysisRow>(
          "select * from material_analyses where user_id = ? order by generated_at",
          [userId],
        );
        return rows.map(toD1MaterialAnalysis);
      }
      // material_analyses carries no course_id: scope through the materials of the course
      const rows = await all<D1MaterialAnalysisRow>(
        `select a.* from material_analyses a
         join materials m on m.id = a.material_id
         where a.user_id = ? and m.user_id = ? and m.course_id = ?
         order by a.generated_at`,
        [userId, userId, courseId],
      );
      return rows.map(toD1MaterialAnalysis);
    },

    async upsertAnalysis(materialId: string, analysis: AnalysisResult): Promise<void> {
      const { userId } = await user();
      // One true upsert: the material_id unique index makes "one row per
      // material" a database guarantee. The DO UPDATE WHERE guard is the RLS
      // replacement on the update path: a conflicting row belonging to another
      // user is never rewritten.
      await deps.client.query(
        `insert into material_analyses
           (id, user_id, material_id, summary, topics, key_concepts, keywords, review_questions, generated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (material_id) do update set
           summary = excluded.summary,
           topics = excluded.topics,
           key_concepts = excluded.key_concepts,
           keywords = excluded.keywords,
           review_questions = excluded.review_questions,
           generated_at = excluded.generated_at
         where material_analyses.user_id = excluded.user_id`,
        [
          randomUUID(),
          userId,
          materialId,
          analysis.summary,
          JSON.stringify(analysis.topics),
          JSON.stringify(analysis.keyConcepts),
          JSON.stringify(analysis.keywords),
          JSON.stringify(analysis.reviewQuestions),
          new Date().toISOString(),
        ],
      );
    },

    async updateMaterialStatus(
      materialId: string,
      status: Material["status"],
      errorMessage?: string,
    ): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "update materials set status = ?, error_message = ? where id = ? and user_id = ?",
        [status, errorMessage ?? null, materialId, userId],
      );
    },

    async getAchievements() {
      const { userId } = await user();
      const [sessions, attempts, ledger] = await Promise.all([
        all<{ started_at: string; minutes: number }>(
          "select started_at, minutes from study_sessions where user_id = ?",
          [userId],
        ),
        all<{ completed_at: string }>(
          "select completed_at from quiz_attempts where user_id = ?",
          [userId],
        ),
        all<{ amount: number; awarded_at: string }>(
          "select amount, awarded_at from xp_ledger where user_id = ?",
          [userId],
        ),
      ]);
      return deriveAchievements({
        sessions: sessions.map((r) => ({
          startedAt: r.started_at,
          minutes: r.minutes,
        })),
        quizAttempts: attempts.map((r) => ({ completedAt: r.completed_at })),
        ledger: ledger.map((r) => ({
          amount: r.amount,
          awardedAt: r.awarded_at,
        })),
      });
    },

    async getDashboard(timeZone): Promise<DashboardData> {
      const { userId } = await user();
      const current = now();
      const todayKey = localDayIso(current);
      const weekStartKey = localDayIso(startOfWeek());

      const [courses, taskData, planData, cardData, sessionData, attemptData, gapData] =
        await Promise.all([
          loadCourses(userId),
          all<TaskRow>("select * from tasks where user_id = ? order by deadline", [userId]),
          all<StudyPlanEntryRow>(
            "select * from study_plan_entries where user_id = ? order by date",
            [userId],
          ),
          all<{ id: string; course_id: string; due_at: string }>(
            "select id, course_id, due_at from flashcards where user_id = ?",
            [userId],
          ),
          all<{ minutes: number; started_at: string }>(
            "select minutes, started_at from study_sessions where user_id = ? and started_at >= ?",
            [userId, startOfWeek().toISOString()],
          ),
          all<{ score_pct: number }>(
            "select score_pct from quiz_attempts where user_id = ? order by completed_at desc limit 1",
            [userId],
          ),
          all<KnowledgeGapRow>("select * from knowledge_gaps where user_id = ?", [userId]),
        ]);

      const tasks = taskData.map(toTask);
      const studyPlan = planData.map(toPlanEntry);
      const cards = cardData;
      const sessions = sessionData;
      const lastAttempt = attemptData[0];
      const gaps = gapData.map(toKnowledgeGap);

      const dueByCourse = new Map<string, number>();
      for (const card of cards) {
        if (new Date(card.due_at) <= current) {
          dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
        }
      }
      const courseNames = new Map(courses.map((c) => [c.id, c.name]));
      const schedule = dashboardSchedule(courses, current, courseTimeZone(timeZone));

      const deadlines: DeadlineItem[] = [
        ...tasks
          .filter((t) => t.status !== "done" && daysUntil(t.deadline) >= 0)
          .map((t) => ({
            id: t.id,
            kind: "task" as const,
            title: t.title,
            courseId: t.courseId ?? "",
            courseName: t.courseId ? (courseNames.get(t.courseId) ?? t.courseId) : "",
            dueAt: t.deadline,
            daysLeft: daysUntil(t.deadline),
          })),
        ...schedule.deadlines,
      ]
        .filter(({ daysLeft }) => daysLeft <= DASHBOARD_DEADLINE_WINDOW_DAYS)
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 4);

      // p.date is a local-midnight ISO string, whose UTC date part is not the
      // entry's calendar day — round-trip it back to a local day key before
      // comparing with weekStartKey/todayKey.
      const thisWeek = studyPlan.filter((p) => {
        const dayKey = localDayIso(new Date(p.date));
        return dayKey >= weekStartKey && dayKey <= todayKey;
      });
      const doneMinutes = thisWeek
        .filter((p) => p.status === "done")
        .reduce((sum, p) => sum + p.plannedMinutes, 0);
      const plannedMinutes = thisWeek.reduce((sum, p) => sum + p.plannedMinutes, 0);

      const todayFocus = scoreFocus({
        now: current,
        courses: schedule.focusCourses,
        tasks,
        planEntries: thisWeek,
        gaps,
        dueCards: [...dueByCourse].map(([courseId, count]) => ({ courseId, count })),
        lastAttemptPct: lastAttempt ? Math.round(lastAttempt.score_pct) : null,
      });
      const activity = await deriveProfileActivity(userId);

      return {
        todayFocus,
        deadlines,
        nextMilestoneAt: schedule.nextDueAt,
        weeklyHours: weeklyHoursFrom(sessions),
        courseProgress: courses.map((c) => {
          const own = studyPlan.filter((p) => p.courseId === c.id);
          return {
            courseId: c.id,
            name: c.name,
            color: c.color,
            percent:
              own.length > 0
                ? Math.round((own.filter((p) => p.status === "done").length / own.length) * 100)
                : 0,
          };
        }),
        completion: {
          pct: plannedMinutes > 0 ? Math.round((doneMinutes / plannedMinutes) * 100) : 0,
          doneHours: round1(doneMinutes / 60),
          plannedHours: round1(plannedMinutes / 60),
        },
        streak: {
          current: activity.streakCurrent,
          longest: activity.streakLongest,
        },
        xp: { total: activity.xp, thisWeek: activity.xpThisWeek },
      };
    },

    // ---------- writes ----------

    async createCourse(input: CourseInput) {
      const { userId } = await user();
      const id = randomUUID();
      const sql = `insert into courses (id, user_id, name, color, goal, exam_date, description, created_at)
                   values (?, ?, ?, ?, ?, '', '', ?) returning *`;
      const params = [id, userId, input.name, input.color, input.goal, now().toISOString()];
      if (input.examDate) {
        const milestone: CourseMilestone = {
          id: randomUUID(),
          name: null,
          dueAt: new Date(input.examDate).toISOString(),
          calendarDay: input.examDay,
        };
        const [[row]] = await deps.client.batch([
          { sql, params },
          {
            sql: "insert into course_milestones (id, user_id, course_id, name, due_at, calendar_day) values (?, ?, ?, null, ?, ?)",
            params: [milestone.id, userId, id, milestone.dueAt, milestone.calendarDay ?? null],
          },
        ]);
        if (!row) throw new Error("createCourse failed");
        return toCourse(row as CourseRow, [milestone]);
      }
      const row = await one<CourseRow>(sql, params);
      if (!row) throw new Error("createCourse failed");
      return toCourse(row);
    },

    async createCourseMilestone(courseId: string, input: CourseMilestoneInput) {
      const { userId } = await user();
      const row = await one<CourseMilestoneRow>(
        `insert into course_milestones (id, user_id, course_id, name, due_at)
         select ?, user_id, id, ?, ? from courses where user_id = ? and id = ? returning *`,
        [randomUUID(), input.name, input.dueAt, userId, courseId],
      );
      return row ? toCourseMilestone(row) : null;
    },

    async updateCourseMilestone(courseId: string, milestoneId: string, input: CourseMilestoneInput) {
      const { userId } = await user();
      const row = await one<CourseMilestoneRow>(
        `update course_milestones set name = ?, due_at = ?, calendar_day = null
         where user_id = ? and course_id = ? and id = ? returning *`,
        [input.name, input.dueAt, userId, courseId, milestoneId],
      );
      return row ? toCourseMilestone(row) : null;
    },

    async deleteCourseMilestone(courseId: string, milestoneId: string) {
      const { userId } = await user();
      const row = await one<{ id: string }>(
        "delete from course_milestones where user_id = ? and course_id = ? and id = ? returning id",
        [userId, courseId, milestoneId],
      );
      return row !== null;
    },

    async createMaterial(input: MaterialInput) {
      const { userId } = await user();
      const pdfPageStarts = input.type === "pdf" && input.pdfPageStarts
        ? JSON.stringify(input.pdfPageStarts)
        : null;
      async function indexSavedMaterial(row: MaterialRow) {
        if (!row.raw_text?.trim()) return;
        try {
          await indexSavedTutorMaterial(deps.client, userId, input.courseId, row.id);
        } catch {
          // Text and physical page positions are saved. The next Tutor
          // search retries the transaction and builds the missing index.
          console.error("Tutor material indexing failed; search will retry");
        }
      }
      // Text already extracted upstream; extraction failures land
      // here as { extractionError } so the row records what went
      // wrong instead of silently losing the upload.
      const hasExtractionError = typeof input.extractionError === "string";
      // 0004 parent-ownership probe (RLS replacement): course_id is
      // caller-supplied, so the parent course must belong to the session
      // user before any row is written — for both code paths below.
      const parent = await one<{ id: string }>(
        "select id from courses where id = ? and user_id = ?",
        [input.courseId, userId],
      );
      if (!parent) throw new Error(`Parent course not found: ${input.courseId}`);

      if (input.fileBytes && input.type !== "paste" && !hasExtractionError) {
        const id = randomUUID();
        const storagePath = `${userId}/${id}.${input.type}`;
        await privateFiles.reserve(userId, input.courseId, id, storagePath, input.fileBytes.byteLength);
        let row: MaterialRow;
        try {
          const uploadId = await privateFiles.upload(
            userId, id, storagePath, input.contentType || "application/octet-stream", input.fileBytes,
          );
          const [materials] = await deps.client.batch([
            {
              sql: `insert into materials
                      (id, user_id, course_id, name, type, storage_path, raw_text, pages, word_count, uploaded_at, tutor_pdf_page_starts)
                    select a.id, a.user_id, a.course_id, ?, ?, a.storage_path, ?, ?, ?, ?, ?
                    from private_file_allocations a join courses c on c.id = a.course_id and c.user_id = a.user_id
                    where a.id = ? and a.user_id = ? and a.state = 'reserved' and a.upload_id = ?
                    returning *`,
              params: [
                input.name, input.type, input.text ?? null, input.pages ?? null, input.wordCount ?? null,
                now().toISOString(), pdfPageStarts, id, userId, uploadId,
              ],
            },
            {
              sql: `update private_file_allocations set state = 'active', lease_until = null, upload_id = null
                    where user_id = ? and id = ? and state = 'reserved' and upload_id = ?
                      and exists (select 1 from materials where user_id = ? and id = ?)`,
              params: [userId, id, uploadId, userId, id],
            },
          ]);
          if (!materials.length) throw new Error("createMaterial failed");
          row = materials[0] as MaterialRow;
        } catch (cause) {
          await privateFiles.abandon(userId, id).catch(() => {
            // A dead request or a D1 failure leaves the same durable lease for recovery.
            console.error("Private upload remains queued for lease recovery");
          });
          throw cause;
        }
        await indexSavedMaterial(row);
        return toMaterial(row);
      }
      const row = await one<MaterialRow>(
        `insert into materials
           (id, user_id, course_id, name, type, status, storage_path, raw_text, pages, word_count, error_message, uploaded_at, tutor_pdf_page_starts)
         values (?, ?, ?, ?, ?, ?, null, ?, ?, ?, ?, ?, ?)
         returning *`,
        [
          randomUUID(),
          userId,
          input.courseId,
          input.name,
          input.type,
          hasExtractionError ? "error" : "pending",
          input.text ?? null,
          input.pages ?? null,
          input.wordCount ?? null,
          input.extractionError ?? null,
          new Date().toISOString(),
          pdfPageStarts,
        ],
      );
      if (!row) throw new Error("createMaterial failed");
      await indexSavedMaterial(row);
      return toMaterial(row);
    },

    async getLesson(id: string): Promise<Lesson> {
      const { userId } = await user();
      const lessonRow = await one<D1LessonRow>(
        "select * from lessons where id = ? and user_id = ?",
        [id, userId],
      );
      if (!lessonRow) throw new Error(`Lesson not found: ${id}`);
      return toD1Lesson(lessonRow, await lessonExtras(userId, id));
    },

    async getLinkedLessonIds(materialIds: string[]): Promise<Record<string, string>> {
      if (materialIds.length === 0) return {};
      const { userId } = await user();
      const rows = await all<{ material_id: string; lesson_id: string }>(
        `select m.id as material_id, l.id as lesson_id
         from materials m join lessons l on l.id = (${CANONICAL_LESSON_ID})
         where m.user_id = ? and m.id in (select value from json_each(?))`,
        [userId, JSON.stringify(materialIds)],
      );
      return Object.fromEntries(rows.map((row) => [row.material_id, row.lesson_id]));
    },

    async getLessonForMaterial(materialId: string): Promise<Lesson | null> {
      const { userId } = await user();
      const lessonRow = await one<D1LessonRow>(OWNED_LINKED_LESSON, [materialId, userId]);
      if (!lessonRow) return null;
      return toD1Lesson(lessonRow, await lessonExtras(userId, lessonRow.id));
    },

    async createLesson(materialId: string, lesson: LessonResult): Promise<Lesson> {
      const { userId } = await user();
      const id = randomUUID();
      // The write checks for a winner inside the same transaction that returns it.
      const [, rows] = await deps.client.batch([
        {
          sql: `insert into lessons (id, user_id, course_id, material_id, title, summary, estimated_minutes, sections, source, created_at)
                select ?, m.user_id, m.course_id, m.id, ?, ?, ?, ?, 'ai', ?
                from materials m
                where m.id = ? and m.user_id = ? and (${CANONICAL_LESSON_ID}) is null`,
          params: [
            id,
            lesson.title,
            lesson.summary,
            lesson.estimatedMinutes,
            JSON.stringify(lesson.sections),
            new Date().toISOString(),
            materialId,
            userId,
          ],
        },
        { sql: OWNED_LINKED_LESSON, params: [materialId, userId] },
      ]);
      const row = rows[0] as D1LessonRow | undefined;
      if (!row) throw new Error(`Material not found: ${materialId}`);
      return toD1Lesson(
        row,
        row.id === id ? { flashcardCount: 0 } : await lessonExtras(userId, row.id),
      );
    },

    async updateLesson(
      lessonId: string,
      lesson: LessonResult,
      source: "ai" | "ai_edited",
      onlyUnedited = false,
    ): Promise<boolean> {
      const { userId } = await user();
      const row = await one<{ id: string }>(
        `update lessons set title = ?, summary = ?, estimated_minutes = ?, sections = ?, source = ?
         where id = ? and user_id = ? and (? = 0 or source = 'ai')
         returning id`,
        [
          lesson.title,
          lesson.summary,
          lesson.estimatedMinutes,
          JSON.stringify(lesson.sections),
          source,
          lessonId,
          userId,
          Number(onlyUnedited),
        ],
      );
      return row !== null;
    },

    async getDueFlashcards(courseId?: string): Promise<Flashcard[]> {
      const { userId } = await user();
      const now = new Date().toISOString();
      const data = await all<FlashcardRow>(
        courseId
          ? "select * from flashcards where user_id = ? and due_at <= ? and course_id = ? order by due_at"
          : "select * from flashcards where user_id = ? and due_at <= ? order by due_at",
        courseId ? [userId, now, courseId] : [userId, now],
      );
      return data.map(toFlashcard);
    },

    async getLessonFlashcards(lessonId: string): Promise<Flashcard[]> {
      const { userId } = await user();
      // flashcards has no created_at column; due_at orders upcoming cards first
      const data = await all<FlashcardRow>(
        "select * from flashcards where user_id = ? and lesson_id = ? order by due_at",
        [userId, lessonId],
      );
      return data.map(toFlashcard);
    },

    async createFlashcards(lessonId: string, cards: FlashcardsResult["cards"]): Promise<void> {
      const { userId } = await user();
      const lessonRow = await one<{ course_id: string }>(
        "select course_id from lessons where id = ? and user_id = ?",
        [lessonId, userId],
      );
      if (!lessonRow) throw new Error(`Lesson not found: ${lessonId}`);
      if (cards.length === 0) return;

      // One multi-row statement per chunk = one REST round trip each. The
      // Postgres side took the due_at DB default (now()); the D1 schema drops
      // now() defaults, so the provider writes it — "due immediately" is the
      // same contract.
      const now = new Date().toISOString();
      for (let start = 0; start < cards.length; start += FLASHCARD_INSERT_CHUNK) {
        const chunk = cards.slice(start, start + FLASHCARD_INSERT_CHUNK);
        const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, 'ai', ?)").join(", ");
        const params = chunk.flatMap((card) => [
          randomUUID(),
          userId,
          lessonRow.course_id,
          lessonId,
          card.front,
          card.back,
          card.topic,
          now,
        ]);
        await deps.client.query(
          `insert into flashcards (id, user_id, course_id, lesson_id, front, back, topic, source, due_at)
           values ${values}`,
          params,
        );
      }
    },

    async createManualFlashcard(
      lessonId: string,
      card: { front: string; back: string; topic: string },
    ): Promise<void> {
      const { userId } = await user();
      const row = await one<{ id: string }>(
        `insert into flashcards (id, user_id, course_id, lesson_id, front, back, topic, source, due_at)
         select ?, user_id, course_id, id, ?, ?, ?, 'manual', ?
         from lessons where id = ? and user_id = ?
         returning id`,
        [randomUUID(), card.front, card.back, card.topic, new Date().toISOString(), lessonId, userId],
      );
      if (!row) throw new Error(`Lesson not found: ${lessonId}`);
    },

    async updateFlashcard(
      cardId: string,
      data: { front: string; back: string; topic: string },
    ): Promise<void> {
      const { userId } = await user();
      // only an unedited AI card flips to ai_edited; a manual card keeps its source
      const current = await one<{ source: string }>(
        "select source from flashcards where id = ? and user_id = ?",
        [cardId, userId],
      );
      if (!current) throw new Error(`Flashcard not found: ${cardId}`);
      const source = current.source === "ai" ? "ai_edited" : current.source;
      await deps.client.query(
        "update flashcards set front = ?, back = ?, topic = ?, source = ? where id = ? and user_id = ?",
        [data.front, data.back, data.topic, source, cardId, userId],
      );
    },

    async deleteFlashcard(cardId: string): Promise<void> {
      const { userId } = await user();
      await deps.client.query("delete from flashcards where id = ? and user_id = ?", [
        cardId,
        userId,
      ]);
    },

    async deleteAiFlashcardsByLesson(lessonId: string): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "delete from flashcards where lesson_id = ? and source = 'ai' and user_id = ?",
        [lessonId, userId],
      );
    },

    async getQuiz(id: string): Promise<Quiz> {
      const { userId } = await user();
      const data = await one<D1QuizRow>(
        "select * from quizzes where id = ? and user_id = ?",
        [id, userId],
      );
      if (!data) throw new Error(`Quiz not found: ${id}`);
      return toD1Quiz(data);
    },

    async getQuizForLesson(lessonId: string): Promise<Quiz | null> {
      const { userId } = await user();
      const data = await one<D1QuizRow>(
        "select * from quizzes where user_id = ? and lesson_id = ? order by created_at limit 1",
        [userId, lessonId],
      );
      return data ? toD1Quiz(data) : null;
    },

    async createQuiz(lessonId: string, quiz: QuizResult): Promise<Quiz> {
      const { userId } = await user();
      const lessonRow = await one<{ course_id: string }>(
        "select course_id from lessons where id = ? and user_id = ?",
        [lessonId, userId],
      );
      if (!lessonRow) throw new Error(`Lesson not found: ${lessonId}`);

      const row = await one<D1QuizRow>(
        `insert into quizzes (id, user_id, course_id, lesson_id, title, questions, source, created_at)
         values (?, ?, ?, ?, ?, ?, 'ai', ?)
         returning *`,
        [
          randomUUID(),
          userId,
          lessonRow.course_id,
          lessonId,
          quiz.title,
          JSON.stringify(quiz.questions.map((question) => ({ ...question, id: randomUUID() }))),
          new Date().toISOString(),
        ],
      );
      if (!row) throw new Error("createQuiz failed");
      return toD1Quiz(row);
    },

    async updateQuiz(
      quizId: string,
      questions: Quiz["questions"],
      source: Quiz["source"],
      expectedVersion: number,
      title?: string,
    ): Promise<boolean> {
      const { userId } = await user();
      const row = await one<{ id: string }>(
        `update quizzes set questions = ?, source = ?, title = coalesce(?, title), version = version + 1
         where id = ? and user_id = ? and version = ? returning id`,
        [JSON.stringify(questions), source, title ?? null, quizId, userId, expectedVersion],
      );
      return Boolean(row);
    },

    async appendQuizQuestion(quizId: string, question: Quiz["questions"][number]): Promise<boolean> {
      const { userId } = await user();
      const row = await one<{ id: string }>(
        `update quizzes
         set questions = json_insert(questions, '$[#]', json(?)),
             source = case when source = 'ai' then 'ai_edited' else source end,
             version = version + 1
         where id = ? and user_id = ?
           and json_type(questions) = 'array' and json_array_length(questions) < ?
         returning id`,
        [JSON.stringify(question), quizId, userId, QUIZ_QUESTION_LIMIT],
      );
      return Boolean(row);
    },

    async insertQuizAttempt(input: {
      quizId: string;
      quizVersion: number;
      courseId: string;
      scorePct: number;
      correctCount: number;
      totalCount: number;
      perQuestion: QuizAttempt["perQuestion"];
    }): Promise<QuizAttempt | null> {
      const { userId } = await user();
      const attemptId = randomUUID();
      const completedAt = now();
      // Check against the same version used for scoring, inside the insert.
      const [[result]] = await deps.client.batch([{
        sql: `insert into quiz_attempts (id, user_id, quiz_id, course_id, score_pct, correct_count, total_count, per_question, completed_at)
         select ?, q.user_id, q.id, q.course_id, ?, ?, ?, ?, ?
         from quizzes q join courses c on c.id = q.course_id and c.user_id = q.user_id
         where q.id = ? and q.course_id = ? and q.user_id = ? and q.version = ?
         returning *`,
        params: [
          attemptId,
          input.scorePct,
          input.correctCount,
          input.totalCount,
          JSON.stringify(input.perQuestion),
          completedAt.toISOString(),
          input.quizId,
          input.courseId,
          userId,
          input.quizVersion,
        ],
      }, completePlanEntry(userId, input.courseId, "quiz", input.quizId, completedAt, {
        sql: "exists (select 1 from quiz_attempts where id = ? and user_id = ?)",
        params: [attemptId, userId],
      })]);
      const row = result as D1QuizAttemptRow | undefined;
      return row ? toD1QuizAttempt(row) : null;
    },

    async recomputeGaps(courseId: string): Promise<void> {
      const { userId } = await user();
      const [attemptData, gapData] = await Promise.all([
        all<D1QuizAttemptRow>(
          "select * from quiz_attempts where user_id = ? and course_id = ?",
          [userId, courseId],
        ),
        all<KnowledgeGapRow>(
          "select * from knowledge_gaps where user_id = ? and course_id = ?",
          [userId, courseId],
        ),
      ]);
      const candidates = deriveGaps(attemptData.map(toD1QuizAttempt), {
        existing: gapData.map(toKnowledgeGap),
      });
      if (candidates.length === 0) return;
      // Multi-row upserts keyed on the (user_id, course_id, topic) unique
      // index — the auto-close/reopen decision lives in deriveGaps; this only
      // persists what it returns. Chunked like createFlashcards: 8 bound
      // params per row puts 13+ topics past D1's 100-parameter cap in one
      // statement, which silently stopped that user's gap recompute.
      for (let start = 0; start < candidates.length; start += GAP_UPSERT_CHUNK) {
        const chunk = candidates.slice(start, start + GAP_UPSERT_CHUNK);
        const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
        const params = chunk.flatMap((candidate) => [
          randomUUID(),
          userId,
          candidate.courseId,
          candidate.topic,
          candidate.accuracyPct,
          candidate.severity,
          candidate.status,
          candidate.lastSeenAt,
        ]);
        await deps.client.query(
          `insert into knowledge_gaps (id, user_id, course_id, topic, accuracy_pct, severity, status, last_seen_at)
           values ${values}
           on conflict (user_id, course_id, topic) do update set
             accuracy_pct = excluded.accuracy_pct,
             severity = excluded.severity,
             status = excluded.status,
             last_seen_at = excluded.last_seen_at`,
          params,
        );
      }
    },

    async getKnowledgeGaps(courseId?: string): Promise<KnowledgeGap[]> {
      const { userId } = await user();
      const data = await all<KnowledgeGapRow>(
        courseId
          ? "select * from knowledge_gaps where user_id = ? and course_id = ? order by accuracy_pct"
          : "select * from knowledge_gaps where user_id = ? order by accuracy_pct",
        courseId ? [userId, courseId] : [userId],
      );
      return data.map(toKnowledgeGap);
    },

    async getGap(gapId: string): Promise<KnowledgeGap | null> {
      const { userId } = await user();
      const gapRow = await one<KnowledgeGapRow>(
        "select * from knowledge_gaps where id = ? and user_id = ?",
        [gapId, userId],
      );
      return gapRow ? toKnowledgeGap(gapRow) : null;
    },

    async setGapStatus(gapId: string, status: KnowledgeGap["status"]): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "update knowledge_gaps set status = ? where id = ? and user_id = ?",
        [status, gapId, userId],
      );
    },

    async recordStudySession(input: {
      kind: SessionKind;
      elapsedMs: number;
      courseId?: string;
      lessonId?: string;
    }): Promise<StudySession> {
      const { userId } = await user();
      const minutes = minutesFromElapsed(input.elapsedMs);
      const completedAt = now();
      const startedAt = new Date(completedAt.getTime() - minutes * 60_000).toISOString();
      const courseId = input.courseId ?? null;
      const sessionId = randomUUID();
      const insert = {
        sql: `insert into study_sessions (id, user_id, course_id, kind, started_at, minutes)
         select ?, ?, ?, ?, ?, ?
         where ? is null or exists (select 1 from courses where id = ? and user_id = ?)
         returning *`,
        params: [sessionId, userId, courseId, input.kind, startedAt, minutes, courseId, courseId, userId],
      };
      let row: StudySessionRow | undefined | null;
      if (input.kind === "lesson" && courseId && input.lessonId && input.elapsedMs >= LESSON_READ_MIN_MS) {
        const [[result]] = await deps.client.batch([insert,
          completePlanEntry(userId, courseId, "lesson", input.lessonId, completedAt, {
            sql: `exists (select 1 from study_sessions where id = ? and user_id = ?)
                  and exists (select 1 from lessons where id = ? and course_id = ? and user_id = ?)`,
            params: [sessionId, userId, input.lessonId, courseId, userId],
          }),
        ]);
        row = result as StudySessionRow | undefined;
      } else {
        row = await one<StudySessionRow>(insert.sql, insert.params);
      }
      if (!row) throw new Error(`Parent course not found: ${courseId}`);
      return toStudySession(row);
    },

    async awardXp(input: { source: XpSource; eventKey: string }): Promise<void> {
      const { userId } = await user();
      await awardXpInternal(userId, input.source, input.eventKey);
    },

    async getReviewSuggestions(): Promise<ReviewSuggestion[]> {
      const { userId } = await user();
      const now = Date.now();

      const [gapData, cardData, quizData, attemptData, courseData] = await Promise.all([
        all<KnowledgeGapRow>(
          "select * from knowledge_gaps where user_id = ? and status = 'open'",
          [userId],
        ),
        all<{ course_id: string; due_at: string }>(
          "select course_id, due_at from flashcards where user_id = ?",
          [userId],
        ),
        all<{ id: string; title: string; course_id: string }>(
          "select id, title, course_id from quizzes where user_id = ?",
          [userId],
        ),
        all<{ quiz_id: string; score_pct: number; completed_at: string }>(
          `select a.quiz_id, a.score_pct, a.completed_at from quiz_attempts a
           join quizzes q on q.id = a.quiz_id and q.user_id = a.user_id and q.course_id = a.course_id
           where a.user_id = ?`,
          [userId],
        ),
        all<{ id: string; name: string }>("select id, name from courses where user_id = ?", [
          userId,
        ]),
      ]);

      const gaps = gapData.map(toKnowledgeGap);
      const cards = cardData;
      const quizzes = quizData;
      const attempts = attemptData;
      const courseNames = new Map(courseData.map((c) => [c.id, c.name]));
      const courseOf = (courseId: string) => courseNames.get(courseId) ?? courseId;

      const suggestions: ReviewSuggestion[] = [];

      // Worst open gap: highest severity, then lowest accuracy.
      const [topGap] = [...gaps].sort(
        (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.accuracyPct - b.accuracyPct,
      );
      if (topGap) {
        suggestions.push({
          id: topGap.id,
          kind: "gap",
          values: {
            topic: topGap.topic,
            pct: Math.round(topGap.accuracyPct),
            severity: topGap.severity,
            course: courseOf(topGap.courseId),
          },
          href: `/review/flashcards?course=${topGap.courseId}&topic=${encodeURIComponent(topGap.topic)}`,
        });
      }

      // The course with the most cards actually due.
      const dueCards = cards.filter((c) => new Date(c.due_at) <= new Date(now));
      if (dueCards.length > 0) {
        const dueByCourse = new Map<string, number>();
        for (const card of dueCards) {
          dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
        }
        const [courseId, count] = [...dueByCourse.entries()].sort((a, b) => b[1] - a[1])[0];
        suggestions.push({
          id: `due-${courseId}`,
          kind: "due_cards",
          values: { count, course: courseOf(courseId) },
          href: "/review/flashcards",
        });
      }

      // Latest attempt per quiz drives both quiz-based suggestions.
      const latestByQuiz = new Map<string, { score_pct: number; completed_at: string }>();
      for (const attempt of attempts) {
        const current = latestByQuiz.get(attempt.quiz_id);
        if (!current || new Date(attempt.completed_at) > new Date(current.completed_at)) {
          latestByQuiz.set(attempt.quiz_id, attempt);
        }
      }
      const quizOf = (quizId: string) => quizzes.find((q) => q.id === quizId);

      // Weak recent quiz: latest attempt scored below the gap threshold.
      const weak = [...latestByQuiz.entries()]
        .filter(([, attempt]) => attempt.score_pct < GAP_ACCURACY_THRESHOLD)
        .sort((a, b) => new Date(b[1].completed_at).getTime() - new Date(a[1].completed_at).getTime())[0];
      if (weak && quizOf(weak[0])) {
        const quiz = quizOf(weak[0])!;
        suggestions.push({
          id: `retake-${quiz.id}`,
          kind: "retake_quiz",
          values: { quizTitle: quiz.title, pct: Math.round(weak[1].score_pct), course: courseOf(quiz.course_id) },
          href: `/quiz/${quiz.id}`,
        });
      }

      // Stale content: a quiz whose latest attempt is at least a week old
      // (skipping one already suggested above).
      const STALE_AFTER_DAYS = 7;
      const stale = [...latestByQuiz.entries()]
        .filter(
          ([quizId, attempt]) =>
            quizId !== weak?.[0] &&
            now - new Date(attempt.completed_at).getTime() >= STALE_AFTER_DAYS * 86_400_000,
        )
        .sort((a, b) => new Date(a[1].completed_at).getTime() - new Date(b[1].completed_at).getTime())[0];
      if (stale && quizOf(stale[0])) {
        const quiz = quizOf(stale[0])!;
        suggestions.push({
          id: `stale-${quiz.id}`,
          kind: "stale",
          values: {
            quizTitle: quiz.title,
            count: Math.floor((now - new Date(stale[1].completed_at).getTime()) / 86_400_000),
            course: courseOf(quiz.course_id),
          },
          href: `/quiz/${quiz.id}`,
        });
      }

      return suggestions;
    },

    async getTasks(): Promise<Task[]> {
      const { userId } = await user();
      const data = await all<TaskRow>("select * from tasks where user_id = ? order by deadline", [
        userId,
      ]);
      return data.map(toTask);
    },

    async getStudyPlan(): Promise<StudyPlanEntry[]> {
      const { userId } = await user();
      const data = await all<StudyPlanEntryRow>(
        "select * from study_plan_entries where user_id = ? order by date",
        [userId],
      );
      return data.map(toPlanEntry);
    },

    async getStudyPlanTargets(): Promise<StudyPlanTarget[]> {
      const { userId } = await user();
      return all<StudyPlanTarget>(
        `select id, course_id as courseId, title, 'lesson' as activity from lessons where user_id = ?
         union all
         select l.id, l.course_id, l.title, 'flashcards' from lessons l where l.user_id = ?
           and exists (select 1 from flashcards f where f.lesson_id = l.id and f.user_id = l.user_id and f.course_id = l.course_id)
         union all
         select id, course_id, title, 'quiz' from quizzes where user_id = ?
         order by title, id`,
        [userId, userId, userId],
      );
    },

    async saveStudyPlanEntry(input: StudyPlanInput): Promise<boolean> {
      const { userId } = await user();
      return savePlanEntry(deps.client, userId, input, now());
    },

    async getProgress(): Promise<ProgressData> {
      const { userId } = await user();

      const [sessionData, attemptData, gapData, courseData, lessonSessionData] = await Promise.all([
        all<StudySessionRow>(
          "select * from study_sessions where user_id = ? and started_at >= ? order by started_at desc",
          [userId, startOfWeek().toISOString()],
        ),
        all<{ course_id: string; score_pct: number; completed_at: string }>(
          "select course_id, score_pct, completed_at from quiz_attempts where user_id = ? order by completed_at desc",
          [userId],
        ),
        all<KnowledgeGapRow>(
          "select * from knowledge_gaps where user_id = ? order by accuracy_pct",
          [userId],
        ),
        all<{ id: string; name: string; color: string }>(
          "select id, name, color from courses where user_id = ?",
          [userId],
        ),
        // All-time lesson reads, not week-windowed (the "lessons completed" stat).
        all<{ id: string }>(
          "select id from study_sessions where user_id = ? and kind = 'lesson'",
          [userId],
        ),
      ]);

      const sessions = sessionData.map(toStudySession);
      const attempts = attemptData;
      const gaps = gapData.map(toKnowledgeGap);
      const courses = courseData;
      const lessonsCompleted = lessonSessionData.length;

      const totalMinutes = sessions.reduce((sum, s) => sum + s.minutes, 0);
      const accuracyPct =
        attempts.length > 0
          ? Math.round(attempts.reduce((sum, a) => sum + a.score_pct, 0) / attempts.length)
          : 0;

      return {
        totals: {
          hoursThisWeek: round1(totalMinutes / 60),
          lessonsCompleted,
          sessionsThisWeek: sessions.length,
          accuracyPct,
          // Nothing writes review logs yet — rateFlashcard only moves SRS state.
          cardsReviewed: 0,
          quizzesTaken: attempts.length,
        },
        weeklyHours: weeklyHoursFrom(sessionData),
        accuracyTrend: attempts
          .slice(0, 6)
          .reverse()
          .map((a) => ({
            label: localDayIso(new Date(a.completed_at)).slice(5),
            pct: Math.round(a.score_pct),
          })),
        courseMastery: courses.map((c) => {
          const own = attempts.filter((a) => a.course_id === c.id);
          return {
            courseId: c.id,
            name: c.name,
            color: c.color as Course["color"],
            percent:
              own.length > 0
                ? Math.round(own.reduce((sum, a) => sum + a.score_pct, 0) / own.length)
                : 0,
          };
        }),
        gaps,
        recentSessions: sessions.slice(0, 10),
      };
    },

    async rateFlashcard(cardId: string, rating: SrsRating): Promise<boolean> {
      const { userId } = await user();
      const card = await one<
        Pick<FlashcardRow, "ease" | "interval_days" | "due_at" | "reps" | "lapses" | "course_id" | "lesson_id">
      >(
        "select ease, interval_days, due_at, reps, lapses, course_id, lesson_id from flashcards where id = ? and user_id = ?",
        [cardId, userId],
      );
      if (!card) throw new Error(`Flashcard not found: ${cardId}`);

      const ratedAt = now();
      const next = applyRating(
        {
          ease: card.ease,
          intervalDays: card.interval_days,
          dueAt: card.due_at,
          reps: card.reps,
          lapses: card.lapses,
        },
        rating,
        ratedAt,
      );

      const update = {
        sql: "update flashcards set ease = ?, interval_days = ?, due_at = ?, reps = ?, lapses = ? where id = ? and user_id = ?",
        params: [next.ease, next.intervalDays, next.dueAt, next.reps, next.lapses, cardId, userId],
      };
      const due = ratedAt.toISOString();
      if (card.lesson_id && rating !== "again" && card.due_at <= due && next.dueAt > due) {
        // Check the due set inside the same batch as the rating. Concurrent
        // taps on a now-rescheduled card cannot complete a second plan item.
        const [completed] = await deps.client.batch([
          completePlanEntry(userId, card.course_id, "flashcards", card.lesson_id, ratedAt, {
            sql: `exists (select 1 from flashcards where id = ? and user_id = ? and course_id = ? and lesson_id = ? and due_at <= ?)
                  and not exists (select 1 from flashcards where id <> ? and user_id = ? and course_id = ? and lesson_id = ? and due_at <= ?)`,
            params: [cardId, userId, card.course_id, card.lesson_id, due, cardId, userId, card.course_id, card.lesson_id, due],
          }),
          update,
        ]);
        return completed.length > 0;
      }
      await deps.client.query(update.sql, update.params);
      return false;
    },

    async saveTask(input: TaskInput): Promise<boolean> {
      const { userId } = await user();
      const id = input.id ?? randomUUID();
      const columns = "id, user_id, course_id, title, deadline, priority, difficulty, estimated_minutes";
      const candidate = `with input (${columns}) as (values (?, ?, ?, ?, ?, ?, ?, ?)),
        valid as (
          select i.* from input i
          where i.course_id is null or exists (
            select 1 from courses c where c.id = i.course_id and c.user_id = i.user_id
          )
        )`;
      const params = [
        id, userId, input.courseId ?? null, input.title, input.deadline,
        input.priority, input.difficulty, input.estimatedMinutes,
      ];
      const [row] = input.id
        ? await all<{ id: string }>(
            `${candidate}
             update tasks
             set (course_id, title, deadline, priority, difficulty, estimated_minutes) =
               (select course_id, title, deadline, priority, difficulty, estimated_minutes from valid)
             where id = ? and user_id = ? and exists (select 1 from valid)
             returning id`,
            [...params, id, userId],
          )
        : await all<{ id: string }>(
            `${candidate}
             insert into tasks (${columns}, status, created_at)
             select ${columns}, 'todo', ? from valid returning id`,
            [...params, now().toISOString()],
          );
      return Boolean(row);
    },

    async deleteTask(taskId: string): Promise<boolean> {
      const { userId } = await user();
      const rows = await all<{ id: string }>(
        "delete from tasks where id = ? and user_id = ? returning id",
        [taskId, userId],
      );
      return rows.length > 0;
    },

    async setTaskStatus(taskId: string, status: Task["status"]): Promise<void> {
      const { userId } = await user();
      await deps.client.query("update tasks set status = ? where id = ? and user_id = ?", [
        status,
        taskId,
        userId,
      ]);
    },

    async setPlanEntryStatus(entryId: string, status: StudyPlanEntry["status"]): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        `update study_plan_entries set status = ? where id = ? and user_id = ?
           and lesson_id is null and quiz_id is null and completed_automatically = 0`,
        [status, entryId, userId],
      );
    },

    // ---------- tutor conversations (Phase 7) ----------

    async getTutorConversations(): Promise<TutorConversationList> {
      const { userId } = await user();
      const data = await all<D1TutorConversationRow>(
        "select * from tutor_conversations where user_id = ? order by updated_at desc",
        [userId],
      );
      const conversations = data.map(toD1TutorConversation);
      return {
        active: conversations.filter((c) => c.archivedAt === null),
        archived: conversations.filter((c) => c.archivedAt !== null),
      };
    },

    async getTutorConversation(id) {
      const { userId } = await user();
      const row = await one<D1TutorConversationRow>(
        "select * from tutor_conversations where id = ? and user_id = ?",
        [id, userId],
      );
      return row ? toD1TutorConversation(row) : null;
    },

    async searchTutorPassages(courseId, query) {
      const { userId } = await user();
      return searchTutorPassages(deps.client, userId, courseId, query);
    },

    async createTutorConversation(input: {
      courseId: string | null;
      title: string;
      messages: TutorConversationTurn[];
    }): Promise<TutorConversation> {
      const { userId } = await user();
      // The 0005 messages-shape CHECK is provider code here (see
      // assertTutorMessagesShape); the 1..200 title cap stayed in the schema.
      assertTutorMessagesShape(input.messages);
      const id = randomUUID();
      const courseId = input.courseId;
      const timestamp = now().toISOString();
      // Insert and prune in the same batch. The insert also checks ownership
      // so a concurrent course deletion cannot prune another course's history.
      const [[row]] = await deps.client.batch([
        {
          sql: `insert into tutor_conversations (id, user_id, course_id, title, messages, created_at, updated_at)
                select ?, ?, ?, ?, ?, ?, ?
                where ? is null or exists (select 1 from courses where id = ? and user_id = ?)
                returning *`,
          params: [id, userId, courseId, input.title, JSON.stringify(input.messages), timestamp, timestamp, courseId, courseId, userId],
        },
        {
          sql: `delete from tutor_conversations
                where user_id = ? and exists (select 1 from tutor_conversations where user_id = ? and id = ?)
                and id in (
                  select id from tutor_conversations
                  where user_id = ? and id <> ? and archived_at is null and read_only = 0
                  order by updated_at desc, id desc limit -1 offset ?
                )`,
          params: [userId, userId, id, userId, id, TUTOR_CONVERSATION_CAP - 1],
        },
      ]);
      if (!row) throw new Error(`Parent course not found: ${courseId}`);
      return toD1TutorConversation(row as D1TutorConversationRow);
    },

    async appendTutorTurn(
      conversationId: string,
      turns: TutorConversationTurn[],
    ): Promise<TutorConversation> {
      const { userId } = await user();
      // Read-modify-write: the shape check must see the MERGED messages, the
      // same value the Postgres CHECK validated on update.
      const current = await one<D1TutorConversationRow>(
        "select * from tutor_conversations where id = ? and user_id = ?",
        [conversationId, userId],
      );
      if (!current) throw new Error(`Tutor conversation not found: ${conversationId}`);
      if (current.read_only) throw new Error("Tutor conversation is read-only");
      const merged = [...toD1TutorConversation(current).messages, ...turns];
      assertTutorMessagesShape(merged);
      // Parity (task 6 audit note): the 10-active cap is enforced only at
      // create — unarchiving may push the active count past the cap, exactly
      // like the supabase provider.
      const row = await one<D1TutorConversationRow>(
        `update tutor_conversations
         set messages = ?, archived_at = null, updated_at = ?
         where id = ? and user_id = ? and read_only = 0
         returning *`,
        [JSON.stringify(merged), new Date().toISOString(), conversationId, userId],
      );
      if (!row) throw new Error("Tutor conversation is missing or read-only");
      return toD1TutorConversation(row);
    },

    async renameTutorConversation(conversationId: string, title: string): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "update tutor_conversations set title = ?, updated_at = ? where id = ? and user_id = ? and read_only = 0",
        [title, new Date().toISOString(), conversationId, userId],
      );
    },

    async setTutorConversationArchived(
      conversationId: string,
      archived: boolean,
    ): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "update tutor_conversations set archived_at = ?, updated_at = ? where id = ? and user_id = ? and read_only = 0",
        [archived ? new Date().toISOString() : null, new Date().toISOString(), conversationId, userId],
      );
    },

    async deleteTutorConversation(conversationId: string): Promise<void> {
      const { userId } = await user();
      await deps.client.query(
        "delete from tutor_conversations where id = ? and user_id = ? and read_only = 0",
        [conversationId, userId],
      );
    },

    // ---- shared library (phase 9c): reads are shared content, writes scope by user ----

    async getLibraryCatalog() {
      await user();
      const [schoolRows, subjectRows] = await Promise.all([
        all<SchoolRow & { document_count: number }>(
          `select s.id, s.name, s.short_name, count(d.id) as document_count
           from schools s
           left join library_documents d on d.school_id = s.id and d.status = 'published'
           group by s.id, s.name, s.short_name order by s.name`,
          [],
        ),
        all<SubjectRow>("select id, name from subjects order by name", []),
      ]);
      return {
        schools: schoolRows.map((row) => ({ ...toSchool(row), documentCount: row.document_count })),
        subjects: subjectRows.map(toSubject),
      };
    },

    async getLibraryDocuments(filter?: LibraryDocumentFilter, page?: LibraryDocumentPaging): Promise<LibraryDocumentCard[]> {
      await user();
      const clauses = ["d.status = 'published'"];
      const params: unknown[] = [];
      if (filter?.schoolId) {
        clauses.push("d.school_id = ?");
        params.push(filter.schoolId);
      }
      if (filter?.subjectId) {
        clauses.push("d.subject_id = ?");
        params.push(filter.subjectId);
      }
      if (page?.cursor) {
        clauses.push("(d.created_at, d.id) < (?, ?)");
        params.push(page.cursor.createdAt, page.cursor.id);
      }
      if (page) params.push(page.limit);
      const rows = await all<LibraryDocumentRow>(
        `select d.id, d.school_id, d.subject_id, d.course_code, d.title, d.type,
                d.word_count, d.downloads_count, d.created_at,
                s.name as school_name, s.short_name as school_short_name,
                sub.name as subject_name
         from library_documents d
         join schools s on s.id = d.school_id
         join subjects sub on sub.id = d.subject_id
         where ${clauses.join(" and ")}
         order by d.created_at desc, d.id desc
         ${page ? "limit ?" : ""}`,
        params,
      );
      return rows.map(toLibraryDocumentCard);
    },

    async getLibraryDocument(id: string): Promise<LibraryDocumentDetail> {
      await user();
      const doc = await publishedDocument(id);
      if (!doc) throw new Error(`Library document not found: ${id}`);
      if (doc.card.type === "txt") {
        return { ...doc.card, text: textExcerpt(doc.rawText) };
      }
      if (doc.card.type === "docx") {
        return { ...doc.card, previewHtml: docxExcerpt(doc.previewHtml, doc.rawText) };
      }
      return doc.pdfPageCount ? { ...doc.card, pdfPageCount: doc.pdfPageCount } : doc.card;
    },

    async getLibraryPdfPage(id: string, page: number): Promise<ReadableStream<Uint8Array> | null> {
      await user();
      if (!Number.isSafeInteger(page) || page < 1 || page > LIBRARY_PDF_PREVIEW_MAX_PAGES) return null;
      const ready = await one<{ id: string }>(
        `select d.id from library_documents d join library_pdf_previews p on p.document_id = d.id
         where d.id = ? and d.type = 'pdf' and d.status = 'published'
           and p.next_page > min(p.page_count, ${LIBRARY_PDF_PREVIEW_MAX_PAGES}) and p.page_count >= ?`,
        [id, page],
      );
      if (!ready) return null;
      const key = libraryPdfPreviewKey(ready.id, page);
      if (deps.readLibraryPreview) return deps.readLibraryPreview(key);
      const env = r2Env();
      if (!env) throw new Error("R2 storage is not configured");
      return (await new R2Client(env).get(key))?.body ?? null;
    },

    async downloadLibraryDocument(id: string): Promise<LibraryDownloadResult> {
      const { userId } = await user();
      const doc = await publishedDocument(id);
      if (!doc) throw new Error(`Library document not found: ${id}`);

      const balance = await downloadBalance(userId);
      const eligibleXp = await downloadEligibleXp(userId);
      await ensureDownloadGrants(userId, levelFromXp(eligibleXp), balance);
      const available = await downloadBalance(userId);
      if (available < 1) {
        return { ok: false, reason: "insufficientCredits", wallet: walletInfo(eligibleXp, available) };
      }

      // Signing is local. Keep the URL in memory until D1 commits the spend.
      const url = await createPresignedGetUrl({
        storagePath: doc.storagePath,
        mode: "attachment",
        filename: `library-${id}.${doc.card.type}`,
        expiresInSeconds: LIBRARY_PRESIGN_SECONDS,
      });

      const spendId = randomUUID();
      const [[spend]] = await deps.client.batch([
        {
          sql: `insert into library_downloads (id, user_id, document_id, downloaded_at)
                select ?, ?, id, ? from library_documents
                where id = ? and status = 'published' and (${downloadBalanceSql}) >= 1
                returning id`,
          params: [spendId, userId, now().toISOString(), id, userId, userId],
        },
        {
          sql: `update library_documents set downloads_count = downloads_count + 1
                where id = ? and exists (
                  select 1 from library_downloads where id = ? and document_id = ? and user_id = ?
                )`,
          params: [id, spendId, id, userId],
        },
      ]);
      if (!spend) {
        const published = await one<{ id: string }>(
          "select id from library_documents where id = ? and status = 'published'",
          [id],
        );
        if (!published) throw new Error(`Library document not found: ${id}`);
        return {
          ok: false,
          reason: "insufficientCredits",
          wallet: walletInfo(eligibleXp, await downloadBalance(userId)),
        };
      }
      return { ok: true, url };
    },

    async getDownloadWallet(): Promise<DownloadWalletInfo> {
      const { userId } = await user();
      const balance = await downloadBalance(userId);
      const eligibleXp = await downloadEligibleXp(userId);
      await ensureDownloadGrants(userId, levelFromXp(eligibleXp), balance);
      return walletInfo(eligibleXp, await downloadBalance(userId));
    },

    async reportLibraryDocument(id: string): Promise<void> {
      const { userId } = await user();
      const doc = await publishedDocument(id);
      if (!doc) throw new Error(`Library document not found: ${id}`);
      // The UNIQUE(document_id, user_id) index makes a repeat report a no-op —
      // one report per user per document, hiding nothing (pilot scale).
      await deps.client.query(
        `insert into document_reports (id, document_id, user_id, created_at)
         values (?, ?, ?, ?)
         on conflict (document_id, user_id) do nothing`,
        [randomUUID(), id, userId, now().toISOString()],
      );
    },

    async findLibraryDocumentByHash(fileHash: string): Promise<{ id: string } | null> {
      await user();
      // Content-level duplicate lookup: shared table, no user scope — a
      // re-upload of anyone's bytes is a duplicate.
      return one<{ id: string }>(
        "select id from library_documents where file_hash = ? limit 1",
        [fileHash],
      );
    },

    async createLibraryDocument(
      input: LibraryDocumentUploadInput,
    ): Promise<{ id: string; xpAwarded: boolean }> {
      const { userId } = await user();
      // Catalog parents are caller-supplied; schools/subjects are GLOBAL
      // catalogs, so the probe is existence (not ownership).
      const school = await one<{ id: string }>("select id from schools where id = ?", [
        input.schoolId,
      ]);
      if (!school) throw new Error(`School not found: ${input.schoolId}`);
      const subject = await one<{ id: string }>("select id from subjects where id = ?", [
        input.subjectId,
      ]);
      if (!subject) throw new Error(`Subject not found: ${input.subjectId}`);

      // Store bytes before publishing, so the renderer can always open the original.
      const documentId = randomUUID();
      const storagePath = `library/${documentId}.${input.type}`;
      await deps.client.query(
        `insert into library_original_uploads (document_id, user_id, storage_path, state, retry_at)
         values (?, ?, ?, 'uploading', ?)`,
        [documentId, userId, storagePath, now().getTime()],
      );
      await uploadMaterialFile(storagePath, input.fileBytes, input.contentType ?? "application/octet-stream");
      await deps.client.query(
        `update library_original_uploads set state = 'stored', retry_at = ?
         where document_id = ? and user_id = ? and state = 'uploading'`,
        [now().getTime() + LIBRARY_PUBLICATION_WINDOW_MS, documentId, userId],
      );
      const publication = {
        sql: `insert into library_documents
           (id, user_id, school_id, subject_id, course_code, title, type, storage_path, file_hash, raw_text, preview_html, word_count, downloads_count, status, created_at)
         select document_id, user_id, ?, ?, ?, ?, ?, storage_path, ?, ?, ?, ?, 0, 'published', ?
         from library_original_uploads where document_id = ? and user_id = ? and state = 'stored'
           and not exists (select 1 from library_documents where file_hash = ?)
         returning id`,
        params: [
          input.schoolId,
          input.subjectId,
          input.courseCode ?? null,
          input.title,
          input.type,
          input.fileHash,
          input.rawText,
          input.previewHtml ?? null,
          input.wordCount,
          now().toISOString(),
          documentId,
          userId,
          input.fileHash,
        ],
      };
      const statements = [publication];
      if (input.type === "pdf") statements.push({
        sql: `insert into library_pdf_previews (document_id)
              select id from library_documents where id = ? and user_id = ?`,
        params: [documentId, userId],
      });
      statements.push({
        sql: `delete from library_original_uploads
              where document_id = ? and user_id = ? and state = 'stored'
                and exists (select 1 from library_documents where id = ? and user_id = ?)`,
        params: [documentId, userId, documentId, userId],
      });
      try {
        const [[published]] = await deps.client.batch(statements);
        if (!published) {
          if (await one("select id from library_documents where file_hash = ? limit 1", [input.fileHash])) {
            throw new LibraryDuplicateError();
          }
          throw new Error("Library publication expired");
        }
      } catch (error) {
        // The batch may have committed before losing its response. Only a
        // still-unreferenced reservation can be fenced for deletion.
        const committed = await one<{ id: string }>(
          "select id from library_documents where id = ? and user_id = ? and storage_path = ?",
          [documentId, userId, storagePath],
        );
        if (!committed) {
          const deleteOriginal = deps.deleteLibraryOriginal ?? (async (key: string) => {
            const env = r2Env();
            if (!env) throw new Error("R2 storage is not configured");
            await new R2Client(env).delete(key);
          });
          try {
            await discardLibraryOriginal(deps.client, deleteOriginal, documentId, userId, now().getTime());
          } catch {
            // The reservation remains durable for the scheduled recovery.
          }
          throw error;
        }
      }

      // The amended XP rule: +10 for an accepted upload, at most 3 per local
      // day. The cap counts today's library_documents rows — the row just
      // inserted is the Nth, so it still earns XP when N <= 3. A skipped award
      // never blocks the upload itself. dayIso anchors local midnight as a UTC
      // ISO string, so the string comparison matches rows by LOCAL day.
      const todaysRows = await all<{ n: number }>(
        "select count(*) as n from library_documents where user_id = ? and created_at >= ?",
        [userId, dayIso(localDayIso(now()))],
      );
      let xpAwarded = false;
      if ((todaysRows[0]?.n ?? 0) <= LIBRARY_UPLOAD_DAILY_CAP) {
        await awardXpInternal(userId, "library_upload", `libup:${documentId}`);
        xpAwarded = true;
      }
      return { id: documentId, xpAwarded };
    },
  };
}
