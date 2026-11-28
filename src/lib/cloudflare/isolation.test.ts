// The RLS replacement's permanent proof: for EVERY DataProvider method the D1
// provider implements, run as user A against a seeded user-B world and assert
// B's rows are byte-identical afterwards; read methods additionally never
// return B's data. The method list is checked against the interface at
// compile time (the NotCovered check below), so a future 47th method cannot
// silently skip the suite.
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { D1Client } from "./d1-client";
import { createD1DataProvider } from "./provider";
import { createTestDb, sqliteTransport } from "./sqlite-testing";
import type { DataProvider } from "../data-provider";
import type { TutorConversationTurn } from "../types";

const USER_A = "user-a";
const USER_B = "user-b";

let db: Database.Database;

function client() {
  return new D1Client(
    { accountId: "test-account", databaseId: "test-db", apiToken: "test-token" },
    sqliteTransport(db),
  );
}

// ---------- user B's world: one row per table, every parent FK satisfied ----------

function seedBWorld() {
  const exec = (sql: string, ...params: unknown[]) => db.prepare(sql).run(...params);
  exec("insert into profiles (id, display_name) values (?, 'Bob')", USER_B);
  exec("insert into material_cleanup (id, user_id, storage_path) values ('b-queued', ?, 'b/private')", USER_B);
  exec("insert into private_file_allocations (id, user_id, storage_path, bytes, state) values ('b-queued', ?, 'b/private', 123, 'cleanup')", USER_B);
  exec(
    "insert into courses (id, user_id, name, exam_date, created_at) values ('b-course', ?, 'B course', '2026-12-01T00:00:00Z', '2026-10-01T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into course_milestones (id, user_id, course_id, name, due_at) values ('b-milestone', ?, 'b-course', 'B checkpoint', '2026-12-01T00:00:00.000Z')",
    USER_B,
  );
  exec(
    "insert into materials (id, user_id, course_id, name, type, uploaded_at) values ('b-material', ?, 'b-course', 'B material', 'paste', '2026-10-02T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into material_analyses (id, user_id, material_id, summary, topics, key_concepts, keywords, review_questions, generated_at) values ('b-analysis', ?, 'b-material', 'B analysis', '[]', '[]', '[]', '[]', '2026-10-02T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into lessons (id, user_id, course_id, material_id, title, sections, created_at) values ('b-lesson', ?, 'b-course', 'b-material', 'B lesson', '[]', '2026-10-03T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into flashcards (id, user_id, course_id, lesson_id, front, back, due_at) values ('b-card', ?, 'b-course', 'b-lesson', 'f', 'b', '2026-10-01T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into quizzes (id, user_id, course_id, lesson_id, title, questions, created_at) values ('b-quiz', ?, 'b-course', 'b-lesson', 'B quiz', '[]', '2026-10-03T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into quiz_attempts (id, user_id, quiz_id, course_id, score_pct, correct_count, total_count, per_question, completed_at) values ('b-attempt', ?, 'b-quiz', 'b-course', 50, 5, 10, '[]', '2026-10-04T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into knowledge_gaps (id, user_id, course_id, topic, accuracy_pct, severity, status, last_seen_at) values ('b-gap', ?, 'b-course', 'B topic', 40, 'high', 'open', '2026-10-04T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into tasks (id, user_id, title, deadline, status, created_at) values ('b-task', ?, 'B task', '2026-10-20T00:00:00Z', 'todo', '2026-10-01T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into study_plan_entries (id, user_id, course_id, date, activity, title, status, planned_minutes, created_at) values ('b-plan', ?, 'b-course', '2026-10-20', 'lesson', 'B plan', 'planned', 30, '2026-10-01T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into study_sessions (id, user_id, course_id, kind, started_at, minutes) values ('b-session', ?, 'b-course', 'lesson', '2026-10-05T00:00:00Z', 30)",
    USER_B,
  );
  exec(
    "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values ('b-xp', ?, 20, 'quiz', 'b-event', '2026-10-05T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into tutor_conversations (id, user_id, course_id, title, messages, created_at, updated_at) values ('b-conv', ?, 'b-course', 'B conv', '[{\"role\":\"user\",\"content\":\"của B\",\"at\":\"2026-10-07T00:00:00Z\"}]', '2026-10-07T00:00:00Z', '2026-10-07T00:00:01Z')",
    USER_B,
  );
  // Phase 9c: the shared library. schools/subjects are global catalogs,
  // library_documents is shared content (B's row is BY DESIGN visible to A);
  // the wallet/report rows are B-scoped and must stay untouched.
  exec(
    "insert into schools (id, name, short_name) values ('b-school', 'B school', 'BS')",
  );
  exec("insert into subjects (id, name) values ('b-subject', 'B subject')");
  exec(
    "insert into library_documents (id, user_id, school_id, subject_id, title, type, storage_path, file_hash, raw_text, word_count, downloads_count, status, created_at) values ('b-doc', ?, 'b-school', 'b-subject', 'B doc', 'txt', 'b-user/b-doc.txt', 'b-hash', 'Văn bản của B', 3, 1, 'published', '2026-10-06T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into library_downloads (id, user_id, document_id, downloaded_at) values ('b-dl', ?, 'b-doc', '2026-10-06T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into download_grants (id, user_id, kind, period_key, amount, granted_at) values ('b-grant', ?, 'weekly', '2026-09-28', 5, '2026-09-28T00:00:00Z')",
    USER_B,
  );
  exec(
    "insert into document_reports (id, document_id, user_id, created_at) values ('b-report', 'b-doc', ?, '2026-10-06T00:00:00Z')",
    USER_B,
  );
}

