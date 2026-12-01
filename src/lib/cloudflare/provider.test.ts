// Behavioral tests for the D1 provider, running its real SQL through the real
// D1Client into an in-memory SQLite database seeded from cloudflare/d1/schema.sql.
// Every method family carries at least one cross-user case: the provider's
// code-side scoping is the RLS replacement, so "user A never sees or touches
// user B's rows" is asserted here per family and again exhaustively by the
// Task 7 isolation suite.
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import {
  XP_PER_SESSION_KIND,
  dayIsoOf,
  deriveAchievements,
  startOfLocalWeek,
} from "../gamification";
import { DOWNLOAD_CREDITS_CAP } from "../library-wallet";
import type { DataProvider } from "../data-provider";
import type { TutorConversationTurn } from "../types";
import { D1Client } from "./d1-client";
import { createD1DataProvider } from "./provider";
import { createTestDb, sqliteTransport } from "./sqlite-testing";

const USER_A = "user-a";
const USER_B = "user-b";

type UploadFn = (storagePath: string, fileBytes: Uint8Array, contentType: string) => Promise<void>;

let db: Database.Database;
let uploadMaterialFile: Mock<UploadFn>;

function client() {
  return new D1Client(
    { accountId: "test-account", databaseId: "test-db", apiToken: "test-token" },
    sqliteTransport(db),
  );
}

function providerFor(
  userId: string,
  displayName: string,
  options?: {
    client?: D1Client;
    now?: () => Date;
    deleteLibraryOriginal?: (key: string) => Promise<void>;
    resolveUser?: () => Promise<{ userId: string; displayName: string }>;
    readLibraryPreview?: (key: string) => Promise<ReadableStream<Uint8Array> | null>;
    createPresignedGetUrl?: (request: {
      storagePath: string;
      mode: "inline" | "attachment";
      filename: string;
      expiresInSeconds: number;
    }) => Promise<string>;
  },
) {
  return createD1DataProvider({
    client: options?.client ?? client(),
    resolveUser: options?.resolveUser ?? (async () => ({ userId, displayName })),
    readLibraryPreview: options?.readLibraryPreview,
    deleteLibraryOriginal: options?.deleteLibraryOriginal,
    uploadMaterialFile,
    privateStorage: {
      begin: async (_path, contentType) => contentType,
      upload: (path, contentType, bytes) => uploadMaterialFile(path, bytes, contentType),
      abort: async () => {},
      delete: async () => {},
      size: async () => null,
    },
    now: options?.now,
    createPresignedGetUrl: options?.createPresignedGetUrl,
  });
}

let asA: ReturnType<typeof createD1DataProvider>;
let asB: ReturnType<typeof createD1DataProvider>;

beforeEach(() => {
  db = createTestDb();
  uploadMaterialFile = vi.fn<UploadFn>(async () => {});
  asA = providerFor(USER_A, "Alice");
  asB = providerFor(USER_B, "Bob");
});

// ---------- seed helpers (direct SQLite, bypassing the provider) ----------

function seedCourse(
  userId: string,
  id: string,
  options?: { createdAt?: string; code?: string | null; name?: string },
) {
  db.prepare(
    "insert into courses (id, user_id, name, code, exam_date, created_at) values (?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    options?.name ?? `Course ${id}`,
    options?.code ?? null,
    "2026-12-01T00:00:00Z",
    options?.createdAt ?? "2026-10-01T00:00:00Z",
  );
}

function seedMaterial(
  userId: string,
  courseId: string,
  id: string,
  options?: { uploadedAt?: string; rawText?: string | null },
) {
  db.prepare(
    "insert into materials (id, user_id, course_id, name, type, raw_text, uploaded_at) values (?, ?, ?, ?, 'paste', ?, ?)",
  ).run(
    id,
    userId,
    courseId,
    `Material ${id}`,
    options?.rawText ?? null,
    options?.uploadedAt ?? "2026-10-02T00:00:00Z",
  );
}

function seedLesson(userId: string, courseId: string, materialId: string, id: string) {
  db.prepare(
    "insert into lessons (id, user_id, course_id, material_id, title, sections, created_at) values (?, ?, ?, ?, ?, '[]', ?)",
  ).run(id, userId, courseId, materialId, `Lesson ${id}`, "2026-10-03T00:00:00Z");
}

function seedCard(
  userId: string,
  courseId: string,
  lessonId: string | null,
  id: string,
  dueAt: string,
) {
  db.prepare(
    "insert into flashcards (id, user_id, course_id, lesson_id, front, back, due_at) values (?, ?, ?, ?, 'f', 'b', ?)",
  ).run(id, userId, courseId, lessonId, dueAt);
}

function seedQuiz(
  userId: string,
  courseId: string,
  lessonId: string | null,
  id: string,
  options?: { questions?: string; createdAt?: string },
) {
  db.prepare(
    "insert into quizzes (id, user_id, course_id, lesson_id, title, questions, created_at) values (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    courseId,
    lessonId,
    `Quiz ${id}`,
    options?.questions ?? "[]",
    options?.createdAt ?? "2026-10-03T00:00:00Z",
  );
}

function seedAttempt(
  userId: string,
  courseId: string,
  quizId: string,
  id: string,
  scorePct: number,
  completedAt: string,
  options?: { perQuestion?: string },
) {
  db.prepare(
    "insert into quiz_attempts (id, user_id, quiz_id, course_id, score_pct, correct_count, total_count, per_question, completed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    quizId,
    courseId,
    scorePct,
    scorePct,
    100,
    options?.perQuestion ?? "[]",
    completedAt,
  );
}

let sessionCounter = 0;

function seedSession(
  userId: string,
  startedAt: string,
  minutes: number,
  options?: { kind?: string; courseId?: string | null },
) {
  sessionCounter += 1;
  db.prepare(
    "insert into study_sessions (id, user_id, course_id, kind, started_at, minutes) values (?, ?, ?, ?, ?, ?)",
  ).run(
    `session-${sessionCounter}`,
    userId,
    options?.courseId ?? null,
    options?.kind ?? "lesson",
    startedAt,
    minutes,
  );
}

function seedLedger(
  userId: string,
  amount: number,
  awardedAt: string,
  description?: string,
  source = "quiz",
) {
  db.prepare(
    "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values (?, ?, ?, ?, ?, ?)",
  ).run(`xp-${userId}-${awardedAt}-${amount}`, userId, amount, source, description ?? null, awardedAt);
}

function seedTask(userId: string, id: string, deadline: string, status = "todo") {
  db.prepare(
    "insert into tasks (id, user_id, title, deadline, status, created_at) values (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, `Task ${id}`, deadline, status, "2026-10-01T00:00:00Z");
}

function seedPlanEntry(
  userId: string,
  id: string,
  courseId: string | null,
  dateKey: string,
  status: string,
  plannedMinutes: number,
) {
  db.prepare(
    "insert into study_plan_entries (id, user_id, course_id, date, activity, title, status, planned_minutes, created_at) values (?, ?, ?, ?, 'lesson', ?, ?, ?, ?)",
  ).run(id, userId, courseId, dateKey, `Plan ${id}`, status, plannedMinutes, "2026-10-01T00:00:00Z");
}

function seedGap(
  userId: string,
  courseId: string,
  id: string,
  options?: { topic?: string; accuracyPct?: number; status?: string },
) {
  db.prepare(
    "insert into knowledge_gaps (id, user_id, course_id, topic, accuracy_pct, severity, status, last_seen_at) values (?, ?, ?, ?, ?, 'high', ?, ?)",
  ).run(
    id,
    userId,
    courseId,
    options?.topic ?? "Đạo hàm",
    options?.accuracyPct ?? 40,
    options?.status ?? "open",
    "2026-10-04T00:00:00Z",
  );
}

function seedAnalysis(
  userId: string,
  materialId: string,
  id: string,
  generatedAt: string,
  summary: string,
) {
  db.prepare(
    "insert into material_analyses (id, user_id, material_id, summary, topics, key_concepts, keywords, review_questions, generated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    materialId,
    summary,
    '["topic-1", "topic-2"]',
    '["concept"]',
    '["kw"]',
    '["question"]',
    generatedAt,
  );
}

function todayKey(): string {
  return dayIsoOf(new Date().toISOString());
}

// ---------- getProfile ----------

describe("getProfile", () => {
  it("bootstraps the profile row on first read (handle_new_user replacement)", async () => {
    const profile = await asA.getProfile();

    expect(profile).toEqual({
      displayName: "Alice",
      xp: 0,
      xpThisWeek: 0,
      streakCurrent: 0,
      streakLongest: 0,
      lastActiveDate: "",
    });
    const rows = db.prepare("select count(*) as n from profiles").get() as { n: number };
    expect(rows.n).toBe(1);
  });

  it("keeps the existing row on later reads (no duplicate, name untouched)", async () => {
    await asA.getProfile();
    await asA.getProfile();

    const rows = db
      .prepare("select count(*) as n from profiles where id = ?")
      .get(USER_A) as { n: number };
    expect(rows.n).toBe(1);
  });

  it("scopes the bootstrap to the session user", async () => {
    const profileA = await asA.getProfile();
    const profileB = await asB.getProfile();

    expect(profileA.displayName).toBe("Alice");
    expect(profileB.displayName).toBe("Bob");
    const total = db.prepare("select count(*) as n from profiles").get() as { n: number };
    expect(total.n).toBe(2);
  });

  it("derives xp from the ledger, never the cache column", async () => {
    await asA.getProfile();
    db.prepare("update profiles set xp = 999 where id = ?").run(USER_A);
    seedLedger(USER_A, 20, new Date().toISOString());
    seedLedger(USER_A, 10, new Date().toISOString(), undefined, "lesson");
    seedSession(USER_A, new Date().toISOString(), 25);

    const profile = await asA.getProfile();

    expect(profile.xp).toBe(30);
    expect(profile.xpThisWeek).toBe(30);
    expect(profile.streakCurrent).toBe(1);
    expect(profile.lastActiveDate).toBe(todayKey());
  });
});

// ---------- getCourses ----------

describe("getCourses", () => {
  it("returns own courses ordered by created_at", async () => {
    seedCourse(USER_A, "c-old", { createdAt: "2026-09-01T00:00:00Z" });
    seedCourse(USER_A, "c-new", { createdAt: "2026-10-01T00:00:00Z" });

    const courses = await asA.getCourses();

    expect(courses.map((c) => c.id)).toEqual(["c-old", "c-new"]);
    expect(courses[0].description).toBe("");
    expect(courses[0].code).toBeUndefined();
  });

  it("hides other users' courses", async () => {
    seedCourse(USER_B, "b-course");

    expect(await asA.getCourses()).toEqual([]);
  });
});

// ---------- getCourse ----------

describe("getCourse", () => {
  it("returns the full detail with derived counts and accuracy", async () => {
    seedCourse(USER_A, "c1", { code: "MA01" });
    seedMaterial(USER_A, "c1", "m1", { uploadedAt: "2026-10-02T00:00:00Z" });
    seedMaterial(USER_A, "c1", "m2", { uploadedAt: "2026-10-05T00:00:00Z" });
    seedLesson(USER_A, "c1", "m1", "l1");
    seedCard(USER_A, "c1", "l1", "card1", new Date(Date.now() - 3600_000).toISOString());
    seedCard(USER_A, "c1", null, "card2", new Date(Date.now() + 86_400_000).toISOString());
    seedQuiz(USER_A, "c1", "l1", "q1");
    seedAttempt(USER_A, "c1", "q1", "a1", 80, "2026-10-04T00:00:00Z");
    seedAttempt(USER_A, "c1", "q1", "a2", 70, "2026-10-06T00:00:00Z");

    const detail = await asA.getCourse("c1");

    expect(detail.course.id).toBe("c1");
    expect(detail.materials.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(detail.lessons).toHaveLength(1);
    expect(detail.lessons[0].flashcardCount).toBe(1);
    expect(detail.lessons[0].quizId).toBe("q1");
    expect(detail.accuracyPct).toBe(75);
    expect(detail.dueCards).toBe(1);
  });

  it("throws Course not found for another user's course", async () => {
    seedCourse(USER_B, "b-course");

    await expect(asA.getCourse("b-course")).rejects.toThrow(/Course not found/);
  });
});

// ---------- getMaterials ----------

describe("getMaterials", () => {
  it("returns own materials newest first, optionally filtered by course", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_A, "c2");
    seedMaterial(USER_A, "c1", "m1", { uploadedAt: "2026-10-02T00:00:00Z" });
    seedMaterial(USER_A, "c1", "m2", { uploadedAt: "2026-10-06T00:00:00Z" });
    seedMaterial(USER_A, "c2", "m3", { uploadedAt: "2026-10-04T00:00:00Z" });

    const all = await asA.getMaterials();
    expect(all.map((m) => m.id)).toEqual(["m2", "m3", "m1"]);

    const onlyC1 = await asA.getMaterials("c1");
    expect(onlyC1.map((m) => m.id)).toEqual(["m2", "m1"]);
  });

  it("hides other users' materials", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");

    expect(await asA.getMaterials()).toEqual([]);
  });
});

// ---------- getMaterialAnalysisInput ----------

describe("getMaterialAnalysisInput", () => {
  it("returns the analysis input for an own material", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1", { rawText: "nội dung" });

    const input = await asA.getMaterialAnalysisInput("m1");

    expect(input).toEqual({ courseId: "c1", name: "Material m1", rawText: "nội dung" });
  });

  it("returns null for another user's material or a missing id", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");

    expect(await asA.getMaterialAnalysisInput("b-material")).toBeNull();
    expect(await asA.getMaterialAnalysisInput("missing")).toBeNull();
  });
});

// ---------- getMaterialAnalyses ----------

describe("getMaterialAnalyses", () => {
  it("returns own analyses ordered by generated_at with parsed arrays", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedMaterial(USER_A, "c1", "m2");
    seedAnalysis(USER_A, "m2", "x2", "2026-10-05T00:00:00Z", "second");
    seedAnalysis(USER_A, "m1", "x1", "2026-10-04T00:00:00Z", "first");

    const analyses = await asA.getMaterialAnalyses();

    expect(analyses.map((a) => a.summary)).toEqual(["first", "second"]);
    expect(analyses[0].topics).toEqual(["topic-1", "topic-2"]);
    expect(analyses[0].keyConcepts).toEqual(["concept"]);
  });

  it("filters by course through the materials join", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_A, "c2");
    seedMaterial(USER_A, "c1", "m1");
    seedMaterial(USER_A, "c2", "m2");
    seedAnalysis(USER_A, "m1", "x1", "2026-10-04T00:00:00Z", "in-c1");
    seedAnalysis(USER_A, "m2", "x2", "2026-10-04T01:00:00Z", "in-c2");

    const onlyC1 = await asA.getMaterialAnalyses("c1");
    expect(onlyC1.map((a) => a.summary)).toEqual(["in-c1"]);

    const everything = await asA.getMaterialAnalyses();
    expect(everything).toHaveLength(2);
  });

  it("hides other users' analyses", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedAnalysis(USER_B, "b-material", "bx", "2026-10-04T00:00:00Z", "B's analysis");

    expect(await asA.getMaterialAnalyses()).toEqual([]);
  });
});

// ---------- upsertAnalysis ----------

describe("upsertAnalysis", () => {
  const ANALYSIS = {
    summary: "Tóm tắt",
    topics: ["t1"],
    keyConcepts: ["k1"],
    keywords: ["w1"],
    reviewQuestions: ["q1"],
  };

  it("inserts one analysis row and reads it back parsed", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");

    await asA.upsertAnalysis("m1", ANALYSIS);

    const [analysis] = await asA.getMaterialAnalyses();
    expect(analysis.summary).toBe("Tóm tắt");
    expect(analysis.topics).toEqual(["t1"]);
  });

  it("converges on one row per material on conflict (0003 parity)", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");

    await asA.upsertAnalysis("m1", ANALYSIS);
    await asA.upsertAnalysis("m1", { ...ANALYSIS, summary: "Bản mới" });

    const rows = db
      .prepare("select count(*) as n, max(summary) as s from material_analyses where material_id = ?")
      .get("m1") as { n: number; s: string };
    expect(rows.n).toBe(1);
    expect(rows.s).toBe("Bản mới");
  });

  it("never rewrites another user's analysis on conflict (RLS replacement)", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedAnalysis(USER_B, "b-material", "bx", "2026-10-04T00:00:00Z", "B's analysis");

    await asA.upsertAnalysis("b-material", { ...ANALYSIS, summary: "A overwrite" });

    const rows = db
      .prepare("select user_id, summary from material_analyses where material_id = ?")
      .all("b-material") as { user_id: string; summary: string }[];
    expect(rows).toEqual([{ user_id: USER_B, summary: "B's analysis" }]);
  });
});

