// D1 rows (snake_case, mirroring the SQL schema) → app types (camelCase,
// src/lib/types.ts), plus the JSON-TEXT unwrapping for the columns D1 stores
// as serialized strings where Postgres delivered jsonb pre-parsed. Kept as
// plain functions so the mapping is testable without a database.

import type {
  Course,
  CourseColor,
  CourseMilestone,
  Flashcard,
  KnowledgeGap,
  Lesson,
  LibraryDocType,
  LibraryDocumentCard,
  LessonSection,
  Material,
  MaterialAnalysis,
  MaterialStatus,
  MaterialType,
  PlanEntryStatus,
  Profile,
  Quiz,
  QuizAttempt,
  QuizQuestion,
  School,
  StudyPlanEntry,
  StudySession,
  Subject,
  Task,
  TaskStatus,
  SessionKind,
  ContentSource,
  TutorConversation,
  TutorConversationTurn,
} from "../types";

// ---------- rows ----------

export interface ProfileRow {
  id: string;
  display_name: string;
  locale: string;
  xp: number;
  streak_current: number;
  streak_longest: number;
  last_active_date: string | null;
}

export interface CourseRow {
  id: string;
  user_id: string;
  name: string;
  code: string | null;
  color: string;
  goal: string;
  exam_date: string;
  description: string;
  created_at: string;
}

export interface CourseMilestoneRow {
  id: string;
  course_id: string;
  name: string | null;
  due_at: string;
  calendar_day: string | null;
}

export interface MaterialRow {
  id: string;
  user_id: string;
  course_id: string;
  name: string;
  type: string;
  status: string;
  storage_path: string | null;
  raw_text: string | null;
  pages: number | null;
  word_count: number | null;
  error_message: string | null;
  uploaded_at: string;
}

export interface MaterialAnalysisRow {
  id: string;
  user_id: string;
  material_id: string;
  summary: string;
  topics: unknown;
  key_concepts: unknown;
  keywords: unknown;
  review_questions: unknown;
  generated_at: string;
}

export interface LessonRow {
  id: string;
  user_id: string;
  course_id: string;
  material_id: string;
  title: string;
  summary: string;
  estimated_minutes: number;
  sections: LessonSection[] | null;
  source: string;
  created_at: string;
}

export interface FlashcardRow {
  id: string;
  user_id: string;
  course_id: string;
  lesson_id: string | null;
  front: string;
  back: string;
  topic: string;
  source: string;
  ease: number;
  interval_days: number;
  due_at: string;
  reps: number;
  lapses: number;
}

export interface QuizRow {
  version: number;
  id: string;
  user_id: string;
  course_id: string;
  lesson_id: string | null;
  title: string;
  questions: QuizQuestion[] | null;
  source: string;
  created_at: string;
}

export interface QuizAttemptRow {
  id: string;
  user_id: string;
  quiz_id: string;
  course_id: string;
  score_pct: number;
  correct_count: number;
  total_count: number;
  per_question: QuizAttempt["perQuestion"] | null;
  completed_at: string;
}

export interface KnowledgeGapRow {
  id: string;
  user_id: string;
  course_id: string;
  topic: string;
  accuracy_pct: number;
  severity: string;
  status: string;
  last_seen_at: string;
}

export interface TaskRow {
  id: string;
  user_id: string;
  course_id: string | null;
  title: string;
  deadline: string;
  priority: number;
  difficulty: number;
  estimated_minutes: number;
  status: string;
}

export interface StudyPlanEntryRow {
  id: string;
  user_id: string;
  course_id: string | null;
  activity: string;
  title: string;
  date: string;
  planned_minutes: number;
  status: string;
  lesson_id?: string | null;
  quiz_id?: string | null;
  completed_automatically?: number;
}

export interface StudySessionRow {
  id: string;
  user_id: string;
  course_id: string | null;
  kind: string;
  minutes: number;
  started_at: string;
}

export interface XpLedgerRow {
  id: string;
  user_id: string;
  amount: number;
  source: string;
  description: string | null;
  awarded_at: string;
}

// ---------- date helpers ----------

/** timestamp → ISO string, matching the mock adapter's `toISOString()` output. */
export function iso(value: string): string {
  return new Date(value).toISOString();
}

/**
 * `date` column → ISO anchored at local midnight of that calendar day.
 * Anchoring locally keeps `new Date(x).toDateString()` on the intended day in
 * any timezone (a bare "YYYY-MM-DD" parses as UTC and can slip a day).
 */
export function dayIso(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toISOString();
}

// ---------- mappers ----------

