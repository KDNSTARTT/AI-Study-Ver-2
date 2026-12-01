// Data contract for the whole app.
// Phase 1 reads this through the mock adapter (src/lib/mock); Phase 2 swaps in
// a Supabase implementation without changing these types or any component.
// All dates are ISO strings so they survive server -> client serialization.

export type CourseColor = "primary" | "amber" | "green";

export interface Course {
  id: string;
  name: string;
  /** course code, e.g. "MI2021"; user-created mock courses may omit it */
  code?: string;
  color: CourseColor;
  goal: string;
  milestones: CourseMilestone[];
  description: string;
}

export interface CourseMilestone {
  id: string;
  /** The default exam uses a localized display name. */
  name: string | null;
  dueAt: string;
  /** Original day for a date-only exam, which completes the following midnight. */
  calendarDay?: string;
}

export type MaterialType = "pdf" | "docx" | "txt" | "paste";
export type MaterialStatus = "pending" | "processing" | "analyzed" | "error";

export interface Material {
  id: string;
  courseId: string;
  name: string;
  type: MaterialType;
  status: MaterialStatus;
  /** pdf/docx only */
  pages?: number;
  /** txt/paste only */
  wordCount?: number;
  uploadedAt: string;
  /** present when status === "error" */
  errorMessage?: string;
}

// Every AI-generated content type carries a source and stays user-editable.
export type ContentSource = "ai" | "manual" | "ai_edited";

/** AI analysis of one material (material_analyses row). Regenerable working data. */
export interface MaterialAnalysis {
  id: string;
  materialId: string;
  summary: string;
  topics: string[];
  keyConcepts: string[];
  keywords: string[];
  reviewQuestions: string[];
  generatedAt: string;
}

export interface LessonSection {
  heading: string;
  paragraphs: string[];
  keyPoints: string[];
}

export interface Lesson {
  id: string;
  courseId: string;
  materialId: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  sections: LessonSection[];
  flashcardCount: number;
  quizId?: string;
  source: ContentSource;
  createdAt: string;
}

export interface SrsState {
  ease: number;
  intervalDays: number;
  dueAt: string;
  reps: number;
  lapses: number;
}

/** SM-2 style review rating given from the flashcard screen. */
export type SrsRating = "again" | "hard" | "good" | "easy";

export interface Flashcard {
  id: string;
  courseId: string;
  lessonId?: string;
  front: string;
  back: string;
  topic: string;
  source: ContentSource;
  srs: SrsState;
}

export type QuestionType = "mcq" | "true_false" | "fill";

interface QuestionBase {
  id: string;
  type: QuestionType;
  prompt: string;
  explanation: string;
  topic: string;
}

export interface McqQuestion extends QuestionBase {
  type: "mcq";
  options: string[];
  answerIndex: number;
}

export interface TrueFalseQuestion extends QuestionBase {
  type: "true_false";
  answer: boolean;
}

export interface FillQuestion extends QuestionBase {
  type: "fill";
  acceptedAnswers: string[];
}

export type QuizQuestion = McqQuestion | TrueFalseQuestion | FillQuestion;

export interface Quiz {
  version: number;
  id: string;
  courseId: string;
  lessonId?: string;
  title: string;
  questions: QuizQuestion[];
  source: ContentSource;
}

// Append-only outcome data: no UI/API edits it directly.
export interface QuizAttempt {
  id: string;
  quizId: string;
  courseId: string;
  scorePct: number;
  correctCount: number;
  totalCount: number;
  /** topic is present from Phase 4 on; legacy rows lack it and the gap engine skips them */
  perQuestion: { questionId: string; given: string; correct: boolean; topic?: string }[];
  completedAt: string;
}

export type TaskStatus = "todo" | "in_progress" | "done";

export interface Task {
  id: string;
  courseId?: string;
  title: string;
  deadline: string;
  /** 1-5, 5 = most urgent */
  priority: number;
  /** 1-5, 5 = hardest */
  difficulty: number;
  estimatedMinutes: number;
  status: TaskStatus;
}