// ---------- updateMaterialStatus ----------

describe("updateMaterialStatus", () => {
  it("updates an own material's status and error message", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");

    await asA.updateMaterialStatus("m1", "error", "extract failed");

    const row = db.prepare("select status, error_message from materials where id = ?").get("m1") as {
      status: string;
      error_message: string | null;
    };
    expect(row.status).toBe("error");
    expect(row.error_message).toBe("extract failed");
  });

  it("cannot touch another user's material", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");

    await asA.updateMaterialStatus("b-material", "analyzed");

    const row = db.prepare("select status from materials where id = ?").get("b-material") as {
      status: string;
    };
    expect(row.status).toBe("pending");
  });
});

// ---------- getAchievements ----------

describe("getAchievements", () => {
  it("derives achievements from the session user's rows only", async () => {
    const now = new Date().toISOString();
    seedSession(USER_A, now, 25);
    seedSession(USER_B, now, 40);
    seedSession(USER_B, now, 30);

    const achievements = await asA.getAchievements();

    expect(achievements).toEqual(
      deriveAchievements({
        sessions: [{ startedAt: now, minutes: 25 }],
        quizAttempts: [],
        ledger: [],
      }),
    );
  });
});

// ---------- getDashboard ----------

describe("getDashboard", () => {
  it("caps deadlines at seven calendar days without limiting Today's Focus", async () => {
    const viewer = providerFor(USER_A, "Alice", { now: () => new Date("2026-12-01T03:00:00Z") });
    seedCourse(USER_A, "boundary");
    seedCourse(USER_A, "far");
    await viewer.createCourseMilestone("boundary", { name: "Day seven", dueAt: "2026-12-08T16:59:59.000Z" });
    await viewer.createCourseMilestone("far", { name: "Day twenty", dueAt: "2026-12-21T03:00:00.000Z" });
    const futureTask = new Date();
    futureTask.setDate(futureTask.getDate() + 20);
    seedTask(USER_A, "far-task", futureTask.toISOString());

    const withinWindow = await viewer.getDashboard("Asia/Ho_Chi_Minh");
    expect(withinWindow.deadlines.map(({ title }) => title)).toEqual(["Day seven"]);
    const boundary = (await viewer.getCourse("boundary")).course.milestones[0];
    await viewer.deleteCourseMilestone("boundary", boundary.id);

    const outsideWindow = await viewer.getDashboard("Asia/Ho_Chi_Minh");
    expect(outsideWindow.deadlines).toEqual([]);
    expect(outsideWindow.todayFocus.primary?.values.target).toBe("Day twenty");
    expect(outsideWindow.nextMilestoneAt).toBe("2026-12-21T03:00:00.000Z");
  });

  it("uses the nearest upcoming named milestone across edits and deletions", async () => {
    const viewer = providerFor(USER_A, "Alice", { now: () => new Date("2026-12-01T01:00:00Z") });
    seedCourse(USER_A, "c1");
    const add = (name: string, dueAt: string) => viewer.createCourseMilestone("c1", { name, dueAt });
    const early = await add("Early", "2026-12-01T02:00:00.000Z");
    const late = await add("Late", "2026-12-01T03:00:00.000Z");
    await add("Passed", "2026-12-01T01:00:00.000Z");

    expect((await viewer.getDashboard("Asia/Ho_Chi_Minh")).deadlines[0]).toMatchObject({ title: "Early", daysLeft: 0 });
    await viewer.updateCourseMilestone("c1", early!.id, { name: "Later", dueAt: "2026-12-01T04:00:00.000Z" });
    expect((await viewer.getDashboard()).deadlines[0].title).toBe("Late");
    await viewer.deleteCourseMilestone("c1", late!.id);
    expect((await viewer.getDashboard()).deadlines[0].title).toBe("Later");
    await viewer.deleteCourseMilestone("c1", early!.id);
    expect((await viewer.getDashboard()).deadlines).toEqual([]);
    expect((await viewer.getCourse("c1")).course.milestones.map((item) => item.name)).toEqual(["Passed"]);
    expect(await asB.getCourses()).toEqual([]);
  });

  it("returns the scoped dashboard with derived numbers", async () => {
    seedCourse(USER_A, "c1", { code: "MA01", createdAt: "2026-09-01T00:00:00Z" });
    seedCourse(USER_A, "c2", { createdAt: "2026-09-02T00:00:00Z" });
    await asA.createCourseMilestone("c1", { name: "Exam", dueAt: new Date(Date.now() + 86_400_000).toISOString() });
    seedTask(USER_A, "t1", new Date(Date.now() + 5 * 86_400_000).toISOString());
    seedPlanEntry(USER_A, "p1", "c1", todayKey(), "done", 30);
    seedPlanEntry(USER_A, "p2", "c1", todayKey(), "planned", 30);
    seedCard(USER_A, "c1", null, "card1", new Date(Date.now() - 3600_000).toISOString());
    seedSession(USER_A, new Date().toISOString(), 30);
    seedQuiz(USER_A, "c1", null, "q1");
    seedAttempt(USER_A, "c1", "q1", "a1", 80, "2026-10-04T00:00:00Z");
    seedGap(USER_A, "c1", "g1");
    seedLedger(USER_A, 20, new Date().toISOString());
    seedLedger(USER_A, 10, new Date().toISOString(), undefined, "lesson");

    const dashboard = await asA.getDashboard();

    expect(dashboard.xp).toEqual({ total: 30, thisWeek: 30 });
    expect(dashboard.streak.current).toBe(1);
    expect(dashboard.completion.pct).toBe(50);
    expect(dashboard.weeklyHours).toHaveLength(7);
    expect(dashboard.courseProgress.find((c) => c.courseId === "c1")?.percent).toBe(50);
    const exam = dashboard.deadlines.find((d) => d.kind === "exam");
    expect(exam?.id).toBe("exam-c1");
    expect(dashboard.todayFocus).toBeDefined();
  });

  it("shows nothing of another user's data", async () => {
    seedCourse(USER_B, "b-course", { code: "BH01" });
    await asB.createCourseMilestone("b-course", { name: "Private", dueAt: new Date(Date.now() + 86_400_000).toISOString() });
    seedTask(USER_B, "bt1", new Date(Date.now() + 86_400_000).toISOString());
    seedLedger(USER_B, 20, new Date().toISOString());
    seedSession(USER_B, new Date().toISOString(), 60);

    const dashboard = await asA.getDashboard();

    expect(dashboard.deadlines).toEqual([]);
    expect(dashboard.xp.total).toBe(0);
    expect(dashboard.streak.current).toBe(0);
  });
});

// ---------- createCourse ----------

describe("createCourse", () => {
  it("reloads a course without a schedule for its owner and skips it in deadlines", async () => {
    const course = await asA.createCourse({ name: "Unscheduled", goal: "", color: "primary" });
    db.prepare("update courses set code = ? where id = ?").run("NO-DATE", course.id);

    expect(course.milestones).toEqual([]);
    expect(await asA.getCourses()).toEqual([{ ...course, code: "NO-DATE" }]);
    expect((await asA.getCourse(course.id)).course.milestones).toEqual([]);
    expect((await asA.getDashboard()).deadlines).toEqual([]);
    expect(await asB.getCourses()).toEqual([]);
  });

  it("inserts a scoped course and returns the mapped domain object", async () => {
    const course = await asA.createCourse({
      name: "Triết học",
      goal: "Đạt A",
      color: "amber",
      examDate: "2026-12-15T00:00:00Z",
    });

    expect(course.name).toBe("Triết học");
    expect(course.color).toBe("amber");
    expect(course.description).toBe("");
    expect(course.code).toBeUndefined();
    expect(course.milestones).toMatchObject([{ name: null, dueAt: "2026-12-15T00:00:00.000Z" }]);
    expect((await asA.getCourse(course.id)).course.milestones).toEqual(course.milestones);
    const row = db.prepare("select user_id from courses where id = ?").get(course.id) as {
      user_id: string;
    };
    expect(row.user_id).toBe(USER_A);
  });

  it("surfaces the 0003 name cap as a D1Error", async () => {
    await expect(
      asA.createCourse({
        name: "x".repeat(2001),
        goal: "",
        color: "primary",
        examDate: "2026-12-15T00:00:00Z",
      }),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it("rolls back course creation when its initial milestone insert fails", async () => {
    db.exec(`create trigger reject_milestone before insert on course_milestones
             begin select raise(abort, 'test milestone failure'); end`);
    await expect(asA.createCourse({
      name: "Rollback", goal: "", color: "primary", examDate: "2026-12-15T00:00:00Z",
    })).rejects.toThrow(/test milestone failure/);
    expect(await asA.getCourses()).toEqual([]);
  });
});

// ---------- createMaterial ----------

describe("createMaterial", () => {
  it("records a paste material as pending without touching storage", async () => {
    seedCourse(USER_A, "c1");

    const material = await asA.createMaterial({
      courseId: "c1",
      name: "Ghi chú",
      type: "paste",
      text: "nội dung dán",
      wordCount: 2,
    });

    expect(material.status).toBe("pending");
    expect(uploadMaterialFile).not.toHaveBeenCalled();
    const row = db
      .prepare("select user_id, raw_text, word_count, storage_path from materials where id = ?")
      .get(material.id) as {
      user_id: string;
      raw_text: string | null;
      word_count: number | null;
      storage_path: string | null;
    };
    expect(row).toMatchObject({
      user_id: USER_A,
      raw_text: "nội dung dán",
      word_count: 2,
      storage_path: null,
    });
  });

  it("records an extraction failure as status error with the message", async () => {
    seedCourse(USER_A, "c1");

    const material = await asA.createMaterial({
      courseId: "c1",
      name: "Tài liệu lỗi",
      type: "pdf",
      extractionError: "không đọc được PDF",
    });

    expect(material.status).toBe("error");
    expect(material.errorMessage).toBe("không đọc được PDF");
    expect(uploadMaterialFile).not.toHaveBeenCalled();
  });

  it("uploads the file under the row id and finalizes the row", async () => {
    seedCourse(USER_A, "c1");

    const material = await asA.createMaterial({
      courseId: "c1",
      name: "Giáo trình",
      type: "pdf",
      fileBytes: new Uint8Array([1, 2, 3]),
      contentType: "application/pdf",
      text: "văn bản trích xuất",
      pages: 12,
      wordCount: 4500,
    });

    expect(uploadMaterialFile).toHaveBeenCalledTimes(1);
    const [path, bytes, contentType] = uploadMaterialFile.mock.calls[0] as [
      string,
      Uint8Array,
      string,
    ];
    expect(path).toBe(`${USER_A}/${material.id}.pdf`);
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
    expect(contentType).toBe("application/pdf");

    const row = db
      .prepare("select status, storage_path, raw_text, pages, error_message from materials where id = ?")
      .get(material.id) as {
      status: string;
      storage_path: string | null;
      raw_text: string | null;
      pages: number | null;
      error_message: string | null;
    };
    expect(row.status).toBe("pending");
    expect(row.storage_path).toBe(path);
    expect(row.raw_text).toBe("văn bản trích xuất");
    expect(row.pages).toBe(12);
    expect(row.error_message).toBeNull();
  });

  it("rolls the row back when the upload fails (no orphans)", async () => {
    seedCourse(USER_A, "c1");
    uploadMaterialFile.mockRejectedValue(new Error("storage down"));

    await expect(
      asA.createMaterial({
        courseId: "c1",
        name: "Giáo trình",
        type: "pdf",
        fileBytes: new Uint8Array([1]),
      }),
    ).rejects.toThrow("storage down");

    const count = db.prepare("select count(*) as n from materials").get() as { n: number };
    expect(count.n).toBe(0);
  });

  it("rejects a parent course owned by another user before writing anything", async () => {
    seedCourse(USER_B, "b-course");

    await expect(
      asA.createMaterial({
        courseId: "b-course",
        name: "Giáo trình",
        type: "pdf",
        fileBytes: new Uint8Array([1]),
      }),
    ).rejects.toThrow(/Parent course not found/);

    expect(uploadMaterialFile).not.toHaveBeenCalled();
    const count = db.prepare("select count(*) as n from materials").get() as { n: number };
    expect(count.n).toBe(0);
  });
});

// ---------- lessons ----------

const LESSON_RESULT = {
  title: "Đạo hàm cơ bản",
  summary: "Nghị định và quy tắc tính",
  estimatedMinutes: 25,
  sections: [{ heading: "Mở đầu", paragraphs: ["Định nghĩa."], keyPoints: ["f'(x)"] }],
};

describe("getLesson", () => {
  it("returns the lesson with derived flashcard count and quiz id", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedCard(USER_A, "c1", "l1", "card1", "2026-10-10T00:00:00Z");
    seedCard(USER_A, "c1", "l1", "card2", "2026-10-11T00:00:00Z");
    seedQuiz(USER_A, "c1", "l1", "q1");

    const lesson = await asA.getLesson("l1");

    expect(lesson.title).toBe("Lesson l1");
    expect(lesson.flashcardCount).toBe(2);
    expect(lesson.quizId).toBe("q1");
    expect(lesson.source).toBe("ai");
  });

  it("throws Lesson not found for another user's lesson", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");

    await expect(asA.getLesson("b-lesson")).rejects.toThrow(/Lesson not found/);
  });
});

describe("getLessonForMaterial", () => {
  it("returns the one lesson of the material", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedQuiz(USER_A, "c1", "l1", "q1");

    const lesson = await asA.getLessonForMaterial("m1");
    expect(lesson?.id).toBe("l1");
    expect(lesson?.quizId).toBe("q1");
  });

  it("returns null when the material has no lesson or belongs to another user", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");

    expect(await asA.getLessonForMaterial("m1")).toBeNull();
    expect(await asA.getLessonForMaterial("b-material")).toBeNull();
  });
});

describe("createLesson", () => {
  it("returns the same first lesson to simultaneous callers and stores one row", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "concurrent-material");

    const [first, second] = await Promise.all([
      asA.createLesson("concurrent-material", LESSON_RESULT),
      providerFor(USER_A, "Alice").createLesson("concurrent-material", {
        ...LESSON_RESULT,
        title: "Other tab",
      }),
    ]);

    expect(first).toEqual(second);
    expect(db.prepare("select id from lessons where material_id = ?").all("concurrent-material"))
      .toEqual([{ id: first.id }]);
  });

  it("selects the earliest owned lesson, breaking ties by ID, and keeps legacy duplicates", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "legacy-material");
    seedMaterial(USER_A, "c1", "empty-material");
    seedCourse(USER_B, "c2");
    seedMaterial(USER_B, "c2", "foreign-material");
    seedLesson(USER_B, "c2", "foreign-material", "foreign-lesson");
    seedLesson(USER_A, "c1", "legacy-material", "legacy-z");
    seedLesson(USER_A, "c1", "legacy-material", "legacy-b");
    seedLesson(USER_A, "c1", "legacy-material", "legacy-a");
    db.prepare("update lessons set created_at = ? where id = ?")
      .run("2026-11-27T00:00:00Z", "legacy-a");

    expect(await asA.getLinkedLessonIds(["legacy-material", "empty-material", "foreign-material"]))
      .toEqual({ "legacy-material": "legacy-b" });
    expect((await asA.getLessonForMaterial("legacy-material"))?.id).toBe("legacy-b");
    expect((await asA.createLesson("legacy-material", LESSON_RESULT)).title).toBe("Lesson legacy-b");
    expect(db.prepare("select id from lessons where material_id = ? order by id").all("legacy-material"))
      .toEqual([{ id: "legacy-a" }, { id: "legacy-b" }, { id: "legacy-z" }]);
  });

  it("inserts an ai lesson under the own material's course and parses sections", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");

    const lesson = await asA.createLesson("m1", LESSON_RESULT);

    expect(lesson.courseId).toBe("c1");
    expect(lesson.materialId).toBe("m1");
    expect(lesson.source).toBe("ai");
    expect(lesson.flashcardCount).toBe(0);
    expect(lesson.sections).toEqual(LESSON_RESULT.sections);
    const row = db.prepare("select user_id from lessons where id = ?").get(lesson.id) as {
      user_id: string;
    };
    expect(row.user_id).toBe(USER_A);
  });

  it("rejects a material owned by another user", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");

    await expect(asA.createLesson("b-material", LESSON_RESULT)).rejects.toThrow(
      /Material not found/,
    );
    const count = db.prepare("select count(*) as n from lessons").get() as { n: number };
    expect(count.n).toBe(0);
  });
});