export function toCourse(row: CourseRow, milestones: CourseMilestone[] = []): Course {
  return {
    id: row.id,
    name: row.name,
    code: row.code ?? undefined,
    color: row.color as CourseColor,
    goal: row.goal,
    milestones,
    description: row.description,
  };
}

export function toCourseMilestone(row: CourseMilestoneRow): CourseMilestone {
  return { id: row.id, name: row.name, dueAt: row.due_at, calendarDay: row.calendar_day ?? undefined };
}

export function toMaterial(row: MaterialRow): Material {
  return {
    id: row.id,
    courseId: row.course_id,
    name: row.name,
    type: row.type as MaterialType,
    status: row.status as MaterialStatus,
    pages: row.pages ?? undefined,
    wordCount: row.word_count ?? undefined,
    uploadedAt: iso(row.uploaded_at),
    errorMessage: row.error_message ?? undefined,
  };
}

/** JSON TEXT arrays come back parsed; keep only string items. */
function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function toMaterialAnalysis(row: MaterialAnalysisRow): MaterialAnalysis {
  return {
    id: row.id,
    materialId: row.material_id,
    summary: row.summary,
    topics: asStringArray(row.topics),
    keyConcepts: asStringArray(row.key_concepts),
    keywords: asStringArray(row.keywords),
    reviewQuestions: asStringArray(row.review_questions),
    generatedAt: iso(row.generated_at),
  };
}

export function toLesson(
  row: LessonRow,
  extra: { flashcardCount: number; quizId?: string },
): Lesson {
  return {
    id: row.id,
    courseId: row.course_id,
    materialId: row.material_id,
    title: row.title,
    summary: row.summary,
    estimatedMinutes: row.estimated_minutes,
    sections: row.sections ?? [],
    flashcardCount: extra.flashcardCount,
    quizId: extra.quizId,
    source: row.source as ContentSource,
    createdAt: iso(row.created_at),
  };
}

export function toFlashcard(row: FlashcardRow): Flashcard {
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id ?? undefined,
    front: row.front,
    back: row.back,
    topic: row.topic,
    source: row.source as ContentSource,
    srs: {
      ease: row.ease,
      intervalDays: row.interval_days,
      dueAt: iso(row.due_at),
      reps: row.reps,
      lapses: row.lapses,
    },
  };
}

export function toQuiz(row: QuizRow): Quiz {
  return {
    version: row.version,
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id ?? undefined,
    title: row.title,
    questions: row.questions ?? [],
    source: row.source as ContentSource,
  };
}

export function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    courseId: row.course_id ?? undefined,
    title: row.title,
    deadline: iso(row.deadline),
    priority: row.priority,
    difficulty: row.difficulty,
    estimatedMinutes: row.estimated_minutes,
    status: row.status as TaskStatus,
  };
}

export function toPlanEntry(row: StudyPlanEntryRow): StudyPlanEntry {
  return {
    id: row.id,
    courseId: row.course_id ?? undefined,
    activity: row.activity as StudyPlanEntry["activity"],
    title: row.title,
    date: dayIso(row.date),
    calendarDay: row.date.slice(0, 10),
    plannedMinutes: row.planned_minutes,
    status: row.status as PlanEntryStatus,
    targetId: row.quiz_id ?? row.lesson_id ?? undefined,
    completedAutomatically: row.completed_automatically === 1 || undefined,
  };
}

export function toStudySession(row: StudySessionRow): StudySession {
  return {
    id: row.id,
    courseId: row.course_id ?? undefined,
    kind: row.kind as SessionKind,
    minutes: row.minutes,
    startedAt: iso(row.started_at),
  };
}

export function toQuizAttempt(row: QuizAttemptRow): QuizAttempt {
  return {
    id: row.id,
    quizId: row.quiz_id,
    courseId: row.course_id,
    scorePct: row.score_pct,
    correctCount: row.correct_count,
    totalCount: row.total_count,
    perQuestion: row.per_question ?? [],
    completedAt: iso(row.completed_at),
  };
}

export function toKnowledgeGap(row: KnowledgeGapRow): KnowledgeGap {
  return {
    id: row.id,
    courseId: row.course_id,
    topic: row.topic,
    accuracyPct: row.accuracy_pct,
    severity: row.severity as KnowledgeGap["severity"],
    status: row.status as KnowledgeGap["status"],
    lastSeenAt: iso(row.last_seen_at),
  };
}

/** The profile's activity numbers, derived by the caller from the append-only
 * rows (XP from the ledger sum, streak and last active day from the recorded
 * session days) — the profile row's cache columns are never the displayed value. */
export interface ProfileActivity {
  xp: number;
  xpThisWeek: number;
  streakCurrent: number;
  streakLongest: number;
  lastActiveDate: string;
}