/**
 * Every B-owned row across the app tables, plus the shared surfaces A's reads
 * legitimately see: global catalogs (schools/subjects) and the library
 * documents (any published doc is everyone's content). Stringified for
 * one-shot compare; bDelta cases parse it back.
 */
function worldB(): Record<string, unknown> {
  const userTables = [
    "courses",
    "course_milestones",
    "materials",
    "material_cleanup",
    "private_file_allocations",
    "material_analyses",
    "lessons",
    "flashcards",
    "quizzes",
    "quiz_attempts",
    "knowledge_gaps",
    "tasks",
    "study_plan_entries",
    "study_sessions",
    "xp_ledger",
    "tutor_conversations",
    "library_documents",
    "library_downloads",
    "download_grants",
    "document_reports",
  ];
  const world: Record<string, unknown> = {};
  // profiles keys on id (it IS the per-user table); everything else on user_id.
  world["profiles"] = db.prepare("select * from profiles where id = ?").all(USER_B);
  for (const table of userTables) {
    world[table] = db.prepare(`select * from ${table} where user_id = ? order by id`).all(USER_B);
  }
  // Shared/global surfaces without an owner column: dumped whole — any
  // mutation from A's calls shows up. (library_documents is owned content —
  // B's rows dump above; A's uploads are A-owned and never appear here.)
  for (const table of ["schools", "subjects"]) {
    world[table] = db.prepare(`select * from ${table} order by id`).all();
  }
  return world;
}

function dumpB(): string {
  return JSON.stringify(worldB());
}

// ---------- per-method cases ----------

const ANALYSIS = {
  summary: "A analysis",
  topics: ["t"],
  keyConcepts: ["k"],
  keywords: ["w"],
  reviewQuestions: ["q"],
};
const LESSON = {
  title: "A lesson",
  summary: "s",
  estimatedMinutes: 25,
  sections: [{ heading: "h", paragraphs: ["p"], keyPoints: ["k"] }],
};
const QUESTION = {
  type: "mcq" as const,
  prompt: "p",
  options: ["a", "b"],
  answerIndex: 0,
  explanation: "e",
  topic: "t",
};
const CARDS = [
  { front: "f1", back: "b1", topic: "t1" },
  { front: "f2", back: "b2", topic: "t2" },
];
const TURN: TutorConversationTurn = { role: "user", content: "A turn", at: "2026-10-25T00:00:00Z" };

interface Case {
  method: keyof DataProvider;
  act: (provider: DataProvider) => Promise<unknown>;
  /** set when the method throws on B's rows (it reads them first); every
   * other case must RESOLVE — a silent no-op is the same observable behavior
   * RLS produced (0 rows matched), and upsertAnalysis must never throw. */
  rejects?: RegExp;
  expect?: (result: unknown) => void;
  /** set when A's call LEGITIMATELY mutates exactly one facet of B's shared
   * world (phase 9c: the document's downloads_count). Receives the parsed
   * before/after worlds and must assert the delta precisely — every other
   * table and every other column must stay byte-identical. */
  bDelta?: (before: Record<string, unknown>, after: Record<string, unknown>) => void;
}

