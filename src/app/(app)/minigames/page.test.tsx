// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MiniGamesPage from "./page";
import MatchGamePage from "./match/page";
import GapGamePage from "./gap/page";
import QuickGamePage from "./quick/page";
import type { Course, McqQuestion } from "@/lib/types";
import viMessages from "../../../../messages/vi.json";

const { getDueFlashcards, getCourses, getCourse, getQuizForLesson, push } = vi.hoisted(() => ({
  getDueFlashcards: vi.fn(),
  getCourses: vi.fn(),
  getCourse: vi.fn(),
  getQuizForLesson: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/session-profile", () => ({
  getSessionProvider: () => ({ getDueFlashcards, getCourses, getCourse, getQuizForLesson }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "minigames") =>
    createTranslator({ locale: "vi", messages: viMessages, namespace }),
}));

const courseA: Course = {
  id: "course-calc2",
  name: "Giải tích 2",
  color: "primary",
  goal: "",
  milestones: [],
  description: "",
};
const courseB: Course = {
  id: "course-dsa",
  name: "Cấu trúc dữ liệu",
  color: "primary",
  goal: "",
  milestones: [],
  description: "",
};

const cards = [
  { front: "đạo hàm", back: "độ dốc đồ thị" },
  { front: "nguyên hàm", back: "tích phân ngược" },
  { front: "giới hạn", back: "giá trị tiệm cận" },
  { front: "ma trận", back: "bảng số rectangular" },
];

const questionOf = (id: string): McqQuestion => ({
  id,
  type: "mcq",
  prompt: `Câu hỏi ${id}?`,
  explanation: "giải thích",
  topic: "ôn tập",
  options: ["A", "B"],
  answerIndex: 0,
});

function localized(page: React.ReactElement) {
  return (
    <NextIntlClientProvider locale="vi" messages={viMessages} timeZone="Asia/Ho_Chi_Minh">
      {page}
    </NextIntlClientProvider>
  );
}

type GamePage = (props: {
  searchParams: Promise<{ course?: string | string[] }>;
}) => Promise<React.ReactElement>;

async function open(page: GamePage, params?: { course?: string | string[] }) {
  // searchParams passes through exactly as Next.js delivers it: repeated
  // query keys arrive as arrays and must not crash the page.
  const view = render(localized(await page({ searchParams: Promise.resolve(params ?? {}) })));
  return view;
}

function scopeValue(): string {
  return (screen.getByLabelText("Môn học") as HTMLSelectElement).value;
}

describe("MiniGamesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCourses.mockResolvedValue([courseA, courseB]);
    getDueFlashcards.mockResolvedValue(cards);
  });

  afterEach(() => {
    cleanup();
  });

  it("offers the labeled selector defaulting to All courses and plain game links", async () => {
    await open(MiniGamesPage);

    expect(screen.getByLabelText("Môn học")).toBeTruthy();
    expect(scopeValue()).toBe("");
    expect(screen.getByRole("option", { name: "Tất cả các môn" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Giải tích 2" })).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/minigames/match", "/minigames/gap", "/minigames/quick"]);
  });

  it("carries the selected scope into the game links", async () => {
    await open(MiniGamesPage, { course: "course-calc2" });

    expect(scopeValue()).toBe("course-calc2");
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/minigames/match?course=course-calc2",
      "/minigames/gap?course=course-calc2",
      "/minigames/quick?course=course-calc2",
    ]);
  });

  it("navigates on scope change and back to All courses", async () => {
    await open(MiniGamesPage, { course: "course-calc2" });

    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: "course-dsa" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minigames?course=course-dsa"));
    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: "" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minigames"));
  });

  it("keeps an unavailable scope visible and in the links until another is chosen", async () => {
    await open(MiniGamesPage, { course: "foreign-course" });

    // The selector holds the unavailable scope as its own option, so the
    // learner can still escape by picking another course or All courses.
    expect(scopeValue()).toBe("foreign-course");
    expect(screen.getByRole("option", { name: "Môn không khả dụng" })).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/minigames/match?course=foreign-course",
      "/minigames/gap?course=foreign-course",
      "/minigames/quick?course=foreign-course",
    ]);

    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: "" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minigames"));
  });

  it("survives a repeated course parameter by taking the first value", async () => {
    await open(MiniGamesPage, { course: ["course-dsa", "foreign-course"] });

    expect(scopeValue()).toBe("course-dsa");
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/minigames/match?course=course-dsa",
      "/minigames/gap?course=course-dsa",
      "/minigames/quick?course=course-dsa",
    ]);
  });
});

