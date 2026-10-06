import type {
  Course,
  CourseDetail,
  DashboardData,
  Flashcard,
  KnowledgeGap,
  Lesson,
  Material,
  MaterialAnalysis,
  Profile,
  ProgressData,
  Quiz,
  QuizAttempt,
  ReviewSuggestion,
  SessionKind,
  SrsRating,
  StudyPlanEntry,
  StudySession,
  Task,
} from "./types";
import type { AnalysisResult, FlashcardsResult, LessonResult, QuizResult } from "./ai/schemas";
import type { Achievement } from "./gamification";
import { mockDataProvider } from "./mock/data";
import { createSupabaseDataProvider } from "./supabase/provider";
import { isSupabaseConfigured } from "./supabase/config";

export interface CourseInput {
  name: string;
  goal: string;
  color: Course["color"];
  examDate: string;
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
  /** non-fatal extraction failure message; records the row as status "error" */
  extractionError?: string;
}

// The single data seam of the app: every screen reads through this interface.
// The mock implementation can be swapped for Supabase without touching components.
export interface DataProvider {
  /** display name, XP, streak for the shell (topbar user chip) */
  getProfile(): Promise<Profile>;
  getDashboard(): Promise<DashboardData>;
  /** mock mutation: creates a course in memory (lost on server restart) */
  createCourse(input: CourseInput): Promise<Course>;
  /** mock mutation: registers a material without any real upload (file bytes never leave the client) */
  createMaterial(input: MaterialInput): Promise<Material>;
  getCourses(): Promise<Course[]>;
  getCourse(id: string): Promise<CourseDetail>;
  /** omit courseId to get all materials (Materials screen) */
  getMaterials(courseId?: string): Promise<Material[]>;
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
  /** one lesson per material; null when the material has no lesson yet */
  getLessonForMaterial(materialId: string): Promise<Lesson | null>;
  /** inserts an AI-generated lesson under the material's course (source "ai") and returns it */
  createLesson(materialId: string, lesson: LessonResult): Promise<Lesson>;
  /**
   * Rewrites the lesson content (AI regenerate -> source "ai", user edit ->
   * source "ai_edited"); one row-level source, no per-section overrides.
   */
  updateLesson(lessonId: string, lesson: LessonResult, source: "ai" | "ai_edited"): Promise<void>;
  getDueFlashcards(courseId?: string): Promise<Flashcard[]>;
  /** every card of one lesson (any due state), for the lesson deck manager */
  getLessonFlashcards(lessonId: string): Promise<Flashcard[]>;
  /** bulk-inserts AI cards (source "ai") under the lesson's course; SRS fields take DB defaults (due immediately) */
  createFlashcards(lessonId: string, cards: FlashcardsResult["cards"]): Promise<void>;
  /** rewrites one card; an "ai" card flips to "ai_edited", a "manual" card stays "manual" */
  updateFlashcard(cardId: string, data: { front: string; back: string; topic: string }): Promise<void>;
  deleteFlashcard(cardId: string): Promise<void>;
  /** deck regeneration helper: removes only the unedited "ai" cards of the lesson (user edits are kept) */
  deleteAiFlashcardsByLesson(lessonId: string): Promise<void>;
  /** mock mutation: advances the in-memory SRS state of one card (lost on server restart) */
  rateFlashcard(cardId: string, rating: SrsRating): Promise<void>;
  getQuiz(id: string): Promise<Quiz>;
  /** the single quiz of one lesson; null when the lesson has no quiz yet */
  getQuizForLesson(lessonId: string): Promise<Quiz | null>;
  /** inserts an AI-generated quiz (source "ai"), assigning ids to its questions, and returns it */
  createQuiz(lessonId: string, quiz: QuizResult): Promise<Quiz>;
  /** rewrites the questions (ids preserved on user edit) and sets the row source */
  updateQuiz(quizId: string, questions: Quiz["questions"], source: "ai" | "ai_edited"): Promise<void>;
  /** append-only: records one attempt (scoring computed by the caller) */
  insertQuizAttempt(input: {
    quizId: string;
    courseId: string;
    scorePct: number;
    correctCount: number;
    totalCount: number;
    perQuestion: QuizAttempt["perQuestion"];
  }): Promise<QuizAttempt>;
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
  /** mock mutation: flips a task status in memory (lost on server restart) */
  setTaskStatus(taskId: string, status: Task["status"]): Promise<void>;
  getStudyPlan(): Promise<StudyPlanEntry[]>;
  /** mock mutation: flips a plan entry status in memory (lost on server restart) */
  setPlanEntryStatus(entryId: string, status: StudyPlanEntry["status"]): Promise<void>;
  getProgress(): Promise<ProgressData>;
  /**
   * append-only: records one measured study session and returns it. The client
   * reports the elapsed milliseconds; the server clamps minutes to 1–120 and
   * derives started_at from the clamped duration (the client clock is
   * untrusted). The returned id is the award event key (see awardXp).
   */
  recordStudySession(input: { kind: SessionKind; elapsedMs: number; courseId?: string }): Promise<StudySession>;
  /**
   * Awards the XP rule for one study event: appends one xp_ledger row (amount
   * from the rule table) and refreshes the profiles cache columns. The
   * double-award guard is app-level (xp_ledger has no unique constraint): an
   * award whose source + eventKey already has a ledger row is a no-op, so
   * re-submitting an event can never add a second row.
   */
  awardXp(input: { source: SessionKind; eventKey: string }): Promise<void>;
  /**
   * Derives every achievement's unlock state from the recorded rows — no
   * achievements table; the unlock date is the row that satisfied the
   * predicate, null means still locked.
   */
  getAchievements(): Promise<Achievement[]>;
}

// The mode switch: env decides which world the whole app reads from. Real mode
// requires the Supabase env vars (see src/lib/supabase/config.ts).
export function getDataProvider(): DataProvider {
  if (isSupabaseConfigured()) return createSupabaseDataProvider();
  return mockDataProvider;
}
