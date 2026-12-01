import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { D1Client, type D1Transport } from "./d1-client";
import { createD1DataProvider } from "./provider";
import { SCHEMA_PATH, createTestDb, sqliteTransport } from "./sqlite-testing";

let db: ReturnType<typeof createTestDb>;
const remove = vi.fn<(key: string) => Promise<void>>();
const privateStorage = {
  begin: async (key: string) => key,
  upload: async () => {},
  abort: async () => {},
  delete: remove,
  size: async () => 10,
};
function provider(userId = "a", transport: D1Transport = sqliteTransport(db)) {
  return createD1DataProvider({
    client: new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, transport),
    resolveUser: async () => ({ userId, displayName: userId }),
    privateStorage,
  });
}
beforeEach(() => {
  db = createTestDb();
  remove.mockReset().mockResolvedValue(undefined);
  db.exec(`
    insert into courses (id,user_id,name,exam_date,created_at) values ('c','a','Course','','2026-01-01');
    insert into materials (id,user_id,course_id,name,type,storage_path,uploaded_at) values
      ('m','a','c','First','pdf','private/test','2026-01-01'),
      ('n','a','c','Second','paste',null,'2026-01-01');
    insert into material_analyses (id,user_id,material_id,summary,topics,key_concepts,keywords,review_questions,generated_at)
      values ('analysis','a','m','summary','[]','[]','[]','[]','2026-01-01');
    insert into lessons (id,user_id,course_id,material_id,title,created_at,source) values
      ('l','a','c','m','Lesson','2026-01-01','ai_edited'),
      ('other','a','c','n','Other lesson','2026-01-01','ai');
    insert into flashcards (id,user_id,course_id,lesson_id,front,back,due_at,source) values
      ('f','a','c','l','Q','A','2026-01-01','manual'),
      ('unlinked','a','c',null,'Q','A','2026-01-01','ai');
    insert into quizzes (id,user_id,course_id,lesson_id,title,questions,created_at,source)
      values ('q','a','c','l','Quiz','[]','2026-01-01','ai_edited');
    insert into quiz_attempts (id,user_id,course_id,quiz_id,score_pct,correct_count,total_count,completed_at)
      values ('result','a','c','q',50,1,2,'2026-01-01');
    insert into study_sessions (id,user_id,course_id,kind,started_at,minutes) values ('s','a','c','quiz','2026-01-01',10);
    insert into xp_ledger (id,user_id,source,amount,awarded_at) values ('xp','a','quiz',20,'2026-01-01');
    insert into tasks (id,user_id,course_id,title,deadline,created_at) values ('t','a','c','Task','2026-01-01','2026-01-01');
    insert into study_plan_entries (id,user_id,course_id,title,date,activity,planned_minutes,created_at)
      values ('p','a','c','Plan','2026-01-01','review',10,'2026-01-01');
    insert into course_milestones (id,user_id,course_id,due_at) values ('ms','a','c','2026-01-01');
  `);
});
afterEach(() => db.close());
const ids = (table: string) => db.prepare(`select id from ${table} order by id`).pluck().all();

it("deletes only linked content, keeps historical IDs, and retries R2 after commit", async () => {
  const asA = provider();
  let snapshot: { materials: unknown[]; queue: unknown; inTransaction: boolean } | undefined;
  remove.mockImplementationOnce(async () => {
    snapshot = { materials: ids("materials"), queue: db.prepare("select completed_at from material_cleanup where id = 'm'").get(), inTransaction: db.inTransaction };
    throw new Error("temporary storage failure");
  });
  expect(await asA.deleteMaterial("m")).toBe(true);
  expect(snapshot).toEqual({ materials: ["n"], queue: { completed_at: null }, inTransaction: false });
  expect(ids("lessons")).toEqual(["other"]);
  expect(ids("material_analyses")).toEqual([]);
  expect(ids("flashcards")).toEqual(["unlinked"]);
  expect(ids("quizzes")).toEqual([]);
  expect(db.prepare("select quiz_id,course_id from quiz_attempts").get()).toEqual({ quiz_id: "q", course_id: "c" });
  expect(await asA.hasPendingMaterialCleanup()).toBe(true);
  expect(await provider("b").retryMaterialCleanup()).toBe(true);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await asA.retryMaterialCleanup()).toBe(true);
  expect(await asA.hasPendingMaterialCleanup()).toBe(false);
  expect(remove.mock.calls).toEqual([["private/test"], ["private/test"]]);
  expect((await asA.getProgress()).totals.quizzesTaken).toBe(1);
  expect((await asA.getReviewSuggestions()).some(({ href }) => href === "/quiz/q")).toBe(false);
});

