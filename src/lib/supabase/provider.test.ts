// Behavior tests for the real-mode DataProvider. The Supabase client is fully
// mocked (./server is vi.mock'd), so these exercise the aggregation logic —
// joins, window filters, rounding, ordering — without a database.
// The clock is frozen at Wednesday 2025-01-08 10:00 local; the week window
// under test is Sunday 2025-01-05 .. Wednesday 2025-01-08.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseDataProvider } from "./provider";
import type { QuizResult } from "../ai/schemas";
import type { QuizQuestion } from "../types";

const state = vi.hoisted(() => ({
  client: undefined as unknown,
  tables: undefined as Record<string, Row[]> | undefined,
  storageUploads: undefined as Array<{ path: string; bytes: number; contentType: string }> | undefined,
  storageError: undefined as string | undefined,
  lastUpsert: undefined as { table: string; conflict: string } | undefined,
}));

vi.mock("./server", () => ({
  createSupabaseServerClient: async () => state.client,
}));

const NOW = new Date(2025, 0, 8, 10, 0);

type Row = Record<string, unknown>;

interface QueryResult {
  data: unknown;
  error: null;
}

interface Builder {
  select(): Builder;
  eq(col: string, val: unknown): Builder;
  gte(col: string, val: unknown): Builder;
  lte(col: string, val: unknown): Builder;
  order(col: string, opts?: { ascending?: boolean }): Builder;
  limit(n: number): Builder;
  maybeSingle(): Builder;
  insert(values: Record<string, unknown> | Record<string, unknown>[]): Builder;
  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    opts?: { onConflict?: string },
  ): Builder;
  delete(): Builder;
  update(values: Record<string, unknown>): Builder;
  then<R>(res: (v: QueryResult) => R, rej: (e: unknown) => R): Promise<R>;
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/**
 * Minimal Postgrest-like client over in-memory tables:
 * eq/gte/lte/order/limit/maybeSingle for reads, insert/update
 * returning the affected rows for writes. Inserted rows get a
 * generated id, so callers must not rely on real uuid values.
 */
