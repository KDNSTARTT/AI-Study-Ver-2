import { describe, expect, it } from "vitest";

import {
  dayIso,
  iso,
  toCourse,
  toFlashcard,
  toKnowledgeGap,
  toLesson,
  toMaterial,
  toMaterialAnalysis,
  toPlanEntry,
  toProfile,
  toQuiz,
  toQuizAttempt,
  toStudySession,
  toTask,
  type CourseRow,
  type FlashcardRow,
  type KnowledgeGapRow,
  type LessonRow,
  type MaterialAnalysisRow,
  type MaterialRow,
  type ProfileRow,
  type QuizAttemptRow,
  type QuizRow,
  type StudyPlanEntryRow,
  type StudySessionRow,
  type StudyPlanEntryRow as PlanEntryRow,
  type TaskRow,
} from "./mappers";

const COURSE: CourseRow = {
  id: "c1",
  user_id: "u1",
  name: "Giải tích 2",
  code: "MI2021",
  color: "primary",
  goal: "Đạt 8.0",
  exam_date: "2026-12-20T00:00:00+00:00",
  description: "Chuỗi và tích phân",
  created_at: "2026-09-01T03:00:00+00:00",
};

describe("date helpers", () => {
  it("iso normalizes a timestamptz to an ISO string", () => {
    expect(iso("2026-09-01T03:00:00+00:00")).toBe("2026-09-01T03:00:00.000Z");
  });

  it("iso is idempotent for an already-ISO value", () => {
    const value = "2026-09-01T03:00:00.000Z";
    expect(iso(value)).toBe(value);
  });

  it("dayIso anchors a date column to local midnight of that day", () => {
    // A bare "YYYY-MM-DD" parses as UTC and can render as the previous day in
    // negative-offset timezones; anchoring locally is what keeps it on the day.
    const result = dayIso("2026-10-05");
    expect(new Date(result).toDateString()).toBe(
      new Date(2026, 9, 5).toDateString(),
    );
  });

  it("dayIso ignores any time component appended to the date", () => {
    expect(dayIso("2026-10-05T00:00:00+00:00")).toBe(dayIso("2026-10-05"));
  });
});

describe("toCourse", () => {
  it("maps snake_case columns to the camelCase contract", () => {
    expect(toCourse(COURSE)).toEqual({
      id: "c1",
      name: "Giải tích 2",
      code: "MI2021",
      color: "primary",
      goal: "Đạt 8.0",
      examDate: "2026-12-20T00:00:00.000Z",
      description: "Chuỗi và tích phân",
    });
  });

  it("turns a null code into undefined rather than null", () => {
    expect(toCourse({ ...COURSE, code: null }).code).toBeUndefined();
  });
});

describe("toMaterial", () => {
  const row: MaterialRow = {
    id: "m1",
    user_id: "u1",
    course_id: "c1",
    name: "Chương 1.pdf",
    type: "pdf",
    status: "analyzed",
    storage_path: "u1/c1/ch1.pdf",
    raw_text: "nội dung",
    pages: 12,
    word_count: 3400,
    error_message: null,
    uploaded_at: "2026-09-10T02:00:00+00:00",
  };

  it("maps counts and upload time", () => {
    expect(toMaterial(row)).toEqual({
      id: "m1",
      courseId: "c1",
      name: "Chương 1.pdf",
      type: "pdf",
      status: "analyzed",
      pages: 12,
      wordCount: 3400,
      uploadedAt: "2026-09-10T02:00:00.000Z",
      errorMessage: undefined,
    });
  });

  it("drops null optional columns", () => {
    const sparse = toMaterial({
      ...row,
      pages: null,
      word_count: null,
      error_message: "Không đọc được file",
    });
    expect(sparse.pages).toBeUndefined();
    expect(sparse.wordCount).toBeUndefined();
    expect(sparse.errorMessage).toBe("Không đọc được file");
  });
});

describe("toLesson", () => {
  const row: LessonRow = {
    id: "l1",
    user_id: "u1",
    course_id: "c1",
    material_id: "m1",
    title: "Chuỗi số",
    summary: "Tóm tắt",
    estimated_minutes: 45,
    sections: [{ heading: "Mở đầu", paragraphs: ["a"], keyPoints: ["b"] }],
    source: "ai",
    created_at: "2026-09-11T02:00:00+00:00",
  };

  it("carries the caller-supplied flashcard count and quiz id", () => {
    const lesson = toLesson(row, { flashcardCount: 8, quizId: "q1" });
    expect(lesson.flashcardCount).toBe(8);
    expect(lesson.quizId).toBe("q1");
    expect(lesson.sections).toHaveLength(1);
    expect(lesson.estimatedMinutes).toBe(45);
  });

  it("falls back to an empty section list and no quiz", () => {
    const lesson = toLesson({ ...row, sections: null }, { flashcardCount: 0 });
    expect(lesson.sections).toEqual([]);
    expect(lesson.quizId).toBeUndefined();
  });
});

