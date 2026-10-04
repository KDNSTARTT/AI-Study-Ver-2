import { describe, expect, it } from "vitest";

import { scoreFocus } from "./focus";
import type { KnowledgeGap } from "./types";

// Fixed clock: Sunday 2026-10-04, 10:00 local. Full local ISO timestamps keep
// the day math exact in any timezone (date-only strings shift by the UTC offset).
const NOW = new Date(2026, 9, 4, 10, 0);

const localIso = (year: number, month: number, day: number, hour = 12): string =>
  new Date(year, month - 1, day, hour, 0).toISOString();

const course = (overrides: Partial<{ id: string; name: string; code: string; examDate: string }> = {}) => ({
  id: "c1",
  name: "Giải tích 2",
  code: "MI2021",
  examDate: localIso(2026, 11, 3), // 30 days out: inside the exam window
  ...overrides,
});

const gap = (overrides: Partial<KnowledgeGap> = {}): KnowledgeGap => ({
  id: "g1",
  courseId: "c1",
  topic: "Chuỗi số dương",
  accuracyPct: 42,
  severity: "high",
  status: "open",
  lastSeenAt: localIso(2026, 10, 3), // seen yesterday
  ...overrides,
});

const baseInput = () => ({
  now: NOW,
  courses: [course()],
  tasks: [],
  planEntries: [],
  gaps: [] as KnowledgeGap[],
  dueCards: [] as { courseId: string; count: number }[],
  lastAttemptPct: null as number | null,
});