it("preserves other Tutor history at the cap when the requested course is deleted before insert", async () => {
  db.exec("insert into courses (id,user_id,name,exam_date,created_at) values ('keep','a','Other course','','2026-01-01')");
  const asA = provider();
  for (let i = 0; i < 10; i++) {
    await asA.createTutorConversation({ courseId: "keep", title: `Keep ${i}`, messages: [] });
  }
  const previousIds = ids("tutor_conversations");
  const transport = sqliteTransport(db);
  let raced = false;
  const racing = provider("a", async (url, init) => {
    if (/insert into tutor_conversations/i.test(String(init.body))) {
      raced = true;
      await asA.deleteCourse("c");
    }
    return transport(url, init);
  });
  await expect(racing.createTutorConversation({ courseId: "c", title: "Late reply", messages: [] })).rejects.toThrow();
  expect(raced).toBe(true);
  expect(ids("tutor_conversations")).toEqual(previousIds);
});

it("rolls back a new conversation if pruning fails", async () => {
  const asA = provider();
  for (let i = 0; i < 10; i++) {
    await asA.createTutorConversation({ courseId: "c", title: `Keep ${i}`, messages: [] });
  }
  const before = ids("tutor_conversations");
  db.exec("create trigger block_prune before delete on tutor_conversations begin select raise(abort, 'prune failed'); end");
  await expect(asA.createTutorConversation({ courseId: "c", title: "New", messages: [] })).rejects.toThrow("prune failed");
  expect(ids("tutor_conversations")).toEqual(before);
});

it("rolls back course deletion and queue on a failure after related deletes", async () => {
  db.exec("create trigger fail_delete before delete on courses begin select raise(abort, 'forced failure'); end;");
  const asA = provider();
  await expect(asA.deleteCourse("c")).rejects.toThrow("forced failure");
  expect(ids("materials")).toEqual(["m", "n"]);
  expect(ids("quizzes")).toEqual(["q"]);
  expect(ids("flashcards")).toEqual(["f", "unlinked"]);
  expect(await asA.hasPendingMaterialCleanup()).toBe(false);
  expect(remove).not.toHaveBeenCalled();
});

it("queues a file whose upload finishes after its course was deleted", async () => {
  const asA = provider();
  const uploader = createD1DataProvider({
    client: new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db)),
    resolveUser: async () => ({ userId: "a", displayName: "a" }),
    privateStorage: { ...privateStorage, upload: async () => { await asA.deleteCourse("c"); } },
  });
  await expect(uploader.createMaterial({ courseId: "c", name: "Upload", type: "pdf", fileBytes: new Uint8Array([1]) }))
    .rejects.toThrow("createMaterial failed");
  const late = db.prepare("select storage_path from material_cleanup where storage_path like 'a/%'").get() as { storage_path: string };
  expect(late.storage_path).toMatch(/^a\/.+\.pdf$/);
  expect(await asA.retryMaterialCleanup()).toBe(true);
  expect(remove).toHaveBeenCalledWith(late.storage_path);
});

