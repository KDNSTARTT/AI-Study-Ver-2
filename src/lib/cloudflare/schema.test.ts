import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Loads the real schema file into an empty in-memory SQLite database: the
// full gate proves the SQL is valid against the real engine, and the probes
// prove the ported constraints are live (same class of check as the RLS
// live probes on the Supabase side).
const SCHEMA_PATH = fileURLToPath(
  new URL("../../../cloudflare/d1/schema.sql", import.meta.url),
);

it("upgrades existing plan items without changing their manual status", () => {
  const db = new Database(":memory:");
  try {
    db.pragma("foreign_keys = ON");
    db.exec(`
      create table lessons (id text primary key);
      create table quizzes (id text primary key);
      create table study_plan_entries (
        id text primary key, activity text not null, status text not null
      );
      insert into study_plan_entries values ('legacy-done', 'review', 'done');
      insert into study_plan_entries values ('planned-quiz', 'quiz', 'planned');
      insert into quizzes values ('linked-quiz');
    `);
    db.exec(readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task12.sql", import.meta.url), "utf8"));
    const read = db.prepare("select status, lesson_id, quiz_id, completed_automatically from study_plan_entries where id = ?");
    expect(read.get("legacy-done")).toEqual({
      status: "done", lesson_id: null, quiz_id: null, completed_automatically: 0,
    });
    db.exec(`
      update study_plan_entries set quiz_id = 'linked-quiz', status = 'done', completed_automatically = 1 where id = 'planned-quiz';
      delete from quizzes where id = 'linked-quiz';
    `);
    expect(read.get("planned-quiz")).toEqual({
      status: "done", lesson_id: null, quiz_id: null, completed_automatically: 1,
    });
  } finally {
    db.close();
  }
});

const TABLE_COLUMNS: Record<string, string[]> = {
  users: ["id", "email", "password_hash", "full_name", "created_at", "email_verified"],
  auth_sessions: ["id", "user_id", "token_hash", "created_at", "expires_at"],
  password_change_requests: [
    "session_id", "request_id", "code_hash", "current_password_hash", "new_password_hash", "attempts", "expires_at",
  ],
  password_resets: ["id", "user_id", "token_hash", "created_at", "expires_at"],
  email_otp: ["id", "user_id", "code_hash", "attempts", "created_at", "expires_at"],
  auth_identities: ["id", "user_id", "provider", "provider_sub", "created_at"],
  profiles: [
    "id",
    "display_name",
    "locale",
    "xp",
    "streak_current",
    "streak_longest",
    "last_active_date",
  ],
  courses: [
    "id",
    "user_id",
    "name",
    "code",
    "color",
    "goal",
    "exam_date",
    "description",
    "created_at",
  ],
  course_milestones: ["id", "user_id", "course_id", "name", "due_at", "calendar_day"],
  materials: [
    "id",
    "user_id",
    "course_id",
    "name",
    "type",
    "status",
    "storage_path",
    "raw_text",
    "pages",
    "word_count",
    "error_message",
    "uploaded_at",
    "tutor_index_key",
    "tutor_pdf_page_starts",
    "tutor_text_revision",
    "tutor_pdf_page_revision",
  ],
  tutor_passages: ["id", "material_id", "scope", "body", "terms", "page"],
  tutor_passages_fts: ["scope", "terms"],
  material_analyses: [
    "id",
    "user_id",
    "material_id",
    "summary",
    "topics",
    "key_concepts",
    "keywords",
    "review_questions",
    "generated_at",
  ],
  lessons: [
    "id",
    "user_id",
    "course_id",
    "material_id",
    "title",
    "summary",
    "estimated_minutes",
    "sections",
    "source",
    "created_at",
  ],
  flashcards: [
    "id",
    "user_id",
    "course_id",
    "lesson_id",
    "front",
    "back",
    "topic",
    "tags",
    "source",
    "ease",
    "interval_days",
    "due_at",
    "reps",
    "lapses",
  ],
  quizzes: [
    "id",
    "user_id",
    "course_id",
    "lesson_id",
    "title",
    "questions",
    "source",
    "created_at",
    "version",
  ],
  quiz_attempts: [
    "id",
    "user_id",
    "quiz_id",
    "course_id",
    "score_pct",
    "correct_count",
    "total_count",
    "per_question",
    "completed_at",
  ],
  knowledge_gaps: [
    "id",
    "user_id",
    "course_id",
    "topic",
    "accuracy_pct",
    "severity",
    "status",
    "last_seen_at",
  ],
  tasks: [
    "id",
    "user_id",
    "course_id",
    "title",
    "deadline",
    "priority",
    "difficulty",
    "estimated_minutes",
    "status",
    "created_at",
  ],
  study_plan_entries: [
    "id",
    "user_id",
    "date",
    "activity",
    "title",
    "course_id",
    "planned_minutes",
    "status",
    "created_at",
    "lesson_id",
    "quiz_id",
    "completed_automatically",
  ],
  study_sessions: [
    "id",
    "user_id",
    "course_id",
    "kind",
    "started_at",
    "minutes",
    "meta",
  ],
  xp_ledger: ["id", "user_id", "amount", "source", "description", "awarded_at"],
  material_cleanup: ["id", "user_id", "storage_path", "completed_at"],
  private_file_allocations: ["id", "user_id", "course_id", "storage_path", "bytes", "state", "lease_until", "upload_id", "cleanup_attempts"],
  tutor_conversations: [
    "id",
    "user_id",
    "course_id",
    "title",
    "messages",
    "archived_at",
    "created_at",
    "updated_at",
    "read_only",
  ],
  schools: ["id", "name", "short_name"],
  subjects: ["id", "name"],
  library_documents: [
    "id",
    "user_id",
    "school_id",
    "subject_id",
    "course_code",
    "title",
    "type",
    "storage_path",
    "file_hash",
    "raw_text",
    "preview_html",
    "word_count",
    "downloads_count",
    "status",
    "created_at",
  ],
  library_downloads: ["id", "user_id", "document_id", "downloaded_at"],
  library_pdf_previews: ["document_id", "page_count", "next_page", "lease_token", "lease_until", "retry_at", "failures"],
  library_original_uploads: ["document_id", "user_id", "storage_path", "state", "retry_at"],
  download_grants: ["id", "user_id", "kind", "period_key", "amount", "granted_at"],
  document_reports: ["id", "document_id", "user_id", "created_at"],
};

const EXPECTED_INDEXES: Record<string, { table: string; unique: boolean }> = {
  tutor_passages_material_idx: { table: "tutor_passages", unique: false },
  material_cleanup_pending_idx: { table: "material_cleanup", unique: false },
  private_file_allocations_owner_state: { table: "private_file_allocations", unique: false },
  private_file_allocations_unreconciled: { table: "private_file_allocations", unique: false },
  private_file_allocations_cleanup: { table: "private_file_allocations", unique: false },
  course_milestones_owner_course_due: { table: "course_milestones", unique: false },
  users_email_uniq: { table: "users", unique: true },
  auth_sessions_token_hash_uniq: { table: "auth_sessions", unique: true },
  auth_sessions_user_id_idx: { table: "auth_sessions", unique: false },
  auth_sessions_expires_idx: { table: "auth_sessions", unique: false },
  materials_course_id_idx: { table: "materials", unique: false },
  materials_user_uploaded_idx: { table: "materials", unique: false },
  material_analyses_material_id_idx: { table: "material_analyses", unique: false },
  material_analyses_material_id_uniq: { table: "material_analyses", unique: true },
  lessons_course_id_idx: { table: "lessons", unique: false },
  lessons_material_id_idx: { table: "lessons", unique: false },
  flashcards_course_id_idx: { table: "flashcards", unique: false },
  flashcards_lesson_id_idx: { table: "flashcards", unique: false },
  flashcards_user_due_idx: { table: "flashcards", unique: false },
  quizzes_course_id_idx: { table: "quizzes", unique: false },
  quizzes_lesson_id_idx: { table: "quizzes", unique: false },
  quiz_attempts_quiz_id_idx: { table: "quiz_attempts", unique: false },
  quiz_attempts_course_id_idx: { table: "quiz_attempts", unique: false },
  quiz_attempts_user_completed_idx: { table: "quiz_attempts", unique: false },
  knowledge_gaps_course_id_idx: { table: "knowledge_gaps", unique: false },
  knowledge_gaps_unique_topic_idx: { table: "knowledge_gaps", unique: true },
  tasks_course_id_idx: { table: "tasks", unique: false },
  tasks_user_deadline_idx: { table: "tasks", unique: false },
  study_plan_entries_course_id_idx: { table: "study_plan_entries", unique: false },
  study_plan_entries_user_date_idx: { table: "study_plan_entries", unique: false },
  study_plan_entries_lesson_link_idx: { table: "study_plan_entries", unique: false },
  study_plan_entries_quiz_link_idx: { table: "study_plan_entries", unique: false },
  study_sessions_course_id_idx: { table: "study_sessions", unique: false },
  study_sessions_user_started_idx: { table: "study_sessions", unique: false },
  xp_ledger_user_awarded_idx: { table: "xp_ledger", unique: false },
  xp_ledger_double_award_guard: { table: "xp_ledger", unique: true },
  tutor_conversations_user_updated_idx: { table: "tutor_conversations", unique: false },
  password_resets_token_hash_uniq: { table: "password_resets", unique: true },
  password_resets_expires_idx: { table: "password_resets", unique: false },
  email_otp_user_id_uniq: { table: "email_otp", unique: true },
  email_otp_expires_idx: { table: "email_otp", unique: false },
  auth_identities_provider_sub_uniq: { table: "auth_identities", unique: true },
  auth_identities_user_id_idx: { table: "auth_identities", unique: false },
  schools_name_uniq: { table: "schools", unique: true },
  subjects_name_uniq: { table: "subjects", unique: true },
  library_documents_storage_path_uniq: { table: "library_documents", unique: true },
  library_documents_file_hash_idx: { table: "library_documents", unique: false },
  library_documents_browse_idx: { table: "library_documents", unique: false },
  library_documents_user_created_idx: { table: "library_documents", unique: false },
  library_downloads_user_downloaded_idx: { table: "library_downloads", unique: false },
  library_pdf_previews_due_idx: { table: "library_pdf_previews", unique: false },
  library_original_uploads_due_idx: { table: "library_original_uploads", unique: false },
  download_grants_unique_period_idx: { table: "download_grants", unique: true },
  document_reports_document_user_uniq: { table: "document_reports", unique: true },
};

function freshDb(): Database.Database {
  const db = new Database(":memory:");
  // D1 enforces foreign keys by default; mirror that here so the probes
  // exercise the same behavior as production.
  db.pragma("foreign_keys = on");
  db.exec(readFileSync(SCHEMA_PATH, "utf8"));
  return db;
}

function insertCourse(db: Database.Database, id: string) {
  db.prepare(
    "insert into courses (id, user_id, name, exam_date, created_at) values (?, ?, ?, ?, ?)",
  ).run(id, "u1", "Toán", "2026-12-01T00:00:00Z", "2026-10-25T00:00:00Z");
}

describe("cloudflare/d1/schema.sql", () => {
  it("executes against an empty in-memory SQLite database", () => {
    expect(() => freshDb()).not.toThrow();
  });

  it("creates the expected tables with their exact columns", () => {
    const db = freshDb();
    const tables = (
      db
        .prepare(
          "select name from pragma_table_list where schema = 'main' and type in ('table', 'virtual') and name not like 'sqlite_%' order by name",
        )
        .all() as { name: string }[]
    ).map((row) => row.name);

    expect(tables).toEqual(Object.keys(TABLE_COLUMNS).sort());

    for (const [table, columns] of Object.entries(TABLE_COLUMNS)) {
      const info = db.prepare(`pragma table_info(${table})`).all() as {
        name: string;
      }[];
      expect(info.map((column) => column.name), table).toEqual(columns);
    }
  });

  it("creates every ported index on its table, with the expected uniqueness", () => {
    const db = freshDb();

    for (const [name, expected] of Object.entries(EXPECTED_INDEXES)) {
      const list = db.prepare(`pragma index_list(${expected.table})`).all() as {
        name: string;
        unique: number;
      }[];
      const found = list.find((index) => index.name === name);
      expect(found, `index ${name} on ${expected.table}`).toBeDefined();
      expect(found?.unique, name).toBe(expected.unique ? 1 : 0);
    }

    // Audit fold (phase 9 Task 2 #1): no undeclared index may slip through —
    // the declared set must be EXACTLY EXPECTED_INDEXES. (Auto-indexes —
    // sqlite_autoindex_* for the text primary keys — have sql = null and are
    // not "declared".)
    const declared = (
      db
        .prepare(
          "select name from sqlite_master where type = 'index' and sql is not null order by name",
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    expect(declared).toEqual(Object.keys(EXPECTED_INDEXES).sort());
  });

  it("enforces the ported CHECK constraints", () => {
    const db = freshDb();
    insertCourse(db, "c1");

    expect(() =>
      db
        .prepare(
          "insert into courses (id, user_id, name, color, exam_date, created_at) values (?, ?, ?, ?, ?, ?)",
        )
        .run("c2", "u1", "Lý", "red", "2026-12-01T00:00:00Z", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed/);

    expect(() =>
      db
        .prepare(
          "insert into courses (id, user_id, name, exam_date, created_at) values (?, ?, ?, ?, ?)",
        )
        .run("c3", "u1", "x".repeat(2001), "2026-12-01T00:00:00Z", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: courses_name_max_len/);

    expect(() =>
      db
        .prepare(
          "insert into courses (id, user_id, name, goal, exam_date, created_at) values (?, ?, ?, ?, ?, ?)",
        )
        .run("c4", "u1", "Sử", "y".repeat(10001), "2026-12-01T00:00:00Z", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: courses_goal_max_len/);

    const insertMaterial = db.prepare(
      "insert into materials (id, user_id, course_id, name, type, raw_text, uploaded_at) values (?, ?, ?, ?, ?, ?, ?)",
    );
    expect(() =>
      insertMaterial.run("m1", "u1", "c1", "Chương 1", "paste", null, "2026-10-25T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      insertMaterial.run(
        "m2",
        "u1",
        "c1",
        "Chương 2",
        "paste",
        "z".repeat(1000001),
        "2026-10-25T00:00:00Z",
      ),
    ).toThrowError(/CHECK constraint failed: materials_raw_text_max_len/);

    expect(() =>
      db
        .prepare(
          "insert into tasks (id, user_id, title, deadline, priority, created_at) values (?, ?, ?, ?, ?, ?)",
        )
        .run("t1", "u1", "Ôn tập", "2026-11-01T00:00:00Z", 6, "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed/);

    expect(() =>
      db
        .prepare(
          "insert into tutor_conversations (id, user_id, title, created_at, updated_at) values (?, ?, ?, ?, ?)",
        )
        .run("tc1", "u1", "w".repeat(201), "2026-10-25T00:00:00Z", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed/);
    expect(() =>
      db
        .prepare(
          "insert into tutor_conversations (id, user_id, title, created_at, updated_at) values (?, ?, ?, ?, ?)",
        )
        .run("tc2", "u1", "w".repeat(200), "2026-10-25T00:00:00Z", "2026-10-25T00:00:00Z"),
    ).not.toThrow();
  });

  it("enforces foreign keys and the ported ON DELETE actions", () => {
    const db = freshDb();

    // No such course: the FK rejects the material outright.
    expect(() =>
      db
        .prepare(
          "insert into materials (id, user_id, course_id, name, type, uploaded_at) values (?, ?, ?, ?, ?, ?)",
        )
        .run("m0", "u1", "nope", "Chương 0", "paste", "2026-10-25T00:00:00Z"),
    ).toThrowError(/FOREIGN KEY constraint failed/);

    insertCourse(db, "c1");
    db.prepare(
      "insert into materials (id, user_id, course_id, name, type, uploaded_at) values (?, ?, ?, ?, ?, ?)",
    ).run("m1", "u1", "c1", "Chương 1", "paste", "2026-10-25T00:00:00Z");
    db.prepare(
      "insert into tasks (id, user_id, course_id, title, deadline, created_at) values (?, ?, ?, ?, ?, ?)",
    ).run("t2", "u1", "c1", "Ôn tập", "2026-11-01T00:00:00Z", "2026-10-25T00:00:00Z");

    db.prepare("delete from courses where id = ?").run("c1");

    // ON DELETE CASCADE: the material dies with its course.
    const materials = db
      .prepare("select count(*) as n from materials where course_id = ?")
      .get("c1") as { n: number };
    expect(materials.n).toBe(0);

    // ON DELETE SET NULL: the task survives with a null course.
    const task = db.prepare("select course_id from tasks where id = ?").get("t2") as {
      course_id: string | null;
    };
    expect(task.course_id).toBeNull();
  });

  it("enforces the ported 0006 outcome-value guards", () => {
    const db = freshDb();
    insertCourse(db, "c1");
    db.prepare(
      "insert into quizzes (id, user_id, course_id, title, created_at) values (?, ?, ?, ?, ?)",
    ).run("q1", "u1", "c1", "Kiểm tra", "2026-10-25T00:00:00Z");

    // xp_ledger.amount is bound to XP_PER_SOURCE (src/lib/gamification.ts) —
    // the study kinds plus the phase 9c library_upload award (+10).
    const award = db.prepare(
      "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values (?, ?, ?, ?, ?, ?)",
    );
    expect(() =>
      award.run("x-ok", "u1", 20, "quiz", "quiz-1", "2026-10-25T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      award.run("x-ok-upload", "u1", 10, "library_upload", "libup:doc-1", "2026-10-25T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      award.run("x-bad-upload-amount", "u1", 30, "library_upload", "libup:doc-2", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: xp_ledger_amount_matches_source/);
    expect(() =>
      award.run("x-bad-amount", "u1", 999999, "quiz", "quiz-2", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: xp_ledger_amount_matches_source/);
    expect(() =>
      award.run("x-bad-source", "u1", 10, "hacked", "x", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: xp_ledger_source_allowed/);

    // study_sessions.minutes = the 1..120 clamp (src/lib/sessions.ts).
    const session = db.prepare(
      "insert into study_sessions (id, user_id, course_id, kind, started_at, minutes) values (?, ?, ?, ?, ?, ?)",
    );
    expect(() =>
      session.run("s-ok", "u1", "c1", "lesson", "2026-10-25T00:00:00Z", 30),
    ).not.toThrow();
    expect(() =>
      session.run("s-zero", "u1", "c1", "lesson", "2026-10-25T00:00:00Z", 0),
    ).toThrowError(/CHECK constraint failed: study_sessions_minutes_clamped/);
    expect(() =>
      session.run("s-huge", "u1", "c1", "lesson", "2026-10-25T00:00:00Z", 121),
    ).toThrowError(/CHECK constraint failed: study_sessions_minutes_clamped/);

    // quiz_attempts = server-side scoring (src/lib/actions/quiz.ts).
    const attempt = db.prepare(
      "insert into quiz_attempts (id, user_id, quiz_id, course_id, score_pct, correct_count, total_count, per_question, completed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    expect(() =>
      attempt.run("a-ok", "u1", "q1", "c1", 80, 8, 10, "[]", "2026-10-25T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      attempt.run("a-score", "u1", "q1", "c1", 101, 8, 10, "[]", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: quiz_attempt_counts_consistent/);
    expect(() =>
      attempt.run("a-counts", "u1", "q1", "c1", 80, 11, 10, "[]", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: quiz_attempt_counts_consistent/);
    expect(() =>
      attempt.run("a-total", "u1", "q1", "c1", 80, 0, 0, "[]", "2026-10-25T00:00:00Z"),
    ).toThrowError(/CHECK constraint failed: quiz_attempt_counts_consistent/);
  });

  it("xp_ledger double-award guard (the D1-only divergence) rejects duplicate award keys", () => {
    const db = freshDb();
    const award = db.prepare(
      "insert into xp_ledger (id, user_id, amount, source, description, awarded_at) values (?, ?, ?, ?, ?, ?)",
    );

    award.run("x1", "u1", 20, "quiz", "quiz-1", "2026-10-25T00:00:00Z");
    expect(() =>
      award.run("x2", "u1", 20, "quiz", "quiz-1", "2026-10-25T00:01:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);

    // A different description is a different award event.
    expect(() =>
      award.run("x3", "u1", 20, "quiz", "quiz-2", "2026-10-25T00:02:00Z"),
    ).not.toThrow();

    // NULL descriptions stay distinct, matching Postgres unique-index parity.
    award.run("x4", "u1", 10, "lesson", null, "2026-10-25T00:03:00Z");
    expect(() =>
      award.run("x5", "u1", 10, "lesson", null, "2026-10-25T00:04:00Z"),
    ).not.toThrow();
  });

  it("keeps auth_sessions bound to users", () => {
    const db = freshDb();

    expect(() =>
      db
        .prepare(
          "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
        )
        .run("sess-orphan", "ghost", "hash", "2026-10-25T00:00:00Z", "2026-11-25T00:00:00Z"),
    ).toThrowError(/FOREIGN KEY constraint failed/);

    db.prepare(
      "insert into users (id, email, password_hash, full_name, created_at) values (?, ?, ?, ?, ?)",
    ).run("u1", "student@example.com", "hash", "Sinh viên", "2026-10-25T00:00:00Z");
    expect(() =>
      db
        .prepare(
          "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
        )
        .run("sess-1", "u1", "hash-1", "2026-10-25T00:00:00Z", "2026-11-25T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      db
        .prepare(
          "insert into auth_sessions (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
        )
        .run("sess-2", "u1", "hash-1", "2026-10-25T00:00:00Z", "2026-11-25T00:00:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);

    // A deleted user takes their sessions with them.
    db.prepare("delete from users where id = ?").run("u1");
    const sessions = db
      .prepare("select count(*) as n from auth_sessions where user_id = ?")
      .get("u1") as { n: number };
    expect(sessions.n).toBe(0);
  });

  it("phase 9a: password_resets / email_otp / auth_identities stay bound to users", () => {
    const db = freshDb();
    const insertUser = db.prepare(
      "insert into users (id, email, password_hash, full_name, created_at) values (?, ?, ?, ?, ?)",
    );
    insertUser.run("u1", "student@example.com", "hash", "Sinh viên", "2026-10-31T00:00:00Z");

    // email_verified defaults to 0 and accepts 1.
    const verified = db.prepare("select email_verified as v from users where id = ?").get("u1") as {
      v: number;
    };
    expect(verified.v).toBe(0);
    db.prepare("update users set email_verified = 1 where id = ?").run("u1");

    const reset = db.prepare(
      "insert into password_resets (id, user_id, token_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
    );
    reset.run("pr1", "u1", "reset-hash-1", "2026-10-31T00:00:00Z", "2026-10-31T01:00:00Z");
    // Only the SHA-256 hash is stored, and hashes are unique.
    expect(() =>
      reset.run("pr2", "u1", "reset-hash-1", "2026-10-31T00:01:00Z", "2026-10-31T01:01:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);

    const otp = db.prepare(
      "insert into email_otp (id, user_id, code_hash, created_at, expires_at) values (?, ?, ?, ?, ?)",
    );
    otp.run("otp1", "u1", "otp-hash-1", "2026-10-31T00:00:00Z", "2026-10-31T00:10:00Z");
    // One live row per user: a new send replaces the old (enforced at the DB level).
    expect(() =>
      otp.run("otp2", "u1", "otp-hash-2", "2026-10-31T00:01:00Z", "2026-10-31T00:11:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);
    insertUser.run("u2", "other@example.com", "hash", "Sinh viên 2", "2026-10-31T00:00:00Z");
    expect(() =>
      otp.run("otp3", "u2", "otp-hash-3", "2026-10-31T00:02:00Z", "2026-10-31T00:12:00Z"),
    ).not.toThrow();

    const identity = db.prepare(
      "insert into auth_identities (id, user_id, provider, provider_sub, created_at) values (?, ?, ?, ?, ?)",
    );
    identity.run("ai1", "u1", "google", "google-sub-1", "2026-10-31T00:00:00Z");
    // One identity per provider account (the OAuth linking key).
    expect(() =>
      identity.run("ai2", "u2", "google", "google-sub-1", "2026-10-31T00:01:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);
    expect(() =>
      identity.run("ai3", "u1", "google", "google-sub-2", "2026-10-31T00:02:00Z"),
    ).not.toThrow();

    // No orphan token/identity rows: unknown users are rejected outright.
    expect(() =>
      reset.run("pr-orphan", "ghost", "reset-hash-orphan", "2026-10-31T00:00:00Z", "2026-10-31T01:00:00Z"),
    ).toThrowError(/FOREIGN KEY constraint failed/);

    // A deleted user takes resets, OTPs and identities with them (cascade).
    db.prepare("delete from users where id = ?").run("u1");
    for (const table of ["password_resets", "email_otp", "auth_identities"]) {
      const left = db
        .prepare(`select count(*) as n from ${table} where user_id = ?`)
        .get("u1") as { n: number };
      expect(left.n, table).toBe(0);
    }
  });

  it("phase 9c: library_documents keeps plain user_id, real catalog FKs and the new caps", () => {
    const db = freshDb();
    db.prepare("insert into schools (id, name, short_name) values (?, ?, ?)").run(
      "s1",
      "Trường Đại học Bách khoa Hà Nội",
      "Bách khoa Hà Nội",
    );
    db.prepare("insert into subjects (id, name) values (?, ?)").run("sb1", "Giải tích");
    const insertDoc = db.prepare(
      "insert into library_documents (id, user_id, school_id, subject_id, course_code, title, type, storage_path, file_hash, raw_text, preview_html, word_count, downloads_count, status, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const doc = (
      id: string,
      overrides: Partial<Record<string, unknown>> = {},
    ) => {
      const values: Record<string, unknown> = {
        id,
        user_id: "u1",
        school_id: "s1",
        subject_id: "sb1",
        course_code: null,
        title: `Tài liệu ${id}`,
        type: "pdf",
        storage_path: `library/${id}.pdf`,
        file_hash: `hash-${id}`,
        raw_text: "nội dung tài liệu",
        preview_html: null,
        word_count: 100,
        downloads_count: 0,
        status: "published",
        created_at: "2026-10-31T00:00:00Z",
        ...overrides,
      };
      insertDoc.run(...(Object.values(values) as unknown[]));
    };

    // user_id is plain TEXT per convention: an unknown user id inserts fine.
    expect(() => doc("ld0", { user_id: "ghost-user" })).not.toThrow();
    // The catalog FKs are real: unknown school/subject rows are rejected.
    expect(() => doc("ld1", { school_id: "nope" })).toThrowError(/FOREIGN KEY constraint failed/);
    expect(() => doc("ld2", { subject_id: "nope" })).toThrowError(/FOREIGN KEY constraint failed/);
    // Type allowlist.
    expect(() => doc("ld3", { type: "exe" })).toThrowError(/CHECK constraint failed/);
    // Storage paths are unique.
    expect(() => doc("ld4", { storage_path: "library/ld0.pdf" })).toThrowError(
      /UNIQUE constraint failed/,
    );
    // raw_text <= 1,000,000 (the materials.raw_text precedent).
    expect(() => doc("ld5", { raw_text: "z".repeat(1000001) })).toThrowError(
      /CHECK constraint failed: library_documents_raw_text_max_len/,
    );
    // preview_html <= 2,000,000 (belt-and-braces behind the upload-time cap).
    expect(() => doc("ld6", { preview_html: "x".repeat(2000001) })).toThrowError(
      /CHECK constraint failed: library_documents_preview_html_max_len/,
    );
    expect(() => doc("ld7", { preview_html: "x".repeat(2000000), type: "docx" })).not.toThrow();
    // Status allowlist, default 'published', downloads_count default 0.
    expect(() => doc("ld8", { status: "deleted" })).toThrowError(/CHECK constraint failed/);
    expect(() => doc("ld9", { status: "removed" })).not.toThrow();
    const ld0 = db
      .prepare("select status, downloads_count from library_documents where id = ?")
      .get("ld0") as { status: string; downloads_count: number };
    expect(ld0.status).toBe("published");
    expect(ld0.downloads_count).toBe(0);

    // Catalog names are unique and a school still referenced cannot be deleted.
    expect(() =>
      db.prepare("insert into schools (id, name, short_name) values (?, ?, ?)").run(
        "s2",
        "Trường Đại học Bách khoa Hà Nội",
        "trùng tên",
      ),
    ).toThrowError(/UNIQUE constraint failed/);
    expect(() => db.prepare("insert into subjects (id, name) values (?, ?)").run("sb2", "Giải tích")).toThrowError(
      /UNIQUE constraint failed/,
    );
    expect(() => db.prepare("delete from schools where id = ?").run("s1")).toThrowError(
      /FOREIGN KEY constraint failed/,
    );
    expect(() => db.prepare("delete from subjects where id = ?").run("sb1")).toThrowError(
      /FOREIGN KEY constraint failed/,
    );
  });

  it("phase 9c: downloads, grants and reports are the append-only wallet rows", () => {
    const db = freshDb();
    db.prepare("insert into schools (id, name, short_name) values (?, ?, ?)").run("s1", "Trường A", "A");
    db.prepare("insert into subjects (id, name) values (?, ?)").run("sb1", "Giải tích");
    db.prepare(
      "insert into library_documents (id, user_id, school_id, subject_id, title, type, storage_path, file_hash, raw_text, word_count, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("ld1", "u1", "s1", "sb1", "Tài liệu 1", "pdf", "library/ld1.pdf", "hash-1", "nội dung", 100, "2026-10-31T00:00:00Z");

    // Downloads append freely (repeat downloads are normal spend rows)…
    const download = db.prepare(
      "insert into library_downloads (id, user_id, document_id, downloaded_at) values (?, ?, ?, ?)",
    );
    download.run("d1", "u1", "ld1", "2026-10-31T00:00:00Z");
    download.run("d2", "u1", "ld1", "2026-10-31T00:01:00Z");
    // …but the document must exist (the FK is real).
    expect(() => download.run("d3", "u1", "ghost", "2026-10-31T00:02:00Z")).toThrowError(
      /FOREIGN KEY constraint failed/,
    );

    const grant = db.prepare(
      "insert into download_grants (id, user_id, kind, period_key, amount, granted_at) values (?, ?, ?, ?, ?, ?)",
    );
    grant.run("g1", "u1", "level_up", "2", 5, "2026-10-31T00:00:00Z");
    // The UNIQUE(user_id, kind, period_key) key makes lazy grants idempotent.
    expect(() =>
      grant.run("g2", "u1", "level_up", "2", 5, "2026-10-31T00:01:00Z"),
    ).toThrowError(/UNIQUE constraint failed/);
    // Same period key, different kind: an independent grant.
    expect(() => grant.run("g3", "u1", "weekly", "2", 1, "2026-10-31T00:02:00Z")).not.toThrow();
    // amount > 0 (the clamp rule: skipped, never truncated or zeroed).
    expect(() =>
      grant.run("g4", "u1", "level_up", "3", 0, "2026-10-31T00:03:00Z"),
    ).toThrowError(/CHECK constraint failed: download_grants_amount_positive/);
    expect(() =>
      grant.run("g5", "u1", "daily", "2", 5, "2026-10-31T00:04:00Z"),
    ).toThrowError(/CHECK constraint failed/);

    const report = db.prepare(
      "insert into document_reports (id, document_id, user_id, created_at) values (?, ?, ?, ?)",
    );
    report.run("r1", "ld1", "u1", "2026-10-31T00:00:00Z");
    // One report per user per document.
    expect(() => report.run("r2", "ld1", "u1", "2026-10-31T00:01:00Z")).toThrowError(
      /UNIQUE constraint failed/,
    );
    report.run("r3", "ld1", "another-user", "2026-10-31T00:02:00Z");

    // The recorded cascade caveat: deleting a document takes the spend and
    // report rows with it — why there must be no document-delete path
    // (removal flips library_documents.status instead).
    db.prepare("delete from library_documents where id = ?").run("ld1");
    for (const [table, column] of [
      ["library_downloads", "document_id"],
      ["document_reports", "document_id"],
    ] as const) {
      const left = db
        .prepare(`select count(*) as n from ${table} where ${column} = ?`)
        .get("ld1") as { n: number };
      expect(left.n, table).toBe(0);
    }
  });
});
