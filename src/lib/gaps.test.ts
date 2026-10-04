import { describe, expect, it } from "vitest";

import { deriveGaps, findGapSource, GAP_ACCURACY_THRESHOLD, GAP_ANSWER_WINDOW } from "./gaps";
import type { KnowledgeGap, MaterialAnalysis, QuizAttempt } from "./types";

type AttemptInput = Pick<QuizAttempt, "courseId" | "completedAt" | "perQuestion">;

const attempt = (overrides: Partial<AttemptInput>): AttemptInput => ({
  courseId: "c1",
  completedAt: "2026-10-01T09:00:00.000Z",
  perQuestion: [],
  ...overrides,
});

const perQuestion = (
  overrides: Partial<NonNullable<QuizAttempt["perQuestion"][number]>> = {},
): QuizAttempt["perQuestion"][number] => ({
  questionId: "qa",
  given: "0",
  correct: false,
  topic: "Tích phân",
  ...overrides,
});

const existingGap = (overrides: Partial<KnowledgeGap>): KnowledgeGap => ({
  id: "g1",
  courseId: "c1",
  topic: "Tích phân",
  accuracyPct: 35,
  severity: "high",
  status: "open",
  lastSeenAt: "2026-09-01T09:00:00.000Z",
  ...overrides,
});

