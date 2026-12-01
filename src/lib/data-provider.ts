import { cookies } from "next/headers";

import type {
  Course,
  CourseDetail,
  CourseMilestone,
  DashboardData,
  Flashcard,
  KnowledgeGap,
  Lesson,
  LibraryDocumentCard,
  LibraryDocumentDetail,
  LibraryDocumentFilter,
  LibraryDocumentPaging,
  LibraryDownloadResult,
  DownloadWalletInfo,
  LibrarySchool,
  Material,
  MaterialAnalysis,
  Profile,
  ProgressData,
  Quiz,
  QuizAttempt,
  ReviewSuggestion,
  SessionKind,
  Subject,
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
  TutorPassage,
  XpSource,
} from "./types";
import type { AnalysisResult, FlashcardsResult, LessonResult, QuizResult } from "./ai/schemas";
import type { Achievement } from "./gamification";
import { mockDataProvider } from "./mock/data";
import type { PrivateStorageUsage } from "./private-storage";
import { d1Env, isD1EnvPresent } from "./cloudflare/config";
import { D1Client } from "./cloudflare/d1-client";
import { createD1DataProvider, type D1SessionUser } from "./cloudflare/provider";
import { hashToken, SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./auth/session";
import type { TutorSearchQuery } from "./tutor-retrieval";

export interface CourseInput {
  name: string;
  goal: string;
  color: Course["color"];
  examDate?: string;
  examDay?: string;
}

export interface CourseMilestoneInput {
  name: string;
  dueAt: string;
}

export interface MaterialInput {
  courseId: string;
  name: string;
  type: Material["type"];
  /** uploaded file size in bytes; the mock backend derives pages/word count from it */
  sizeBytes?: number;
  /** set directly for paste materials */
  wordCount?: number;
  /** file upload (pdf/docx/txt): raw bytes + MIME type, sent to the private Storage bucket */
  fileBytes?: Uint8Array;
  contentType?: string;
  /** text extraction result (upload + paste flows) */
  text?: string;
  pages?: number;
  pdfPageStarts?: number[];
  /** non-fatal extraction failure message; records the row as status "error" */
  extractionError?: string;
}

/** The deterministic gate and the AI review ran upstream (the action); the
 * provider receives the accepted payload and owns the row, the R2 upload and
 * the XP award. */
export interface LibraryDocumentUploadInput {
  schoolId: string;
  subjectId: string;
  /** optional short course code like "MI2021" — the only free-text catalog field */
  courseCode?: string;
  /** the AI's suggested title (or the sanitized filename fallback) */
  title: string;
  type: "pdf" | "docx" | "txt";
  fileBytes: Uint8Array;
  contentType?: string;
  /** sha256 hex of the file bytes; the duplicate gate reads the index */
  fileHash: string;
  /** the one extraction performed at upload (AI review + TXT preview consumed it upstream) */
  rawText: string;
  /** DOCX only: the upload-time HTML conversion, already capped upstream */
  previewHtml?: string;
  wordCount: number;
}

// The single data seam of the app: every screen reads through this interface.
// The backend (mock or D1) swaps behind it without touching components.
export interface DataProvider {
  /** display name, XP, streak for the shell (topbar user chip) */
  getProfile(): Promise<Profile>;
  getDashboard(timeZone?: string): Promise<DashboardData>;
  /** mock-phase mutation: creates a course in memory (lost on server restart) */
  createCourse(input: CourseInput): Promise<Course>;
  createCourseMilestone(courseId: string, input: CourseMilestoneInput): Promise<CourseMilestone | null>;
  updateCourseMilestone(courseId: string, milestoneId: string, input: CourseMilestoneInput): Promise<CourseMilestone | null>;
  deleteCourseMilestone(courseId: string, milestoneId: string): Promise<boolean>;
  /** mock-phase mutation: registers a material without any real upload (file bytes never leave the client) */
  createMaterial(input: MaterialInput): Promise<Material>;
  getCourses(): Promise<Course[]>;
  getCourse(id: string): Promise<CourseDetail>;
  /** omit courseId to get all materials (Materials screen) */
  getMaterials(courseId?: string): Promise<Material[]>;
  getPrivateStorageUsage(): Promise<PrivateStorageUsage>;
  deleteMaterial(id: string): Promise<boolean>;
  deleteCourse(id: string): Promise<boolean>;
  hasPendingMaterialCleanup(): Promise<boolean>;
  retryMaterialCleanup(): Promise<boolean>;
  /** AI analysis input for one material; null when the material does not exist */
  getMaterialAnalysisInput(
    materialId: string,
  ): Promise<{ courseId: string; name: string; rawText: string | null } | null>;
  /** analyses for one course's materials, or all materials when courseId is omitted */
  getMaterialAnalyses(courseId?: string): Promise<MaterialAnalysis[]>;
  /**
   * Writes the AI analysis for one material. A true upsert keyed on the
   * material_id unique index (migration 0003): concurrent analyze calls
   * converge on one row instead of racing select-then-insert.
   */
  upsertAnalysis(materialId: string, analysis: AnalysisResult): Promise<void>;
  /** analysis status flow: pending -> processing -> analyzed | error */
  updateMaterialStatus(
    materialId: string,
    status: Material["status"],
    errorMessage?: string,
  ): Promise<void>;
  getLesson(id: string): Promise<Lesson>;
  /** Canonical lesson IDs for the requested owned materials, loaded in one query. */
  getLinkedLessonIds(materialIds: string[]): Promise<Record<string, string>>;
  /** Earliest linked lesson, breaking creation-time ties by ID. */
  getLessonForMaterial(materialId: string): Promise<Lesson | null>;
  /** Creates the first linked lesson or returns the existing canonical lesson. */
  createLesson(materialId: string, lesson: LessonResult): Promise<Lesson>;
  /**
   * Rewrites the lesson content (AI regenerate -> source "ai", user edit ->
   * source "ai_edited"); one row-level source, no per-section overrides.
   */
  updateLesson(lessonId: string, lesson: LessonResult, source: "ai" | "ai_edited", onlyUnedited?: boolean): Promise<boolean>;
  getDueFlashcards(courseId?: string): Promise<Flashcard[]>;
  /** every card of one lesson (any due state), for the lesson deck manager */
  getLessonFlashcards(lessonId: string): Promise<Flashcard[]>;
  /** bulk-inserts AI cards (source "ai") under the lesson's course; SRS fields take DB defaults (due immediately) */
  createFlashcards(lessonId: string, cards: FlashcardsResult["cards"]): Promise<void>;
  createManualFlashcard(lessonId: string, card: { front: string; back: string; topic: string }): Promise<void>;
  /** rewrites one card; an "ai" card flips to "ai_edited", a "manual" card stays "manual" */
  updateFlashcard(cardId: string, data: { front: string; back: string; topic: string }): Promise<void>;
  deleteFlashcard(cardId: string): Promise<void>;
  /** deck regeneration helper: removes only the unedited "ai" cards of the lesson (user edits are kept) */
  deleteAiFlashcardsByLesson(lessonId: string): Promise<void>;
  /** mock-phase mutation: advances the in-memory SRS state of one card (lost on server restart) */
  rateFlashcard(cardId: string, rating: SrsRating): Promise<boolean>;
  getQuiz(id: string): Promise<Quiz>;
  /** the single quiz of one lesson; null when the lesson has no quiz yet */
  getQuizForLesson(lessonId: string): Promise<Quiz | null>;
  /** inserts an AI-generated quiz (source "ai"), assigning ids to its questions, and returns it */
  createQuiz(lessonId: string, quiz: QuizResult): Promise<Quiz>;
  /** Updates questions and optionally the title, guarded by the current version. */
  updateQuiz(quizId: string, questions: Quiz["questions"], source: Quiz["source"], expectedVersion: number, title?: string): Promise<boolean>;
  appendQuizQuestion(quizId: string, question: Quiz["questions"][number]): Promise<boolean>;
  /** Records a scored attempt only if the owned quiz still matches quizVersion. */
  insertQuizAttempt(input: {
    quizId: string;
    quizVersion: number;
    courseId: string;
    scorePct: number;
    correctCount: number;
    totalCount: number;
    perQuestion: QuizAttempt["perQuestion"];
  }): Promise<QuizAttempt | null>;
  /**
   * Recomputes one course's knowledge gaps from its quiz attempts (rule-based,
   * no AI): upserts one row per (course, topic) keyed on the unique
   * (user_id, course_id, topic) index, auto-closes an open gap whose accuracy
   * recovered (>= 70%) and reopens a mastered gap that regressed.
   * knowledge_gaps is the only mutable derived table.
   */
  recomputeGaps(courseId: string): Promise<void>;
  /** every knowledge gap (any status), worst accuracy first; omit courseId for all courses */
  getKnowledgeGaps(courseId?: string): Promise<KnowledgeGap[]>;
  /** one gap by id; null when it does not exist (RLS-scoped) */
  getGap(gapId: string): Promise<KnowledgeGap | null>;
  /** flips a gap's status by hand: "mastered" (user agrees it is fixed) or "open" (undo) */
  setGapStatus(gapId: string, status: KnowledgeGap["status"]): Promise<void>;
  getReviewSuggestions(): Promise<ReviewSuggestion[]>;
  getTasks(): Promise<Task[]>;
  /** Creates a task (no id) or edits one in place, keeping its id, status and created_at; false when the course or task is foreign. */
  saveTask(input: TaskInput): Promise<boolean>;
  /** Deletes one session-owned task; false for a foreign or missing id. */
  deleteTask(taskId: string): Promise<boolean>;
  /** Manual completion: flips a task's status (todo/in_progress/done) for the session user. */
  setTaskStatus(taskId: string, status: Task["status"]): Promise<void>;
  getStudyPlan(): Promise<StudyPlanEntry[]>;
  getStudyPlanTargets(): Promise<StudyPlanTarget[]>;
  saveStudyPlanEntry(input: StudyPlanInput): Promise<boolean>;
  /** Sets the status of an unlinked, manually tracked plan entry. */
  setPlanEntryStatus(entryId: string, status: StudyPlanEntry["status"]): Promise<void>;
  getProgress(): Promise<ProgressData>;
  /**
   * append-only: records one measured study session and returns it. The client
   * reports the elapsed milliseconds; the server clamps minutes to 1–120 and
   * derives started_at from the clamped duration (the client clock is
   * untrusted). The returned id is the award event key (see awardXp).
   */
  recordStudySession(input: { kind: SessionKind; elapsedMs: number; courseId?: string; lessonId?: string }): Promise<StudySession>;
  /**
   * Awards the XP rule for one study event: appends one xp_ledger row (amount
   * from the rule table) and refreshes the profiles cache columns. The
   * double-award guard is app-level (xp_ledger has no unique constraint): an
   * award whose source + eventKey already has a ledger row is a no-op, so
   * re-submitting an event can never add a second row. Sources: the study
   * session kinds plus the phase 9c `library_upload` award.
   */
  awardXp(input: { source: XpSource; eventKey: string }): Promise<void>;
  /**
   * Derives every achievement's unlock state from the recorded rows — no
   * achievements table; the unlock date is the row that satisfied the
   * predicate, null means still locked.
   */
  getAchievements(): Promise<Achievement[]>;
  /**
   * Tutor conversation history (Phase 7). The tutor was "client owns the
   * conversation" through Phase 5; the user approved persisting it
   * (2026-10-11). Active conversations are capped at TUTOR_CONVERSATION_CAP:
   * creating the next one prunes the oldest active row, archived rows are
   * exempt — archiving is how a valuable conversation survives.
   */
  getTutorConversations(): Promise<TutorConversationList>;
  getTutorConversation(id: string): Promise<TutorConversation | null>;
  searchTutorPassages(courseId: string, query: TutorSearchQuery): Promise<TutorPassage[]>;
  createTutorConversation(input: {
    courseId: string | null;
    title: string;
    messages: TutorConversationTurn[];
  }): Promise<TutorConversation>;
  /**
   * Appends turns to one conversation, clears the archived flag (sending a
   * message in an archived conversation reactivates it) and bumps updated_at.
   * Throws when the conversation does not exist for the user.
   */
  appendTutorTurn(conversationId: string, turns: TutorConversationTurn[]): Promise<TutorConversation>;
  renameTutorConversation(conversationId: string, title: string): Promise<void>;
  setTutorConversationArchived(conversationId: string, archived: boolean): Promise<void>;
  deleteTutorConversation(conversationId: string): Promise<void>;
  /**
   * Shared library (Phase 9c). Reads are shared content: every signed-in user
   * sees every published document and the curated catalogs; only the
   * wallet/report writes scope by user. `removed` rows never surface — every
   * library read filters status = 'published'.
   */
  getLibraryCatalog(): Promise<{ schools: LibrarySchool[]; subjects: Subject[] }>;
  getLibraryDocuments(filter?: LibraryDocumentFilter, page?: LibraryDocumentPaging): Promise<LibraryDocumentCard[]>;
  /** Throws when the id does not exist or the document is not published. */
  getLibraryDocument(id: string): Promise<LibraryDocumentDetail>;
  getLibraryPdfPage(id: string, page: number): Promise<ReadableStream<Uint8Array> | null>;
  /**
   * Credits-gated download. Lazily grants the wallet first (level-up bundles
   * for every level ≤ current + the current week's drip, skipped in full —
   * never truncated — while the balance is within DOWNLOAD_CREDITS_CAP of the
   * cap), then spends 1 credit: one append-only library_downloads row, the
   * document's downloads_count bump and a short-lived presigned GET URL. A
   * balance below 1 returns the rejection (data-only wallet info) instead of
   * throwing; only a missing/unpublished document throws.
   */
  downloadLibraryDocument(id: string): Promise<LibraryDownloadResult>;
  /**
   * The wallet snapshot Account displays: runs the same idempotent lazy grant
   * pass as the download flow (repeated reads never duplicate grants), spends
   * nothing, and returns the balance with its level-derived guidance.
   */
  getDownloadWallet(): Promise<DownloadWalletInfo>;
  /** Append-only report intake: one row per user per document; repeat reports are a no-op. */
  reportLibraryDocument(id: string): Promise<void>;
  /**
   * Shared-content duplicate lookup for the upload gate: the document whose
   * file bytes hash to `fileHash`, or null. Content-level, so no user scope —
   * a re-upload of ANY existing document (even another user's) is a duplicate.
   */
  findLibraryDocumentByHash(fileHash: string): Promise<{ id: string } | null>;
  /**
   * Stores an accepted library upload: probes the catalog parents, inserts the
   * row, uploads the file to `library/<id>.<type>` (a failed upload rolls the
   * row back — no orphans, the createMaterial semantics) and awards the
   * library_upload XP (+10) while today's uploads are under the 3/day cap.
   * Returns the document id and whether the XP landed.
   */
  createLibraryDocument(input: LibraryDocumentUploadInput): Promise<{ id: string; xpAwarded: boolean }>;
}

/** The handle_new_user display-name chain (0001_init.sql): full_name -> name
 * -> email prefix -> 'student'. The Postgres trigger does not exist on the D1
 * side, so the factory carries it — the provider bootstrap writes this value
 * verbatim. A JSON null or non-string metadata value behaves like the SQL
 * `->>` NULL: coalesce skips it. */
export function displayNameFromAuthUser(
  metadata: Record<string, unknown> | null | undefined,
  email: string | null | undefined,
): string {
  const fullName = metadata?.["full_name"];
  const name = metadata?.["name"];
  return (
    (typeof fullName === "string" ? fullName : undefined) ??
    (typeof name === "string" ? name : undefined) ??
    (email ? email.split("@")[0] : undefined) ??
    "student"
  );
}

// D1-mode session resolution (phase 8): the self-built auth keeps its session
// in auth_sessions, so the user comes from the session cookie — never from
// caller input. Throwing the dedicated NotSignedInError (instead of a plain
// Error) lets getSessionProfile redirect unauthenticated page loads to
// /sign-in while real data errors still reach the error boundary.

export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in");
    this.name = "NotSignedInError";
  }
}