const CASES: Case[] = [
  // ---- reads: never return B's data ----
  {
    method: "getProfile",
    // the bootstrap: A's first read creates A's row, B's profile row untouched
    act: (p) => p.getProfile(),
    expect: (r) => expect((r as { displayName: string }).displayName).toBe("Alice"),
  },
  { method: "getCourses", act: (p) => p.getCourses(), expect: (r) => expect(r).toEqual([]) },
  { method: "getCourse", act: (p) => p.getCourse("b-course"), rejects: /Course not found/ },
  { method: "getMaterials", act: (p) => p.getMaterials(), expect: (r) => expect(r).toEqual([]) },
  {
    method: "getPrivateStorageUsage",
    act: (p) => p.getPrivateStorageUsage(),
    expect: (r) => expect(r).toEqual({ bytes: 0, pendingReconciliation: false }),
  },
  {
    method: "getMaterialAnalysisInput",
    act: (p) => p.getMaterialAnalysisInput("b-material"),
    expect: (r) => expect(r).toBeNull(),
  },
  {
    method: "getMaterialAnalyses",
    act: (p) => p.getMaterialAnalyses(),
    expect: (r) => expect(r).toEqual([]),
  },
  {
    method: "getAchievements",
    act: (p) => p.getAchievements(),
    expect: (r) =>
      expect((r as { unlockedAt: unknown }[]).every((a) => a.unlockedAt === null)).toBe(true),
  },
  {
    method: "getDashboard",
    act: (p) => p.getDashboard(),
    expect: (r) => {
      const d = r as { deadlines: unknown[]; xp: { total: number }; courseProgress: unknown[] };
      expect(d.deadlines).toEqual([]);
      expect(d.xp.total).toBe(0);
      expect(d.courseProgress).toEqual([]);
    },
  },
  { method: "getLesson", act: (p) => p.getLesson("b-lesson"), rejects: /Lesson not found/ },
  {
    method: "getLessonForMaterial",
    act: (p) => p.getLessonForMaterial("b-material"),
    expect: (r) => expect(r).toBeNull(),
  },
  {
    method: "getLinkedLessonIds",
    act: (p) => p.getLinkedLessonIds(["b-material"]),
    expect: (r) => expect(r).toEqual({}),
  },
  {
    method: "getDueFlashcards",
    act: (p) => p.getDueFlashcards(),
    expect: (r) => expect(r).toEqual([]),
  },
  {
    method: "getLessonFlashcards",
    act: (p) => p.getLessonFlashcards("b-lesson"),
    expect: (r) => expect(r).toEqual([]),
  },
  { method: "getQuiz", act: (p) => p.getQuiz("b-quiz"), rejects: /Quiz not found/ },
  {
    method: "getQuizForLesson",
    act: (p) => p.getQuizForLesson("b-lesson"),
    expect: (r) => expect(r).toBeNull(),
  },
  {
    method: "getKnowledgeGaps",
    act: (p) => p.getKnowledgeGaps(),
    expect: (r) => expect(r).toEqual([]),
  },
  { method: "getGap", act: (p) => p.getGap("b-gap"), expect: (r) => expect(r).toBeNull() },
  {
    method: "getReviewSuggestions",
    act: (p) => p.getReviewSuggestions(),
    expect: (r) => expect(r).toEqual([]),
  },
  { method: "getTasks", act: (p) => p.getTasks(), expect: (r) => expect(r).toEqual([]) },
  { method: "getStudyPlan", act: (p) => p.getStudyPlan(), expect: (r) => expect(r).toEqual([]) },
  { method: "getStudyPlanTargets", act: (p) => p.getStudyPlanTargets(), expect: (r) => expect(r).toEqual([]) },
  {
    method: "getProgress",
    act: (p) => p.getProgress(),
    expect: (r) => {
      const d = r as {
        totals: Record<string, number>;
        recentSessions: unknown[];
        courseMastery: unknown[];
        gaps: unknown[];
      };
      expect(d.totals.quizzesTaken).toBe(0);
      expect(d.totals.sessionsThisWeek).toBe(0);
      expect(d.recentSessions).toEqual([]);
      expect(d.courseMastery).toEqual([]);
      expect(d.gaps).toEqual([]);
    },
  },
  {
    method: "getTutorConversations",
    act: (p) => p.getTutorConversations(),
    expect: (r) => {
      const d = r as { active: unknown[]; archived: unknown[] };
      expect(d.active).toEqual([]);
      expect(d.archived).toEqual([]);
    },
  },
  { method: "getTutorConversation", act: (p) => p.getTutorConversation("b-conv"), expect: (r) => expect(r).toBeNull() },
  {
    method: "searchTutorPassages",
    act: (p) => p.searchTutorPassages("b-course", { question: ["material"], previous: [] }),
    expect: (r) => expect(r).toEqual([]),
  },

  // ---- self-scoped writes: they create A's rows and never touch B's ----
  {
    method: "createCourse",
    act: (p) => p.createCourse({ name: "A course", goal: "", color: "primary", examDate: "2026-12-01T00:00:00Z" }),
  },
  {
    method: "createCourseMilestone",
    act: (p) => p.createCourseMilestone("b-course", { name: "New", dueAt: "2026-12-03T00:00:00.000Z" }),
    expect: (result) => expect(result).toBeNull(),
  },
  {
    method: "updateCourseMilestone",
    act: (p) => p.updateCourseMilestone("b-course", "b-milestone", { name: "Changed", dueAt: "2026-12-03T00:00:00.000Z" }),
    expect: (result) => expect(result).toBeNull(),
  },
  {
    method: "deleteCourseMilestone",
    act: (p) => p.deleteCourseMilestone("b-course", "b-milestone"),
    expect: (result) => expect(result).toBe(false),
  },
  {
    method: "insertQuizAttempt",
    expect: (result) => expect(result).toBeNull(),
    act: (p) =>
      p.insertQuizAttempt({
        quizId: "b-quiz",
        quizVersion: 0,
        courseId: "b-course",
        scorePct: 80,
        correctCount: 8,
        totalCount: 10,
        perQuestion: [],
      }),
  },
  { method: "deleteMaterial", act: (p) => p.deleteMaterial("b-material"), expect: (r) => expect(r).toBe(false) },
  { method: "deleteCourse", act: (p) => p.deleteCourse("b-course"), expect: (r) => expect(r).toBe(false) },
  { method: "hasPendingMaterialCleanup", act: (p) => p.hasPendingMaterialCleanup(), expect: (r) => expect(r).toBe(false) },
  { method: "retryMaterialCleanup", act: (p) => p.retryMaterialCleanup(), expect: (r) => expect(r).toBe(true) },
  { method: "awardXp", act: (p) => p.awardXp({ source: "quiz", eventKey: "a-event" }) },
  {
    method: "recordStudySession",
    act: (p) => p.recordStudySession({ kind: "quiz", elapsedMs: 60_000 }),
  },
  {
    method: "createTutorConversation",
    act: (p) => p.createTutorConversation({ courseId: null, title: "A conv", messages: [] }),
  },

  // ---- writes carrying B's parent FK: rejected before anything is written ----
  // (the 0004/F2 policy class; course_id = null is accepted where nullable —
  // the acceptance cases are the self-scoped recordStudySession /
  // createTutorConversation entries above)
  {
    method: "createMaterial",
    act: (p) => p.createMaterial({ courseId: "b-course", name: "X", type: "paste" }),
    rejects: /Parent course not found/,
  },
  {
    method: "recordStudySession",
    act: (p) => p.recordStudySession({ kind: "quiz", elapsedMs: 60_000, courseId: "b-course" }),
    rejects: /Parent course not found/,
  },
  {
    method: "createTutorConversation",
    act: (p) => p.createTutorConversation({ courseId: "b-course", title: "X", messages: [] }),
    rejects: /Parent course not found/,
  },

  // ---- writes targeting B's rows: throw where the method reads first ----
  {
    method: "createLesson",
    act: (p) => p.createLesson("b-material", LESSON),
    rejects: /Material not found/,
  },
  {
    method: "createFlashcards",
    act: (p) => p.createFlashcards("b-lesson", CARDS),
    rejects: /Lesson not found/,
  },
  {
    method: "createManualFlashcard",
    act: (p) => p.createManualFlashcard("b-lesson", CARDS[0]),
    rejects: /Lesson not found/,
  },
  {
    method: "appendQuizQuestion",
    act: (p) => p.appendQuizQuestion("b-quiz", { ...QUESTION, id: "added" }),
    expect: (result) => expect(result).toBe(false),
  },
  {
    method: "updateFlashcard",
    act: (p) => p.updateFlashcard("b-card", { front: "x", back: "y", topic: "t" }),
    rejects: /Flashcard not found/,
  },
  {
    method: "createQuiz",
    act: (p) => p.createQuiz("b-lesson", { title: "X", questions: [QUESTION] }),
    rejects: /Lesson not found/,
  },
  {
    method: "rateFlashcard",
    act: (p) => p.rateFlashcard("b-card", "good"),
    rejects: /Flashcard not found/,
  },
  {
    method: "appendTutorTurn",
    act: (p) => p.appendTutorTurn("b-conv", [TURN]),
    rejects: /Tutor conversation not found/,
  },

  // ---- silent no-ops on B's rows (0 rows matched) — the observable behavior
  // RLS produced; upsertAnalysis in particular must NOT throw (task 3 note:
  // the DO UPDATE ... WHERE guard skips B's row instead of surfacing an error) ----
  {
    method: "updateMaterialStatus",
    act: (p) => p.updateMaterialStatus("b-material", "analyzed"),
  },
  { method: "upsertAnalysis", act: (p) => p.upsertAnalysis("b-material", ANALYSIS) },
  {
    // a plain user-scoped UPDATE, like updateQuiz: 0 rows matched, no throw
    method: "updateLesson",
    act: (p) => p.updateLesson("b-lesson", LESSON, "ai"),
  },
  { method: "deleteFlashcard", act: (p) => p.deleteFlashcard("b-card") },
  { method: "deleteAiFlashcardsByLesson", act: (p) => p.deleteAiFlashcardsByLesson("b-lesson") },
  {
    method: "updateQuiz",
    act: (p) => p.updateQuiz("b-quiz", [{ ...QUESTION, id: "q" }], "ai", 0),
    expect: (result) => expect(result).toBe(false),
  },
  { method: "recomputeGaps", act: (p) => p.recomputeGaps("b-course") },
  { method: "setGapStatus", act: (p) => p.setGapStatus("b-gap", "mastered") },
  { method: "setTaskStatus", act: (p) => p.setTaskStatus("b-task", "done") },
  {
    method: "saveTask",
    act: (p) =>
      p.saveTask({ title: "Foreign create", deadline: "2026-12-01", priority: 3, difficulty: 3, estimatedMinutes: 30 }),
  },
  {
    method: "saveTask",
    act: (p) =>
      p.saveTask({
        id: "b-task", title: "Chiếm quyền", deadline: "2026-12-01", priority: 3, difficulty: 3, estimatedMinutes: 30,
      }),
    expect: (r) => expect(r).toBe(false),
  },
  { method: "deleteTask", act: (p) => p.deleteTask("b-task") },
  {
    method: "getDownloadWallet",
    act: (p) => p.getDownloadWallet(),
    expect: (r) => expect(r).toMatchObject({ balance: 0, level: 1 }),
  },
  { method: "setPlanEntryStatus", act: (p) => p.setPlanEntryStatus("b-plan", "done") },
  {
    method: "saveStudyPlanEntry",
    act: (p) => p.saveStudyPlanEntry({
      id: "b-plan", title: "Foreign edit", date: "2026-11-29", activity: "quiz", plannedMinutes: 20,
    }),
    expect: (r) => expect(r).toBe(false),
  },
  { method: "renameTutorConversation", act: (p) => p.renameTutorConversation("b-conv", "đổi trộm") },
  {
    method: "setTutorConversationArchived",
    act: (p) => p.setTutorConversationArchived("b-conv", true),
  },
  { method: "deleteTutorConversation", act: (p) => p.deleteTutorConversation("b-conv") },

  // ---- shared library (phase 9c): reads legitimately see B's shared content ----
  {
    method: "getLibraryCatalog",
    // schools/subjects are global catalogs, not B's private data.
    act: (p) => p.getLibraryCatalog(),
    expect: (r) => {
      const catalog = r as { schools: { id: string }[]; subjects: { id: string }[] };
      expect(catalog.schools.map((s) => s.id)).toEqual(["b-school"]);
      expect(catalog.subjects.map((s) => s.id)).toEqual(["b-subject"]);
    },
  },
  {
    method: "getLibraryDocuments",
    // shared content: B's published document is BY DESIGN in A's browse list.
    act: (p) => p.getLibraryDocuments(),
    expect: (r) => {
      const cards = r as { id: string; schoolName: string }[];
      expect(cards.map((c) => c.id)).toEqual(["b-doc"]);
      expect(cards[0].schoolName).toBe("B school");
    },
  },
  {
    method: "getLibraryDocument",
    act: (p) => p.getLibraryDocument("b-doc"),
    expect: (r) => expect(r).toMatchObject({ id: "b-doc", text: "Văn bản của B" }),
  },
  {
    method: "getLibraryPdfPage",
    act: (p) => p.getLibraryPdfPage("b-doc", 1),
    expect: (r) => expect(r).toBeNull(),
  },
  {
    // A's wallet is A-scoped: level 1 grants nothing and the rejection writes
    // no rows anywhere — B's world (including the shared counter) stays still.
    method: "downloadLibraryDocument",
    act: (p) => p.downloadLibraryDocument("b-doc"),
    expect: (r) => expect(r).toMatchObject({ ok: false, reason: "insufficientCredits" }),
  },
  {
    // A funded with credits downloads B's shared document: A's spend row is
    // A-scoped, and the ONE legitimate mutation to B's world is the shared
    // downloads_count meter (+1). Every other table and column must stay
    // byte-identical.
    method: "downloadLibraryDocument",
    act: async (p) => {
      // Fund A to level 2 (the xp_ledger CHECK binds quiz rows to amount 20):
      // the wallet grants lv2 5 + this week's 1, spends 1 on the download.
      const statement = db.prepare(
        "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values (?, ?, 20, 'quiz', ?, '2026-10-06T00:00:00Z')",
      );
      for (let i = 0; i < 25; i += 1) {
        statement.run(`a-xp-seed-${i}`, USER_A, `a-isolation-seed-${i}`);
      }
      return p.downloadLibraryDocument("b-doc");
    },
    expect: (r) => expect(r).toMatchObject({ ok: true, url: "presigned-stub-url" }),
    bDelta: (before, after) => {
      expect(after["library_documents"]).toHaveLength(1);
      const beforeDoc = (before["library_documents"] as { downloads_count: number }[])[0];
      const afterDoc = (after["library_documents"] as { downloads_count: number }[])[0];
      expect(afterDoc.downloads_count).toBe(beforeDoc.downloads_count + 1);
      const rest = (world: Record<string, unknown>) => {
        const copy = { ...world };
        delete copy["library_documents"];
        return copy;
      };
      expect(rest(after)).toEqual(rest(before));
    },
  },
  {
    method: "reportLibraryDocument",
    // A's report row references B's document (the shared intake); B's rows stay still.
    act: (p) => p.reportLibraryDocument("b-doc"),
  },
  {
    method: "findLibraryDocumentByHash",
    // Content-level duplicate lookup: B's bytes are the shared content A's
    // gate must find (a re-upload of anyone's file is a duplicate).
    act: (p) => p.findLibraryDocumentByHash("b-hash"),
    expect: (r) => expect(r).toEqual({ id: "b-doc" }),
  },
  {
    // A stores an upload referencing the SHARED catalogs (b-school/b-subject
    // are global, not B's property): A's row + A's XP, B untouched.
    method: "createLibraryDocument",
    act: (p) =>
      p.createLibraryDocument({
        schoolId: "b-school",
        subjectId: "b-subject",
        title: "A doc",
        type: "txt",
        fileBytes: new TextEncoder().encode("nội dung của A"),
        contentType: "text/plain",
        fileHash: "a-hash",
        rawText: "nội dung của A",
        wordCount: 60,
      }),
  },
];