describe("scoreFocus", () => {
  it("makes the due-deck review the primary with a course deep link", () => {
    const focus = scoreFocus({
      ...baseInput(),
      courses: [course({ examDate: undefined })],
      dueCards: [{ courseId: "c1", count: 12 }],
    });

    expect(focus.primary).toEqual({
      key: "reviewDueCards",
      values: { count: 12, course: "Giải tích 2" },
      href: "/review/flashcards?course=c1",
    });
    expect(focus.alternatives).toEqual([]);
  });

  it("lets a high-severity gap beat due cards and a near exam", () => {
    const focus = scoreFocus({
      ...baseInput(),
      gaps: [gap()],
      dueCards: [{ courseId: "c1", count: 20 }],
      // course() exam date is 30 days out; move it nearer to make the race real
      courses: [course({ examDate: localIso(2026, 10, 11) })], // 7 days
    });

    expect(focus.primary?.key).toBe("fixGap");
    expect(focus.primary?.values).toMatchObject({ topic: "Chuỗi số dương", pct: 42, course: "Giải tích 2" });
    expect(focus.primary?.href).toBe(`/review/flashcards?course=c1&topic=${encodeURIComponent("Chuỗi số dương")}`);
    expect(focus.alternatives.map((action) => action.key)).toEqual(["examPrep", "reviewDueCards"]);
  });

  it("lets an imminent exam beat a low-severity gap", () => {
    const focus = scoreFocus({
      ...baseInput(),
      gaps: [gap({ severity: "low", accuracyPct: 65, lastSeenAt: localIso(2026, 10, 4) })],
      courses: [course({ examDate: localIso(2026, 10, 6) })], // 2 days
    });

    expect(focus.primary?.key).toBe("examPrep");
    expect(focus.primary?.values).toMatchObject({ target: "MI2021", count: 2 });
    expect(focus.primary?.href).toBe("/courses/c1");
  });

  it("rewards gap staleness: an untouched gap outranks a fresh one", () => {
    // 5-day exam scores 66.7 — between a fresh high gap (65.8) and the same
    // gap 20 days stale (72.8), so staleness alone flips the ranking.
    const courses = [course({ examDate: localIso(2026, 10, 9) })]; // 5 days
    const fresh = scoreFocus({ ...baseInput(), gaps: [gap()], courses });
    const stale = scoreFocus({
      ...baseInput(),
      gaps: [gap({ lastSeenAt: localIso(2026, 9, 14) })], // 20 days old
      courses,
    });

    expect(fresh.primary?.key).toBe("examPrep");
    expect(fresh.alternatives[0]?.key).toBe("fixGap");
    expect(stale.primary?.key).toBe("fixGap");
    expect(stale.alternatives[0]?.key).toBe("examPrep");
  });

  it("ignores mastered gaps", () => {
    const focus = scoreFocus({
      ...baseInput(),
      courses: [],
      gaps: [gap({ status: "mastered" })],
      planEntries: [{ id: "p1", activity: "lesson", title: "Học bài", plannedMinutes: 30, status: "planned", date: localIso(2026, 10, 5) }],
    });

    expect(focus.primary?.key).toBe("plannedEntry");
    expect(focus.alternatives).toEqual([]);
  });

  it("promotes the nearest upcoming task and ignores done and overdue ones", () => {
    const focus = scoreFocus({
      ...baseInput(),
      courses: [],
      tasks: [
        { id: "t-done", title: "Đã xong", deadline: localIso(2026, 10, 5), priority: 5, estimatedMinutes: 30, status: "done" },
        { id: "t-over", title: "Trễ hạn", deadline: localIso(2026, 9, 30), priority: 5, estimatedMinutes: 30, status: "todo" },
        { id: "t1", title: "Nộp bài tập", deadline: localIso(2026, 10, 6), priority: 4, estimatedMinutes: 45, status: "todo" },
      ],
    });

    expect(focus.primary?.key).toBe("nextTask");
    expect(focus.primary?.values).toMatchObject({ taskTitle: "Nộp bài tập", count: 2, minutes: 45 });
    expect(focus.primary?.href).toBe("/tasks");
  });

  it("picks the earliest undone plan entry when only the plan remains", () => {
    const focus = scoreFocus({
      ...baseInput(),
      courses: [],
      planEntries: [
        { id: "p1", activity: "lesson", title: "Đã học", plannedMinutes: 30, status: "done", date: localIso(2026, 10, 1) },
        { id: "p2", activity: "quiz", title: "Làm quiz chương 2", plannedMinutes: 90, status: "planned", date: localIso(2026, 10, 6) },
        { id: "p3", activity: "flashcards", title: "Ôn thẻ", plannedMinutes: 20, status: "planned", date: localIso(2026, 10, 8) },
      ],
    });

    expect(focus.primary?.key).toBe("plannedEntry");
    expect(focus.primary?.values).toMatchObject({ entryTitle: "Làm quiz chương 2", minutes: 90 });
    expect(focus.primary?.href).toBe("/plan");
  });

  it("caps alternatives at three behind the primary", () => {
    const focus = scoreFocus({
      ...baseInput(),
      gaps: [gap()],
      dueCards: [{ courseId: "c1", count: 5 }],
      tasks: [{ id: "t1", title: "Nộp bài tập", deadline: localIso(2026, 10, 6), priority: 3, estimatedMinutes: 45, status: "todo" }],
      planEntries: [{ id: "p1", activity: "review", title: "Ôn tổng hợp", plannedMinutes: 30, status: "planned", date: localIso(2026, 10, 5) }],
      // course() exam 30 days out stays inside the window
    });

    expect(focus.primary?.key).toBe("fixGap");
    expect(focus.alternatives).toHaveLength(3);
    expect(focus.alternatives.map((a) => a.key)).toEqual(["examPrep", "reviewDueCards", "nextTask"]);
  });

  it("stays empty and honest for a user without signals", () => {
    const focus = scoreFocus({ ...baseInput(), courses: [] });

    expect(focus.primary).toBeNull();
    expect(focus.alternatives).toEqual([]);
    expect(focus.stats).toEqual([
      { key: "recentAccuracyEmpty", values: {} },
      { key: "dueCards", values: { count: 0 } },
    ]);
  });

  it("builds real stats: last attempt accuracy, due cards, next exam", () => {
    const focus = scoreFocus({
      ...baseInput(),
      dueCards: [{ courseId: "c1", count: 7 }],
      lastAttemptPct: 40,
    });

    expect(focus.stats).toEqual([
      { key: "recentAccuracy", values: { pct: 40 }, warn: true },
      { key: "dueCards", values: { count: 7 } },
      { key: "nextExam", values: { code: "MI2021", count: 30 }, warn: true },
    ]);
  });

  it("keeps the next-exam stat outside the 30-day action window", () => {
    const far = scoreFocus({
      ...baseInput(),
      courses: [course({ examDate: localIso(2026, 12, 3) })], // 60 days: stat only
    });
    expect(far.primary).toBeNull();
    expect(far.stats[2]).toEqual({
      key: "nextExam",
      values: { code: "MI2021", count: 60 },
      warn: true,
    });

    // 30 days is inside the window and becomes the exam action
    const near = scoreFocus(baseInput());
    expect(near.primary?.key).toBe("examPrep");
  });
});