describe("updateLesson", () => {
  it("rewrites content and flips the source on an own lesson", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");

    await asA.updateLesson("l1", { ...LESSON_RESULT, title: "Đã sửa" }, "ai_edited");

    const row = db
      .prepare("select title, source, sections from lessons where id = ?")
      .get("l1") as { title: string; source: string; sections: string };
    expect(row.title).toBe("Đã sửa");
    expect(row.source).toBe("ai_edited");
    expect(JSON.parse(row.sections)).toEqual(LESSON_RESULT.sections);
  });

  it("cannot touch another user's lesson", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");

    await asA.updateLesson("b-lesson", { ...LESSON_RESULT, title: "X" }, "ai_edited");

    const row = db.prepare("select title, source from lessons where id = ?").get("b-lesson") as {
      title: string;
      source: string;
    };
    expect(row.title).toBe("Lesson b-lesson");
    expect(row.source).toBe("ai");
  });
});

// ---------- flashcards ----------

describe("getDueFlashcards", () => {
  it("returns only cards due at or before now, ordered by due_at", async () => {
    seedCourse(USER_A, "c1");
    seedCard(USER_A, "c1", null, "older", "2026-10-01T00:00:00Z");
    seedCard(USER_A, "c1", null, "newer", "2026-10-02T00:00:00Z");
    seedCard(USER_A, "c1", null, "future", "2099-01-01T00:00:00Z");

    const due = await asA.getDueFlashcards();

    expect(due.map((c) => c.id)).toEqual(["older", "newer"]);
  });

  it("filters by course and hides other users' cards", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_A, "c2");
    seedCourse(USER_B, "b-course");
    seedCard(USER_A, "c1", null, "c1-card", "2026-10-01T00:00:00Z");
    seedCard(USER_A, "c2", null, "c2-card", "2026-10-01T00:00:00Z");
    seedCard(USER_B, "b-course", null, "b-card", "2026-10-01T00:00:00Z");

    const onlyC1 = await asA.getDueFlashcards("c1");
    expect(onlyC1.map((c) => c.id)).toEqual(["c1-card"]);

    const all = await asA.getDueFlashcards();
    expect(all.map((c) => c.id)).toEqual(["c1-card", "c2-card"]);
  });
});

describe("getLessonFlashcards", () => {
  it("returns every card of the lesson (any due state), upcoming first", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedCard(USER_A, "c1", "l1", "later", "2026-10-10T00:00:00Z");
    seedCard(USER_A, "c1", "l1", "sooner", "2026-10-02T00:00:00Z");
    seedCard(USER_A, "c1", null, "other-lesson", "2026-10-01T00:00:00Z");

    const cards = await asA.getLessonFlashcards("l1");
    expect(cards.map((c) => c.id)).toEqual(["sooner", "later"]);
  });

  it("hides other users' cards", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");
    seedCard(USER_B, "b-course", "b-lesson", "b-card", "2026-10-01T00:00:00Z");

    expect(await asA.getLessonFlashcards("b-lesson")).toEqual([]);
  });
});

describe("createFlashcards", () => {
  const CARDS = [
    { front: "f1", back: "b1", topic: "Đạo hàm" },
    { front: "f2", back: "b2", topic: "Tích phân" },
  ];

  it("bulk-inserts ai cards due immediately under the lesson's course", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    const before = Date.now();

    await asA.createFlashcards("l1", CARDS);

    const rows = db
      .prepare(
        "select source, course_id, lesson_id, due_at, ease from flashcards order by front",
      )
      .all() as {
      source: string;
      course_id: string;
      lesson_id: string;
      due_at: string;
      ease: number;
    }[];
    expect(rows).toHaveLength(2);
    expect(rows[0].source).toBe("ai");
    expect(rows[0].course_id).toBe("c1");
    expect(rows[0].lesson_id).toBe("l1");
    expect(rows[0].ease).toBe(2.5);
    expect(new Date(rows[0].due_at).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("rejects a lesson owned by another user", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");

    await expect(asA.createFlashcards("b-lesson", CARDS)).rejects.toThrow(/Lesson not found/);
    const count = db.prepare("select count(*) as n from flashcards").get() as { n: number };
    expect(count.n).toBe(0);
  });

  it("writes a full-size AI deck (40 cards) past D1's 100-parameter cap", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    // The AI schema's maximum (flashcardsSchema.cards.max(40)). One unbatched
    // statement binds 40 x 8 = 320 parameters and D1 rejects it outright.
    const deck = Array.from({ length: 40 }, (_, i) => ({
      front: `f${i}`,
      back: `b${i}`,
      topic: "Đạo hàm",
    }));

    await asA.createFlashcards("l1", deck);

    const count = db.prepare("select count(*) as n from flashcards").get() as { n: number };
    expect(count.n).toBe(40);
    expect(await asA.getLessonFlashcards("l1")).toHaveLength(40);
  });
});

describe("createManualFlashcard", () => {
  it("adds a due card without changing existing cards or their review state", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedCard(USER_A, "c1", "l1", "existing", "2025-01-01T00:00:00.000Z");
    await asA.rateFlashcard("existing", "good");
    const [existing] = await asA.getLessonFlashcards("l1");

    await asA.createManualFlashcard("l1", { front: "New", back: "Answer", topic: "Topic" });

    const cards = await asA.getLessonFlashcards("l1");
    expect(cards).toContainEqual(existing);
    const added = cards.find((card) => card.id !== existing.id)!;
    expect(added).toMatchObject({ source: "manual", courseId: "c1", lessonId: "l1", srs: { reps: 0 } });
    expect(await asA.getDueFlashcards("c1")).toContainEqual(added);
    await asA.rateFlashcard(added.id, "good");
    expect(await asA.getLessonFlashcards("l1")).toContainEqual(
      expect.objectContaining({ id: added.id, source: "manual", srs: expect.objectContaining({ reps: 1 }) }),
    );
  });
});

describe("updateFlashcard", () => {
  it("flips an unedited ai card to ai_edited", async () => {
    seedCourse(USER_A, "c1");
    seedCard(USER_A, "c1", null, "card1", "2026-10-01T00:00:00Z");

    await asA.updateFlashcard("card1", { front: "F", back: "B", topic: "T" });

    const row = db
      .prepare("select front, back, topic, source from flashcards where id = ?")
      .get("card1") as { front: string; back: string; topic: string; source: string };
    expect(row).toEqual({ front: "F", back: "B", topic: "T", source: "ai_edited" });
  });

  it("keeps a manual card manual", async () => {
    seedCourse(USER_A, "c1");
    seedCard(USER_A, "c1", null, "card1", "2026-10-01T00:00:00Z");
    db.prepare("update flashcards set source = 'manual' where id = ?").run("card1");

    await asA.updateFlashcard("card1", { front: "F", back: "B", topic: "T" });

    const row = db.prepare("select source from flashcards where id = ?").get("card1") as {
      source: string;
    };
    expect(row.source).toBe("manual");
  });

  it("throws for another user's card", async () => {
    seedCourse(USER_B, "b-course");
    seedCard(USER_B, "b-course", null, "b-card", "2026-10-01T00:00:00Z");

    await expect(
      asA.updateFlashcard("b-card", { front: "F", back: "B", topic: "T" }),
    ).rejects.toThrow(/Flashcard not found/);
  });
});

describe("deleteFlashcard", () => {
  it("deletes an own card but not another user's", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_B, "b-course");
    seedCard(USER_A, "c1", null, "a-card", "2026-10-01T00:00:00Z");
    seedCard(USER_B, "b-course", null, "b-card", "2026-10-01T00:00:00Z");

    await asA.deleteFlashcard("a-card");
    await asA.deleteFlashcard("b-card");

    const ids = (db.prepare("select id from flashcards").all() as { id: string }[]).map(
      (r) => r.id,
    );
    expect(ids).toEqual(["b-card"]);
  });
});

describe("deleteAiFlashcardsByLesson", () => {
  it("removes only the unedited ai cards of the lesson, for the session user", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedCard(USER_A, "c1", "l1", "ai-card", "2026-10-01T00:00:00Z");
    seedCard(USER_A, "c1", "l1", "edited-card", "2026-10-01T00:00:00Z");
    db.prepare("update flashcards set source = 'ai_edited' where id = ?").run("edited-card");
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");
    seedCard(USER_B, "b-course", "b-lesson", "b-ai-card", "2026-10-01T00:00:00Z");

    await asA.deleteAiFlashcardsByLesson("l1");

    const ids = (db.prepare("select id from flashcards").all() as { id: string }[]).map(
      (r) => r.id,
    );
    expect(ids.sort()).toEqual(["b-ai-card", "edited-card"]);
  });
});

// ---------- quizzes ----------

const QUIZ_QUESTIONS = [
  {
    type: "mcq",
    prompt: "Đạo hàm của x^2?",
    options: ["2x", "x", "x^2"],
    answerIndex: 0,
    explanation: "quy tắc lũy thừa",
    topic: "Đạo hàm",
  },
];

describe("getQuiz", () => {
  it("returns the quiz with parsed questions", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1", {
      questions: JSON.stringify([{ ...QUIZ_QUESTIONS[0], id: "question-1" }]),
    });

    const quiz = await asA.getQuiz("q1");

    expect(quiz.title).toBe("Quiz q1");
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0]).toMatchObject({ id: "question-1", type: "mcq", topic: "Đạo hàm" });
  });

  it("throws for a missing or foreign quiz", async () => {
    seedCourse(USER_B, "b-course");
    seedQuiz(USER_B, "b-course", null, "b-quiz");

    await expect(asA.getQuiz("b-quiz")).rejects.toThrow(/Quiz not found/);
    await expect(asA.getQuiz("missing")).rejects.toThrow(/Quiz not found/);
  });
});

describe("getQuizForLesson", () => {
  it("returns the lesson's quiz or null", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");
    seedQuiz(USER_A, "c1", "l1", "q1");
    seedCourse(USER_B, "b-course");
    seedQuiz(USER_B, "b-course", null, "b-quiz");

    expect((await asA.getQuizForLesson("l1"))?.id).toBe("q1");
    expect(await asA.getQuizForLesson("no-lesson")).toBeNull();
  });
});

describe("createQuiz", () => {
  it("inserts an ai quiz with generated question ids", async () => {
    seedCourse(USER_A, "c1");
    seedMaterial(USER_A, "c1", "m1");
    seedLesson(USER_A, "c1", "m1", "l1");

    const quiz = await asA.createQuiz("l1", {
      title: "Kiểm tra Đạo hàm",
      questions: [QUIZ_QUESTIONS[0] as never],
    });

    expect(quiz.courseId).toBe("c1");
    expect(quiz.lessonId).toBe("l1");
    expect(quiz.source).toBe("ai");
    expect(quiz.questions[0].id).toBeTruthy();
    const row = db.prepare("select user_id from quizzes where id = ?").get(quiz.id) as {
      user_id: string;
    };
    expect(row.user_id).toBe(USER_A);
  });

  it("rejects a lesson owned by another user", async () => {
    seedCourse(USER_B, "b-course");
    seedMaterial(USER_B, "b-course", "b-material");
    seedLesson(USER_B, "b-course", "b-material", "b-lesson");

    await expect(
      asA.createQuiz("b-lesson", { title: "X", questions: [QUIZ_QUESTIONS[0] as never] }),
    ).rejects.toThrow(/Lesson not found/);
  });
});

describe("updateQuiz", () => {
  it("rewrites questions and source on an own quiz", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");

    const questions = [{ ...QUIZ_QUESTIONS[0], id: "q-fixed" }] as never;
    expect(await asA.updateQuiz("q1", questions, "ai_edited", 0)).toBe(true);

    const row = db.prepare("select questions, source from quizzes where id = ?").get("q1") as {
      questions: string;
      source: string;
    };
    expect(row.source).toBe("ai_edited");
    expect(JSON.parse(row.questions)[0].id).toBe("q-fixed");
  });

  it("cannot touch another user's quiz", async () => {
    seedCourse(USER_B, "b-course");
    seedQuiz(USER_B, "b-course", null, "b-quiz");

    expect(await asA.updateQuiz("b-quiz", [], "ai_edited", 0)).toBe(false);

    const row = db.prepare("select questions, source from quizzes where id = ?").get("b-quiz") as {
      questions: string;
      source: string;
    };
    expect(row.questions).toBe("[]");
    expect(row.source).toBe("ai");
  });
});

describe("appendQuizQuestion", () => {
  it("allows the 40th question but rejects a concurrent append without modifying the quiz", async () => {
    seedCourse(USER_A, "c1");
    const questions = Array.from({ length: 39 }, (_, index) => ({ ...QUIZ_QUESTIONS[0], id: `question-${index}` }));
    seedQuiz(USER_A, "c1", null, "q1", { questions: JSON.stringify(questions) });
    const original = await asA.getQuiz("q1");
    const added = { id: "new-a", type: "true_false", prompt: "New?", answer: true, topic: "", explanation: "" } as const;

    const result = await Promise.all([
      asA.appendQuizQuestion("q1", added),
      asA.appendQuizQuestion("q1", { ...added, id: "new-b" }),
    ]);

    expect(result.filter(Boolean)).toHaveLength(1);
    const updated = await asA.getQuiz("q1");
    expect(updated.questions).toHaveLength(40);
    expect(updated.questions.slice(0, -1)).toEqual(original.questions);
    expect(updated.version).toBe(original.version + 1);
    expect(await asA.appendQuizQuestion("q1", { ...added, id: "new-c" })).toBe(false);
    expect(await asA.getQuiz("q1")).toEqual(updated);
  });

  it("keeps existing question IDs and attempts, rejects a stale attempt and accepts the reloaded quiz", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1", {
      questions: JSON.stringify(QUIZ_QUESTIONS.map((question, index) => ({ ...question, id: `q-${index}` }))),
    });
    const original = await asA.getQuiz("q1");
    const input = {
      quizId: "q1", courseId: "c1", quizVersion: original.version,
      scorePct: 0, correctCount: 0, totalCount: original.questions.length, perQuestion: [],
    };
    const previous = await asA.insertQuizAttempt(input);
    expect(previous).not.toBeNull();
    const before = db.prepare("select * from quiz_attempts").all();
    const question = { id: "new-question", type: "fill", prompt: "New?", acceptedAnswers: ["yes"], topic: "", explanation: "" } as const;
    const added = { ...question, acceptedAnswers: [...question.acceptedAnswers] };

    expect(await asA.appendQuizQuestion("q1", added)).toBe(true);
    const latest = await asA.getQuiz("q1");
    expect(latest.questions).toEqual([...original.questions, added]);
    expect(latest.source).toBe("ai_edited");
    expect(latest.version).toBe(original.version + 1);
    expect(await asA.updateQuiz("q1", original.questions, "ai", original.version)).toBe(false);
    expect(await asA.getQuiz("q1")).toEqual(latest);
    expect(await asA.insertQuizAttempt(input)).toBeNull();
    expect(db.prepare("select * from quiz_attempts").all()).toEqual(before);
    expect(await asA.insertQuizAttempt({
      ...input, quizVersion: latest.version, totalCount: latest.questions.length,
    })).toMatchObject({ totalCount: latest.questions.length });
  });
});

describe("insertQuizAttempt", () => {
  it("records an append-only attempt with a completed_at and parsed per-question", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");

    const attempt = await asA.insertQuizAttempt({
      quizId: "q1",
      quizVersion: 0,
      courseId: "c1",
      scorePct: 60,
      correctCount: 6,
      totalCount: 10,
      perQuestion: [
        { questionId: "q1", given: "2x", correct: true, topic: "Đạo hàm" },
        { questionId: "q2", given: "x", correct: false, topic: "Đạo hàm" },
      ],
    });

    if (!attempt) throw new Error("Expected an attempt");
    expect(attempt.scorePct).toBe(60);
    expect(attempt.perQuestion).toHaveLength(2);
    expect(attempt.completedAt).toBeTruthy();
    const row = db
      .prepare("select user_id, completed_at from quiz_attempts where id = ?")
      .get(attempt.id) as { user_id: string; completed_at: string };
    expect(row.user_id).toBe(USER_A);
    expect(row.completed_at).toBeTruthy();
  });
});

// ---------- gap engine ----------