/** Form payload for creating or editing a task; the id and status are never client-settable on edit. */
export interface TaskInput {
  id?: string;
  courseId?: string;
  title: string;
  deadline: string;
  priority: number;
  difficulty: number;
  estimatedMinutes: number;
}

export type PlanActivity = "lesson" | "flashcards" | "quiz" | "review";
export type PlanEntryStatus = "planned" | "done" | "missed";

export interface StudyPlanEntry {
  id: string;
  date: string;
  calendarDay?: string;
  activity: PlanActivity;
  title: string;
  courseId?: string;
  plannedMinutes: number;
  status: PlanEntryStatus;
  targetId?: string;
  completedAutomatically?: boolean;
}

export interface StudyPlanInput {
  id?: string;
  title: string;
  date: string;
  activity: PlanActivity;
  courseId?: string;
  plannedMinutes: number;
  targetId?: string;
}

export interface StudyPlanTarget {
  id: string;
  courseId: string;
  title: string;
  activity: Exclude<PlanActivity, "review">;
}

export type SessionKind = "lesson" | "flashcards" | "quiz" | "review" | "minigame";

/**
 * Every XP ledger source: the study session kinds plus the phase 9c
 * `library_upload` award (the single XP-principle amendment — an accepted
 * shared-library upload, +10, capped at 3 per local day).
 */
export type XpSource = SessionKind | "library_upload";

export interface StudySession {
  id: string;
  courseId?: string;
  kind: SessionKind;
  startedAt: string;
  minutes: number;
}

export type GapSeverity = "high" | "medium" | "low";
export type GapStatus = "open" | "mastered";

export interface KnowledgeGap {
  id: string;
  courseId: string;
  topic: string;
  accuracyPct: number;
  severity: GapSeverity;
  status: GapStatus;
  lastSeenAt: string;
}

export interface Profile {
  displayName: string;
  xp: number;
  xpThisWeek: number;
  streakCurrent: number;
  streakLongest: number;
  lastActiveDate: string;
}

// ---------- Screen composites ----------

export type FocusActionKey = "fixGap" | "reviewDueCards" | "examPrep" | "nextTask" | "plannedEntry";

/**
 * Data-only: the screen renders title/detail/meta through the dashboard
 * catalog's `${key}Title`/`...Detail`/`...Meta` templates with `values`
 * interpolated. Strings never come from the provider — they violate the
 * i18n rule.
 */
export interface FocusAction {
  key: FocusActionKey;
  values: Record<string, string | number>;
  href: string;
}

export interface DeadlineItem {
  id: string;
  kind: "exam" | "task";
  title: string;
  defaultMilestone?: boolean;
  courseId: string;
  courseName: string;
  /** exam items only: the course code the deadline title interpolates */
  courseCode?: string;
  dueAt: string;
  daysLeft: number;
}

export interface DayHours {
  date: string;
  /** weekday label, "T2"..."CN" */
  label: string;
  hours: number;
}

export interface CourseProgress {
  courseId: string;
  name: string;
  color: CourseColor;
  percent: number;
}

export type FocusStatKey = "recentAccuracy" | "recentAccuracyEmpty" | "dueCards" | "nextExam";

/**
 * Renders through the dashboard catalog: `recentAccuracyLabel`/`...Value` etc.
 * keyed by `key`; `values` are the interpolated params. Strings never come
 * from the provider — they violate the i18n rule.
 */
export interface FocusStat {
  key: FocusStatKey;
  values: Record<string, string | number>;
  /** true renders the value in the urgency red */
  warn?: boolean;
}

export type ReviewSuggestionKind = "due_cards" | "gap" | "retake_quiz" | "stale" | "task";

/**
 * A review suggestion carries data only; the screen renders title/reason/meta
 * from the review catalog's per-kind templates with `values` interpolated.
 */
export interface ReviewSuggestion {
  id: string;
  kind: ReviewSuggestionKind;
  values: Record<string, string | number>;
  href: string;
}