describe("deriveGaps", () => {
  it("emits an open gap with accuracy, severity and last seen from the answers", () => {
    const gaps = deriveGaps([
      attempt({
        completedAt: "2026-10-02T09:00:00.000Z",
        perQuestion: [perQuestion(), perQuestion({ correct: true })],
      }),
    ]);

    expect(gaps).toEqual([
      {
        courseId: "c1",
        topic: "Tích phân",
        accuracyPct: 50,
        severity: "medium",
        status: "open",
        lastSeenAt: "2026-10-02T09:00:00.000Z",
      },
    ]);
  });

  it("groups by (course, topic): the same topic in two courses is two gaps", () => {
    const gaps = deriveGaps([
      attempt({ courseId: "c1", perQuestion: [perQuestion()] }),
      attempt({ courseId: "c2", completedAt: "2026-10-02T09:00:00.000Z", perQuestion: [perQuestion()] }),
    ]);

    expect(gaps.map((gap) => gap.courseId)).toEqual(["c1", "c2"]);
  });

  it("considers only the most recent answers per topic", () => {
    const wrong = Array.from({ length: GAP_ANSWER_WINDOW }, () => perQuestion());
    const gaps = deriveGaps([
      attempt({ completedAt: "2026-10-01T09:00:00.000Z", perQuestion: wrong }),
      attempt({ completedAt: "2026-10-02T09:00:00.000Z", perQuestion: [perQuestion({ correct: true })] }),
    ]);

    // 20 wrong answers + 1 newer correct one: the window keeps the newest 20
    // (1 correct + 19 wrong), not all 21.
    expect(gaps[0].accuracyPct).toBe(5);
    expect(gaps[0].lastSeenAt).toBe("2026-10-02T09:00:00.000Z");
  });

  it("uses the latest attempt time of the topic as last seen", () => {
    const gaps = deriveGaps([
      attempt({ completedAt: "2026-10-01T09:00:00.000Z", perQuestion: [perQuestion()] }),
      attempt({ completedAt: "2026-10-05T09:00:00.000Z", perQuestion: [perQuestion()] }),
      attempt({ completedAt: "2026-10-03T09:00:00.000Z", perQuestion: [perQuestion()] }),
    ]);

    expect(gaps[0].lastSeenAt).toBe("2026-10-05T09:00:00.000Z");
  });

  it("skips entries without a topic and empty/whitespace topics", () => {
    const gaps = deriveGaps([
      attempt({
        perQuestion: [
          perQuestion({ topic: "   " }),
          perQuestion({ topic: "" }),
          { questionId: "qc", given: "1", correct: false }, // legacy: no topic at all
        ],
      }),
    ]);

    expect(gaps).toEqual([]);
  });

  it("trims topics so padded variants group into one gap and emits the trimmed value", () => {
    const gaps = deriveGaps([
      attempt({
        perQuestion: [
          perQuestion({ topic: "Tích phân" }),
          perQuestion({ topic: "  Tích phân  ", correct: true }),
        ],
      }),
    ]);

    expect(gaps).toEqual([
      expect.objectContaining({ topic: "Tích phân", accuracyPct: 50, status: "open" }),
    ]);
  });

  it("separates distinct topics of one course", () => {
    const gaps = deriveGaps([
      attempt({
        perQuestion: [
          perQuestion({ topic: "Đạo hàm" }),
          perQuestion({ topic: "Tích phân" }),
          perQuestion({ topic: "Tích phân", correct: true }),
        ],
      }),
    ]);

    expect(gaps.map((gap) => [gap.topic, gap.accuracyPct])).toEqual([
      ["Đạo hàm", 0],
      ["Tích phân", 50],
    ]);
  });

  // Bands: high < 50, medium < 60, low < 70. Fractions stay within the
  // 20-answer window and pin the exact boundaries (50 -> not high, 60 -> not
  // medium, 70 -> not a gap at all).
  it.each([
    [0, 1, "high"],
    [9, 19, "high"],
    [1, 2, "medium"],
    [11, 20, "medium"],
    [3, 5, "low"],
    [13, 20, "low"],
  ])("severity band: %i/%i is %s and open", (correct, answered, severity) => {
    const gaps = deriveGaps([
      attempt({
        perQuestion: Array.from({ length: answered }, (_, i) =>
          perQuestion({ correct: i < correct }),
        ),
      }),
    ]);
    expect(gaps[0].severity).toBe(severity);
    expect(gaps[0].status).toBe("open");
  });

  it("accuracy at the threshold is not a gap", () => {
    expect(GAP_ACCURACY_THRESHOLD).toBe(70);
    const gaps = deriveGaps([
      attempt({
        perQuestion: Array.from({ length: 10 }, (_, i) => perQuestion({ correct: i < 7 })),
      }),
    ]);
    expect(gaps).toEqual([]);
  });

  it("auto-closes an existing open gap that recovered, keeping the row and updating evidence", () => {
    const gaps = deriveGaps(
      [
        attempt({
          completedAt: "2026-10-02T09:00:00.000Z",
          perQuestion: [perQuestion({ correct: true }), perQuestion({ correct: true })],
        }),
      ],
      { existing: [existingGap({ status: "open", accuracyPct: 35 })] },
    );

    expect(gaps).toEqual([
      {
        courseId: "c1",
        topic: "Tích phân",
        accuracyPct: 100,
        severity: "low",
        status: "mastered",
        lastSeenAt: "2026-10-02T09:00:00.000Z",
      },
    ]);
  });

  it("keeps a mastered gap mastered while it stays at or above the threshold", () => {
    const gaps = deriveGaps(
      [attempt({ perQuestion: [perQuestion({ correct: true }), perQuestion({ correct: true })] })],
      { existing: [existingGap({ status: "mastered", accuracyPct: 80 })] },
    );

    expect(gaps[0].status).toBe("mastered");
    expect(gaps[0].accuracyPct).toBe(100);
  });

  it("reopens a mastered gap whose accuracy fell below the threshold", () => {
    const gaps = deriveGaps(
      [attempt({ perQuestion: [perQuestion()] })],
      { existing: [existingGap({ status: "mastered", accuracyPct: 90, severity: "low" })] },
    );

    expect(gaps[0]).toMatchObject({
      accuracyPct: 0,
      severity: "high",
      status: "open",
    });
  });

  it("creates no row for a passing topic that has no gap yet", () => {
    const gaps = deriveGaps([
      attempt({ perQuestion: [perQuestion({ correct: true }), perQuestion({ correct: true })] }),
    ]);

    expect(gaps).toEqual([]);
  });

  it("leaves topics without any answers untouched (no candidate)", () => {
    const gaps = deriveGaps([attempt({ perQuestion: [perQuestion()] })], {
      existing: [existingGap({ topic: "Đạo hàm" })],
    });

    expect(gaps.map((gap) => gap.topic)).toEqual(["Tích phân"]);
  });

  it("orders candidates worst severity first, then lowest accuracy", () => {
    const gaps = deriveGaps([
      attempt({
        perQuestion: [
          ...Array.from({ length: 5 }, (_, i) => perQuestion({ correct: i < 3, topic: "Đạo hàm" })), // 60 low
          ...Array.from({ length: 4 }, () => perQuestion({ topic: "Tích phân" })), // 0 high
          ...Array.from({ length: 4 }, (_, i) => perQuestion({ correct: i < 2, topic: "Chuỗi số" })), // 50 medium
        ],
      }),
    ]);

    expect(gaps.map((gap) => [gap.topic, gap.severity])).toEqual([
      ["Tích phân", "high"],
      ["Chuỗi số", "medium"],
      ["Đạo hàm", "low"],
    ]);
  });

  it("returns nothing without attempts", () => {
    expect(deriveGaps([])).toEqual([]);
  });
});