function attemptsForTopic(
  courseId: string,
  quizId: string,
  topic: string,
  correctOf: boolean[],
  idSuffix: string,
): void {
  const perQuestion = correctOf.map((correct, i) => ({
    questionId: `question-${i}`,
    given: correct ? "đúng" : "sai",
    correct,
    topic,
  }));
  seedAttempt(
    USER_A,
    courseId,
    quizId,
    `attempt-${idSuffix}`,
    Math.round((correctOf.filter(Boolean).length / correctOf.length) * 100),
    new Date(Date.now() - 3600_000).toISOString(),
    { perQuestion: JSON.stringify(perQuestion) },
  );
}

describe("recomputeGaps", () => {
  it("creates open gaps from the course's attempts", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    attemptsForTopic("c1", "q1", "Đạo hàm", [true, false, false, false, false], "a");

    await asA.recomputeGaps("c1");

    const gaps = await asA.getKnowledgeGaps("c1");
    expect(gaps).toHaveLength(1);
    expect(gaps[0].topic).toBe("Đạo hàm");
    expect(gaps[0].status).toBe("open");
    expect(gaps[0].accuracyPct).toBe(20);
  });

  it("accumulates accuracy across attempts on recompute (still one row per topic)", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    attemptsForTopic("c1", "q1", "Đạo hàm", [false, false, false, false, false], "a");
    await asA.recomputeGaps("c1");

    attemptsForTopic("c1", "q1", "Đạo hàm", [true, true, true, true, true], "b");
    await asA.recomputeGaps("c1");

    const gaps = await asA.getKnowledgeGaps("c1");
    expect(gaps).toHaveLength(1);
    expect(gaps[0].accuracyPct).toBe(50);
  });

  it("auto-closes an open gap whose accuracy recovered (>= 70)", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    seedGap(USER_A, "c1", "g1", { topic: "Đạo hàm", accuracyPct: 40, status: "open" });
    attemptsForTopic("c1", "q1", "Đạo hàm", [true, true, true, true, false], "a");

    await asA.recomputeGaps("c1");

    const gap = (await asA.getKnowledgeGaps("c1"))[0];
    expect(gap.status).toBe("mastered");
  });

  it("reopens a mastered gap that regressed", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    seedGap(USER_A, "c1", "g1", { topic: "Đạo hàm", accuracyPct: 90, status: "mastered" });
    attemptsForTopic("c1", "q1", "Đạo hàm", [true, false, false, false, false], "a");

    await asA.recomputeGaps("c1");

    const gap = (await asA.getKnowledgeGaps("c1"))[0];
    expect(gap.status).toBe("open");
  });

  it("respects the 20-answer window: an old failed attempt drops out once 20 newer ones exist", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    // One old attempt with 20 wrong answers on the topic...
    seedAttempt(
      USER_A,
      "c1",
      "q1",
      "attempt-old",
      0,
      "2026-09-01T00:00:00Z",
      {
        perQuestion: JSON.stringify(
          Array.from({ length: 20 }, (_, i) => ({
            questionId: `old-${i}`,
            given: "sai",
            correct: false,
            topic: "Đạo hàm",
          })),
        ),
      },
    );
    // ...then 20 newer attempts each with one correct answer: the window keeps
    // exactly the newest 20 answers, so accuracy is 100 and no gap is created.
    for (let i = 0; i < 20; i += 1) {
      seedAttempt(
        USER_A,
        "c1",
        "q1",
        `attempt-new-${i}`,
        100,
        new Date(Date.now() - (3600_000 - i * 1000)).toISOString(),
        {
          perQuestion: JSON.stringify([
            { questionId: `new-${i}`, given: "đúng", correct: true, topic: "Đạo hàm" },
          ]),
        },
      );
    }

    await asA.recomputeGaps("c1");

    const total = db.prepare("select count(*) as n from knowledge_gaps").get() as { n: number };
    expect(total.n).toBe(0);
  });

  it("never writes gaps for another user's course activity", async () => {
    seedCourse(USER_B, "b-course");
    seedQuiz(USER_B, "b-course", null, "b-quiz");
    const perQuestion = [{ questionId: "q1", given: "sai", correct: false, topic: "Đạo hàm" }];
    seedAttempt(USER_B, "b-course", "b-quiz", "b-attempt", 0, new Date().toISOString(), {
      perQuestion: JSON.stringify(perQuestion),
    });

    await asA.recomputeGaps("b-course");

    const gaps = await asA.getKnowledgeGaps();
    expect(gaps).toEqual([]);
    const total = db.prepare("select count(*) as n from knowledge_gaps").get() as { n: number };
    expect(total.n).toBe(0);
  });

  it("writes a 13-topic recompute past D1's 100-parameter cap (8 params per row, chunked)", async () => {
    seedCourse(USER_A, "c1");
    seedQuiz(USER_A, "c1", null, "q1");
    // 13 failing topics = 13 gap candidates x 8 bound params = 104 > 100, the
    // documented D1 per-statement cap (same class as the createFlashcards fix).
    for (let i = 0; i < 13; i += 1) {
      attemptsForTopic("c1", "q1", `Chủ đề ${i}`, [false, false], `t${i}`);
    }

    await asA.recomputeGaps("c1");

    const gaps = await asA.getKnowledgeGaps("c1");
    expect(gaps).toHaveLength(13);
  });
});

describe("getKnowledgeGaps / getGap / setGapStatus", () => {
  it("lists own gaps worst accuracy first, optionally per course", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_A, "c2");
    seedGap(USER_A, "c1", "g1", { topic: "A", accuracyPct: 30 });
    seedGap(USER_A, "c2", "g2", { topic: "B", accuracyPct: 60 });

    const all = await asA.getKnowledgeGaps();
    expect(all.map((g) => g.id)).toEqual(["g1", "g2"]);

    const onlyC2 = await asA.getKnowledgeGaps("c2");
    expect(onlyC2.map((g) => g.id)).toEqual(["g2"]);
  });

  it("gets and flips one own gap; hides foreign gaps", async () => {
    seedCourse(USER_A, "c1");
    seedCourse(USER_B, "b-course");
    seedGap(USER_A, "c1", "g1");
    seedGap(USER_B, "b-course", "b-gap");

    const gap = await asA.getGap("g1");
    expect(gap?.status).toBe("open");

    await asA.setGapStatus("g1", "mastered");
    expect((await asA.getGap("g1"))?.status).toBe("mastered");

    expect(await asA.getGap("b-gap")).toBeNull();
    await asA.setGapStatus("b-gap", "mastered");
    const foreign = db.prepare("select status from knowledge_gaps where id = ?").get("b-gap") as {
      status: string;
    };
    expect(foreign.status).toBe("open");
  });
});

// ---------- review suggestions ----------

describe("getReviewSuggestions", () => {
  it("derives gap, due-cards and retake suggestions from own rows only", async () => {
    seedCourse(USER_A, "c1", { code: "MA01" });
    seedGap(USER_A, "c1", "g1", { topic: "Đạo hàm", accuracyPct: 20, status: "open" });
    seedCard(USER_A, "c1", null, "card1", new Date(Date.now() - 3600_000).toISOString());
    seedQuiz(USER_A, "c1", null, "q1", { createdAt: "2026-09-01T00:00:00Z" });
    seedAttempt(USER_A, "c1", "q1", "weak", 30, new Date(Date.now() - 86_400_000).toISOString());

    const suggestions = await asA.getReviewSuggestions();

    expect(suggestions.map((s) => s.kind)).toEqual(["gap", "due_cards", "retake_quiz"]);
    expect(suggestions[0].values).toMatchObject({ topic: "Đạo hàm", pct: 20 });
    expect(suggestions[1].values).toMatchObject({ count: 1, course: "Course c1" });
    expect(suggestions[2].values).toMatchObject({ quizTitle: "Quiz q1", pct: 30 });
  });

  it("shows nothing of another user's data", async () => {
    seedCourse(USER_B, "b-course");
    seedGap(USER_B, "b-course", "b-gap", { status: "open" });
    seedCard(USER_B, "b-course", null, "b-card", new Date(Date.now() - 3600_000).toISOString());

    expect(await asA.getReviewSuggestions()).toEqual([]);
  });
});

// ---------- rateFlashcard ----------