export interface DashboardData {
  nextMilestoneAt?: string;
  todayFocus: {
    /** null = nothing to prioritize yet; real scoring arrives in Phase 4 */
    primary: FocusAction | null;
    alternatives: FocusAction[];
    stats: FocusStat[];
  };
  deadlines: DeadlineItem[];
  weeklyHours: DayHours[];
  courseProgress: CourseProgress[];
  /** weekly plan completion for the progress ring */
  completion: { pct: number; doneHours: number; plannedHours: number };
  streak: { current: number; longest: number };
  xp: { total: number; thisWeek: number };
}

export interface CourseDetail {
  course: Course;
  materials: Material[];
  lessons: Lesson[];
  /** null = no quiz data yet for this course */
  accuracyPct: number | null;
  dueCards: number;
}

export interface ReviewSuggestion {
  id: string;
  kind: ReviewSuggestionKind;
  values: Record<string, string | number>;
  href: string;
}

export interface ProgressData {
  totals: {
    hoursThisWeek: number;
    lessonsCompleted: number;
    sessionsThisWeek: number;
    accuracyPct: number;
    cardsReviewed: number;
    quizzesTaken: number;
  };
  weeklyHours: DayHours[];
  accuracyTrend: { label: string; pct: number }[];
  courseMastery: CourseProgress[];
  gaps: KnowledgeGap[];
  recentSessions: StudySession[];
}

// ============================================================ shared library (Phase 9c)

export type LibraryDocType = "pdf" | "docx" | "txt";

export interface School {
  id: string;
  name: string;
  shortName?: string;
}

export interface LibrarySchool extends School {
  documentCount: number;
}

export interface Subject {
  id: string;
  name: string;
}

/** Browse filter — both keys optional; the catalogs are curated, so ids only. */
export interface LibraryDocumentFilter {
  schoolId?: string;
  subjectId?: string;
}

export type LibraryDocumentCursor = Pick<LibraryDocumentCard, "createdAt" | "id">;

export interface LibraryDocumentPaging {
  limit: number;
  cursor?: LibraryDocumentCursor;
}

/**
 * A published library document as the browse list shows it. Shared content:
 * the card never carries the raw text or preview payload.
 */
export interface LibraryDocumentCard {
  id: string;
  title: string;
  type: LibraryDocType;
  wordCount: number;
  downloadsCount: number;
  schoolId: string;
  schoolName: string;
  subjectId: string;
  subjectName: string;
  courseCode?: string;
  /** Stored order key. Keep the original timestamp representation for pagination. */
  createdAt: string;
}

/** Shared library metadata and the format-specific preview excerpt or page count. */
export interface LibraryDocumentDetail extends LibraryDocumentCard {
  text?: string;
  previewHtml?: string;
  pdfPageCount?: number;
}

/**
 * Data-only wallet state for the i18n templates (the provider never emits UI
 * strings). balance = SUM(download_grants.amount) - COUNT(library_downloads).
 */
export interface DownloadWalletInfo {
  balance: number;
  /** Credit eligibility level, calculated from Library publication XP. */
  level: number;
  /** XP from accepted Library publications. */
  xp: number;
  /** XP still needed for the next level-up bundle (0 when none remains) */
  xpToNextLevel: number;
  /** the bundle waiting at the next level (0 from level 10 up) */
  nextLevelUpAmount: number;
  /** this week's drip amount at the current level (0 at level 1) */
  weeklyAmount: number;
}

export type LibraryDownloadResult =
  | { ok: true; url: string }
  | { ok: false; reason: "insufficientCredits"; wallet: DownloadWalletInfo };

// ============================================================ tutor conversations (Phase 7)

export interface TutorSource {
  materialId: string;
  materialName: string;
  page: number | null;
}

export interface TutorPassage extends TutorSource {
  text: string;
}

export interface TutorConversationTurn {
  role: "user" | "assistant";
  content: string;
  /** ISO timestamp of the turn */
  at: string;
  sources?: TutorSource[];
  noEvidence?: boolean;
}

export interface TutorConversation {
  id: string;
  /** null when the parent course was deleted — history survives the course */
  courseId: string | null;
  readOnly?: boolean;
  title: string;
  messages: TutorConversationTurn[];
  /** null while the conversation is active; archived conversations are exempt from the cap */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TutorConversationList {
  /** newest-touched first */
  active: TutorConversation[];
  /** newest-touched first */
  archived: TutorConversation[];
}