// Exported for the resolver tests (same precedent as selectProviderKind):
// this join is the central security query of the phase, so the expiry
// boundary and the half-life renewal are pinned against the real SQL engine.
// The clock defaults to the wall clock; tests inject a fixed one.
export function createD1SessionUserResolver(
  client: D1Client,
  now: () => Date = () => new Date(),
): () => Promise<D1SessionUser> {
  return async function resolveUser(): Promise<D1SessionUser> {
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!token) throw new NotSignedInError();

    const tokenHash = hashToken(token);
    const currentTime = now();
    const rows = await client.query<{
      id: string;
      full_name: string;
      expires_at: string;
    }>(
      "select u.id, u.full_name, s.expires_at from auth_sessions s join users u on u.id = s.user_id where s.token_hash = ? and s.expires_at > ?",
      [tokenHash, currentTime.toISOString()],
    );
    const row = rows[0];
    if (!row) throw new NotSignedInError();

    // Half-life sliding renewal: renewing on every request would double the
    // REST round trips of every page, so the DB row is extended only once it
    // has less than half its TTL left — the extra statement then runs at most
    // once per ~15 days per user. (Audit note: this renews the DATABASE row
    // only; the cookie keeps its sign-in-time 30-day maxAge, so a browser
    // still re-authenticates at least monthly.)
    const remainingMs = new Date(row.expires_at).getTime() - currentTime.getTime();
    if (remainingMs < SESSION_TTL_MS / 2) {
      await client.query("update auth_sessions set expires_at = ? where token_hash = ?", [
        new Date(currentTime.getTime() + SESSION_TTL_MS).toISOString(),
        tokenHash,
      ]);
    }

    return { userId: row.id, displayName: row.full_name || "student" };
  };
}

export type ProviderKind = "d1" | "mock";

/**
 * Selection precedence, exported for the factory matrix tests. D1 mode is
 * probed from the RAW process.env first: d1Env() throws in production
 * whenever the D1 vars are missing (the correct loud failure for a deploy
 * that intended D1), so probing D1 presence with d1Env() would crash a
 * mock-mode production deploy before any provider is selected.
 */
export function selectProviderKind(): ProviderKind {
  if (isD1EnvPresent()) return "d1";
  return "mock";
}

// The mode switch: env decides which world the whole app reads from. After the
// raw-env probe selects D1, d1Env() validates it (in production it throws
// when the D1 vars are missing — the loud failure a D1 deploy wants). The D1
// mode is fully self-contained: the self-built auth keeps users + sessions in
// D1 and material files go to R2 (phase 8). Without the D1 vars the app runs
// the mock provider.
export function getDataProvider(): DataProvider {
  if (selectProviderKind() === "d1") {
    const env = d1Env();
    if (env) {
      const client = new D1Client(env);
      return createD1DataProvider({
        client,
        resolveUser: createD1SessionUserResolver(client),
      });
    }
  }
  return mockDataProvider;
}