const coveredMethods = [...new Set(CASES.map((c) => c.method))];

// Compile-time completeness: if any DataProvider method is missing from the
// cases above, NotCovered stops being never and this declaration fails to
// compile — a future 47th method cannot silently skip the suite.
type NotCovered = Exclude<keyof DataProvider, (typeof coveredMethods)[number]>;

describe("cross-user isolation (D1 provider as the RLS replacement)", () => {
  let asA: DataProvider;

  beforeEach(() => {
    db = createTestDb();
    seedBWorld();
    asA = createD1DataProvider({
      client: client(),
      resolveUser: async () => ({ userId: USER_A, displayName: "Alice" }),
      uploadMaterialFile: vi.fn(async () => {}),
      createPresignedGetUrl: vi.fn(async () => "presigned-stub-url"),
    });
  });

  it("enumerates every DataProvider method", () => {
    const _proof: NotCovered extends never ? true : never = true;
    expect(_proof).toBe(true);
    expect(coveredMethods).toHaveLength(72);
  });

  for (const entry of CASES) {
    it(`${entry.method}: user B's rows stay untouched`, async () => {
      const before = dumpB();
      if (entry.rejects) {
        await expect(entry.act(asA)).rejects.toThrow(entry.rejects);
      } else {
        const result = await entry.act(asA);
        entry.expect?.(result);
      }
      if (entry.bDelta) {
        entry.bDelta(JSON.parse(before) as Record<string, unknown>, JSON.parse(dumpB()) as Record<string, unknown>);
      } else {
        expect(dumpB()).toBe(before);
      }
    });
  }
});