describe("MatchGamePage scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCourses.mockResolvedValue([courseA, courseB]);
    getDueFlashcards.mockResolvedValue(cards);
  });

  afterEach(() => {
    cleanup();
  });

  it("pools every course's due cards without a scope", async () => {
    await open(MatchGamePage);

    expect(getDueFlashcards).toHaveBeenCalledWith(undefined);
    expect(screen.getByText("Chọn một ý bên trái rồi nối với ý đúng bên phải.")).toBeTruthy();
    expect(scopeValue()).toBe("");
  });

  it("pools only the chosen course's due cards through the existing filter", async () => {
    await open(MatchGamePage, { course: "course-dsa" });

    expect(getDueFlashcards).toHaveBeenCalledWith("course-dsa");
    expect(screen.getByText("Chọn một ý bên trái rồi nối với ý đúng bên phải.")).toBeTruthy();
    expect(scopeValue()).toBe("course-dsa");
  });

  it("survives a repeated course parameter", async () => {
    await open(MatchGamePage, { course: ["course-dsa", "foreign-course"] });

    expect(getDueFlashcards).toHaveBeenCalledWith("course-dsa");
    expect(screen.getByText("Chọn một ý bên trái rồi nối với ý đúng bên phải.")).toBeTruthy();
  });

  it("explains the shortage for a course with too little content and keeps the selector", async () => {
    getDueFlashcards.mockResolvedValue([cards[0]]);
    await open(MatchGamePage, { course: "course-dsa" });

    expect(screen.getByText("Cần ít nhất 3 cặp thẻ khác nhau để chơi. Hãy ôn tập để có thêm thẻ.")).toBeTruthy();
    expect(screen.getByLabelText("Môn học")).toBeTruthy();
    expect(screen.queryByText("Chọn một ý bên trái rồi nối với ý đúng bên phải.")).toBeNull();
  });

  it("serves no content for an unavailable scope and lets the learner leave it", async () => {
    await open(MatchGamePage, { course: "foreign-course" });

    expect(getDueFlashcards).not.toHaveBeenCalled();
    expect(screen.getByText("Môn này không khả dụng với tài khoản của bạn. Chọn môn khác để chơi.")).toBeTruthy();
    expect(screen.getByLabelText("Môn học")).toBeTruthy();
    expect(screen.queryByText("Chọn một ý bên trái rồi nối với ý đúng bên phải.")).toBeNull();
    // The selector holds the unavailable scope, so changing away is possible.
    expect(scopeValue()).toBe("foreign-course");
    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: "course-dsa" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minigames/match?course=course-dsa"));
  });
});

describe("GapGamePage scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCourses.mockResolvedValue([courseA, courseB]);
    getDueFlashcards.mockResolvedValue(cards);
  });

  afterEach(() => {
    cleanup();
  });

  it("pools only the chosen course's due cards", async () => {
    await open(GapGamePage, { course: "course-calc2" });

    expect(getDueFlashcards).toHaveBeenCalledWith("course-calc2");
    expect(screen.getByText("Điền từ còn thiếu vào mỗi câu, trả lời lần lượt.")).toBeTruthy();
    expect(scopeValue()).toBe("course-calc2");
  });

  it("serves no content for an unavailable scope", async () => {
    await open(GapGamePage, { course: "foreign-course" });

    expect(getDueFlashcards).not.toHaveBeenCalled();
    expect(screen.getByText("Môn này không khả dụng với tài khoản của bạn. Chọn môn khác để chơi.")).toBeTruthy();
    expect(scopeValue()).toBe("foreign-course");
    expect(screen.queryByText("Điền từ còn thiếu vào mỗi câu, trả lời lần lượt.")).toBeNull();
  });
});

describe("QuickGamePage scope", () => {
  const lessonsA = [{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "a4" }, { id: "a5" }, { id: "a6" }];
  const lessonsB = [{ id: "b1" }, { id: "b2" }, { id: "b3" }, { id: "b4" }, { id: "b5" }, { id: "b6" }];

  beforeEach(() => {
    vi.clearAllMocks();
    getCourses.mockResolvedValue([courseA, courseB]);
    getCourse.mockImplementation(async (id: string) =>
      id === "course-calc2" ? { lessons: lessonsA } : { lessons: lessonsB },
    );
    getQuizForLesson.mockImplementation(async (id: string) => ({ questions: [questionOf(id)] }));
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps the existing all-courses pool: the first eight lessons of the flat list", async () => {
    await open(QuickGamePage);

    expect(getCourse).toHaveBeenCalledWith("course-calc2");
    expect(getCourse).toHaveBeenCalledWith("course-dsa");
    const lookedUp = getQuizForLesson.mock.calls.map((call) => call[0]);
    expect(lookedUp).toEqual(["a1", "a2", "a3", "a4", "a5", "a6", "b1", "b2"]);
    expect(screen.getByText("Chọn đáp án cho từng câu hỏi.")).toBeTruthy();
    // The shuffled round shows one pooled question; the shuffle order is seeded.
    expect(screen.getByText(/^Câu hỏi [ab]\d\?$/)).toBeTruthy();
  });

  it("filters lessons to the chosen course before the eight-lesson lookup limit", async () => {
    // b6 sits outside the first eight lessons of the unfiltered list; choosing
    // the course must still reach it through its own first eight lessons.
    await open(QuickGamePage, { course: "course-dsa" });

    const lookedUp = getQuizForLesson.mock.calls.map((call) => call[0]);
    expect(lookedUp).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
    expect(getQuizForLesson).toHaveBeenCalledWith("b6");
    // Only the chosen course's questions reached the game.
    expect(screen.getByText(/^Câu hỏi b\d\?$/)).toBeTruthy();
    expect(scopeValue()).toBe("course-dsa");
  });

  it("serves no content for an unavailable scope", async () => {
    await open(QuickGamePage, { course: "foreign-course" });

    expect(getCourse).not.toHaveBeenCalled();
    expect(getQuizForLesson).not.toHaveBeenCalled();
    expect(screen.getByText("Môn này không khả dụng với tài khoản của bạn. Chọn môn khác để chơi.")).toBeTruthy();
    expect(scopeValue()).toBe("foreign-course");
    expect(screen.queryByText("Chọn đáp án cho từng câu hỏi.")).toBeNull();
  });
});
