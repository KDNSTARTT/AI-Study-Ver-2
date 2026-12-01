import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createTestDb } from "./sqlite-testing";

it("adds a version to existing quizzes without altering their questions or recorded attempts", () => {
  const db = createTestDb();
  try {
    db.exec(`
      alter table quizzes drop column version;
      insert into courses (id, user_id, name, exam_date, created_at)
        values ('course', 'user', 'Course', '', '2026-11-26');
      insert into quizzes (id, user_id, course_id, title, questions, source, created_at)
        values ('quiz', 'user', 'course', 'Test', '[{"id":"original"}]', 'ai', '2026-11-26');
      insert into quiz_attempts (id, user_id, quiz_id, course_id, score_pct, correct_count, total_count, per_question, completed_at)
        values ('attempt', 'user', 'quiz', 'course', 100, 1, 1, '[{"questionId":"original","correct":true}]', '2026-11-26');
    `);
    const quiz = db.prepare("select * from quizzes").get() as Record<string, unknown>;
    const attempts = db.prepare("select * from quiz_attempts").all();

    db.exec(readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task4.sql", import.meta.url), "utf8"));

    expect(db.prepare("select * from quizzes").get()).toEqual({ ...quiz, version: 0 });
    expect(db.prepare("select * from quiz_attempts").all()).toEqual(attempts);
  } finally {
    db.close();
  }
});