describe("toFlashcard", () => {
  const row: FlashcardRow = {
    id: "f1",
    user_id: "u1",
    course_id: "c1",
    lesson_id: "l1",
    front: "Định nghĩa chuỗi hội tụ?",
    back: "Tổng riêng có giới hạn hữu hạn.",
    topic: "Chuỗi số",
    source: "ai",
    ease: 2.5,
    interval_days: 3,
    due_at: "2026-10-05T00:00:00+00:00",
    reps: 4,
    lapses: 1,
  };

  it("nests the SRS columns under `srs`", () => {
    expect(toFlashcard(row).srs).toEqual({
      ease: 2.5,
      intervalDays: 3,
      dueAt: "2026-10-05T00:00:00.000Z",
      reps: 4,
      lapses: 1,
    });
  });

  it("omits lessonId for a course-level card", () => {
    expect(toFlashcard({ ...row, lesson_id: null }).lessonId).toBeUndefined();
  });
});

describe("toQuiz", () => {
  const row: QuizRow = {
    id: "q1",
    user_id: "u1",
    course_id: "c1",
    lesson_id: "l1",
    title: "Kiểm tra chuỗi số",
    questions: [
      {
        id: "qq1",
        type: "true_false",
        prompt: "Mọi chuỗi hội tụ đều bị chặn.",
        explanation: "Hội tụ ⇒ bị chặn.",
        topic: "Chuỗi số",
        answer: true,
      },
    ],
    source: "ai",
    created_at: "2026-09-11T02:00:00+00:00",
  };

  it("maps questions through unchanged", () => {
    const quiz = toQuiz(row);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].type).toBe("true_false");
    expect(quiz.lessonId).toBe("l1");
  });

  it("falls back to an empty question list", () => {
    expect(toQuiz({ ...row, questions: null }).questions).toEqual([]);
  });
});

describe("toTask", () => {
  const row: TaskRow = {
    id: "t1",
    user_id: "u1",
    course_id: "c1",
    title: "Ôn chương 2",
    deadline: "2026-10-08T15:00:00+00:00",
    priority: 5,
    difficulty: 3,
    estimated_minutes: 90,
    status: "open",
  };

  it("maps the task columns", () => {
    expect(toTask(row)).toEqual({
      id: "t1",
      courseId: "c1",
      title: "Ôn chương 2",
      deadline: "2026-10-08T15:00:00.000Z",
      priority: 5,
      difficulty: 3,
      estimatedMinutes: 90,
      status: "open",
    });
  });

  it("omits courseId for a personal task", () => {
    expect(toTask({ ...row, course_id: null }).courseId).toBeUndefined();
  });
});

describe("toPlanEntry", () => {
  const row: StudyPlanEntryRow = {
    id: "p1",
    user_id: "u1",
    course_id: "c1",
    activity: "flashcards",
    title: "Ôn thẻ chương 2",
    date: "2026-10-05",
    planned_minutes: 30,
    status: "todo",
  };

  it("keeps the calendar day stable for a date column", () => {
    const entry = toPlanEntry(row);
    expect(new Date(entry.date).toDateString()).toBe(
      new Date(2026, 9, 5).toDateString(),
    );
    expect(entry.plannedMinutes).toBe(30);
    expect(entry.activity).toBe("flashcards");
  });

  it("accepts every plan activity", () => {
    const activities: PlanEntryRow["activity"][] = [
      "lesson",
      "flashcards",
      "quiz",
      "review",
    ];
    for (const activity of activities) {
      expect(toPlanEntry({ ...row, activity }).activity).toBe(activity);
    }
  });
});

describe("toStudySession", () => {
  it("maps kind and duration", () => {
    const row: StudySessionRow = {
      id: "s1",
      user_id: "u1",
      course_id: null,
      kind: "review",
      minutes: 25,
      started_at: "2026-10-04T01:30:00+00:00",
    };
    expect(toStudySession(row)).toEqual({
      id: "s1",
      courseId: undefined,
      kind: "review",
      minutes: 25,
      startedAt: "2026-10-04T01:30:00.000Z",
    });
  });
});