/** `activity` is derived from the append-only rows; the row contributes the display name only. */
export function toProfile(row: ProfileRow, activity: ProfileActivity): Profile {
  return {
    displayName: row.display_name,
    xp: activity.xp,
    xpThisWeek: activity.xpThisWeek,
    streakCurrent: activity.streakCurrent,
    streakLongest: activity.streakLongest,
    lastActiveDate: activity.lastActiveDate,
  };
}

// ============================================================ tutor conversations (Phase 7)

export interface TutorConversationRow {
  id: string;
  user_id: string;
  course_id: string | null;
  title: string;
  messages: TutorConversationTurn[] | null;
  archived_at: string | null;
  read_only?: number;
  created_at: string;
  updated_at: string;
}

export function toTutorConversation(row: TutorConversationRow): TutorConversation {
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    messages: row.messages ?? [],
    // DB default null; the test harness omits unset columns
    archivedAt: row.archived_at ?? null,
    ...(row.read_only === 1 ? { readOnly: true } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

// ============================================================ JSON-TEXT unwrapping (D1)

/** D1 stores the jsonb-shaped columns as JSON TEXT; parse it before mapping. */
function parseJson(value: string | null): unknown {
  if (value === null) return null;
  return JSON.parse(value) as unknown;
}

export type D1MaterialAnalysisRow = Omit<
  MaterialAnalysisRow,
  "topics" | "key_concepts" | "keywords" | "review_questions"
> & {
  topics: string | null;
  key_concepts: string | null;
  keywords: string | null;
  review_questions: string | null;
};

export function toD1MaterialAnalysis(row: D1MaterialAnalysisRow): MaterialAnalysis {
  return toMaterialAnalysis({
    ...row,
    topics: parseJson(row.topics),
    key_concepts: parseJson(row.key_concepts),
    keywords: parseJson(row.keywords),
    review_questions: parseJson(row.review_questions),
  });
}

export type D1LessonRow = Omit<LessonRow, "sections"> & { sections: string | null };

export function toD1Lesson(
  row: D1LessonRow,
  extra: { flashcardCount: number; quizId?: string },
): Lesson {
  return toLesson(
    { ...row, sections: parseJson(row.sections) as LessonRow["sections"] },
    extra,
  );
}

export type D1QuizRow = Omit<QuizRow, "questions"> & { questions: string | null };

export function toD1Quiz(row: D1QuizRow): Quiz {
  return toQuiz({ ...row, questions: parseJson(row.questions) as QuizRow["questions"] });
}

export type D1QuizAttemptRow = Omit<QuizAttemptRow, "per_question"> & {
  per_question: string | null;
};

export function toD1QuizAttempt(row: D1QuizAttemptRow): QuizAttempt {
  return toQuizAttempt({
    ...row,
    per_question: parseJson(row.per_question) as QuizAttemptRow["per_question"],
  });
}

export type D1TutorConversationRow = Omit<TutorConversationRow, "messages"> & {
  messages: string | null;
};

export function toD1TutorConversation(row: D1TutorConversationRow): TutorConversation {
  return toTutorConversation({
    ...row,
    messages: parseJson(row.messages) as TutorConversationRow["messages"],
  });
}

// ---------- library (phase 9c) ----------

export interface SchoolRow {
  id: string;
  name: string;
  short_name: string | null;
}

export function toSchool(row: SchoolRow): School {
  return { id: row.id, name: row.name, shortName: row.short_name ?? undefined };
}

export interface SubjectRow {
  id: string;
  name: string;
}

export function toSubject(row: SubjectRow): Subject {
  return { id: row.id, name: row.name };
}

export interface LibraryDocumentRow {
  id: string;
  school_id: string;
  subject_id: string;
  course_code: string | null;
  title: string;
  type: string;
  word_count: number;
  downloads_count: number;
  created_at: string;
  /** joined from the catalogs by the read queries */
  school_name: string;
  school_short_name?: string | null;
  subject_name: string;
}

export function toLibraryDocumentCard(row: LibraryDocumentRow): LibraryDocumentCard {
  return {
    id: row.id,
    title: row.title,
    type: row.type as LibraryDocType,
    wordCount: row.word_count,
    downloadsCount: row.downloads_count,
    schoolId: row.school_id,
    schoolName: row.school_name,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    courseCode: row.course_code ?? undefined,
    // Pagination compares SQLite's stored timestamp text and ID verbatim.
    createdAt: row.created_at,
  };
}

/** The detail read also selects the payload columns the browse list never carries. */
export type LibraryDocumentDetailRow = LibraryDocumentRow & {
  pdf_page_count: number | null;
  storage_path: string;
  raw_text: string;
  preview_html: string | null;
};