describe("rateFlashcard", () => {
  it("applies the SRS math to an own card", async () => {
    seedCourse(USER_A, "c1");
    seedCard(USER_A, "c1", null, "card1", "2026-10-01T00:00:00Z");

    await asA.rateFlashcard("card1", "good");

    const row = db
      .prepare("select interval_days, due_at, reps, lapses from flashcards where id = ?")
      .get("card1") as { interval_days: number; due_at: string; reps: number; lapses: number };
    expect(row.reps).toBe(1);
    expect(row.interval_days).toBeGreaterThan(0);
    expect(new Date(row.due_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("throws for another user's card and leaves it untouched", async () => {
    seedCourse(USER_B, "b-course");
    seedCard(USER_B, "b-course", null, "b-card", "2026-10-01T00:00:00Z");

    await expect(asA.rateFlashcard("b-card", "good")).rejects.toThrow(/Flashcard not found/);
    const row = db.prepare("select reps from flashcards where id = ?").get("b-card") as {
      reps: number;
    };
    expect(row.reps).toBe(0);
  });
});

// ---------- recordStudySession ----------

describe("recordStudySession", () => {
  it("records a clamped session back-dated by its own minutes", async () => {
    const before = Date.now();

    const session = await asA.recordStudySession({ kind: "quiz", elapsedMs: 90_000 });

    expect(session.minutes).toBe(2); // 90s rounds up to 2
    expect(session.kind).toBe("quiz");
    expect(session.courseId).toBeUndefined();
    const after = Date.now();
    const startedMs = new Date(session.startedAt).getTime();
    expect(startedMs).toBeGreaterThanOrEqual(before - 120_000);
    expect(startedMs).toBeLessThanOrEqual(after - 120_000);
    const row = db
      .prepare("select user_id, course_id from study_sessions where id = ?")
      .get(session.id) as { user_id: string; course_id: string | null };
    expect(row).toEqual({ user_id: USER_A, course_id: null });
  });

  it("keeps the caller's course id when the parent is the user's own", async () => {
    seedCourse(USER_A, "c1");

    const session = await asA.recordStudySession({
      kind: "lesson",
      elapsedMs: 25 * 60_000,
      courseId: "c1",
    });

    expect(session.courseId).toBe("c1");
  });

  it("rejects another user's course before writing anything (0004 parent-FK class)", async () => {
    seedCourse(USER_B, "b-course");

    await expect(
      asA.recordStudySession({ kind: "quiz", elapsedMs: 60_000, courseId: "b-course" }),
    ).rejects.toThrow(/Parent course not found/);
    expect(db.prepare("select count(*) as n from study_sessions").get()).toEqual({ n: 0 });
  });
});

// ---------- awardXp ----------

describe("awardXp", () => {
  it("appends one ledger row with the kind's xp and refreshes the profile cache", async () => {
    await asA.getProfile(); // bootstrap the row the cache refresh writes to

    await asA.awardXp({ source: "quiz", eventKey: "quiz:q1:first" });

    const rows = db
      .prepare("select user_id, amount, source, description, awarded_at from xp_ledger")
      .all() as Array<{
      user_id: string;
      amount: number;
      source: string;
      description: string | null;
      awarded_at: string;
    }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: USER_A,
      amount: XP_PER_SESSION_KIND.quiz,
      source: "quiz",
      description: "quiz:q1:first",
    });
    const profile = db
      .prepare("select xp, last_active_date from profiles where id = ?")
      .get(USER_A) as { xp: number; last_active_date: string | null };
    expect(profile.xp).toBe(XP_PER_SESSION_KIND.quiz);
    expect(profile.last_active_date).toBe(todayKey());
  });

  it("awards nothing twice for the same event key (the Task-2 unique index)", async () => {
    await asA.getProfile();

    await asA.awardXp({ source: "quiz", eventKey: "quiz:q1:first" });
    await asA.awardXp({ source: "quiz", eventKey: "quiz:q1:first" });

    expect(db.prepare("select count(*) as n from xp_ledger").get()).toEqual({ n: 1 });
  });

  it("scopes uniqueness per user: the same event key awards independently", async () => {
    await asA.getProfile();
    await asB.getProfile();

    await asA.awardXp({ source: "minigame", eventKey: "mg:run-1" });
    await asB.awardXp({ source: "minigame", eventKey: "mg:run-1" });

    const rows = db.prepare("select user_id from xp_ledger order by user_id").all() as Array<{
      user_id: string;
    }>;
    expect(rows).toEqual([{ user_id: USER_A }, { user_id: USER_B }]);
  });

  it("never touches another user's ledger or profile cache", async () => {
    await asB.getProfile();

    await asA.awardXp({ source: "quiz", eventKey: "quiz:q1:first" });

    expect(
      db.prepare("select count(*) as n from xp_ledger where user_id = ?").get(USER_B),
    ).toEqual({ n: 0 });
    expect(db.prepare("select xp from profiles where id = ?").get(USER_B)).toEqual({ xp: 0 });
  });
});

// ---------- getTasks / setTaskStatus ----------

describe("getTasks / setTaskStatus", () => {
  it("lists own tasks by deadline with mapped defaults", async () => {
    seedTask(USER_A, "t2", "2026-10-30T00:00:00Z");
    seedTask(USER_A, "t1", "2026-10-20T00:00:00Z");
    seedTask(USER_B, "bt1", "2026-10-10T00:00:00Z");

    const tasks = await asA.getTasks();

    expect(tasks.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(tasks[0]).toMatchObject({
      title: "Task t1",
      priority: 3,
      difficulty: 3,
      estimatedMinutes: 30,
      status: "todo",
      courseId: undefined,
    });
  });

  it("flips an own task's status and never a foreign one", async () => {
    seedTask(USER_A, "t1", "2026-10-20T00:00:00Z");
    seedTask(USER_B, "bt1", "2026-10-20T00:00:00Z");

    await asA.setTaskStatus("t1", "done");
    await asA.setTaskStatus("bt1", "done");

    expect(
      (db.prepare("select status from tasks where id = 't1'").get() as { status: string }).status,
    ).toBe("done");
    expect(
      (db.prepare("select status from tasks where id = 'bt1'").get() as { status: string })
        .status,
    ).toBe("todo");
  });
});

// ---------- getStudyPlan / setPlanEntryStatus ----------

describe("getStudyPlan / setPlanEntryStatus", () => {
  it("lists own plan entries by date with locally anchored day keys", async () => {
    seedCourse(USER_A, "c1");
    seedPlanEntry(USER_A, "p2", "c1", "2026-10-21", "planned", 30);
    seedPlanEntry(USER_A, "p1", null, "2026-10-20", "done", 45);
    seedPlanEntry(USER_B, "bp1", null, "2026-10-19", "planned", 30);

    const plan = await asA.getStudyPlan();

    expect(plan.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(plan[0]).toMatchObject({
      activity: "lesson",
      title: "Plan p1",
      plannedMinutes: 45,
      status: "done",
      courseId: undefined,
    });
    expect(plan[0].date).toBe(new Date(2026, 9, 20).toISOString());
  });

  it("flips an own entry's status and never a foreign one", async () => {
    seedPlanEntry(USER_A, "p1", null, "2026-10-20", "planned", 30);
    seedPlanEntry(USER_B, "bp1", null, "2026-10-20", "planned", 30);

    await asA.setPlanEntryStatus("p1", "done");
    await asA.setPlanEntryStatus("bp1", "done");

    expect(
      (
        db.prepare("select status from study_plan_entries where id = 'p1'").get() as {
          status: string;
        }
      ).status,
    ).toBe("done");
    expect(
      (
        db.prepare("select status from study_plan_entries where id = 'bp1'").get() as {
          status: string;
        }
      ).status,
    ).toBe("planned");
  });
});

describe("linked study-plan entries", () => {
  const date = "2026-11-29";
  const at = "2026-11-28T18:00:00.000Z"; // Next calendar day in Vietnam.
  const due = "2026-11-28T17:00:00.000Z";
  const plan = { title: "Practice", date, plannedMinutes: 20, courseId: "mine" };
  const viewer = () => providerFor(USER_A, "Alice", { now: () => new Date(at) });

  function content() {
    seedCourse(USER_A, "mine");
    seedMaterial(USER_A, "mine", "material");
    seedLesson(USER_A, "mine", "material", "lesson");
    seedQuiz(USER_A, "mine", "lesson", "quiz");
    seedQuiz(USER_A, "mine", "lesson", "other");
    seedCard(USER_A, "mine", "lesson", "first", due);
    seedCard(USER_A, "mine", "lesson", "last", due);
  }

  it("offers owned targets, rejects foreign links, and allows unlinking an open item", async () => {
    content();
    seedCourse(USER_B, "foreign");
    seedQuiz(USER_B, "foreign", null, "foreign-quiz");
    const provider = viewer();
    const all = await provider.getStudyPlanTargets();
    expect(all.map(({ id, activity }) => [id, activity])).toEqual(expect.arrayContaining([
      ["lesson", "lesson"], ["lesson", "flashcards"], ["quiz", "quiz"],
    ]));
    expect(all.some(({ id }) => id === "foreign-quiz")).toBe(false);
    expect(await provider.saveStudyPlanEntry({ ...plan, activity: "quiz", targetId: "foreign-quiz" })).toBe(false);
    expect(await provider.saveStudyPlanEntry({ ...plan, activity: "quiz", targetId: "quiz" })).toBe(true);
    const [entry] = await provider.getStudyPlan();
    expect(entry.targetId).toBe("quiz");
    await provider.setPlanEntryStatus(entry.id, "done");
    expect((await provider.getStudyPlan())[0].status).toBe("planned");
    expect(await provider.saveStudyPlanEntry({ ...plan, id: entry.id, activity: "quiz" })).toBe(true);
    await provider.setPlanEntryStatus(entry.id, "done");
    expect((await provider.getStudyPlan())[0]).toMatchObject({ status: "done", targetId: undefined });
  });

  it("completes one due entry for an accepted submission, including a low score, and leaves other items alone", async () => {
    content();
    const provider = viewer();
    for (const [title, scheduled, targetId] of [
      ["today", date, "quiz"], ["previous", "2026-11-28", "quiz"], ["future", "2026-11-30", "quiz"],
      ["other", date, "other"], ["manual", date, undefined],
    ] as const) await provider.saveStudyPlanEntry({ ...plan, title, date: scheduled, activity: "quiz", targetId });
    const attempt = { quizId: "quiz", quizVersion: 0, courseId: "mine", scorePct: 0, correctCount: 0, totalCount: 1, perQuestion: [] };
    const entries = async () => Object.fromEntries((await provider.getStudyPlan()).map((entry) => [entry.title, entry]));
    expect(await provider.insertQuizAttempt({ ...attempt, quizVersion: 1 })).toBeNull();
    expect((await entries()).today.status).toBe("planned");
    expect(await provider.insertQuizAttempt(attempt)).not.toBeNull();
    let result = await entries();
    expect(result.today).toMatchObject({ status: "done", completedAutomatically: true });
    for (const title of ["previous", "future", "other", "manual"]) expect(result[title].status).toBe("planned");
    await provider.setPlanEntryStatus(result.today.id, "planned");
    expect((await entries()).today.status).toBe("done");
    await provider.deleteCourse("mine");
    result = await entries();
    expect(result.today).toMatchObject({ status: "done", completedAutomatically: true, targetId: undefined });
    expect(result.future).toMatchObject({ status: "planned", targetId: undefined, courseId: undefined });
  });

  it("requires a qualified lesson read and the last due card of the exact deck", async () => {
    content();
    const provider = viewer();
    await provider.saveStudyPlanEntry({ ...plan, activity: "lesson", targetId: "lesson" });
    await provider.saveStudyPlanEntry({ ...plan, activity: "flashcards", targetId: "lesson" });
    const status = async (activity: string) => (await provider.getStudyPlan()).find((entry) => entry.activity === activity)?.status;
    await provider.recordStudySession({ kind: "lesson", courseId: "mine", elapsedMs: 1_000, lessonId: "lesson" });
    expect(await status("lesson")).toBe("planned");
    await provider.recordStudySession({ kind: "lesson", courseId: "mine", elapsedMs: 60_000, lessonId: "lesson" });
    expect(await status("lesson")).toBe("done");
    await provider.rateFlashcard("first", "good");
    await provider.rateFlashcard("last", "again");
    expect(await status("flashcards")).toBe("planned");
    await provider.rateFlashcard("last", "good");
    expect(await status("flashcards")).toBe("done");
  });

  it("replans a missed item if the learner reschedules its date", async () => {
    content();
    seedPlanEntry(USER_A, "missed", "mine", "2026-11-28", "missed", 20);
    const provider = viewer();
    expect(await provider.saveStudyPlanEntry({ ...plan, id: "missed", activity: "lesson", targetId: "lesson" })).toBe(true);
    expect((await provider.getStudyPlan())[0]).toMatchObject({ status: "planned", targetId: "lesson", calendarDay: date });
  });
});

// ---------- getProgress ----------

describe("getProgress", () => {
  function weekStart(): Date {
    return startOfLocalWeek(new Date());
  }

  it("aggregates week totals, all-time lessons, trend and mastery from own rows", async () => {
    seedCourse(USER_A, "c1", { name: "Toán giải tích" });
    seedCourse(USER_A, "c2", { name: "Vật lý" });
    seedQuiz(USER_A, "c1", null, "q1");
    seedQuiz(USER_A, "c2", null, "q2");
    // This week: exact week start (lesson, Sunday) + a quiz session on
    // Wednesday (deterministic even when the suite runs on a Sunday). Last
    // week: one lesson (still counts all-time) + one quiz session (never in
    // totals).
    seedSession(USER_A, weekStart().toISOString(), 30, { courseId: "c1" });
    seedSession(
      USER_A,
      new Date(weekStart().getTime() + 3 * 86_400_000).toISOString(),
      45,
      { kind: "quiz", courseId: "c1" },
    );
    seedSession(USER_A, new Date(weekStart().getTime() - 3 * 86_400_000).toISOString(), 25);
    seedSession(USER_A, new Date(weekStart().getTime() - 6 * 86_400_000).toISOString(), 60, {
      kind: "quiz",
    });
    seedAttempt(USER_A, "c1", "q1", "a1", 70, "2026-10-20T12:00:00Z");
    seedAttempt(USER_A, "c1", "q1", "a2", 50, "2026-10-21T12:00:00Z");
    seedAttempt(USER_A, "c2", "q2", "a3", 100, "2026-10-19T12:00:00Z");
    seedGap(USER_A, "c1", "g1", { topic: "Tích phân", accuracyPct: 35 });

    const progress = await asA.getProgress();

    expect(progress.totals).toEqual({
      hoursThisWeek: 1.3, // round1(75 / 60)
      lessonsCompleted: 2, // the two lesson-kind sessions, all-time
      sessionsThisWeek: 2,
      accuracyPct: 73, // round((70 + 50 + 100) / 3)
      cardsReviewed: 0,
      quizzesTaken: 3,
    });
    expect(progress.weeklyHours[0].hours).toBe(0.5); // the week-start session is Sunday
    expect(progress.weeklyHours[3].hours).toBe(0.8); // round1(45/60), Wednesday
    // 3 most recent attempts, re-ordered oldest -> newest.
    expect(progress.accuracyTrend.map((p) => p.pct)).toEqual([100, 70, 50]);
    expect(progress.courseMastery.map((m) => [m.courseId, m.percent])).toEqual([
      ["c1", 60],
      ["c2", 100],
    ]);
    expect(progress.gaps.map((g) => g.topic)).toEqual(["Tích phân"]);
    expect(progress.recentSessions[0]).toMatchObject({ minutes: 45, kind: "quiz" });
  });

  it("includes a session exactly at the week start and excludes one millisecond earlier", async () => {
    seedSession(USER_A, weekStart().toISOString(), 30);
    seedSession(USER_A, new Date(weekStart().getTime() - 1).toISOString(), 30);

    const progress = await asA.getProgress();

    expect(progress.totals.sessionsThisWeek).toBe(1);
    expect(progress.totals.hoursThisWeek).toBe(0.5);
  });

  it("caps recentSessions at the 10 newest", async () => {
    for (let i = 1; i <= 12; i += 1) {
      seedSession(USER_A, new Date(Date.now() - i * 60_000).toISOString(), i);
    }

    const progress = await asA.getProgress();

    expect(progress.recentSessions).toHaveLength(10);
    expect(progress.recentSessions[0].minutes).toBe(1); // newest first
  });

  it("shows nothing of another user's data", async () => {
    seedCourse(USER_B, "b-course");
    seedQuiz(USER_B, "b-course", null, "b-q");
    seedAttempt(USER_B, "b-course", "b-q", "b-a", 100, "2026-10-20T12:00:00Z");
    seedSession(USER_B, new Date().toISOString(), 60);
    seedGap(USER_B, "b-course", "b-g", { topic: "Tích phân", accuracyPct: 35 });

    const progress = await asA.getProgress();

    expect(progress.totals).toEqual({
      hoursThisWeek: 0,
      lessonsCompleted: 0,
      sessionsThisWeek: 0,
      accuracyPct: 0,
      cardsReviewed: 0,
      quizzesTaken: 0,
    });
    expect(progress.courseMastery).toEqual([]);
    expect(progress.gaps).toEqual([]);
    expect(progress.recentSessions).toEqual([]);
  });
});

// ---------- tutor conversations ----------

const turn = (content = "nội dung", role: "user" | "assistant" = "user"): TutorConversationTurn => ({
  role,
  content,
  at: "2026-10-25T00:00:00Z",
});

function mkTurns(n: number, content = "nội dung"): TutorConversationTurn[] {
  return Array.from({ length: n }, () => turn(content));
}

function seedConversation(
  userId: string,
  id: string,
  options?: {
    courseId?: string | null;
    title?: string;
    messages?: string;
    archivedAt?: string | null;
    updatedAt?: string;
  },
) {
  db.prepare(
    "insert into tutor_conversations (id, user_id, course_id, title, messages, archived_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    options?.courseId ?? null,
    options?.title ?? `Conv ${id}`,
    options?.messages ?? "[]",
    options?.archivedAt ?? null,
    "2026-10-07T00:00:00Z",
    options?.updatedAt ?? "2026-10-07T00:00:01Z",
  );
}

function convRow(id: string) {
  return db
    .prepare(
      "select user_id, course_id, title, messages, archived_at, created_at, updated_at from tutor_conversations where id = ?",
    )
    .get(id) as
    | {
        user_id: string;
        course_id: string | null;
        title: string;
        messages: string;
        archived_at: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;
}

describe("getTutorConversations", () => {
  it("lists active and archived conversations, newest-touched first, own only", async () => {
    seedConversation(USER_A, "tc1", { updatedAt: "2026-10-07T00:00:01Z" });
    seedConversation(USER_A, "tc2", {
      archivedAt: "2026-10-08T00:00:00Z",
      updatedAt: "2026-10-07T09:00:00Z",
    });
    seedConversation(USER_A, "tc3", { updatedAt: "2026-10-08T00:00:00Z" });
    seedConversation(USER_B, "bt1", { updatedAt: "2026-10-09T00:00:00Z" });

    const list = await asA.getTutorConversations();

    expect(list.active.map((c) => c.id)).toEqual(["tc3", "tc1"]);
    expect(list.archived.map((c) => c.id)).toEqual(["tc2"]);
    expect(list.active[0].archivedAt).toBeNull();
    expect(list.archived[0].archivedAt).toBe("2026-10-08T00:00:00Z");
  });
});

describe("createTutorConversation", () => {
  it("creates a scoped conversation and writes both timestamps itself", async () => {
    seedCourse(USER_A, "c1");
    const before = new Date().toISOString();

    const created = await asA.createTutorConversation({
      courseId: "c1",
      title: "Câu hỏi đầu tiên",
      messages: [turn("hỏi"), turn("đáp", "assistant")],
    });

    expect(created.title).toBe("Câu hỏi đầu tiên");
    expect(created.archivedAt).toBeNull();
    expect(created.messages.map((m) => m.content)).toEqual(["hỏi", "đáp"]);
    const row = convRow(created.id)!;
    expect(row.user_id).toBe(USER_A);
    expect(row.course_id).toBe("c1");
    expect(row.created_at >= before).toBe(true);
    expect(row.updated_at).toBe(row.created_at);
  });

  it("accepts a null course without needing one", async () => {
    const created = await asA.createTutorConversation({
      courseId: null,
      title: "tự do",
      messages: [],
    });
    expect(convRow(created.id)!.course_id).toBeNull();
  });

  it("rejects another user's course before writing (0004 parent-FK class)", async () => {
    seedCourse(USER_B, "b-course");

    await expect(
      asA.createTutorConversation({ courseId: "b-course", title: "trộm", messages: [] }),
    ).rejects.toThrow(/Parent course not found/);
    expect(db.prepare("select count(*) as n from tutor_conversations").get()).toEqual({ n: 0 });
  });

  it("accepts exactly 400 turns and rejects 401 before writing (the 0005 CHECK port)", async () => {
    const ok = await asA.createTutorConversation({
      courseId: null,
      title: "biên trên",
      messages: mkTurns(400),
    });
    expect(JSON.parse(convRow(ok.id)!.messages)).toHaveLength(400);

    await expect(
      asA.createTutorConversation({ courseId: null, title: "vượt trần", messages: mkTurns(401) }),
    ).rejects.toThrow(/400-turn/);
    expect(db.prepare("select count(*) as n from tutor_conversations").get()).toEqual({ n: 1 });
  });

  it("rejects invalid turns: foreign role, empty content, over-8000 content", async () => {
    await expect(
      asA.createTutorConversation({
        courseId: null,
        title: "x",
        messages: [{ ...turn(), role: "system" } as unknown as TutorConversationTurn],
      }),
    ).rejects.toThrow(/Invalid tutor message turn/);
    await expect(
      asA.createTutorConversation({ courseId: null, title: "x", messages: [turn("")] }),
    ).rejects.toThrow(/Invalid tutor message turn/);
    await expect(
      asA.createTutorConversation({
        courseId: null,
        title: "x",
        messages: [turn("x".repeat(8001))],
      }),
    ).rejects.toThrow(/Invalid tutor message turn/);
    // 8000 is the allowed ceiling.
    await asA.createTutorConversation({
      courseId: null,
      title: "biên dưới",
      messages: [turn("x".repeat(8000))],
    });
    expect(db.prepare("select count(*) as n from tutor_conversations").get()).toEqual({ n: 1 });
  });

  it("prunes the oldest active conversation at the 10-cap, never an archived one", async () => {
    for (let i = 0; i < 10; i += 1) {
      seedConversation(USER_A, `old-${i}`, { updatedAt: new Date(2026, 9, 1 + i).toISOString() });
    }
    seedConversation(USER_A, "arch", {
      archivedAt: "2026-10-05T00:00:00Z",
      updatedAt: new Date(2026, 8, 1).toISOString(), // oldest overall, but archived
    });

    await asA.createTutorConversation({ courseId: null, title: "mới", messages: [] });

    expect(convRow("old-0")).toBeUndefined();
    expect(convRow("arch")).toBeDefined();
    const rows = db.prepare("select archived_at from tutor_conversations").all() as Array<{
      archived_at: string | null;
    }>;
    expect(rows.filter((r) => r.archived_at === null)).toHaveLength(10);
  });

  it("never prunes another user's conversations", async () => {
    for (let i = 0; i < 10; i += 1) {
      seedConversation(USER_A, `a-${i}`, { updatedAt: new Date(2026, 9, 1 + i).toISOString() });
    }

    await asB.createTutorConversation({ courseId: null, title: "của B", messages: [] });

    const rows = db.prepare("select user_id, title from tutor_conversations").all() as Array<{
      user_id: string;
      title: string;
    }>;
    expect(rows.filter((r) => r.user_id === USER_A)).toHaveLength(10);
    expect(rows.filter((r) => r.user_id === USER_B)).toHaveLength(1);
  });
});

describe("appendTutorTurn", () => {
  it("appends turns, clears the archived flag and bumps updated_at", async () => {
    seedConversation(USER_A, "tc1", {
      messages: JSON.stringify([turn("hỏi cũ")]),
      archivedAt: "2026-10-08T00:00:00Z",
    });
    const before = new Date().toISOString();

    const updated = await asA.appendTutorTurn("tc1", [
      turn("hỏi mới"),
      turn("đáp mới", "assistant"),
    ]);

    expect(updated.messages.map((m) => m.content)).toEqual(["hỏi cũ", "hỏi mới", "đáp mới"]);
    expect(updated.archivedAt).toBeNull();
    expect(updated.updatedAt >= before).toBe(true);
  });

  it("throws for a conversation that is not the user's and leaves it untouched", async () => {
    seedConversation(USER_B, "bt1", { messages: JSON.stringify([turn("của B")]) });

    await expect(asA.appendTutorTurn("bt1", [turn("trộm")])).rejects.toThrow(/not found/i);
    const row = convRow("bt1")!;
    expect(JSON.parse(row.messages)).toHaveLength(1);
    expect(row.user_id).toBe(USER_B);
  });

  it("enforces the 400-turn ceiling on the merged messages", async () => {
    seedConversation(USER_A, "tc1", { messages: JSON.stringify(mkTurns(400)) });

    await expect(asA.appendTutorTurn("tc1", [turn("vượt")])).rejects.toThrow(/400-turn/);
    expect(JSON.parse(convRow("tc1")!.messages)).toHaveLength(400);

    seedConversation(USER_A, "tc2", { messages: JSON.stringify(mkTurns(399)) });
    const updated = await asA.appendTutorTurn("tc2", [turn("đúng biên")]);
    expect(updated.messages).toHaveLength(400);
  });
});

describe("renameTutorConversation / setTutorConversationArchived / deleteTutorConversation", () => {
  it("renames an own conversation and never a foreign one", async () => {
    seedConversation(USER_A, "tc1");
    seedConversation(USER_B, "bt1");

    await asA.renameTutorConversation("tc1", "Tên mới");
    await asA.renameTutorConversation("bt1", "đổi trộm");

    expect(convRow("tc1")!.title).toBe("Tên mới");
    expect(convRow("bt1")!.title).toBe("Conv bt1");
  });

  it("surfaces the schema title cap as a D1Error", async () => {
    seedConversation(USER_A, "tc1");

    await expect(asA.renameTutorConversation("tc1", "x".repeat(201))).rejects.toThrow(
      /CHECK constraint failed/,
    );
  });

  it("archives and unarchives an own conversation and never a foreign one", async () => {
    seedConversation(USER_A, "tc1");
    seedConversation(USER_B, "bt1");

    await asA.setTutorConversationArchived("tc1", true);
    await asA.setTutorConversationArchived("bt1", true);

    expect(convRow("tc1")!.archived_at).not.toBeNull();
    expect(convRow("bt1")!.archived_at).toBeNull();

    await asA.setTutorConversationArchived("tc1", false);
    expect(convRow("tc1")!.archived_at).toBeNull();
  });

  it("deletes an own conversation and never a foreign one", async () => {
    seedConversation(USER_A, "tc1");
    seedConversation(USER_B, "bt1");

    await asA.deleteTutorConversation("tc1");
    await asA.deleteTutorConversation("bt1");

    expect(convRow("tc1")).toBeUndefined();
    expect(convRow("bt1")).toBeDefined();
  });
});

// ============================================================ phase 9c library

// The library clock is pinned mid-week (Wednesday) so the weekly period key
// is deterministic — running the suite on a real Sunday would otherwise make
// "today" and the week start collide (the Task 5 seed lesson).
const LIBRARY_NOW = new Date("2026-10-28T10:00:00Z");
const LIBRARY_WEEK_KEY = "2026-10-25"; // local Sunday of LIBRARY_NOW

function seedSchool(id: string, name: string, shortName?: string) {
  db.prepare("insert into schools (id, name, short_name) values (?, ?, ?)").run(
    id,
    name,
    shortName ?? null,
  );
}

function seedSubject(id: string, name: string) {
  db.prepare("insert into subjects (id, name) values (?, ?)").run(id, name);
}

function seedLibraryDoc(
  userId: string,
  id: string,
  options?: {
    type?: "pdf" | "docx" | "txt";
    status?: "published" | "removed";
    schoolId?: string;
    subjectId?: string;
    title?: string;
    createdAt?: string;
    rawText?: string;
    previewHtml?: string | null;
    storagePath?: string;
    downloadsCount?: number;
  },
) {
  db.prepare(
    `insert into library_documents
       (id, user_id, school_id, subject_id, course_code, title, type, storage_path, file_hash, raw_text, preview_html, word_count, downloads_count, status, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    options?.schoolId ?? "school-a",
    options?.subjectId ?? "subject-a",
    null,
    options?.title ?? `Doc ${id}`,
    options?.type ?? "txt",
    options?.storagePath ?? `${userId}/${id}.${options?.type ?? "txt"}`,
    `hash-${id}`,
    options?.rawText ?? "văn bản mẫu",
    options?.previewHtml ?? null,
    120,
    options?.downloadsCount ?? 0,
    options?.status ?? "published",
    options?.createdAt ?? "2026-10-20T00:00:00Z",
  );
}

function seedGrant(userId: string, id: string, kind: string, periodKey: string, amount: number) {
  db.prepare(
    "insert into download_grants (id, user_id, kind, period_key, amount, granted_at) values (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, kind, periodKey, amount, LIBRARY_NOW.toISOString());
}

function seedLibraryXp(userId: string, amount: number) {
  const rows = amount / 10;
  const statement = db.prepare(
    "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values (?, ?, 10, 'library_upload', ?, ?)",
  );
  for (let i = 0; i < rows; i += 1) {
    statement.run(`lib-xp-${userId}-${amount}-${i}`, userId, `lib-xp-${amount}-${i}`, LIBRARY_NOW.toISOString());
  }
}

function grantRows(userId: string) {
  return db
    .prepare("select kind, period_key, amount from download_grants where user_id = ? order by kind, period_key")
    .all(userId) as { kind: string; period_key: string; amount: number }[];
}

function downloadRows(userId: string) {
  return db
    .prepare("select document_id from library_downloads where user_id = ? order by downloaded_at")
    .all(userId) as { document_id: string }[];
}

function libraryDocRow(id: string) {
  return db.prepare("select * from library_documents where id = ?").get(id) as
    | { downloads_count: number }
    | undefined;
}

describe("getLibraryCatalog", () => {
  it("lists the curated catalogs ordered by name", async () => {
    seedSchool("school-b", "Trường B", "TB");
    seedSchool("school-a", "Trường A", "TA");
    seedSubject("subject-b", "Vật lý");
    seedSubject("subject-a", "Giải tích");

    const catalog = await asA.getLibraryCatalog();
    expect(catalog.schools.map((s) => s.id)).toEqual(["school-a", "school-b"]);
    expect(catalog.schools[1]).toEqual({ id: "school-b", name: "Trường B", shortName: "TB", documentCount: 0 });
    expect(catalog.subjects.map((s) => s.id)).toEqual(["subject-a", "subject-b"]);
  });

  it("keeps a school without a short name optional", async () => {
    seedSchool("school-plain", "Trường không tên viết tắt");
    const catalog = await asA.getLibraryCatalog();
    expect(catalog.schools[0]).toEqual({ id: "school-plain", name: "Trường không tên viết tắt", documentCount: 0 });
  });

  it("counts published documents from any owner and includes empty and removed-only schools", async () => {
    seedSchool("school-a", "Trường A");
    seedSchool("removed-only", "Trường B");
    seedSchool("empty", "Trường C");
    seedSubject("subject-a", "Giải tích");
    seedLibraryDoc(USER_A, "one");
    seedLibraryDoc(USER_B, "two");
    seedLibraryDoc(USER_A, "removed", { status: "removed" });
    seedLibraryDoc(USER_A, "removed-other-school", { schoolId: "removed-only", status: "removed" });
    expect((await asA.getLibraryCatalog()).schools.map(({ id, documentCount }) => [id, documentCount]))
      .toEqual([["school-a", 2], ["removed-only", 0], ["empty", 0]]);
  });
});

describe("getLibraryDocuments", () => {
  beforeEach(() => {
    seedSchool("school-a", "Trường A");
    seedSchool("school-b", "Trường B");
    seedSubject("subject-a", "Giải tích");
    seedSubject("subject-b", "Vật lý");
  });

  it("lists every published document newest first with catalog names (shared content, not user-scoped)", async () => {
    seedLibraryDoc(USER_B, "lib-1", { schoolId: "school-b", subjectId: "subject-b", createdAt: "2026-10-21T00:00:00Z" });
    seedLibraryDoc(USER_A, "lib-2", { createdAt: "2026-10-22T00:00:00Z" });

    const cards = await asA.getLibraryDocuments();
    expect(cards.map((c) => c.id)).toEqual(["lib-2", "lib-1"]);
    expect(cards[1]).toMatchObject({
      id: "lib-1",
      schoolId: "school-b",
      schoolName: "Trường B",
      subjectId: "subject-b",
      subjectName: "Vật lý",
      type: "txt",
      wordCount: 120,
    });
  });

  it("never surfaces removed documents", async () => {
    seedLibraryDoc(USER_A, "lib-ok");
    seedLibraryDoc(USER_A, "lib-gone", { status: "removed" });
    expect((await asA.getLibraryDocuments()).map((c) => c.id)).toEqual(["lib-ok"]);
  });

  it("filters by school and subject", async () => {
    seedLibraryDoc(USER_A, "lib-1", { schoolId: "school-b", subjectId: "subject-b", createdAt: "2026-10-21T00:00:00Z" });
    seedLibraryDoc(USER_A, "lib-2", { schoolId: "school-a", subjectId: "subject-b", createdAt: "2026-10-22T00:00:00Z" });
    seedLibraryDoc(USER_A, "lib-3", { schoolId: "school-a", subjectId: "subject-a", createdAt: "2026-10-23T00:00:00Z" });

    expect((await asA.getLibraryDocuments({ schoolId: "school-a" })).map((c) => c.id)).toEqual([
      "lib-3",
      "lib-2",
    ]);
    expect(
      (await asA.getLibraryDocuments({ schoolId: "school-a", subjectId: "subject-a" })).map(
        (c) => c.id,
      ),
    ).toEqual(["lib-3"]);
    expect((await asA.getLibraryDocuments({ subjectId: "subject-b" })).map((c) => c.id)).toEqual([
      "lib-2",
      "lib-1",
    ]);
  });

  it("continues a filtered page through timestamp ties while a newer document is published", async () => {
    const filter = { schoolId: "school-a", subjectId: "subject-a" };
    for (const id of ["a", "d", "b", "c", "e"]) seedLibraryDoc(USER_A, id, filter);
    seedLibraryDoc(USER_B, "z-other-subject", { ...filter, subjectId: "subject-b" });
    seedLibraryDoc(USER_B, "z-other-school", { ...filter, schoolId: "school-b" });
    seedLibraryDoc(USER_B, "z-removed", { ...filter, status: "removed" });
    const first = await asA.getLibraryDocuments(filter, { limit: 2 });
    expect(first.map(({ id }) => id)).toEqual(["e", "d"]);
    expect(first[1].createdAt).toBe("2026-10-20T00:00:00Z");
    seedLibraryDoc(USER_B, "new", { ...filter, createdAt: "2026-10-21T00:00:00Z" });

    const second = await asA.getLibraryDocuments(filter, { limit: 2, cursor: first[1] });
    const third = await asA.getLibraryDocuments(filter, { limit: 2, cursor: second[1] });
    expect(second.map(({ id }) => id)).toEqual(["c", "b"]);
    expect(third.map(({ id }) => id)).toEqual(["a"]);
    expect((await asA.getLibraryDocuments(filter, { limit: 2 })).map(({ id }) => id)).toEqual(["new", "e"]);
  });
});

describe("getLibraryDocument", () => {
  beforeEach(() => {
    seedSchool("school-a", "Trường A");
    seedSubject("subject-a", "Giải tích");
  });

  it("returns the txt document's stored extraction as the preview", async () => {
    seedLibraryDoc(USER_A, "lib-txt", { rawText: "nội dung txt" });
    const detail = await asA.getLibraryDocument("lib-txt");
    expect(detail.text).toBe("nội dung txt");
    expect(detail.previewHtml).toBeUndefined();
    expect(detail).not.toHaveProperty("previewUrl");
  });

  it("returns the docx document's upload-time HTML as the preview", async () => {
    seedLibraryDoc(USER_A, "lib-docx", { type: "docx", previewHtml: "<p>chuyển đổi</p>" });
    const detail = await asA.getLibraryDocument("lib-docx");
    expect(detail.previewHtml).toBe("<p>chuyển đổi</p>");
    expect(detail.text).toBeUndefined();
    expect(detail).not.toHaveProperty("previewUrl");
  });

  it("returns a pending or ready page count without signing the original", async () => {
    const presign = vi.fn(async () => "https://r2.example/signed");
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presign });
    seedLibraryDoc(USER_A, "lib-pdf", { type: "pdf", storagePath: "a-user/lib-pdf.pdf" });

    expect(await provider.getLibraryDocument("lib-pdf")).not.toHaveProperty("pdfPageCount");
    db.prepare("insert into library_pdf_previews (document_id, page_count, next_page) values (?, 35, 21)").run("lib-pdf");
    const ready = await provider.getLibraryDocument("lib-pdf");
    expect(ready.pdfPageCount).toBe(35);
    expect(JSON.stringify(ready)).not.toContain("a-user/lib-pdf.pdf");
    expect(ready).not.toHaveProperty("previewUrl");
    expect(presign).not.toHaveBeenCalled();
  });

  it("serves a published PDF owned by another account without credits and denies new pages after removal", async () => {
    seedLibraryDoc(USER_B, "lib-shared", { type: "pdf" });
    seedLibraryDoc(USER_B, "lib-txt", { type: "txt" });
    db.prepare("insert into library_pdf_previews (document_id, page_count, next_page) values (?, 35, 2)").run("lib-shared");
    const readLibraryPreview = vi.fn(async () => new Response(new Uint8Array([137, 80, 78, 71])).body);
    const reader = providerFor(USER_A, "Alice", { readLibraryPreview });
    const guest = providerFor(USER_A, "Alice", {
      readLibraryPreview,
      resolveUser: async () => { throw new Error("not signed in"); },
    });
    await expect(guest.getLibraryPdfPage("lib-shared", 1)).rejects.toThrow("not signed in");
    expect(await reader.getLibraryPdfPage("lib-shared", 1)).toBeNull();
    expect(await reader.getLibraryPdfPage("lib-txt", 1)).toBeNull();
    db.prepare("update library_pdf_previews set next_page = 21 where document_id = ?").run("lib-shared");
    expect(await reader.getLibraryPdfPage("lib-shared", 21)).toBeNull();
    expect(await reader.getLibraryPdfPage("lib-shared", 20)).not.toBeNull();
    // Pre-cap checkpoints can already have page 21 on disk. Keep it private.
    db.prepare("update library_pdf_previews set next_page = 36 where document_id = ?").run("lib-shared");
    expect(await reader.getLibraryPdfPage("lib-shared", 21)).toBeNull();
    expect(await reader.getLibraryPdfPage("lib-shared", 36)).toBeNull();
    expect(await reader.getLibraryPdfPage("lib-shared", 0)).toBeNull();
    expect(await new Response(await reader.getLibraryPdfPage("lib-shared", 1)).bytes()).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect(readLibraryPreview.mock.calls).toEqual([
      ["library-previews/pdf/v1/lib-shared/20.png"], ["library-previews/pdf/v1/lib-shared/1.png"],
    ]);
    db.prepare("update library_documents set status = 'removed' where id = ?").run("lib-shared");
    expect(await reader.getLibraryPdfPage("lib-shared", 17)).toBeNull();
    expect(readLibraryPreview).toHaveBeenCalledTimes(2);
    expect(downloadRows(USER_A)).toEqual([]);
  });

  it("returns bounded excerpts without the tail of legacy TXT and DOCX rows", async () => {
    const start = "Đ".repeat(6_000);
    seedLibraryDoc(USER_A, "long-txt", { rawText: start + "MARKER" });
    seedLibraryDoc(USER_A, "long-docx", { type: "docx", previewHtml: `<p><em>${start}MARKER</em></p>` });
    expect((await asA.getLibraryDocument("long-txt")).text).toBe(start);
    expect((await asA.getLibraryDocument("long-docx")).previewHtml).toBe(`<p><em>${start}</em></p>`);
  });

  it("is shared content: A reads B's published document", async () => {
    seedLibraryDoc(USER_B, "lib-b", { title: "Tài liệu của B" });
    const detail = await asA.getLibraryDocument("lib-b");
    expect(detail.title).toBe("Tài liệu của B");
  });

  it("throws for a missing id and refuses a removed document", async () => {
    seedLibraryDoc(USER_A, "lib-gone", { status: "removed" });
    await expect(asA.getLibraryDocument("lib-404")).rejects.toThrow(/Library document not found/);
    await expect(asA.getLibraryDocument("lib-gone")).rejects.toThrow(/Library document not found/);
  });
});

describe("downloadLibraryDocument (credits wallet)", () => {
  it("ignores study XP for new credit grants and keeps existing credits spendable", async () => {
    const provider = providerFor(USER_A, "Alice", { createPresignedGetUrl: async () => "https://r2.example/signed" });
    for (let i = 0; i < 25; i += 1) {
      seedLedger(USER_A, 20, new Date(Date.UTC(2026, 9, 1, 0, 0, i)).toISOString());
    }
    expect(await asA.getDownloadWallet()).toMatchObject({ balance: 0, level: 1, xp: 0 });
    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: false, reason: "insufficientCredits" });
    seedGrant(USER_A, "existing-credit", "level_up", "2", 1);
    expect(await asA.getDownloadWallet()).toMatchObject({ balance: 1, level: 1, xp: 0 });
    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    expect(grantRows(USER_A)).toEqual([{ kind: "level_up", period_key: "2", amount: 1 }]);
  });
  const presignStub = vi.fn(async () => "https://r2.example/signed");

  beforeEach(() => {
    presignStub.mockClear();
    seedSchool("school-a", "Trường A");
    seedSubject("subject-a", "Giải tích");
    seedLibraryDoc(USER_B, "lib-b", { type: "txt", storagePath: "b/lib-b.txt" });
  });

  it("gives a level-1 account nothing: rejected with balance 0 and no rows written", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    const result = await provider.downloadLibraryDocument("lib-b");
    expect(result).toEqual({
      ok: false,
      reason: "insufficientCredits",
      wallet: {
        balance: 0,
        level: 1,
        xp: 0,
        xpToNextLevel: 500,
        nextLevelUpAmount: 5,
        weeklyAmount: 0,
      },
    });
    expect(grantRows(USER_A)).toEqual([]);
    expect(downloadRows(USER_A)).toEqual([]);
    expect(presignStub).not.toHaveBeenCalled();
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(0);
  });

  it("lazy-grants a fresh level-3 wallet (two bundles + this week's drip), then spends 1 credit per download", async () => {
    seedLibraryXp(USER_A, 1000); // level 3
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    const first = await provider.downloadLibraryDocument("lib-b");
    expect(first).toEqual({ ok: true, url: "https://r2.example/signed" });
    // 5 (lv2) + 15 (lv3) + 2 (this week) = 22 granted, 1 spent
    expect(grantRows(USER_A)).toEqual([
      { kind: "level_up", period_key: "2", amount: 5 },
      { kind: "level_up", period_key: "3", amount: 15 },
      { kind: "weekly", period_key: LIBRARY_WEEK_KEY, amount: 2 },
    ]);
    expect(downloadRows(USER_A)).toEqual([{ document_id: "lib-b" }]);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(1);
    expect(presignStub).toHaveBeenCalledWith({
      storagePath: "b/lib-b.txt",
      mode: "attachment",
      filename: "library-lib-b.txt",
      expiresInSeconds: 300,
    });

    // The same wallet access again: grants are idempotent, the spend is not.
    const second = await provider.downloadLibraryDocument("lib-b");
    expect(second).toEqual({ ok: true, url: "https://r2.example/signed" });
    expect(grantRows(USER_A)).toHaveLength(3);
    expect(downloadRows(USER_A)).toHaveLength(2);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(2);
  });

  it("carries the wallet info in the rejection after the balance runs dry", async () => {
    seedLibraryXp(USER_A, 1000);
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    for (let i = 0; i < 22; i += 1) {
      const result = await provider.downloadLibraryDocument("lib-b");
      expect(result.ok).toBe(true);
    }
    const rejected = await provider.downloadLibraryDocument("lib-b");
    expect(rejected).toMatchObject({
      ok: false,
      reason: "insufficientCredits",
      wallet: { balance: 0, level: 3, xp: 1000, nextLevelUpAmount: 30, weeklyAmount: 2, xpToNextLevel: 500 },
    });
    expect(downloadRows(USER_A)).toHaveLength(22);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(22);
  });

  it("skips a grant that exceeds the headroom (never truncates) and re-issues it in full once downloads free room", async () => {
    // Balance 199 (one seeded grant), level 2: pending = lv2 bundle (5) +
    // this week's drip (1), headroom = 1 — the bundle is skipped whole, the
    // drip fits exactly.
    seedLibraryXp(USER_A, 500);
    seedGrant(USER_A, "seed-grant", "weekly", "seeded", 199);
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    expect(grantRows(USER_A)).toEqual([
      { kind: "weekly", period_key: LIBRARY_WEEK_KEY, amount: 1 },
      { kind: "weekly", period_key: "seeded", amount: 199 },
    ]);
    // 200 granted - 1 spent = 199 balance; four more downloads bring it to
    // 195 and the skipped bundle keeps staying out (5 > 4 at the tightest).
    for (let i = 0; i < 4; i += 1) {
      expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    }
    expect(grantRows(USER_A).find((g) => g.period_key === "2")).toBeUndefined();

    // The next access re-issues the bundle IN FULL (amount 5, never 4 or
    // less). The grant lands at the top of that same access, so the balance
    // touches exactly 200 (grants 205 - 0 further spends) and immediately
    // drops to 199 with the access's own download — the cap is never crossed.
    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    expect(grantRows(USER_A).find((g) => g.period_key === "2")).toEqual({
      kind: "level_up",
      period_key: "2",
      amount: 5,
    });
    const grants = grantRows(USER_A).reduce((sum, g) => sum + g.amount, 0);
    expect(grants - downloadRows(USER_A).length).toBe(199);
  });

  it("never back-fills missed weeks: only the current week's drip is owed", async () => {
    seedLibraryXp(USER_A, 1500); // level 4
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    await provider.downloadLibraryDocument("lib-b");
    expect(grantRows(USER_A).filter((g) => g.kind === "weekly")).toEqual([
      { kind: "weekly", period_key: LIBRARY_WEEK_KEY, amount: 5 },
    ]);

    // A week later: exactly one new drip row for the new week, the old week's
    // key is never inserted retroactively.
    const nextWeekProvider = providerFor(USER_A, "Alice", {
      now: () => new Date("2026-11-04T10:00:00Z"),
      createPresignedGetUrl: presignStub,
    });
    await nextWeekProvider.downloadLibraryDocument("lib-b");
    expect(grantRows(USER_A).filter((g) => g.kind === "weekly")).toEqual([
      { kind: "weekly", period_key: LIBRARY_WEEK_KEY, amount: 5 },
      { kind: "weekly", period_key: "2026-11-01", amount: 5 },
    ]);
  });

  it("blocks the download that would run the balance below zero", async () => {
    seedLibraryXp(USER_A, 500); // level 2
    // Both level-2 grants already claimed; 6 granted - 5 spent = 1 left.
    seedGrant(USER_A, "seed-bundle", "level_up", "2", 5);
    seedGrant(USER_A, "seed-drip", "weekly", LIBRARY_WEEK_KEY, 1);
    const spend = db.prepare(
      "insert into library_downloads (id, user_id, document_id, downloaded_at) values (?, ?, ?, ?)",
    );
    for (let i = 0; i < 5; i += 1) {
      spend.run(`seed-spend-${i}`, USER_A, "lib-b", LIBRARY_NOW.toISOString());
    }
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    expect(downloadRows(USER_A)).toHaveLength(6); // balance now exactly 0
    const rejected = await provider.downloadLibraryDocument("lib-b");
    expect(rejected).toMatchObject({ ok: false, reason: "insufficientCredits", wallet: { balance: 0 } });
    expect(downloadRows(USER_A)).toHaveLength(6);
    // The seeded spend rows bypass the provider, so the counter only saw the
    // one provider-driven download.
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(1);
  });

  it("spends the last credit only once across concurrent requests for different documents", async () => {
    seedLibraryDoc(USER_B, "lib-other", { type: "txt" });
    seedGrant(USER_A, "last-credit", "weekly", "seeded", 1);
    seedGrant(USER_B, "other-wallet", "weekly", "seeded", 5);
    const options = { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub };
    const results = await Promise.all([
      providerFor(USER_A, "Alice", options).downloadLibraryDocument("lib-b"),
      providerFor(USER_A, "Alice", options).downloadLibraryDocument("lib-other"),
    ]);

    expect(results.filter((result) => result.ok)).toEqual([{ ok: true, url: "https://r2.example/signed" }]);
    expect(results.filter((result) => !result.ok)).toMatchObject([
      { ok: false, reason: "insufficientCredits", wallet: { balance: 0 } },
    ]);
    const winner = results[0].ok ? "lib-b" : "lib-other";
    expect(downloadRows(USER_A)).toEqual([{ document_id: winner }]);
    expect(downloadRows(USER_B)).toEqual([]);
    expect(grantRows(USER_A)).toHaveLength(1);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(Number(winner === "lib-b"));
    expect(libraryDocRow("lib-other")!.downloads_count).toBe(Number(winner === "lib-other"));
  });

  it("denies a document removed between the preliminary read and the spend", async () => {
    seedGrant(USER_A, "last-credit", "weekly", "seeded", 1);
    const signer = vi.fn(async () => {
        db.prepare("update library_documents set status = 'removed' where id = ?").run("lib-b");
        return "https://r2.example/signed";
    });
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: signer });

    await expect(provider.downloadLibraryDocument("lib-b")).rejects.toThrow(/Library document not found/);
    expect(downloadRows(USER_A)).toEqual([]);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(0);
    expect(signer).toHaveBeenCalledTimes(1);
  });

  it("rolls back the spend if the document counter update fails", async () => {
    seedGrant(USER_A, "last-credit", "weekly", "seeded", 1);
    db.exec(`create trigger reject_library_counter before update of downloads_count on library_documents
      begin select raise(abort, 'counter update failed'); end;`);
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    await expect(provider.downloadLibraryDocument("lib-b")).rejects.toThrow(/counter update failed/);
    expect(downloadRows(USER_A)).toEqual([]);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(0);
    expect(presignStub).toHaveBeenCalledTimes(1);
  });

  it("keeps the last credit and counter if URL signing fails", async () => {
    seedGrant(USER_A, "last-credit", "weekly", "seeded", 1);
    presignStub.mockRejectedValueOnce(new Error("signing unavailable"));
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });
    await expect(provider.downloadLibraryDocument("lib-b")).rejects.toThrow(/signing unavailable/);
    expect(downloadRows(USER_A)).toEqual([]);
    expect(libraryDocRow("lib-b")!.downloads_count).toBe(0);
    expect(await provider.downloadLibraryDocument("lib-b")).toMatchObject({ ok: true });
    expect(downloadRows(USER_A)).toHaveLength(1);
  });

  it("throws for a missing id and refuses a removed document", async () => {
    seedLibraryDoc(USER_A, "lib-gone", { status: "removed" });
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    await expect(provider.downloadLibraryDocument("lib-404")).rejects.toThrow(
      /Library document not found/,
    );
    await expect(provider.downloadLibraryDocument("lib-gone")).rejects.toThrow(
      /Library document not found/,
    );
    expect(presignStub).not.toHaveBeenCalled();
  });

  it("keeps the spend rows append-only: grants are insert-only, the document counter is the only UPDATE", async () => {
    seedLibraryXp(USER_A, 500);
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, createPresignedGetUrl: presignStub });

    await provider.downloadLibraryDocument("lib-b");
    await provider.downloadLibraryDocument("lib-b");
    // The grant set never mutates (no re-grant, no rewrite) and the spend rows
    // accumulate one per download — balance stays SUM(grants) - COUNT(spend).
    const grants = grantRows(USER_A);
    expect(grants).toHaveLength(2); // lv2 bundle + weekly drip
    expect(downloadRows(USER_A)).toHaveLength(2);
    expect(grants.reduce((s, g) => s + g.amount, 0) - 2).toBe(4);
  });
});

describe("reportLibraryDocument", () => {
  beforeEach(() => {
    seedSchool("school-a", "Trường A");
    seedSubject("subject-a", "Giải tích");
    seedLibraryDoc(USER_B, "lib-b");
  });

  it("records one report row per user per document", async () => {
    await asA.reportLibraryDocument("lib-b");
    await asA.reportLibraryDocument("lib-b"); // repeat report is a no-op

    const reports = db.prepare("select user_id from document_reports").all() as { user_id: string }[];
    expect(reports).toEqual([{ user_id: USER_A }]);
  });

  it("lets several users report the same document", async () => {
    await asA.reportLibraryDocument("lib-b");
    await asB.reportLibraryDocument("lib-b");
    const reports = db.prepare("select user_id from document_reports order by user_id").all() as {
      user_id: string;
    }[];
    expect(reports.map((r) => r.user_id)).toEqual([USER_A, USER_B]);
  });

  it("throws for a missing or removed document", async () => {
    seedLibraryDoc(USER_A, "lib-gone", { status: "removed" });
    await expect(asA.reportLibraryDocument("lib-404")).rejects.toThrow(/Library document not found/);
    await expect(asA.reportLibraryDocument("lib-gone")).rejects.toThrow(/Library document not found/);
    expect(db.prepare("select count(*) as n from document_reports").get() as { n: number }).toEqual({ n: 0 });
  });
});

describe("findLibraryDocumentByHash / createLibraryDocument (phase 9c upload)", () => {
  beforeEach(() => {
    seedSchool("school-a", "Trường A");
    seedSubject("subject-a", "Giải tích");
    seedLibraryDoc(USER_B, "lib-b", { type: "txt", storagePath: "b-user/lib-b.txt" });
  });

  const textBytes = (text: string) => new TextEncoder().encode(text);

  function uploadInput(overrides?: Partial<Parameters<DataProvider["createLibraryDocument"]>[0]>) {
    return {
      schoolId: "school-a",
      subjectId: "subject-a",
      title: "Tài liệu A",
      type: "txt" as const,
      fileBytes: textBytes("nội dung tài liệu"),
      contentType: "text/plain",
      fileHash: `hash-${Math.random()}`,
      rawText: "nội dung tài liệu",
      wordCount: 60,
      ...overrides,
    };
  }

  it("publishes only one document for equivalent concurrent uploads", async () => {
    const input = uploadInput();
    const results = await Promise.allSettled([
      asA.createLibraryDocument(input),
      asB.createLibraryDocument(input),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(db.prepare("select count(*) as n from library_documents where file_hash = ?")
      .get(input.fileHash)).toEqual({ n: 1 });
  });

  it("stores the row, uploads under library/<id>.<type> and awards +10 XP", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    const result = await provider.createLibraryDocument(uploadInput());

    expect(result.xpAwarded).toBe(true);
    const row = db
      .prepare("select * from library_documents where id = ?")
      .get(result.id) as Record<string, unknown>;
    expect(row).toMatchObject({
      user_id: USER_A,
      school_id: "school-a",
      subject_id: "subject-a",
      title: "Tài liệu A",
      type: "txt",
      file_hash: expect.any(String),
      word_count: 60,
      downloads_count: 0,
      status: "published",
    });
    expect(row.storage_path).toMatch(/^library\/.+\.txt$/);
    expect(row.preview_html).toBeNull();
    expect(uploadMaterialFile).toHaveBeenCalledWith(
      row.storage_path,
      expect.any(Uint8Array),
      "text/plain",
    );
    const ledger = db
      .prepare("select source, amount, description from xp_ledger where user_id = ?")
      .all(USER_A) as { source: string; amount: number; description: string }[];
    expect(ledger).toEqual([
      { source: "library_upload", amount: 10, description: `libup:${result.id}` },
    ]);
  });

  it("rolls the row back when the upload fails: no orphan row, no XP", async () => {
    uploadMaterialFile.mockRejectedValueOnce(new Error("R2 down"));
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    await expect(provider.createLibraryDocument(uploadInput())).rejects.toThrow(/R2 down/);

    expect(
      (db.prepare("select count(*) as n from library_documents").get() as { n: number }).n,
    ).toBe(1); // only the B seed
    expect(
      (db.prepare("select count(*) as n from xp_ledger where user_id = ?").get(USER_A) as { n: number }).n,
    ).toBe(0);
  });

  it("publishes a new PDF and its job together only after the original upload completes", async () => {
    let finishUpload!: () => void;
    let uploadStarted!: () => void;
    const started = new Promise<void>((resolve) => { uploadStarted = resolve; });
    uploadMaterialFile.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishUpload = resolve;
      uploadStarted();
    }));
    const created = asA.createLibraryDocument(uploadInput({ type: "pdf" }));
    await started;
    expect(db.prepare("select user_id, state from library_original_uploads").all())
      .toEqual([{ user_id: USER_A, state: "uploading" }]);
    expect(db.prepare("select id from library_documents where type = 'pdf'").all()).toEqual([]);
    expect(db.prepare("select document_id from library_pdf_previews").all()).toEqual([]);
    finishUpload();
    const { id } = await created;
    expect(libraryDocRow(id)).toMatchObject({ status: "published", type: "pdf" });
    expect(db.prepare("select document_id, next_page from library_pdf_previews").all())
      .toEqual([{ document_id: id, next_page: 1 }]);
    expect(db.prepare("select document_id from library_original_uploads").all()).toEqual([]);
  });

  it("keeps the orphan key for retry when publish rolls back and R2 delete fails", async () => {
    const originals = new Set<string>();
    uploadMaterialFile.mockImplementation(async (key) => { originals.add(key); });
    const remove = vi.fn<(key: string) => Promise<void>>().mockRejectedValueOnce(new Error("R2 down"));
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW, deleteLibraryOriginal: remove });
    db.exec(`create trigger reject_preview_job before insert on library_pdf_previews
      begin select raise(abort, 'job insert failed'); end;`);
    await expect(provider.createLibraryDocument(uploadInput({ type: "pdf" }))).rejects.toThrow(/job insert failed/);
    const [key] = originals;
    expect(remove).toHaveBeenCalledWith(key);
    expect(db.prepare("select user_id, storage_path, state from library_original_uploads").all())
      .toEqual([{ user_id: USER_A, storage_path: key, state: "cleanup" }]);
    expect(db.prepare("select id from library_documents where type = 'pdf'").all()).toEqual([]);
    expect(db.prepare("select document_id from library_pdf_previews").all()).toEqual([]);
  });

  it("keeps the original when D1 commits publication but its response is lost", async () => {
    const base = sqliteTransport(db);
    const losingClient = new D1Client({ accountId: "a", databaseId: "d", apiToken: "t" }, async (url, init) => {
      const response = await base(url, init);
      if (typeof init.body === "string" && JSON.parse(init.body).batch?.[0]?.sql.includes("insert into library_documents")) {
        throw new Error("response lost");
      }
      return response;
    });
    const remove = vi.fn(async () => {});
    const provider = providerFor(USER_A, "Alice", { client: losingClient, deleteLibraryOriginal: remove });
    const { id } = await provider.createLibraryDocument(uploadInput({ type: "pdf" }));
    expect(libraryDocRow(id)).toMatchObject({ status: "published" });
    expect(db.prepare("select document_id from library_pdf_previews").all()).toEqual([{ document_id: id }]);
    expect(remove).not.toHaveBeenCalled();
    expect(db.prepare("select document_id from library_original_uploads").all()).toEqual([]);
  });

  it("caps the XP award at 3 uploads per local day; the 4th stores without XP", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await provider.createLibraryDocument(uploadInput({ title: `Tài liệu ${i}` })));
    }

    expect(results.map((r) => r.xpAwarded)).toEqual([true, true, true, false]);
    const ledger = db
      .prepare("select source from xp_ledger where user_id = ?")
      .all(USER_A) as { source: string }[];
    expect(ledger).toHaveLength(3);
    expect(
      (db.prepare("select count(*) as n from library_documents where user_id = ?").get(USER_A) as { n: number }).n,
    ).toBe(4);
  });

  it("probes the catalog parents (existence, not ownership)", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    await expect(provider.createLibraryDocument(uploadInput({ schoolId: "school-404" }))).rejects.toThrow(
      /School not found/,
    );
    await expect(provider.createLibraryDocument(uploadInput({ subjectId: "subject-404" }))).rejects.toThrow(
      /Subject not found/,
    );
    // B's document must be the only row in the table.
    expect(
      (db.prepare("select count(*) as n from library_documents").get() as { n: number }).n,
    ).toBe(1);
  });

  it("keeps the DOCX preview HTML and nulls it for pdf/txt", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    const docx = await provider.createLibraryDocument(
      uploadInput({ type: "docx", previewHtml: "<p>chuyển đổi</p>", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
    );
    const txt = await provider.createLibraryDocument(uploadInput());

    const docxRow = db.prepare("select preview_html from library_documents where id = ?").get(docx.id) as {
      preview_html: string;
    };
    expect(docxRow.preview_html).toBe("<p>chuyển đổi</p>");
    const txtRow = db.prepare("select preview_html from library_documents where id = ?").get(txt.id) as {
      preview_html: null;
    };
    expect(txtRow.preview_html).toBeNull();
  });

  it("finds any document by its hash regardless of owner (shared content)", async () => {
    const provider = providerFor(USER_A, "Alice", { now: () => LIBRARY_NOW });

    await expect(provider.findLibraryDocumentByHash("hash-lib-b")).resolves.toEqual({ id: "lib-b" });
    await expect(provider.findLibraryDocumentByHash("hash-miss")).resolves.toBeNull();
  });

  it("supports concurrent uploads: the storage path is final at insert (no placeholder UNIQUE race)", async () => {
    // The audit's race: with a "" placeholder + a finalize UPDATE, a second
    // upload inserting inside the first's upload window hits the UNIQUE
    // (storage_path) index. The slow upload stub pins that window open.
    const slowUpload = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    const provider = createD1DataProvider({
      client: client(),
      resolveUser: async () => ({ userId: USER_A, displayName: "Alice" }),
      uploadMaterialFile: slowUpload,
      now: () => LIBRARY_NOW,
    });

    const results = await Promise.all([
      provider.createLibraryDocument(uploadInput({ title: "Tài liệu 1" })),
      provider.createLibraryDocument(uploadInput({ title: "Tài liệu 2" })),
    ]);

    expect(results).toHaveLength(2);
    const paths = (
      db.prepare("select storage_path from library_documents where user_id = ? order by storage_path").all(USER_A) as {
        storage_path: string;
      }[]
    ).map((r) => r.storage_path);
    expect(paths).toHaveLength(2);
    expect(new Set(paths).size).toBe(2);
    expect(paths.every((p) => p.startsWith("library/"))).toBe(true);
  });
});

describe("task management", () => {
  const minutes = { priority: 4, difficulty: 3, estimatedMinutes: 90 };

  it("creates tasks with and without a course, defaulting to todo", async () => {
    const course = await asA.createCourse({ name: "Calc 2", goal: "", color: "primary" });
    expect(await asA.saveTask({ title: "Làm bài tập chuỗi số", deadline: "2026-12-10", ...minutes, courseId: course.id })).toBe(true);
    expect(await asA.saveTask({ title: "Chuẩn bị thuyết trình", deadline: "2026-12-12", priority: 2, difficulty: 2, estimatedMinutes: 45 })).toBe(true);
    const tasks = await asA.getTasks();
    expect(tasks).toHaveLength(2);
    expect(tasks.find((t) => t.title === "Làm bài tập chuỗi số")).toMatchObject({
      courseId: course.id,
      status: "todo",
      deadline: "2026-12-10T00:00:00.000Z",
      ...minutes,
    });
    expect(tasks.find((t) => t.title === "Chuẩn bị thuyết trình")?.courseId).toBeUndefined();
    expect(await asB.getTasks()).toEqual([]);
  });

  it("rejects a foreign or missing course and inserts nothing", async () => {
    const foreign = await asB.createCourse({ name: "B course", goal: "", color: "primary" });
    expect(await asA.saveTask({ title: "Việc của A", deadline: "2026-12-10", ...minutes, courseId: foreign.id })).toBe(false);
    expect(await asA.saveTask({ title: "Việc của A", deadline: "2026-12-10", ...minutes, courseId: "no-such-course" })).toBe(false);
    expect(await asA.getTasks()).toEqual([]);
  });

  it("edits fields while keeping the id and current status", async () => {
    expect(await asA.saveTask({ title: "Báo cáo", deadline: "2026-12-20", priority: 3, difficulty: 3, estimatedMinutes: 60 })).toBe(true);
    const [created] = await asA.getTasks();
    await asA.setTaskStatus(created.id, "in_progress");
    const course = await asA.createCourse({ name: "DSA", goal: "", color: "primary" });
    expect(await asA.saveTask({
      id: created.id, title: "Báo cáo Dijkstra", deadline: "2026-12-05",
      priority: 5, difficulty: 4, estimatedMinutes: 180, courseId: course.id,
    })).toBe(true);
    const [edited] = await asA.getTasks();
    expect(edited).toMatchObject({
      id: created.id,
      status: "in_progress",
      title: "Báo cáo Dijkstra",
      deadline: "2026-12-05T00:00:00.000Z",
      priority: 5,
      difficulty: 4,
      estimatedMinutes: 180,
      courseId: course.id,
    });
  });

  it("lets an edit clear the course", async () => {
    const course = await asA.createCourse({ name: "Calc 2", goal: "", color: "primary" });
    expect(await asA.saveTask({ title: "Việc có môn", deadline: "2026-12-10", ...minutes, courseId: course.id })).toBe(true);
    const [created] = await asA.getTasks();
    expect(await asA.saveTask({ id: created.id, title: "Việc không môn", deadline: "2026-12-11", priority: 1, difficulty: 1, estimatedMinutes: 15 })).toBe(true);
    const [edited] = await asA.getTasks();
    expect(edited.courseId).toBeUndefined();
  });

  it("rejects edits of foreign or missing tasks", async () => {
    expect(await asB.saveTask({ title: "Việc của B", deadline: "2026-12-10", ...minutes })).toBe(true);
    const [bTask] = await asB.getTasks();
    expect(await asA.saveTask({ id: bTask.id, title: "Chiếm quyền", deadline: "2026-12-01", priority: 1, difficulty: 1, estimatedMinutes: 1 })).toBe(false);
    expect(await asA.saveTask({ id: "missing-task", title: "Không tồn tại", deadline: "2026-12-01", priority: 1, difficulty: 1, estimatedMinutes: 1 })).toBe(false);
    expect(await asB.getTasks()).toEqual([expect.objectContaining({ title: "Việc của B" })]);
    expect(await asA.getTasks()).toEqual([]);
  });

  it("reorders by the edited deadline", async () => {
    expect(await asA.saveTask({ title: "Muộn", deadline: "2026-12-20", ...minutes })).toBe(true);
    expect(await asA.saveTask({ title: "Sớm", deadline: "2026-12-25", ...minutes })).toBe(true);
    expect((await asA.getTasks()).map((t) => t.title)).toEqual(["Muộn", "Sớm"]);
    const muon = (await asA.getTasks())[0];
    expect(await asA.saveTask({ id: muon.id, title: "Muộn hơn nữa", deadline: "2026-12-30", ...minutes })).toBe(true);
    expect((await asA.getTasks()).map((t) => t.title)).toEqual(["Sớm", "Muộn hơn nữa"]);
  });

  it("deletes only the session user's task", async () => {
    expect(await asA.saveTask({ title: "Việc của A", deadline: "2026-12-10", ...minutes })).toBe(true);
    expect(await asB.saveTask({ title: "Việc của B", deadline: "2026-12-11", ...minutes })).toBe(true);
    const aTask = (await asA.getTasks())[0];
    const bTask = (await asB.getTasks())[0];
    expect(await asA.deleteTask(bTask.id)).toBe(false);
    expect((await asB.getTasks())).toHaveLength(1);
    expect(await asA.deleteTask(aTask.id)).toBe(true);
    expect(await asA.getTasks()).toEqual([]);
    expect(await asA.deleteTask(aTask.id)).toBe(false);
  });
});

describe("task deadlines on the dashboard", () => {
  const minutes = { priority: 4, difficulty: 3, estimatedMinutes: 90 };

  it("shows today's Vietnam deadline and filters the overdue one", async () => {
    vi.useFakeTimers();
    try {
      // 01:00 Vietnam on 2026-11-28 = 18:00Z on 2026-11-27: the audit probe.
      vi.setSystemTime(new Date("2026-11-27T18:00:00.000Z"));
      expect(await asA.saveTask({ title: "Hạn hôm nay", deadline: "2026-11-28", ...minutes })).toBe(true);
      expect(await asA.saveTask({ title: "Đã trễ", deadline: "2026-11-27", ...minutes })).toBe(true);
      const deadlines = (await asA.getDashboard()).deadlines.filter((item) => item.kind === "task");
      expect(deadlines).toHaveLength(1);
      expect(deadlines[0]).toMatchObject({ title: "Hạn hôm nay", daysLeft: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("getDownloadWallet", () => {
  // The ledger CHECK binds amount to the source: 25 quiz rows = 500 XP.

  it("starts a level 1 account at an explicit zero without granting", async () => {
    const wallet = await asA.getDownloadWallet();
    expect(wallet).toMatchObject({ balance: 0, level: 1, xp: 0, weeklyAmount: 0 });
    expect(db.prepare("select count(*) as n from download_grants where user_id = ?").get(USER_A)).toEqual({ n: 0 });
    expect(db.prepare("select count(*) as n from library_downloads where user_id = ?").get(USER_A)).toEqual({ n: 0 });
    expect(await asB.getDownloadWallet()).toMatchObject({ balance: 0, level: 1 });
  });

  it("issues owed grants once and repeats idempotently under concurrent visits", async () => {
    seedLibraryXp(USER_A, 1000);
    const [first, second] = await Promise.all([asA.getDownloadWallet(), asA.getDownloadWallet()]);
    // level 3: level-up bundles 5 + 15 and this week's drip of 2
    expect(first).toMatchObject({ balance: 22, level: 3 });
    expect(second.balance).toBe(22);
    expect(db.prepare("select count(*) as n from download_grants where user_id = ?").get(USER_A)).toEqual({ n: 3 });
  });

  it("keeps two accounts' balances apart", async () => {
    seedLibraryXp(USER_A, 500);
    expect(await asA.getDownloadWallet()).toMatchObject({ balance: 6, level: 2 });
    expect(await asB.getDownloadWallet()).toMatchObject({ balance: 0, level: 1 });
    expect(db.prepare("select count(*) as n from download_grants where user_id = ?").get(USER_B)).toEqual({ n: 0 });
  });

  it("subtracts a recorded download spend from the displayed balance", async () => {
    seedLibraryXp(USER_A, 500);
    expect(await asA.getDownloadWallet()).toMatchObject({ balance: 6 });
    seedSchool("school-a", "Trường A");
    seedSubject("subject-a", "Môn A");
    const downloader = providerFor(USER_A, "Alice", {
      createPresignedGetUrl: async () => "presigned-stub-url",
    });
    const doc = await downloader.createLibraryDocument({
      schoolId: "school-a",
      subjectId: "subject-a",
      title: "Tài liệu A",
      type: "txt",
      fileBytes: new TextEncoder().encode("nội dung tài liệu"),
      contentType: "text/plain",
      fileHash: `hash-${Math.random()}`,
      rawText: "nội dung tài liệu",
      wordCount: 60,
    });
    const result = await downloader.downloadLibraryDocument(doc.id);
    expect(result.ok).toBe(true);
    expect(await asA.getDownloadWallet()).toMatchObject({ balance: 5, level: 2 });
  });
});

describe("grant cap under concurrent wallet reads", () => {
  it("keeps concurrent grant passes at or below the 200 cap near the limit", async () => {
    seedLibraryXp(USER_A, 2000); // level 5: the level-5 bundle (30) and the weekly drip (8) stay pending
    // The audit probe: legit claims 5 + 15 + 30 plus a synthetic 120 place the
    // balance at 170, so both concurrent passes see headroom 30 — enough for
    // either grant alone, not for the pair (30 + 8 crosses the cap).
    for (const [key, amount] of [["2", 5], ["3", 15], ["4", 30], ["seed-near-cap", 120]] as const) {
      db.prepare(
        "insert into download_grants (id, user_id, kind, period_key, amount, granted_at) values (?, ?, ?, ?, ?, ?)",
      ).run(`grant-${key}`, USER_A, "level_up", key, amount, "2026-10-01T00:00:00Z");
    }
    const balanceSql =
      "select (select coalesce(sum(amount), 0) from download_grants where user_id = ?) - (select count(*) from library_downloads where user_id = ?) as balance";
    expect(db.prepare(balanceSql).get(USER_A, USER_A)).toEqual({ balance: 170 });

    const [a, b] = await Promise.all([asA.getDownloadWallet(), asA.getDownloadWallet()]);
    expect(a.balance).toBeLessThanOrEqual(DOWNLOAD_CREDITS_CAP);
    expect(b.balance).toBeLessThanOrEqual(DOWNLOAD_CREDITS_CAP);
    // A later sequential read converges on the same balance instead of climbing.
    const again = await asA.getDownloadWallet();
    expect(again.balance).toBeLessThanOrEqual(DOWNLOAD_CREDITS_CAP);
    expect(again.balance).toBe(a.balance);
  });
});
