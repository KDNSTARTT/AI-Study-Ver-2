import { beforeEach, describe, expect, it, vi } from "vitest";

import { updateLessonSectionsAction } from "./lessons";

const { getLesson, updateLesson } = vi.hoisted(() => ({
  getLesson: vi.fn(),
  updateLesson: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ getLesson, updateLesson }),
}));

const LESSON = {
  id: "lesson-1",
  courseId: "c1",
  materialId: "m1",
  title: "Chuỗi số",
  summary: "Tóm tắt",
  estimatedMinutes: 25,
  sections: [{ heading: "Cũ", paragraphs: ["Cũ"], keyPoints: ["Cũ"] }],
  flashcardCount: 0,
  source: "ai",
  createdAt: "2025-01-02T00:00:00.000Z",
};

const EDITED_SECTIONS = [
  { heading: "Khái niệm", paragraphs: ["Định nghĩa chuỗi.", "Ví dụ."], keyPoints: ["Hội tụ", "Phân kỳ"] },
];

describe("updateLessonSectionsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLesson.mockResolvedValue(LESSON);
    updateLesson.mockResolvedValue(undefined);
  });

  it("saves the edited sections and flips the source to ai_edited", async () => {
    const result = await updateLessonSectionsAction("lesson-1", EDITED_SECTIONS);

    expect(result).toEqual({ ok: true });
    expect(updateLesson).toHaveBeenCalledWith(
      "lesson-1",
      {
        title: "Chuỗi số",
        summary: "Tóm tắt",
        estimatedMinutes: 25,
        sections: EDITED_SECTIONS,
      },
      "ai_edited",
    );
  });

  it("rejects sections that fail the schema without writing", async () => {
    const result = await updateLessonSectionsAction("lesson-1", [
      { heading: "Thiếu", paragraphs: [], keyPoints: ["K"] },
    ]);

    expect(result).toEqual({ ok: false, error: "invalidSections" });
    expect(updateLesson).not.toHaveBeenCalled();
  });

  it("rejects an empty sections array without writing", async () => {
    const result = await updateLessonSectionsAction("lesson-1", []);

    expect(result).toEqual({ ok: false, error: "invalidSections" });
    expect(updateLesson).not.toHaveBeenCalled();
  });

  it("applies the lesson section count limit to manual edits", async () => {
    expect(await updateLessonSectionsAction("lesson-1", Array(13).fill(EDITED_SECTIONS[0])))
      .toEqual({ ok: false, error: "invalidSections" });
    expect(updateLesson).not.toHaveBeenCalled();
  });

  it("returns unknown when the lesson does not exist", async () => {
    getLesson.mockRejectedValue(new Error("Lesson not found: nope"));

    const result = await updateLessonSectionsAction("nope", EDITED_SECTIONS);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(updateLesson).not.toHaveBeenCalled();
  });

  it("logs the swallowed provider error before returning unknown", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getLesson.mockRejectedValue(new Error("db down"));

    const result = await updateLessonSectionsAction("nope", EDITED_SECTIONS);

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("db down"));
    errorSpy.mockRestore();
  });
});