function makeClient(tables: Record<string, Row[]>): SupabaseClient {
  const from = (table: string): Builder => {
    let all = tables[table] ?? [];
    const filters: Array<{ col: string; pass: (cell: unknown) => boolean }> = [];
    let orderCol: string | null = null;
    let ascending = true;
    let limitCount: number | null = null;
    let single = false;
    let insertValues: Record<string, unknown> | Record<string, unknown>[] | null = null;
    let updateValues: Record<string, unknown> | null = null;
    let upsertValues: Record<string, unknown> | Record<string, unknown>[] | null = null;
    let upsertConflict: string[] = [];
    let insertCount = 0;
  let deleteMode = false;

    const exec = (): QueryResult => {
      if (insertValues) {
        // bulk insert: an array lands row by row, one generated id per row
        const list = Array.isArray(insertValues) ? insertValues : [insertValues];
        const insertedRows = list.map((values) => {
          insertCount += 1;
          const row: Row = { ...values };
          // DB-side now() defaults the provider relies on in .select() after insert
          for (const col of ["uploaded_at", "due_at", "completed_at", "started_at", "awarded_at"]) {
            if (row[col] === undefined) row[col] = NOW.toISOString();
          }
          row.id = `${table}-${insertCount}`;
          row.created_at = NOW.toISOString();
          return row;
        });
        all = [...all, ...insertedRows];
        tables[table] = all;
        return single
          ? { data: insertedRows[0] ?? null, error: null }
          : { data: insertedRows, error: null };
      }
      if (updateValues) {
        const matched = all.filter((r) => filters.every((f) => f.pass(r[f.col])));
        all = all.map((r) =>
          matched.includes(r) ? { ...r, ...updateValues } : r,
        );
        tables[table] = all;
        return single
          ? { data: matched[0] ? { ...matched[0], ...updateValues } : null, error: null }
          : { data: matched.map((r) => ({ ...r, ...updateValues })), error: null };
      }
      if (upsertValues) {
        // one row per conflict key: matched rows merge in place, the rest insert
        const list = Array.isArray(upsertValues) ? upsertValues : [upsertValues];
        for (const values of list) {
          const idx = all.findIndex((r) => upsertConflict.every((col) => r[col] === values[col]));
          if (idx >= 0) {
            all[idx] = { ...all[idx], ...values };
          } else {
            insertCount += 1;
            all.push({ ...values, id: `${table}-${insertCount}` });
          }
        }
        tables[table] = all;
        return { data: null, error: null };
      }
      if (deleteMode) {
        const matched = all.filter((r) => filters.every((f) => f.pass(r[f.col])));
        all = all.filter((r) => !matched.includes(r));
        tables[table] = all;
        return { data: matched, error: null };
      }
      let matched = all.filter((r) => filters.every((f) => f.pass(r[f.col])));
      if (orderCol) {
        matched = [...matched].sort((a, b) => {
          const cmp = compare(a[orderCol!], b[orderCol!]);
          return ascending ? cmp : -cmp;
        });
      }
      if (limitCount !== null) matched = matched.slice(0, limitCount);
      return single ? { data: matched[0] ?? null, error: null } : { data: matched, error: null };
    };

    const builder: Builder = {
      select: () => builder,
      eq: (col, val) => {
        filters.push({ col, pass: (cell) => cell === val });
        return builder;
      },
      gte: (col, val) => {
        filters.push({ col, pass: (cell) => compare(cell, val) >= 0 });
        return builder;
      },
      lte: (col, val) => {
        filters.push({ col, pass: (cell) => compare(cell, val) <= 0 });
        return builder;
      },
      order: (col, opts) => {
        orderCol = col;
        ascending = opts?.ascending !== false;
        return builder;
      },
      limit: (n) => {
        limitCount = n;
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return builder;
      },
      insert: (values) => {
        insertValues = values;
        return builder;
      },
      upsert: (values, opts) => {
        upsertValues = values;
        upsertConflict = (opts?.onConflict ?? "").split(",").map((col) => col.trim());
        state.lastUpsert = { table, conflict: upsertConflict.join(",") };
        return builder;
      },
      update: (values) => {
        updateValues = values;
        return builder;
      },
      delete: () => {
        deleteMode = true;
        return builder;
      },
      then: (res, rej) => Promise.resolve().then(exec).then(res, rej),
    };
    return builder;
  };

  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from,
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, bytes: Buffer, opts: { contentType?: string }) => {
          if (state.storageError) return Promise.resolve({ data: null, error: { message: state.storageError } });
          if (bucket !== "materials") {
            return Promise.resolve({ data: null, error: { message: `unknown bucket ${bucket}` } });
          }
          (state.storageUploads as Array<{ path: string; bytes: number; contentType: string }>).push({
            path,
            bytes: bytes.byteLength,
            contentType: opts.contentType ?? "application/octet-stream",
          });
          return Promise.resolve({ data: { path }, error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
}

function setTables(tables: Record<string, Row[]>) {
  state.tables = tables;
  state.storageUploads = [];
  state.storageError = undefined;
  state.lastUpsert = undefined;
  state.client = makeClient(tables);
}

function rowAt(table: string, index: number): Row {
  return (state.tables as Record<string, Row[]> | undefined)![table][index];
}

/** Local-noon ISO for a day offset from Sunday 2025-01-05 (keeps the local
 * calendar day stable in any timezone). */
function localNoon(offsetFromWeekStart: number): string {
  return new Date(2025, 0, 5 + offsetFromWeekStart, 12, 0).toISOString();
}

const profileRow: Row = {
  id: "u1",
  display_name: "Toàn",
  locale: "vi",
  xp: 120,
  streak_current: 3,
  streak_longest: 7,
  last_active_date: "2025-01-08",
};

const courseRow = (overrides: Row): Row => ({
  user_id: "u1",
  name: "Toán giải tích",
  code: "MATH201",
  color: "blue",
  goal: "Đạt A",
  exam_date: "2025-01-15",
  description: "Giải tích 1",
  created_at: "2025-01-01T00:00:00.000Z",
  ...overrides,
});

const flashcardRow = (overrides: Row): Row => ({
  id: "f1",
  user_id: "u1",
  course_id: "c1",
  lesson_id: "l1",
  front: "Định nghĩa giới hạn?",
  back: "…",
  topic: "Giới hạn",
  source: "manual",
  ease: 2.5,
  interval_days: 1,
  due_at: "2025-01-07T00:00:00.000Z",
  reps: 2,
  lapses: 0,
  ...overrides,
});

const attemptRow = (overrides: Row): Row => ({
  id: "a1",
  user_id: "u1",
  quiz_id: "q1",
  course_id: "c1",
  score_pct: 40,
  correct_count: 4,
  total_count: 10,
  per_question: null,
  completed_at: localNoon(2),
  ...overrides,
});

const taskRow = (overrides: Row): Row => ({
  id: "t1",
  user_id: "u1",
  course_id: null,
  title: "Nộp bài tập",
  deadline: "2025-01-10",
  priority: 2,
  difficulty: 3,
  estimated_minutes: 45,
  status: "pending",
  ...overrides,
});

const planRow = (overrides: Row): Row => ({
  id: "p1",
  user_id: "u1",
  course_id: "c1",
  activity: "quiz",
  title: "Làm bài tập Chương 3",
  date: "2025-01-06",
  planned_minutes: 60,
  status: "pending",
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createSupabaseDataProvider — reads", () => {
  it("getCourses maps rows and turns null code into undefined", async () => {
    setTables({
      profiles: [profileRow],
      courses: [
        courseRow({ id: "c1" }),
        courseRow({ id: "c2", code: null, exam_date: null, created_at: "2025-01-02T00:00:00.000Z" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const courses = await provider.getCourses();
    expect(courses).toHaveLength(2);
    expect(courses[0].code).toBe("MATH201");
    // toCourse anchors date-only columns at UTC midnight (TZ-independent).
    expect(courses[0].examDate).toBe("2025-01-15T00:00:00.000Z");
    expect(courses[1].code).toBeUndefined();
  });

  it("getCourse throws when the course is missing", async () => {
    setTables({ profiles: [profileRow], courses: [courseRow({ id: "c1" })] });
    const provider = createSupabaseDataProvider();
    await expect(provider.getCourse("nope")).rejects.toThrow("Course not found: nope");
  });

  it("getCourse composites materials, lessons, quiz wiring, accuracy and due cards", async () => {
    setTables({
      profiles: [profileRow],
      courses: [courseRow({ id: "c1" })],
      materials: [
        {
          id: "m1",
          user_id: "u1",
          course_id: "c1",
          name: "Slide chương 1",
          type: "pdf",
          status: "ready",
          storage_path: null,
          raw_text: null,
          pages: 12,
          word_count: null,
          error_message: null,
          uploaded_at: "2025-01-02T00:00:00.000Z",
        },
        {
          id: "m2",
          user_id: "u1",
          course_id: "c1",
          name: "Slide chương 2",
          type: "pdf",
          status: "ready",
          storage_path: null,
          raw_text: null,
          pages: 20,
          word_count: null,
          error_message: null,
          uploaded_at: "2025-01-03T00:00:00.000Z",
        },
      ],
      lessons: [
        {
          id: "l1",
          user_id: "u1",
          course_id: "c1",
          material_id: "m1",
          title: "Giới hạn",
          summary: "…",
          estimated_minutes: 30,
          sections: null,
          source: "manual",
          created_at: "2025-01-01T00:00:00.000Z",
        },
        {
          id: "l2",
          user_id: "u1",
          course_id: "c1",
          material_id: "m1",
          title: "Đạo hàm",
          summary: "…",
          estimated_minutes: 25,
          sections: null,
          source: "manual",
          created_at: "2025-01-02T00:00:00.000Z",
        },
      ],
      flashcards: [
        flashcardRow({ id: "f1", lesson_id: "l1", due_at: "2025-01-07T00:00:00.000Z" }),
        flashcardRow({ id: "f2", lesson_id: "l1", due_at: "2025-01-20T00:00:00.000Z" }),
        flashcardRow({ id: "f3", lesson_id: "l2", due_at: "2025-01-06T00:00:00.000Z" }),
      ],
      quizzes: [
        {
          id: "q1",
          user_id: "u1",
          course_id: "c1",
          lesson_id: "l1",
          title: "Quiz giới hạn",
          questions: null,
          source: "manual",
          created_at: "2025-01-01T00:00:00.000Z",
        },
      ],
      quiz_attempts: [
        attemptRow({ id: "a1", score_pct: 40, completed_at: localNoon(1) }),
        attemptRow({ id: "a2", score_pct: 55, completed_at: localNoon(2) }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const detail = await provider.getCourse("c1");
    expect(detail.course.id).toBe("c1");
    expect(detail.materials.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(detail.lessons.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(detail.lessons[0].flashcardCount).toBe(2);
    expect(detail.lessons[0].quizId).toBe("q1");
    expect(detail.lessons[1].quizId).toBeUndefined();
    expect(detail.accuracyPct).toBe(48);
    expect(detail.dueCards).toBe(2);
  });

  it("getLesson reports flashcard count and quiz wiring; throws when missing", async () => {
    setTables({
      profiles: [profileRow],
      lessons: [
        {
          id: "l1",
          user_id: "u1",
          course_id: "c1",
          material_id: "m1",
          title: "Giới hạn",
          summary: "…",
          estimated_minutes: 30,
          sections: null,
          source: "manual",
          created_at: "2025-01-01T00:00:00.000Z",
        },
      ],
      flashcards: [
        flashcardRow({ id: "f1", lesson_id: "l1" }),
        flashcardRow({ id: "f2", lesson_id: "l1" }),
      ],
      quizzes: [
        {
          id: "q1",
          user_id: "u1",
          course_id: "c1",
          lesson_id: "l1",
          title: "Quiz giới hạn",
          questions: null,
          source: "manual",
          created_at: "2025-01-01T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();
    const lesson = await provider.getLesson("l1");
    expect(lesson.flashcardCount).toBe(2);
    expect(lesson.quizId).toBe("q1");
    await expect(provider.getLesson("nope")).rejects.toThrow("Lesson not found: nope");
  });

  it("getDueFlashcards returns only due cards, ordered by due_at, filterable by course", async () => {
    setTables({
      profiles: [profileRow],
      flashcards: [
        flashcardRow({ id: "f1", due_at: "2025-01-07T00:00:00.000Z", course_id: "c1" }),
        flashcardRow({ id: "f2", due_at: "2025-01-06T00:00:00.000Z", course_id: "c2" }),
        flashcardRow({ id: "f3", due_at: "2025-01-20T00:00:00.000Z", course_id: "c1" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    expect((await provider.getDueFlashcards()).map((f) => f.id)).toEqual(["f2", "f1"]);
    expect((await provider.getDueFlashcards("c1")).map((f) => f.id)).toEqual(["f1"]);
  });

  it("getQuiz passes the quiz through; throws when missing", async () => {
    setTables({
      profiles: [profileRow],
      quizzes: [
        {
          id: "q1",
          user_id: "u1",
          course_id: "c1",
          lesson_id: "l1",
          title: "Quiz giới hạn",
          questions: null,
          source: "manual",
          created_at: "2025-01-01T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();
    const quiz = await provider.getQuiz("q1");
    expect(quiz.id).toBe("q1");
    expect(quiz.title).toBe("Quiz giới hạn");
    await expect(provider.getQuiz("nope")).rejects.toThrow("Quiz not found: nope");
  });

  it("getTasks and getStudyPlan map and order rows", async () => {
    const taskRow = (overrides: Row): Row => ({
      id: "t1",
      user_id: "u1",
      course_id: null,
      title: "Nộp bài tập",
      deadline: "2025-01-10",
      priority: 2,
      difficulty: 3,
      estimated_minutes: 45,
      status: "pending",
      ...overrides,
    });
    const planRow = (overrides: Row): Row => ({
      id: "p1",
      user_id: "u1",
      course_id: "c1",
      activity: "quiz",
      title: "Làm bài tập Chương 3",
      date: "2025-01-07",
      planned_minutes: 90,
      status: "pending",
      ...overrides,
    });
    setTables({
      profiles: [profileRow],
      tasks: [
        taskRow({ id: "t1", deadline: "2025-01-10" }),
        taskRow({ id: "t2", deadline: "2025-01-09", status: "done" }),
        taskRow({ id: "t3", deadline: "2025-01-01" }),
      ],
      study_plan_entries: [
        planRow({ id: "p1", date: "2025-01-07" }),
        planRow({ id: "p2", date: "2025-01-06", status: "done", planned_minutes: 60 }),
      ],
    });
    const provider = createSupabaseDataProvider();
    expect((await provider.getTasks()).map((t) => t.id)).toEqual(["t3", "t2", "t1"]);
    const plan = await provider.getStudyPlan();
    expect(plan.map((p) => p.id)).toEqual(["p2", "p1"]);
    expect(plan[1].title).toBe("Làm bài tập Chương 3");
    expect(plan[1].plannedMinutes).toBe(90);
  });

  it("getMaterials orders by recency and filters by course", async () => {
    const materialRow = (overrides: Row): Row => ({
      id: "m1",
      user_id: "u1",
      course_id: "c1",
      name: "Slide chương 1",
      type: "pdf",
      status: "ready",
      storage_path: null,
      raw_text: null,
      pages: 12,
      word_count: null,
      error_message: null,
      uploaded_at: "2025-01-02T00:00:00.000Z",
      ...overrides,
    });
    setTables({
      profiles: [profileRow],
      materials: [
        materialRow({ id: "m1", course_id: "c1", uploaded_at: "2025-01-02T00:00:00.000Z" }),
        materialRow({ id: "m2", course_id: "c1", uploaded_at: "2025-01-03T00:00:00.000Z" }),
        materialRow({ id: "m3", course_id: "c2", uploaded_at: "2025-01-04T00:00:00.000Z" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    expect((await provider.getMaterials()).map((m) => m.id)).toEqual(["m3", "m2", "m1"]);
    expect((await provider.getMaterials("c2")).map((m) => m.id)).toEqual(["m3"]);
  });

  it("getReviewSuggestions surfaces the worst open gap from real rows", async () => {
    const gapRow = (overrides: Row): Row => ({
      id: "g1",
      user_id: "u1",
      course_id: "c1",
      topic: "Tích phân",
      accuracy_pct: 35,
      severity: "high",
      status: "open",
      last_seen_at: "2025-01-07T00:00:00.000Z",
      ...overrides,
    });
    setTables({
      profiles: [profileRow],
      courses: [courseRow({ id: "c1", name: "Toán giải tích" })],
      knowledge_gaps: [
        gapRow({ id: "g2", topic: "Hàm số", accuracy_pct: 60, severity: "medium" }),
        gapRow({ id: "g1", topic: "Tích phân", accuracy_pct: 35, severity: "high" }),
        gapRow({ id: "g3", topic: "Đạo hàm", accuracy_pct: 20, status: "mastered" }),
      ],
      flashcards: [
        flashcardRow({ id: "f1", course_id: "c1" }),
        flashcardRow({ id: "f2", course_id: "c1" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const suggestions = await provider.getReviewSuggestions();
    const gapSuggestion = suggestions.find((s) => s.kind === "gap");
    expect(gapSuggestion).toEqual({
      id: "g1",
      kind: "gap",
      values: { topic: "Tích phân", pct: 35, severity: "high", course: "Toán giải tích" },
      href: `/review/flashcards?course=c1&topic=${encodeURIComponent("Tích phân")}`,
    });
  });

  it("getReviewSuggestions surfaces due cards from real rows", async () => {
    setTables({
      profiles: [profileRow],
      courses: [
        courseRow({ id: "c1", name: "Toán giải tích" }),
        courseRow({ id: "c2", name: "Vật lý", created_at: "2025-01-02T00:00:00.000Z" }),
      ],
      knowledge_gaps: [],
      flashcards: [
        flashcardRow({ id: "f1", course_id: "c1" }),
        flashcardRow({ id: "f2", course_id: "c1" }),
        flashcardRow({ id: "f3", course_id: "c2", due_at: "2025-01-20T00:00:00.000Z" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const suggestions = await provider.getReviewSuggestions();
    expect(suggestions).toEqual([
      {
        id: "due-c1",
        kind: "due_cards",
        values: { count: 2, course: "Toán giải tích" },
        href: "/review/flashcards",
      },
    ]);
  });

  it("getReviewSuggestions suggests retaking a quiz whose latest attempt was weak", async () => {
    const quizRow = (id: string, title: string): Row => ({
      id,
      user_id: "u1",
      course_id: "c1",
      title,
      questions: null,
      source: "manual",
      created_at: "2025-01-01T00:00:00.000Z",
    });
    setTables({
      profiles: [profileRow],
      courses: [courseRow({ id: "c1", name: "Toán giải tích" })],
      quizzes: [quizRow("q1", "Quiz giới hạn"), quizRow("q2", "Quiz đạo hàm")],
      quiz_attempts: [
        attemptRow({ id: "a1", quiz_id: "q1", score_pct: 40, completed_at: localNoon(2) }),
        attemptRow({ id: "a2", quiz_id: "q2", score_pct: 90, completed_at: localNoon(1) }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const suggestions = await provider.getReviewSuggestions();
    expect(suggestions).toEqual([
      {
        id: "retake-q1",
        kind: "retake_quiz",
        values: { quizTitle: "Quiz giới hạn", pct: 40, course: "Toán giải tích" },
        href: "/quiz/q1",
      },
    ]);
  });

  it("getReviewSuggestions flags a quiz untouched for a week as stale", async () => {
    const quizRow: Row = {
      id: "q1",
      user_id: "u1",
      course_id: "c1",
      title: "Quiz giới hạn",
      questions: null,
      source: "manual",
      created_at: "2025-01-01T00:00:00.000Z",
    };
    setTables({
      profiles: [profileRow],
      courses: [courseRow({ id: "c1", name: "Toán giải tích" })],
      quizzes: [quizRow],
      // Latest (and only) attempt: Dec 30 2024 noon, 8 days before NOW.
      quiz_attempts: [attemptRow({ id: "a1", quiz_id: "q1", score_pct: 80, completed_at: localNoon(-6) })],
    });
    const provider = createSupabaseDataProvider();
    const suggestions = await provider.getReviewSuggestions();
    expect(suggestions).toEqual([
      {
        id: "stale-q1",
        kind: "stale",
        values: { quizTitle: "Quiz giới hạn", count: 8, course: "Toán giải tích" },
        href: "/quiz/q1",
      },
    ]);
  });

  it("getReviewSuggestions stays empty without real data", async () => {
    setTables({ profiles: [profileRow] });
    const provider = createSupabaseDataProvider();
    expect(await provider.getReviewSuggestions()).toEqual([]);
  });

  it("getProgress aggregates totals, weekly hours, trend order and course mastery", async () => {
    const sessionRow = (offset: number, minutes: number, kind?: string): Row => ({
      id: `s${offset}`,
      user_id: "u1",
      course_id: "c1",
      minutes,
      started_at: localNoon(offset),
      ...(kind ? { kind } : {}),
    });
    setTables({
      profiles: [profileRow],
      courses: [
        courseRow({ id: "c1", name: "Toán giải tích" }),
        courseRow({ id: "c2", name: "Vật lý", created_at: "2025-01-02T00:00:00.000Z" }),
      ],
      // Mon 30 + Tue 45 = 75 min this week; last week's sessions are filtered
      // out of the week totals but both lesson rows count all-time.
      study_sessions: [
        sessionRow(1, 30, "lesson"),
        sessionRow(2, 45),
        sessionRow(-3, 25, "lesson"),
        sessionRow(-6, 60),
      ],
      quiz_attempts: [
        // This week, newest first in the query result.
        attemptRow({ id: "a7", score_pct: 70, completed_at: localNoon(3) }),
        attemptRow({ id: "a6", score_pct: 65, completed_at: localNoon(2) }),
        attemptRow({ id: "a5", score_pct: 55, completed_at: localNoon(1) }),
        attemptRow({ id: "a4", score_pct: 80, completed_at: localNoon(0) }),
        attemptRow({ id: "a3", score_pct: 60, completed_at: localNoon(-1) }),
        attemptRow({ id: "a2", score_pct: 40, completed_at: localNoon(-2) }),
        attemptRow({ id: "a1", score_pct: 50, completed_at: localNoon(-3) }),
        attemptRow({ id: "a0", score_pct: 100, course_id: "c2", completed_at: localNoon(-8) }),
      ],
      knowledge_gaps: [
        {
          id: "g1",
          user_id: "u1",
          course_id: "c1",
          topic: "Tích phân",
          accuracy_pct: 35,
          severity: "high",
          status: "open",
          last_seen_at: "2025-01-07T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();
    const progress = await provider.getProgress();
    expect(progress.totals.hoursThisWeek).toBe(1.3);
    expect(progress.totals.sessionsThisWeek).toBe(2);
    expect(progress.totals.lessonsCompleted).toBe(2);
    expect(progress.totals.quizzesTaken).toBe(8);
    expect(progress.totals.accuracyPct).toBe(65);
    expect(progress.totals.cardsReviewed).toBe(0);
    expect(progress.weeklyHours[1].hours).toBe(0.5);
    expect(progress.weeklyHours[2].hours).toBe(0.8); // round1(45/60)
    // 6 most recent attempts, re-ordered oldest → newest.
    expect(progress.accuracyTrend.map((p) => p.pct)).toEqual([40, 60, 80, 55, 65, 70]);
    expect(progress.courseMastery.map((m) => [m.courseId, m.percent])).toEqual([
      ["c1", 60],
      ["c2", 100],
    ]);
    expect(progress.gaps[0].topic).toBe("Tích phân");
    expect(progress.recentSessions).toHaveLength(2);
  });

  it("getDashboard composites focus, deadlines, completion, streak and xp", async () => {
    const planRow = (overrides: Row): Row => ({
      id: "p1",
      user_id: "u1",
      course_id: "c1",
      activity: "quiz",
      title: "Làm bài tập Chương 3",
      date: "2025-01-07",
      planned_minutes: 90,
      status: "pending",
      ...overrides,
    });
    setTables({
      profiles: [profileRow],
      courses: [
        courseRow({ id: "c1" }),
        courseRow({ id: "c2", code: null, exam_date: null, created_at: "2025-01-02T00:00:00.000Z" }),
      ],
      tasks: [
        {
          id: "t1",
          user_id: "u1",
          course_id: "c1",
          title: "Nộp bài tập",
          deadline: "2025-01-10",
          priority: 2,
          difficulty: 3,
          estimated_minutes: 45,
          status: "pending",
        },
        {
          id: "t2",
          user_id: "u1",
          course_id: null,
          title: "Đã xong",
          deadline: "2025-01-09",
          priority: 1,
          difficulty: 1,
          estimated_minutes: 30,
          status: "done",
        },
        {
          id: "t3",
          user_id: "u1",
          course_id: null,
          title: "Quá hạn",
          deadline: "2025-01-01",
          priority: 1,
          difficulty: 1,
          estimated_minutes: 30,
          status: "pending",
        },
      ],
      study_plan_entries: [
        planRow({ id: "p1", date: "2025-01-06", status: "done", planned_minutes: 60, activity: "lesson" }),
        planRow({ id: "p2", date: "2025-01-07", planned_minutes: 90, activity: "quiz" }),
        planRow({ id: "p3", date: "2025-01-12", course_id: "c2", planned_minutes: 60 }),
      ],
      study_sessions: [
        { id: "s1", user_id: "u1", course_id: "c1", minutes: 30, started_at: localNoon(1) },
        { id: "s2", user_id: "u1", course_id: "c1", minutes: 45, started_at: localNoon(2) },
      ],
      flashcards: [
        flashcardRow({ id: "f1", due_at: "2025-01-07T00:00:00.000Z" }),
        flashcardRow({ id: "f2", due_at: "2025-01-06T00:00:00.000Z" }),
        flashcardRow({ id: "f3", due_at: "2025-01-20T00:00:00.000Z" }),
      ],
      quiz_attempts: [attemptRow({ id: "a1", score_pct: 40, completed_at: localNoon(2) })],
      xp_ledger: [
        { id: "x1", user_id: "u1", amount: 20, source: "quiz", description: "session:s1", awarded_at: localNoon(1) },
        { id: "x2", user_id: "u1", amount: 30, source: "flashcards", description: "session:s2", awarded_at: localNoon(2) },
      ],
    });
    const provider = createSupabaseDataProvider();
    const board = await provider.getDashboard();

    // Real scoring: the 7-day exam outranks 2 due cards, the task
    // and the plan entry.
    const primary = board.todayFocus.primary;
    expect(primary).toEqual({
      key: "examPrep",
      values: { target: "MATH201", count: 7 },
      href: "/courses/c1",
    });
    expect(board.todayFocus.alternatives.map((a) => a.key)).toEqual([
      "reviewDueCards",
      "nextTask",
      "plannedEntry",
    ]);
    expect(board.todayFocus.alternatives[0]).toMatchObject({
      values: { count: 2, course: "Toán giải tích" },
      href: "/review/flashcards?course=c1",
    });
    expect(board.todayFocus.alternatives[1]).toMatchObject({
      values: { taskTitle: "Nộp bài tập", count: 2, minutes: 45 },
    });
    expect(board.todayFocus.alternatives[2]).toMatchObject({
      values: { entryTitle: "Làm bài tập Chương 3", minutes: 90 },
    });

    expect(board.todayFocus.stats).toEqual([
      { key: "recentAccuracy", values: { pct: 40 }, warn: true },
      { key: "dueCards", values: { count: 2 } },
      { key: "nextExam", values: { code: "MATH201", count: 7 }, warn: true },
    ]);

    expect(board.deadlines).toHaveLength(2);
    expect(board.deadlines[0]).toMatchObject({ kind: "task", title: "Nộp bài tập", daysLeft: 2 });
    // Exam deadlines carry the code; the screen renders the title from the catalog.
    expect(board.deadlines[1]).toMatchObject({
      kind: "exam",
      courseCode: "MATH201",
      title: "Toán giải tích",
      daysLeft: 7,
    });

    expect(board.weeklyHours[1].hours).toBe(0.5);
    expect(board.weeklyHours[2].hours).toBe(0.8); // round1(45/60)

    expect(board.courseProgress.map((c) => [c.courseId, c.percent])).toEqual([
      ["c1", 50],
      ["c2", 0],
    ]);

    expect(board.completion).toEqual({ pct: 40, doneHours: 1, plannedHours: 2.5 });
    expect(board.streak).toEqual({ current: 2, longest: 2 });
    // Streak is derived from the session days (Jan 6 + 7, today is Jan 8 — the
    // run is alive through yesterday), not from the cached 3/7 columns.
    // Total XP is the ledger sum (20 + 30), not the cached 120 on the profile row.
    expect(board.xp).toEqual({ total: 50, thisWeek: 50 });
  });

  it("getDashboard leaves primary null with honest zeros for a fresh user", async () => {
    setTables({
      profiles: [{ ...profileRow, xp: 0, streak_current: 0, streak_longest: 0 }],
    });
    const provider = createSupabaseDataProvider();
    const board = await provider.getDashboard();

    expect(board.todayFocus.primary).toBeNull();
    expect(board.todayFocus.alternatives).toEqual([]);
    expect(board.todayFocus.stats).toEqual([
      { key: "recentAccuracyEmpty", values: {} },
      { key: "dueCards", values: { count: 0 } },
    ]);
    expect(board.deadlines).toEqual([]);
    expect(board.weeklyHours.every((d) => d.hours === 0)).toBe(true);
    expect(board.completion).toEqual({ pct: 0, doneHours: 0, plannedHours: 0 });
    expect(board.streak).toEqual({ current: 0, longest: 0 });
    expect(board.xp).toEqual({ total: 0, thisWeek: 0 });
  });

  it("getDashboard promotes a deadline task to primary when nothing outranks it", async () => {
    setTables({
      profiles: [profileRow],
      tasks: [
        {
          id: "t1",
          user_id: "u1",
          course_id: "c1",
          title: "Nộp bài tập",
          deadline: "2025-01-10",
          priority: 2,
          difficulty: 3,
          estimated_minutes: 45,
          status: "pending",
        },
      ],
      study_plan_entries: [
        {
          id: "p1",
          user_id: "u1",
          course_id: "c1",
          activity: "lesson",
          title: "Học bài",
          date: "2025-01-08",
          planned_minutes: 60,
          status: "pending",
        },
      ],
    });
    const provider = createSupabaseDataProvider();
    const board = await provider.getDashboard();

    expect(board.todayFocus.primary).toMatchObject({ key: "nextTask", values: { taskTitle: "Nộp bài tập", count: 2 } });
    expect(board.todayFocus.alternatives.map((a) => a.key)).toEqual(["plannedEntry"]);
  });

  it("getDashboard leads with the worst open gap (the outcome)", async () => {
    setTables({
      profiles: [profileRow],
      courses: [courseRow({ id: "c1", name: "Toán giải tích" })],
      flashcards: [
        flashcardRow({ id: "f1", course_id: "c1" }),
        flashcardRow({ id: "f2", course_id: "c1" }),
      ],
      knowledge_gaps: [
        {
          id: "g1",
          user_id: "u1",
          course_id: "c1",
          topic: "Tích phân",
          accuracy_pct: 35,
          severity: "high",
          status: "open",
          last_seen_at: "2025-01-07T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();
    const board = await provider.getDashboard();

    expect(board.todayFocus.primary).toEqual({
      key: "fixGap",
      values: { topic: "Tích phân", pct: 35, course: "Toán giải tích" },
      href: `/review/flashcards?course=c1&topic=${encodeURIComponent("Tích phân")}`,
    });
    expect(board.todayFocus.alternatives.map((a) => a.key)).toEqual(["examPrep", "reviewDueCards"]);
  });

  it("getDashboard counts plan entries on the week-start day and today", async () => {
    const planRow = (date: string): Row => ({
      id: `p-${date}`,
      user_id: "u1",
      course_id: "c1",
      activity: "lesson",
      title: "Học bài",
      date,
      planned_minutes: 60,
      status: "done",
    });
    setTables({
      profiles: [profileRow],
      study_plan_entries: [planRow("2025-01-05"), planRow("2025-01-08")],
    });
    const provider = createSupabaseDataProvider();
    const board = await provider.getDashboard();
    expect(board.completion.plannedHours).toBe(2);
    expect(board.completion.doneHours).toBe(2);
  });

  it("getProgress renders short MM-DD accuracy trend labels", async () => {
    setTables({
      profiles: [profileRow],
      quiz_attempts: [
        attemptRow({ id: "a1", score_pct: 70, completed_at: "2025-01-07T12:00:00.000Z" }),
      ],
    });
    const provider = createSupabaseDataProvider();
    const progress = await provider.getProgress();
    expect(progress.accuracyTrend[0].label).toMatch(/^\d{2}-\d{2}$/);
    // A user with no lesson sessions reads 0, not a crash.
    expect(progress.totals.lessonsCompleted).toBe(0);
  });
});

describe("createSupabaseDataProvider — writes", () => {
  it("createCourse inserts a course owned by the session user and returns it mapped", async () => {
    setTables({ profiles: [profileRow], courses: [] });
    const provider = createSupabaseDataProvider();
    const course = await provider.createCourse({
      name: "Vật lý 2",
      goal: "Hiểu điện từ",
      color: "primary",
      examDate: "2025-02-10",
    });
    const inserted = rowAt("courses", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.name).toBe("Vật lý 2");
    expect(inserted.exam_date).toBe("2025-02-10");
    expect(course.id).toBe(inserted.id);
    expect(course.name).toBe("Vật lý 2");
  });

  it("createMaterial inserts a pending manual material", async () => {
    setTables({ profiles: [profileRow], materials: [] });
    const provider = createSupabaseDataProvider();
    const material = await provider.createMaterial({
      courseId: "c1",
      name: "Slide Chương 5",
      type: "pdf",
      sizeBytes: 1024,
    });
    const inserted = rowAt("materials", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.course_id).toBe("c1");
    expect(inserted.status).toBe("pending");
    expect(material.name).toBe("Slide Chương 5");
  });

  it("createMaterial uploads the file to storage and fills extraction fields", async () => {
    setTables({ profiles: [profileRow], materials: [] });
    const provider = createSupabaseDataProvider();
    const material = await provider.createMaterial({
      courseId: "c1",
      name: "Giáo trình.pdf",
      type: "pdf",
      fileBytes: new Uint8Array([1, 2, 3, 4]),
      contentType: "application/pdf",
      text: "Nội dung trích xuất",
      pages: 2,
      wordCount: 3,
    });
    const uploads = state.storageUploads!;
    expect(uploads).toHaveLength(1);
    expect(uploads[0].path).toBe(`u1/${material.id}.pdf`);
    expect(uploads[0].contentType).toBe("application/pdf");
    expect(uploads[0].bytes).toBe(4);
    const inserted = rowAt("materials", 0);
    expect(inserted.status).toBe("pending");
    expect(inserted.storage_path).toBe(`u1/${material.id}.pdf`);
    expect(inserted.raw_text).toBe("Nội dung trích xuất");
    expect(inserted.pages).toBe(2);
    expect(inserted.word_count).toBe(3);
    expect(inserted.error_message).toBe(null);
  });

  it("createMaterial rolls back the row when storage upload fails", async () => {
    setTables({ profiles: [profileRow], materials: [] });
    state.storageError = "mock storage outage";
    const provider = createSupabaseDataProvider();
    await expect(
      provider.createMaterial({
        courseId: "c1",
        name: "Giáo trình.pdf",
        type: "pdf",
        fileBytes: new Uint8Array([1]),
        text: "x",
        pages: 1,
        wordCount: 1,
      }),
    ).rejects.toThrow("mock storage outage");
    expect((state.tables as Record<string, Row[]>).materials).toHaveLength(0);
  });

  it("createMaterial records an error row without uploading when extraction failed", async () => {
    setTables({ profiles: [profileRow], materials: [] });
    const provider = createSupabaseDataProvider();
    const material = await provider.createMaterial({
      courseId: "c1",
      name: "Hỏng.pdf",
      type: "pdf",
      fileBytes: new Uint8Array([9, 9]),
      extractionError: "parse_failed",
    });
    expect(state.storageUploads).toHaveLength(0);
    const inserted = rowAt("materials", 0);
    expect(inserted.status).toBe("error");
    expect(inserted.error_message).toBe("parse_failed");
    expect(inserted.raw_text).toBe(undefined);
    expect(material.status).toBe("error");
  });

  it("setTaskStatus flips the status of the matching task", async () => {
    setTables({ profiles: [profileRow], tasks: [taskRow({ status: "pending" })] });
    const provider = createSupabaseDataProvider();
    await provider.setTaskStatus("t1", "done");
    expect(rowAt("tasks", 0).status).toBe("done");
  });

  it("setPlanEntryStatus flips the status of the matching plan entry", async () => {
    setTables({ profiles: [profileRow], study_plan_entries: [planRow({ status: "pending" })] });
    const provider = createSupabaseDataProvider();
    await provider.setPlanEntryStatus("p1", "done");
    expect(rowAt("study_plan_entries", 0).status).toBe("done");
  });

  it("rateFlashcard applies SM-2 and persists the new srs fields", async () => {
    setTables({ profiles: [profileRow], flashcards: [flashcardRow({})] });
    const provider = createSupabaseDataProvider();
    await provider.rateFlashcard("f1", "good");
    const updated = rowAt("flashcards", 0);
    // reps 2 → 3, ease stays 2.5, interval 1 → 3 (SM-2)
    expect(updated.reps).toBe(3);
    expect(updated.ease).toBe(2.5);
    expect(updated.interval_days).toBe(3);
    // due_at = review date + interval, anchored at local midnight
    const due = new Date(String(updated.due_at));
    expect(due.getFullYear()).toBe(2025);
    expect(due.getMonth()).toBe(0);
    expect(due.getDate()).toBe(11);
  });

  it("rateFlashcard again resets interval and counts a lapse", async () => {
    setTables({ profiles: [profileRow], flashcards: [flashcardRow({})] });
    const provider = createSupabaseDataProvider();
    await provider.rateFlashcard("f1", "again");
    const updated = rowAt("flashcards", 0);
    expect(updated.interval_days).toBe(0);
    expect(updated.lapses).toBe(1);
    expect(new Date(String(updated.due_at)).getDate()).toBe(8);
  });
});

describe("createSupabaseDataProvider — material analysis", () => {
  const baseMaterial = (overrides: Row): Row => ({
    id: "m1",
    user_id: "u1",
    course_id: "c1",
    name: "Giáo trình chương 1",
    type: "pdf",
    status: "pending",
    storage_path: null,
    raw_text: "Nội dung chương 1",
    pages: 12,
    word_count: null,
    error_message: null,
    uploaded_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const analysisInput = {
    summary: "Chuỗi số và tiêu chuẩn hội tụ.",
    topics: ["Chuỗi số"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: ["chuỗi"],
    reviewQuestions: ["Chuỗi nào hội tụ?"],
  };

  it("upsertAnalysis inserts when the material has no analysis yet", async () => {
    setTables({ profiles: [profileRow], materials: [baseMaterial({})], material_analyses: [] });
    const provider = createSupabaseDataProvider();

    await provider.upsertAnalysis("m1", analysisInput);

    const inserted = rowAt("material_analyses", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.material_id).toBe("m1");
    expect(inserted.summary).toBe(analysisInput.summary);
    expect(inserted.topics).toEqual(["Chuỗi số"]);
    expect(inserted.key_concepts).toEqual(["Tiêu chuẩn so sánh"]);
    expect(inserted.keywords).toEqual(["chuỗi"]);
    expect(inserted.review_questions).toEqual(["Chuỗi nào hội tụ?"]);
    expect(typeof inserted.generated_at).toBe("string");
  });

  it("upsertAnalysis updates the existing row instead of inserting a second one", async () => {
    setTables({
      profiles: [profileRow],
      materials: [baseMaterial({})],
      material_analyses: [
        {
          id: "ma-existing",
          user_id: "u1",
          material_id: "m1",
          summary: "Bản cũ",
          topics: [],
          key_concepts: [],
          keywords: [],
          review_questions: [],
          generated_at: "2025-01-01T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();

    await provider.upsertAnalysis("m1", analysisInput);

    const all = (state.tables as Record<string, Row[]>).material_analyses;
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe("ma-existing");
    expect(all[0].summary).toBe(analysisInput.summary);
    expect(all[0].key_concepts).toEqual(["Tiêu chuẩn so sánh"]);
  });

  it("upsertAnalysis writes through a single upsert keyed on material_id, not select-then-insert", async () => {
    setTables({ profiles: [profileRow], materials: [baseMaterial({})], material_analyses: [] });
    const provider = createSupabaseDataProvider();

    await provider.upsertAnalysis("m1", analysisInput);

    // The 0003 unique index backs this: one upsert call on material_id closes
    // the concurrent-insert race that select-then-insert could not.
    expect(state.lastUpsert).toEqual({ table: "material_analyses", conflict: "material_id" });
    expect((state.tables as Record<string, Row[]>).material_analyses).toHaveLength(1);
  });

  it("updateMaterialStatus writes the status and the error message", async () => {
    setTables({ profiles: [profileRow], materials: [baseMaterial({})] });
    const provider = createSupabaseDataProvider();

    await provider.updateMaterialStatus("m1", "error", "AI provider returned 500: boom");
    expect(rowAt("materials", 0).status).toBe("error");
    expect(rowAt("materials", 0).error_message).toBe("AI provider returned 500: boom");
  });

  it("updateMaterialStatus clears the error message when none is given", async () => {
    setTables({ profiles: [profileRow], materials: [baseMaterial({ error_message: "cũ" })] });
    const provider = createSupabaseDataProvider();

    await provider.updateMaterialStatus("m1", "analyzed");
    expect(rowAt("materials", 0).status).toBe("analyzed");
    expect(rowAt("materials", 0).error_message).toBeNull();
  });

  it("getMaterialAnalyses maps rows and filters by course", async () => {
    setTables({
      profiles: [profileRow],
      materials: [
        baseMaterial({ id: "m1", course_id: "c1" }),
        baseMaterial({ id: "m2", course_id: "c2" }),
      ],
      material_analyses: [
        {
          id: "ma1",
          user_id: "u1",
          material_id: "m1",
          summary: "Phân tích m1",
          topics: ["T"],
          key_concepts: ["K"],
          keywords: ["k"],
          review_questions: ["Q"],
          generated_at: "2025-01-02T00:00:00.000Z",
        },
        {
          id: "ma2",
          user_id: "u1",
          material_id: "m2",
          summary: "Phân tích m2",
          topics: [],
          key_concepts: [],
          keywords: [],
          review_questions: [],
          generated_at: "2025-01-03T00:00:00.000Z",
        },
      ],
    });
    const provider = createSupabaseDataProvider();

    const all = await provider.getMaterialAnalyses();
    expect(all.map((a) => a.materialId)).toEqual(["m1", "m2"]);
    expect(all[0]).toMatchObject({
      id: "ma1",
      materialId: "m1",
      summary: "Phân tích m1",
      topics: ["T"],
      keyConcepts: ["K"],
      reviewQuestions: ["Q"],
      generatedAt: "2025-01-02T00:00:00.000Z",
    });

    const onlyC1 = await provider.getMaterialAnalyses("c1");
    expect(onlyC1.map((a) => a.materialId)).toEqual(["m1"]);
  });

  it("getMaterialAnalysisInput returns course, name and raw text for one material", async () => {
    setTables({ profiles: [profileRow], materials: [baseMaterial({})] });
    const provider = createSupabaseDataProvider();

    const input = await provider.getMaterialAnalysisInput("m1");
    expect(input).toEqual({ courseId: "c1", name: "Giáo trình chương 1", rawText: "Nội dung chương 1" });

    expect(await provider.getMaterialAnalysisInput("missing")).toBeNull();
  });
});

describe("createSupabaseDataProvider — lesson writes", () => {
  const materialRow = (overrides: Row): Row => ({
    id: "m1",
    user_id: "u1",
    course_id: "c1",
    name: "Giáo trình chương 1",
    type: "pdf",
    status: "analyzed",
    storage_path: null,
    raw_text: "Nội dung",
    pages: 10,
    word_count: null,
    error_message: null,
    uploaded_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const lessonRow = (overrides: Row): Row => ({
    id: "l1",
    user_id: "u1",
    course_id: "c1",
    material_id: "m1",
    title: "Tiêu đề cũ",
    summary: "Tóm tắt cũ",
    estimated_minutes: 20,
    sections: [{ heading: "H", paragraphs: ["P"], keyPoints: ["K"] }],
    source: "ai",
    created_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const lessonResult = {
    title: "Chuỗi số",
    summary: "Bài học về chuỗi số.",
    estimatedMinutes: 30,
    sections: [{ heading: "Khái niệm", paragraphs: ["Định nghĩa chuỗi."], keyPoints: ["Hội tụ"] }],
  };

  it("createLesson inserts an ai lesson under the material's course and returns it", async () => {
    setTables({ profiles: [profileRow], materials: [materialRow({})], lessons: [] });
    const provider = createSupabaseDataProvider();

    const lesson = await provider.createLesson("m1", lessonResult);

    const inserted = rowAt("lessons", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.course_id).toBe("c1");
    expect(inserted.material_id).toBe("m1");
    expect(inserted.source).toBe("ai");
    expect(inserted.title).toBe("Chuỗi số");
    expect(inserted.estimated_minutes).toBe(30);
    expect(lesson.flashcardCount).toBe(0);
    expect(lesson.quizId).toBeUndefined();
  });

  it("updateLesson rewrites the content and sets the given source", async () => {
    setTables({ profiles: [profileRow], materials: [materialRow({})], lessons: [lessonRow({})] });
    const provider = createSupabaseDataProvider();

    await provider.updateLesson("l1", lessonResult, "ai_edited");

    const row = rowAt("lessons", 0);
    expect(row.title).toBe("Chuỗi số");
    expect(row.summary).toBe("Bài học về chuỗi số.");
    expect(row.estimated_minutes).toBe(30);
    expect(row.source).toBe("ai_edited");
  });

  it("getLessonForMaterial returns the lesson with its extras, or null", async () => {
    setTables({
      profiles: [profileRow],
      materials: [materialRow({})],
      lessons: [lessonRow({})],
      flashcards: [{ id: "f1", lesson_id: "l1" }],
      quizzes: [{ id: "q1", lesson_id: "l1" }],
    });
    const provider = createSupabaseDataProvider();

    const lesson = await provider.getLessonForMaterial("m1");
    expect(lesson).toMatchObject({ id: "l1", materialId: "m1", flashcardCount: 1, quizId: "q1" });

    expect(await provider.getLessonForMaterial("missing")).toBeNull();
  });
});

describe("createSupabaseDataProvider — flashcard writes", () => {
  const lessonRow = (overrides: Row): Row => ({
    id: "l1",
    user_id: "u1",
    course_id: "c1",
    material_id: "m1",
    title: "Chuỗi số",
    summary: "Tóm tắt",
    estimated_minutes: 25,
    sections: [{ heading: "H", paragraphs: ["P"], keyPoints: ["K"] }],
    source: "ai",
    created_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const cardRow = (overrides: Row): Row => ({
    id: "f1",
    user_id: "u1",
    course_id: "c1",
    lesson_id: "l1",
    front: "Mặt trước",
    back: "Mặt sau",
    topic: "Khái niệm",
    tags: [],
    source: "ai",
    ease: 2.5,
    interval_days: 0,
    due_at: "2025-01-08T00:00:00.000Z",
    reps: 0,
    lapses: 0,
    ...overrides,
  });

  const cards = [
    { front: "Chuỗi hình học hội tụ khi nào?", back: "Khi |q| < 1.", topic: "Chuỗi hình học" },
    { front: "Tiêu chuẩn so sánh?", back: "So với chuỗi p.", topic: "" },
  ];

  it("getLessonFlashcards returns the cards of one lesson only", async () => {
    setTables({
      profiles: [profileRow],
      lessons: [lessonRow({})],
      flashcards: [cardRow({}), cardRow({ id: "f2", lesson_id: "l2" })],
    });
    const provider = createSupabaseDataProvider();

    const cards = await provider.getLessonFlashcards("l1");
    expect(cards.map((c) => c.id)).toEqual(["f1"]);
    expect(cards[0]).toMatchObject({ front: "Mặt trước", back: "Mặt sau", topic: "Khái niệm" });
  });

  it("createFlashcards bulk-inserts ai cards under the lesson's course", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], flashcards: [] });
    const provider = createSupabaseDataProvider();

    await provider.createFlashcards("l1", cards);

    const all = (state.tables as Record<string, Row[]>).flashcards;
    expect(all).toHaveLength(2);
    expect(all[0].user_id).toBe("u1");
    expect(all[0].course_id).toBe("c1");
    expect(all[0].lesson_id).toBe("l1");
    expect(all[0].source).toBe("ai");
    expect(all[1].front).toBe("Tiêu chuẩn so sánh?");
    expect(all[1].topic).toBe("");
  });

  it("updateFlashcard rewrites fields and flips an ai card to ai_edited", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], flashcards: [cardRow({})] });
    const provider = createSupabaseDataProvider();

    await provider.updateFlashcard("f1", { front: "Trước mới", back: "Sau mới", topic: "Mới" });

    const row = rowAt("flashcards", 0);
    expect(row.front).toBe("Trước mới");
    expect(row.back).toBe("Sau mới");
    expect(row.topic).toBe("Mới");
    expect(row.source).toBe("ai_edited");
  });

  it("updateFlashcard keeps the manual source on a manual card", async () => {
    setTables({
      profiles: [profileRow],
      lessons: [lessonRow({})],
      flashcards: [cardRow({ source: "manual" })],
    });
    const provider = createSupabaseDataProvider();

    await provider.updateFlashcard("f1", { front: "Trước mới", back: "Sau mới", topic: "Mới" });

    expect(rowAt("flashcards", 0).source).toBe("manual");
  });

  it("deleteFlashcard removes exactly that row", async () => {
    setTables({
      profiles: [profileRow],
      lessons: [lessonRow({})],
      flashcards: [cardRow({}), cardRow({ id: "f2", front: "Giữ lại" })],
    });
    const provider = createSupabaseDataProvider();

    await provider.deleteFlashcard("f1");

    const all = (state.tables as Record<string, Row[]>).flashcards;
    expect(all.map((c) => c.id)).toEqual(["f2"]);
  });

  it("deleteAiFlashcardsByLesson removes only unedited ai cards of that lesson", async () => {
    setTables({
      profiles: [profileRow],
      lessons: [lessonRow({})],
      flashcards: [
        cardRow({}),
        cardRow({ id: "f2", source: "ai_edited" }),
        cardRow({ id: "f3", source: "manual" }),
        cardRow({ id: "f4", lesson_id: "l2" }),
      ],
    });
    const provider = createSupabaseDataProvider();

    await provider.deleteAiFlashcardsByLesson("l1");

    const all = (state.tables as Record<string, Row[]>).flashcards;
    expect(all.map((c) => c.id)).toEqual(["f2", "f3", "f4"]);
  });
});

describe("createSupabaseDataProvider — quiz writes", () => {
  const lessonRow = (overrides: Row): Row => ({
    id: "l1",
    user_id: "u1",
    course_id: "c1",
    material_id: "m1",
    title: "Chuỗi số",
    summary: "Tóm tắt",
    estimated_minutes: 25,
    sections: [{ heading: "H", paragraphs: ["P"], keyPoints: ["K"] }],
    source: "ai",
    created_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const quizRow = (overrides: Row): Row => ({
    id: "q1",
    user_id: "u1",
    course_id: "c1",
    lesson_id: "l1",
    title: "Quiz cũ",
    questions: [{ id: "qa", type: "mcq", prompt: "P?", options: ["a", "b"], answerIndex: 0, explanation: "e", topic: "t" }],
    source: "ai",
    created_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  });

  const quizResult: QuizResult = {
    title: "Kiểm tra chuỗi số",
    questions: [
      { type: "mcq", prompt: "Chuỗi hình học hội tụ khi nào?", options: ["|q| < 1", "q > 0"], answerIndex: 0, explanation: "Định nghĩa.", topic: "Chuỗi hình học" },
      { type: "true_false", prompt: "Chuỗi p hội tụ với p > 1.", answer: true, explanation: "Tiêu chuẩn.", topic: "Tiêu chuẩn" },
      { type: "fill", prompt: "1 + 1 = ___", acceptedAnswers: ["2"], explanation: "Cộng.", topic: "Cơ bản" },
    ],
  };

  it("createQuiz assigns ids, inserts an ai quiz under the lesson's course and returns it", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], quizzes: [] });
    const provider = createSupabaseDataProvider();

    const quiz = await provider.createQuiz("l1", quizResult);

    const inserted = rowAt("quizzes", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.course_id).toBe("c1");
    expect(inserted.lesson_id).toBe("l1");
    expect(inserted.source).toBe("ai");
    expect(inserted.title).toBe("Kiểm tra chuỗi số");
    expect(quiz.questions).toHaveLength(3);
    expect(quiz.questions.every((q) => typeof q.id === "string" && q.id.length > 0)).toBe(true);
  });

  it("updateQuiz rewrites the questions and sets the given source", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], quizzes: [quizRow({})] });
    const provider = createSupabaseDataProvider();

    const nextQuestions: QuizQuestion[] = [
      { id: "qb", type: "mcq", prompt: "Mới?", options: ["đúng", "sai"], answerIndex: 1, explanation: "e", topic: "t" },
    ];

    await provider.updateQuiz("q1", nextQuestions, "ai_edited");

    const row = rowAt("quizzes", 0);
    expect(row.source).toBe("ai_edited");
    expect((row.questions as Row[])[0].prompt).toBe("Mới?");
  });

  it("getQuizForLesson returns the quiz of the lesson, or null", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], quizzes: [quizRow({})] });
    const provider = createSupabaseDataProvider();

    const quiz = await provider.getQuizForLesson("l1");
    expect(quiz).toMatchObject({ id: "q1", title: "Quiz cũ" });

    expect(await provider.getQuizForLesson("missing")).toBeNull();
  });

  it("insertQuizAttempt writes an append-only attempt row and returns it mapped", async () => {
    setTables({ profiles: [profileRow], lessons: [lessonRow({})], quizzes: [quizRow({})], quiz_attempts: [] });
    const provider = createSupabaseDataProvider();

    const attempt = await provider.insertQuizAttempt({
      quizId: "q1",
      courseId: "c1",
      scorePct: 67,
      correctCount: 2,
      totalCount: 3,
      perQuestion: [
        { questionId: "qa", given: "0", correct: true },
        { questionId: "qb", given: "1", correct: false },
        { questionId: "qc", given: "2", correct: true },
      ],
    });

    const inserted = rowAt("quiz_attempts", 0);
    expect(inserted.user_id).toBe("u1");
    expect(inserted.quiz_id).toBe("q1");
    expect(inserted.course_id).toBe("c1");
    expect(inserted.score_pct).toBe(67);
    expect(inserted.correct_count).toBe(2);
    expect(inserted.total_count).toBe(3);
    expect(attempt.scorePct).toBe(67);
    expect(attempt.perQuestion).toHaveLength(3);
  });
});

describe("createSupabaseDataProvider — knowledge gaps", () => {
  const gapRow = (overrides: Row): Row => ({
    id: "g1",
    user_id: "u1",
    course_id: "c1",
    topic: "Tích phân",
    accuracy_pct: 35,
    severity: "high",
    status: "open",
    last_seen_at: "2025-01-05T00:00:00.000Z",
    ...overrides,
  });

  const attemptWith = (perQuestion: Row[], overrides: Row = {}): Row =>
    attemptRow({ id: "a1", per_question: perQuestion, ...overrides });

  it("inserts open gaps from wrong answers, skipping empty/missing topics and other courses", async () => {
    setTables({
      quiz_attempts: [
        attemptWith([
          { questionId: "qa", given: "1", correct: false, topic: "Tích phân" },
          { questionId: "qb", given: "", correct: false, topic: "   " },
          { questionId: "qc", given: "2", correct: false }, // legacy: no topic
        ]),
        attemptRow({
          id: "a2",
          course_id: "c2",
          per_question: [{ questionId: "qz", given: "1", correct: false, topic: "Khác" }],
        }),
      ],
      knowledge_gaps: [],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    const gaps = (state.tables as Record<string, Row[]>).knowledge_gaps;
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      user_id: "u1",
      course_id: "c1",
      topic: "Tích phân",
      accuracy_pct: 0,
      severity: "high",
      status: "open",
      last_seen_at: localNoon(2),
    });
  });

  it("auto-closes an open gap that recovered, keeping the row and updating its evidence", async () => {
    setTables({
      quiz_attempts: [
        attemptWith([
          { questionId: "qa", given: "0", correct: true, topic: "Tích phân" },
          { questionId: "qb", given: "0", correct: true, topic: "Tích phân" },
        ]),
      ],
      knowledge_gaps: [gapRow({ accuracy_pct: 35 })],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    const gaps = (state.tables as Record<string, Row[]>).knowledge_gaps;
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      topic: "Tích phân",
      accuracy_pct: 100,
      severity: "low",
      status: "mastered",
      last_seen_at: localNoon(2),
    });
  });

  it("reopens a mastered gap whose accuracy fell below the threshold", async () => {
    setTables({
      quiz_attempts: [
        attemptWith([{ questionId: "qa", given: "1", correct: false, topic: "Tích phân" }]),
      ],
      knowledge_gaps: [gapRow({ accuracy_pct: 90, severity: "low", status: "mastered" })],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    expect(rowAt("knowledge_gaps", 0)).toMatchObject({
      accuracy_pct: 0,
      severity: "high",
      status: "open",
    });
  });

  it("creates no row for a passing topic that has no gap yet", async () => {
    setTables({
      quiz_attempts: [
        attemptWith([
          { questionId: "qa", given: "0", correct: true, topic: "Đạo hàm" },
          { questionId: "qb", given: "0", correct: true, topic: "Đạo hàm" },
        ]),
      ],
      knowledge_gaps: [],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    expect((state.tables as Record<string, Row[]>).knowledge_gaps).toHaveLength(0);
  });

  it("windows the most recent 20 answers per topic", async () => {
    const wrong = Array.from({ length: 20 }, (_, i) => ({
      questionId: `q${i}`,
      given: "1",
      correct: false,
      topic: "Tích phân",
    }));
    setTables({
      quiz_attempts: [
        attemptWith(wrong, { completed_at: localNoon(1) }),
        attemptWith(
          [{ questionId: "qz", given: "0", correct: true, topic: "Tích phân" }],
          { id: "a2", completed_at: localNoon(2) },
        ),
      ],
      knowledge_gaps: [],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    // 21 answers, window keeps the newest 20: 1 correct + 19 wrong.
    expect(rowAt("knowledge_gaps", 0)).toMatchObject({
      accuracy_pct: 5,
      status: "open",
      last_seen_at: localNoon(2),
    });
  });

  it("writes nothing when no attempt carries topics", async () => {
    setTables({
      quiz_attempts: [attemptWith([{ questionId: "qa", given: "1", correct: false }])],
      knowledge_gaps: [],
    });
    const provider = createSupabaseDataProvider();

    await provider.recomputeGaps("c1");

    expect((state.tables as Record<string, Row[]>).knowledge_gaps).toHaveLength(0);
  });

  it("getKnowledgeGaps maps every status worst-accuracy-first, filterable by course", async () => {
    setTables({
      knowledge_gaps: [
        gapRow({ id: "g1", accuracy_pct: 35 }),
        gapRow({ id: "g2", topic: "Đạo hàm", accuracy_pct: 62, severity: "low" }),
        gapRow({ id: "g3", accuracy_pct: 80, severity: "low", status: "mastered" }),
        gapRow({ id: "g4", course_id: "c2", accuracy_pct: 10 }),
      ],
    });
    const provider = createSupabaseDataProvider();

    const gaps = await provider.getKnowledgeGaps();
    expect(gaps.map((gap) => [gap.id, gap.status])).toEqual([
      ["g4", "open"],
      ["g1", "open"],
      ["g2", "open"],
      ["g3", "mastered"],
    ]);

    const onlyC1 = await provider.getKnowledgeGaps("c1");
    expect(onlyC1.map((gap) => gap.id)).toEqual(["g1", "g2", "g3"]);
  });

  it("getGap returns the mapped gap or null when missing", async () => {
    setTables({ knowledge_gaps: [gapRow({})] });
    const provider = createSupabaseDataProvider();

    expect(await provider.getGap("g1")).toMatchObject({ id: "g1", topic: "Tích phân" });
    expect(await provider.getGap("missing")).toBeNull();
  });

  it("setGapStatus flips the status of the matching gap", async () => {
    setTables({ knowledge_gaps: [gapRow({ status: "open" })] });
    const provider = createSupabaseDataProvider();

    await provider.setGapStatus("g1", "mastered");
    expect(rowAt("knowledge_gaps", 0).status).toBe("mastered");

    await provider.setGapStatus("g1", "open");
    expect(rowAt("knowledge_gaps", 0).status).toBe("open");
  });

  it("recordStudySession inserts an append-only session with derived started_at", async () => {
    setTables({ study_sessions: [] });
    const provider = createSupabaseDataProvider();

    await provider.recordStudySession({ kind: "quiz", elapsedMs: 90 * 60_000 + 20_000, courseId: "c1" });

    const row = rowAt("study_sessions", 0);
    expect(row.user_id).toBe("u1");
    expect(row.course_id).toBe("c1");
    expect(row.kind).toBe("quiz");
    expect(row.minutes).toBe(90);
    expect(new Date(String(row.started_at)).getTime()).toBe(NOW.getTime() - 90 * 60_000);
  });

  it("recordStudySession clamps minutes to 1–120 and allows no course", async () => {
    setTables({ study_sessions: [] });
    const provider = createSupabaseDataProvider();

    await provider.recordStudySession({ kind: "review", elapsedMs: 5_000 }); // rounds to 0 -> 1
    await provider.recordStudySession({ kind: "review", elapsedMs: 5 * 60_000 });
    await provider.recordStudySession({ kind: "flashcards", elapsedMs: 500 * 60_000 }); // -> 120

    const rows = (state.tables as Record<string, Row[]>).study_sessions;
    expect(rows.map((r) => r.minutes)).toEqual([1, 5, 120]);
    expect(rows[0].course_id).toBeNull();
  });
});

describe("createSupabaseDataProvider — gamification (XP award + profile)", () => {
  const ledgerRow = (overrides: Row): Row => ({
    id: "x1",
    user_id: "u1",
    amount: 20,
    source: "quiz",
    description: "session:s1",
    awarded_at: localNoon(1),
    ...overrides,
  });

  it("recordStudySession returns the recorded session with its generated id", async () => {
    setTables({ profiles: [profileRow], study_sessions: [] });
    const provider = createSupabaseDataProvider();

    const session = await provider.recordStudySession({
      kind: "quiz",
      elapsedMs: 10 * 60_000,
      courseId: "c1",
    });

    const row = rowAt("study_sessions", 0);
    expect(session.id).toBe(row.id);
    expect(session.kind).toBe("quiz");
    expect(session.courseId).toBe("c1");
    expect(session.minutes).toBe(10);
    expect(session.startedAt).toBe(String(row.started_at));
  });

  it("awardXp appends one ledger row with the rule amount and the event key", async () => {
    setTables({ profiles: [profileRow], study_sessions: [], xp_ledger: [] });
    const provider = createSupabaseDataProvider();

    await provider.awardXp({ source: "quiz", eventKey: "session:s1" });

    const row = rowAt("xp_ledger", 0);
    expect(row.user_id).toBe("u1");
    expect(row.amount).toBe(20);
    expect(row.source).toBe("quiz");
    expect(row.description).toBe("session:s1");
  });

  it("awardXp is a no-op for an event it already awarded (the table has no unique constraint)", async () => {
    setTables({ profiles: [profileRow], study_sessions: [], xp_ledger: [] });
    const provider = createSupabaseDataProvider();

    await provider.awardXp({ source: "review", eventKey: "session:s1" });
    await provider.awardXp({ source: "review", eventKey: "session:s1" });

    expect((state.tables as Record<string, Row[]>).xp_ledger).toHaveLength(1);
  });

  it("awardXp keys the guard on source + eventKey, so another kind or event still awards", async () => {
    setTables({ profiles: [profileRow], study_sessions: [], xp_ledger: [] });
    const provider = createSupabaseDataProvider();

    await provider.awardXp({ source: "review", eventKey: "session:s1" });
    await provider.awardXp({ source: "quiz", eventKey: "session:s1" });
    await provider.awardXp({ source: "review", eventKey: "session:s2" });

    expect((state.tables as Record<string, Row[]>).xp_ledger).toHaveLength(3);
  });

  it("awardXp refreshes the profile cache from the ledger and the session days", async () => {
    setTables({
      // The cached columns are stale: xp 120, streak 3/7 from an older sync.
      profiles: [profileRow],
      study_sessions: [
        { id: "s2", user_id: "u1", course_id: "c1", kind: "review", minutes: 30, started_at: localNoon(2) },
        { id: "s1", user_id: "u1", course_id: "c1", kind: "quiz", minutes: 30, started_at: localNoon(3) },
      ],
      xp_ledger: [],
    });
    const provider = createSupabaseDataProvider();

    await provider.awardXp({ source: "quiz", eventKey: "session:s1" });

    const updated = rowAt("profiles", 0);
    expect(updated.xp).toBe(20);
    // Consecutive days yesterday + today: current 2, longest 2.
    expect(updated.streak_current).toBe(2);
    expect(updated.streak_longest).toBe(2);
    expect(updated.last_active_date).toBe("2025-01-08");
  });

  it("getProfile reads total XP from the ledger sum, not the cached column", async () => {
    setTables({
      profiles: [profileRow], // cached xp 120
      xp_ledger: [
        ledgerRow({ id: "x1", amount: 20, awarded_at: localNoon(1) }),
        ledgerRow({
          id: "x2",
          amount: 10,
          source: "lesson",
          description: "session:s2",
          awarded_at: localNoon(-2),
        }),
      ],
    });
    const provider = createSupabaseDataProvider();

    const profile = await provider.getProfile();

    expect(profile.xp).toBe(30);
    // Only the Monday 2025-01-06 row falls inside the week (Sunday 2025-01-05).
    expect(profile.xpThisWeek).toBe(20);
    // No sessions recorded: the streak reads 0 even though the cache says 3/7.
    expect(profile.streakCurrent).toBe(0);
    expect(profile.streakLongest).toBe(0);
    expect(profile.lastActiveDate).toBe("");
  });

  it("getProfile derives the streak from the session days, not the cached columns", async () => {
    setTables({
      profiles: [profileRow], // cached streak 3/7, last_active_date 2025-01-08
      study_sessions: [
        { id: "s1", user_id: "u1", course_id: "c1", kind: "quiz", minutes: 30, started_at: localNoon(-3) },
        { id: "s2", user_id: "u1", course_id: "c1", kind: "review", minutes: 30, started_at: localNoon(-4) },
        { id: "s3", user_id: "u1", course_id: "c1", kind: "review", minutes: 30, started_at: localNoon(-5) },
      ],
      xp_ledger: [],
    });
    const provider = createSupabaseDataProvider();

    const profile = await provider.getProfile();

    // The last session was Jan 2 (localNoon(-3)) — six days before "today"
    // (Jan 8): the current run is broken, the longest was 3 (Dec 31 + Jan 1 + 2).
    // The cached 3/7 is ignored.
    expect(profile.streakCurrent).toBe(0);
    expect(profile.streakLongest).toBe(3);
    expect(profile.lastActiveDate).toBe("2025-01-02");
  });

  it("getProfile keeps a run that ended yesterday alive", async () => {
    setTables({
      profiles: [profileRow],
      study_sessions: [
        { id: "s1", user_id: "u1", course_id: "c1", kind: "review", minutes: 30, started_at: localNoon(2) },
      ],
      xp_ledger: [],
    });
    const provider = createSupabaseDataProvider();

    const profile = await provider.getProfile();

    // localNoon(2) is Jan 7, yesterday: the run is alive at 1.
    expect(profile.streakCurrent).toBe(1);
    expect(profile.streakLongest).toBe(1);
    expect(profile.lastActiveDate).toBe("2025-01-07");
  });

  it("getDashboard reports the ledger sum as total XP", async () => {
    setTables({
      profiles: [profileRow],
      xp_ledger: [
        ledgerRow({ id: "x1", amount: 20, awarded_at: localNoon(1) }),
        ledgerRow({
          id: "x2",
          amount: 10,
          source: "lesson",
          description: "session:s2",
          awarded_at: localNoon(-2),
        }),
      ],
    });
    const provider = createSupabaseDataProvider();

    const board = await provider.getDashboard();

    expect(board.xp).toEqual({ total: 30, thisWeek: 20 });
  });

  it("getAchievements derives unlock dates from the recorded rows", async () => {
    setTables({
      profiles: [profileRow],
      study_sessions: [
        { id: "s1", user_id: "u1", course_id: "c1", kind: "quiz", minutes: 30, started_at: localNoon(3) },
      ],
      quiz_attempts: [attemptRow({ id: "a1", completed_at: localNoon(3) })],
      xp_ledger: [ledgerRow({ id: "x1", amount: 20, awarded_at: localNoon(3) })],
    });
    const provider = createSupabaseDataProvider();

    const achievements = await provider.getAchievements();

    expect(achievements.find((a) => a.id === "first-session")?.unlockedAt).toBe(localNoon(3));
    expect(achievements.find((a) => a.id === "first-quiz")?.unlockedAt).toBe(localNoon(3));
    expect(achievements.find((a) => a.id === "streak-3")?.unlockedAt).toBeNull();
    expect(achievements.find((a) => a.id === "quiz-10")?.unlockedAt).toBeNull();
  });
});