describe("toQuizAttempt", () => {
  const row: QuizAttemptRow = {
    id: "a1",
    user_id: "u1",
    quiz_id: "q1",
    course_id: "c1",
    score_pct: 42,
    correct_count: 5,
    total_count: 12,
    per_question: [{ questionId: "qq1", given: "true", correct: false }],
    completed_at: "2026-10-03T09:00:00+00:00",
  };

  it("maps the score summary", () => {
    expect(toQuizAttempt(row)).toEqual({
      id: "a1",
      quizId: "q1",
      courseId: "c1",
      scorePct: 42,
      correctCount: 5,
      totalCount: 12,
      perQuestion: [{ questionId: "qq1", given: "true", correct: false }],
      completedAt: "2026-10-03T09:00:00.000Z",
    });
  });

  it("falls back to an empty per-question list", () => {
    expect(toQuizAttempt({ ...row, per_question: null }).perQuestion).toEqual(
      [],
    );
  });
});

describe("toKnowledgeGap", () => {
  it("maps severity and status", () => {
    const row: KnowledgeGapRow = {
      id: "g1",
      user_id: "u1",
      course_id: "c1",
      topic: "Tiêu chuẩn hội tụ",
      accuracy_pct: 45,
      severity: "high",
      status: "open",
      last_seen_at: "2026-10-02T07:00:00+00:00",
    };
    expect(toKnowledgeGap(row)).toEqual({
      id: "g1",
      courseId: "c1",
      topic: "Tiêu chuẩn hội tụ",
      accuracyPct: 45,
      severity: "high",
      status: "open",
      lastSeenAt: "2026-10-02T07:00:00.000Z",
    });
  });
});

describe("toProfile", () => {
  const row: ProfileRow = {
    id: "u1",
    display_name: "Minh Anh",
    locale: "vi",
    xp: 2340,
    streak_current: 6,
    streak_longest: 14,
    last_active_date: "2026-10-04",
  };

  it("takes every activity number from the caller (derived from append-only rows)", () => {
    expect(
      toProfile(row, {
        xp: 300,
        xpThisWeek: 180,
        streakCurrent: 5,
        streakLongest: 12,
        lastActiveDate: "2026-10-05",
      }),
    ).toEqual({
      displayName: "Minh Anh",
      xp: 300,
      xpThisWeek: 180,
      streakCurrent: 5,
      streakLongest: 12,
      lastActiveDate: "2026-10-05",
    });
  });

  it("ignores the row's cache columns (xp, streaks, last_active_date)", () => {
    const profile = toProfile(row, {
      xp: 0,
      xpThisWeek: 0,
      streakCurrent: 0,
      streakLongest: 0,
      lastActiveDate: "",
    });
    expect(profile.xp).toBe(0);
    expect(profile.streakCurrent).toBe(0);
    expect(profile.lastActiveDate).toBe("");
  });
});

describe("toMaterialAnalysis", () => {
  const row: MaterialAnalysisRow = {
    id: "ma1",
    user_id: "u1",
    material_id: "mat1",
    summary: "Chuỗi số hội tụ và tiêu chuẩn so sánh.",
    topics: ["Chuỗi số", "Tiêu chuẩn so sánh"],
    key_concepts: ["Tiêu chuẩn so sánh với p > 1"],
    keywords: ["chuỗi", "hội tụ"],
    review_questions: ["Khi nào chuỗi p-hội tụ?"],
    generated_at: "2026-10-02T03:00:00+00:00",
  };

  it("maps snake_case jsonb columns to the app type", () => {
    expect(toMaterialAnalysis(row)).toEqual({
      id: "ma1",
      materialId: "mat1",
      summary: "Chuỗi số hội tụ và tiêu chuẩn so sánh.",
      topics: ["Chuỗi số", "Tiêu chuẩn so sánh"],
      keyConcepts: ["Tiêu chuẩn so sánh với p > 1"],
      keywords: ["chuỗi", "hội tụ"],
      reviewQuestions: ["Khi nào chuỗi p-hội tụ?"],
      generatedAt: iso(row.generated_at),
    });
  });

  it("keeps only string items and tolerates non-array jsonb values", () => {
    expect(toMaterialAnalysis({ ...row, topics: ["ok", 42, null] as unknown as string[] }).topics).toEqual(["ok"]);
    expect(toMaterialAnalysis({ ...row, keywords: "chuỗi" as unknown as string[] }).keywords).toEqual([]);
  });
});