describe("findGapSource", () => {
  const material = (id: string, status: "pending" | "processing" | "analyzed" | "error" = "analyzed") => ({
    id,
    status,
  });

  const analysis = (materialId: string, overrides: Partial<MaterialAnalysis> = {}): MaterialAnalysis => ({
    id: `ma-${materialId}`,
    materialId,
    summary: "Tóm tắt",
    topics: ["Chuỗi số dương", "Tiêu chuẩn hội tụ"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: [],
    reviewQuestions: [],
    generatedAt: "2026-10-01T09:00:00.000Z",
    ...overrides,
  });

  it("matches an analyzed material whose analysis topic equals the gap topic", () => {
    const match = findGapSource({
      topic: "Chuỗi số dương",
      materials: [material("m1")],
      analyses: [analysis("m1")],
    });

    expect(match).toEqual({ materialId: "m1", analysis: analysis("m1") });
  });

  it("matches by close prefix in either direction, case-insensitively", () => {
    expect(
      findGapSource({
        topic: "Chuỗi số dương: các tiêu chuẩn",
        materials: [material("m1")],
        analyses: [analysis("m1")],
      })?.materialId,
    ).toBe("m1");

    expect(
      findGapSource({
        topic: "chuỗi số",
        materials: [material("m1")],
        analyses: [analysis("m1")],
      })?.materialId,
    ).toBe("m1");
  });

  it("matches key concepts as well as topics", () => {
    const match = findGapSource({
      topic: "tiêu chuẩn so sánh",
      materials: [material("m1")],
      analyses: [analysis("m1", { topics: [] })],
    });

    expect(match?.materialId).toBe("m1");
  });

  it("skips materials that are not analyzed or lack an analysis", () => {
    expect(
      findGapSource({
        topic: "Chuỗi số dương",
        materials: [material("m1", "pending"), material("m2", "error")],
        analyses: [analysis("m1"), analysis("m2")],
      }),
    ).toBeNull();

    expect(
      findGapSource({
        topic: "Chuỗi số dương",
        materials: [material("m1")],
        analyses: [],
      }),
    ).toBeNull();
  });

  it("returns the first matching material in input order", () => {
    const match = findGapSource({
      topic: "Chuỗi số dương",
      materials: [material("m2"), material("m1")],
      analyses: [analysis("m1"), analysis("m2")],
    });

    expect(match?.materialId).toBe("m2");
  });

  it("returns null without a match or an empty topic", () => {
    expect(
      findGapSource({
        topic: "Đạo hàm riêng",
        materials: [material("m1")],
        analyses: [analysis("m1")],
      }),
    ).toBeNull();
    expect(findGapSource({ topic: "   ", materials: [material("m1")], analyses: [analysis("m1")] })).toBeNull();
  });
});
