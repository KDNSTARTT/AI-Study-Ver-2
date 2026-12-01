import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./sqlite-testing";

describe("Phase 10 milestone migration", () => {
  it("preserves timed exams, keeps date-only exams through midnight and never revives deleted defaults", () => {
    const db = createTestDb();
    try {
      db.exec("drop table if exists course_milestones");
      const insert = db.prepare("insert into courses (id, user_id, name, exam_date, created_at) values (?, 'a', ?, ?, '2026-01-01')");
      for (const [id, examDate] of Object.entries({
        blank: "",
        date: "2026-12-01",
        formerForm: "2026-12-02T00:00:00.000Z",
        confirmedTimed: "2026-12-02T00:00:00.000Z",
        lastDay: "9999-12-31",
        timed: "2026-12-03T08:30:00+07:00",
        midnightWithOffset: "2026-12-04T00:00:00+07:00",
      })) {
        insert.run(id, id, examDate);
      }

      const sql = readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task2.sql", import.meta.url), "utf8")
        .replace("values (null) -- confirmed timed course IDs", "values ('confirmedTimed') -- confirmed timed course IDs");
      db.exec(sql);
      db.exec(sql);
      expect(db.prepare("select course_id, due_at, calendar_day from course_milestones order by course_id").all()).toEqual([
        { course_id: "confirmedTimed", due_at: "2026-12-02T00:00:00.000Z", calendar_day: null },
        { course_id: "date", due_at: "2026-12-01T17:00:00.000Z", calendar_day: "2026-12-01" },
        { course_id: "formerForm", due_at: "2026-12-02T17:00:00.000Z", calendar_day: "2026-12-02" },
        { course_id: "lastDay", due_at: "9999-12-31T17:00:00.000Z", calendar_day: "9999-12-31" },
        { course_id: "midnightWithOffset", due_at: "2026-12-03T17:00:00.000Z", calendar_day: null },
        { course_id: "timed", due_at: "2026-12-03T01:30:00.000Z", calendar_day: null },
      ]);

      db.exec("delete from course_milestones where course_id = 'date'");
      db.exec(sql);
      expect(db.prepare("select count(*) as n from course_milestones").get()).toEqual({ n: 5 });
    } finally {
      db.close();
    }
  });
});