it("unlinks planning, locks Tutor and preserves outcomes when deleting an owned course", async () => {
  const asA = provider();
  const messages = [{ role: "user" as const, content: "Keep this turn", at: "2026-01-01T00:00:00.000Z" }];
  const conversation = await asA.createTutorConversation({ courseId: "c", title: "History", messages });
  expect(await provider("b").deleteCourse("c")).toBe(false);
  expect(await provider("b").deleteMaterial("m")).toBe(false);
  expect(await asA.deleteCourse("c")).toBe(true);
  for (const table of ["courses", "materials", "course_milestones", "lessons", "flashcards", "quizzes"]) {
    expect(ids(table), table).toEqual([]);
  }
  for (const table of ["tasks", "study_plan_entries"]) {
    expect(db.prepare(`select course_id from ${table}`).get()).toEqual({ course_id: null });
  }
  expect(db.prepare("select course_id from study_sessions").get()).toEqual({ course_id: "c" });
  expect(ids("quiz_attempts")).toEqual(["result"]);
  expect((await asA.getDashboard()).xp.total).toBe(20);
  expect((await asA.getTutorConversations()).archived[0]).toMatchObject({ id: conversation.id, readOnly: true, courseId: null, messages });
  await expect(asA.appendTutorTurn(conversation.id, [])).rejects.toThrow(/read.only/i);
  await asA.setTutorConversationArchived(conversation.id, false);
  expect((await asA.getTutorConversations()).active).toEqual([]);
});

it("still suggests a surviving weak quiz when a newer weak attempt belongs to a deleted quiz", async () => {
  const asA = provider();
  db.exec(`
    insert into quizzes (id,user_id,course_id,lesson_id,title,questions,created_at)
      values ('keep','a','c','other','Keep','[]','2025-12-01');
    insert into quiz_attempts (id,user_id,course_id,quiz_id,score_pct,correct_count,total_count,completed_at)
      values ('old','a','c','keep',50,1,2,'2025-12-01');
  `);
  await asA.deleteMaterial("m");
  expect((await asA.getReviewSuggestions()).find(({ kind }) => kind === "retake_quiz")?.href).toBe("/quiz/keep");
  expect((await asA.getProgress()).totals.quizzesTaken).toBe(2);
});

it("upgrades legacy cascading tables without changing historical rows or indexes", () => {
  const legacy = new Database(":memory:");
  try {
    const legacySchema = readFileSync(SCHEMA_PATH, "utf8")
      .replace(/(create table quiz_attempts \([\s\S]*?quiz_id text not null),\s+course_id text not null/, "$1 references quizzes(id) on delete cascade,\n  course_id text not null references courses(id) on delete cascade")
      .replace(/(create table study_sessions \([\s\S]*?course_id text),/, "$1 references courses(id) on delete set null,")
      .replace(/,\s+read_only integer not null default 0 check \(read_only in \(0, 1\)\)/, "")
      .replace(/create table material_cleanup \([\s\S]*?create index material_cleanup_pending_idx[^\n]*\n/, "");
    legacy.pragma("foreign_keys = on");
    legacy.exec(legacySchema);
    for (const table of ["courses", "materials", "lessons", "quizzes", "quiz_attempts", "study_sessions"]) {
      const rows = db.prepare(`select * from ${table}`).all() as Record<string, unknown>[];
      for (const row of rows) {
        const keys = Object.keys(row);
        legacy.prepare(`insert into ${table} (${keys.join(",")}) values (${keys.map(() => "?").join(",")})`).run(...Object.values(row));
      }
    }
    expect(legacy.pragma("foreign_key_list(quiz_attempts)")).toHaveLength(2);
    expect(legacy.pragma("foreign_key_list(study_sessions)")).toHaveLength(1);
    const migration = readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task3.sql", import.meta.url), "utf8");
    legacy.transaction(() => legacy.exec(migration))();
    legacy.exec("delete from courses where id = 'c'");
    for (const table of ["quiz_attempts", "study_sessions"]) {
      expect(legacy.prepare(`select * from ${table}`).all()).toEqual(db.prepare(`select * from ${table}`).all());
      expect(legacy.pragma(`index_list(${table})`)).toEqual(db.pragma(`index_list(${table})`));
    }
    expect(legacy.pragma("table_info(tutor_conversations)")).toEqual(db.pragma("table_info(tutor_conversations)"));
  } finally {
    legacy.close();
  }
});
