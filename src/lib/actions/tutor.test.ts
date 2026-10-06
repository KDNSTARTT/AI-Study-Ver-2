import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendTutorMessageAction } from "./tutor";

const { chatText, getCourse, getMaterials, getMaterialAnalyses, isSupabaseConfigured, limiterCheck } =
  vi.hoisted(() => ({
    chatText: vi.fn(),
    getCourse: vi.fn(),
    getMaterials: vi.fn(),
    getMaterialAnalyses: vi.fn(),
    isSupabaseConfigured: vi.fn(),
    limiterCheck: vi.fn(),
  }));

vi.mock("@/lib/ai/chat", () => ({ chatText }));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  }),
}));
vi.mock("@/lib/rate-limit", () => ({
  createRateLimiter: () => ({ check: limiterCheck }),
}));

vi.mock("@/lib/data-provider", () => ({
  getDataProvider: () => ({ getCourse, getMaterials, getMaterialAnalyses }),
}));

const COURSE = {
  course: { id: "c1", name: "Giải tích 2" },
  materials: [{ id: "m1", name: "Slide chương 1" }],
  lessons: [
    {
      id: "l1",
      title: "Chuỗi số",
      summary: "Bài học về chuỗi số dương.",
      sections: [{ heading: "Khái niệm", paragraphs: ["…"], keyPoints: ["Hội tụ = giới hạn tổng riêng."] }],
    },
  ],
};

const ANALYSES = [
  {
    id: "ma1",
    materialId: "m1",
    summary: "Chuỗi số dương và các tiêu chuẩn hội tụ.",
    topics: ["Chuỗi số dương"],
    keyConcepts: ["Tiêu chuẩn so sánh"],
    keywords: [],
    reviewQuestions: [],
    generatedAt: "2026-10-01T00:00:00.000Z",
  },
];

describe("sendTutorMessageAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isSupabaseConfigured.mockReturnValue(true);
    limiterCheck.mockReturnValue({ allowed: true, retryAfterMs: 0 });
    getCourse.mockResolvedValue(COURSE);
    getMaterials.mockResolvedValue(COURSE.materials);
    getMaterialAnalyses.mockResolvedValue(ANALYSES);
    chatText.mockResolvedValue("Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.");
  });

  it("refuses with rateLimited before reaching the gateway when the limiter denies", async () => {
    limiterCheck.mockReturnValue({ allowed: false, retryAfterMs: 60_000 });

    const result = await sendTutorMessageAction({ courseId: "c1", message: "xin chào" });

    expect(result).toEqual({ ok: false, error: "rateLimited" });
    // gated before the context reads too, not just the gateway call
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });

  it("answers the question with the gateway reply, grounding the prompt in the course", async () => {
    const result = await sendTutorMessageAction({
      courseId: " c1 ",
      message: "Tiêu chuẩn so sánh là gì?",
      history: [],
    });

    expect(result).toEqual({
      ok: true,
      reply: "Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.",
    });
    expect(chatText).toHaveBeenCalledTimes(1);
    const { system, messages } = chatText.mock.calls[0][0] as {
      system: string;
      messages: { role: string; content: string }[];
    };
    expect(system).toContain("Giải tích 2");
    expect(system).toContain("Slide chương 1");
    expect(system).toContain("Tiêu chuẩn so sánh");
    expect(system).toContain("Hội tụ = giới hạn tổng riêng.");
    expect(messages).toEqual([{ role: "user", content: "Tiêu chuẩn so sánh là gì?" }]);
  });

  it("sends at most the last 10 history turns plus the new message", async () => {
    // 15 turns: over the prompt's 10-turn cap but inside the 20-turn input cap.
    const history = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `tin nhắn ${i}`,
    }));

    await sendTutorMessageAction({ courseId: "c1", message: "câu hỏi", history });

    const { messages } = chatText.mock.calls[0][0] as { messages: unknown[] };
    expect(messages).toHaveLength(11);
    // The prompt keeps the NEWEST turns, not the first ones.
    expect(messages[0]).toMatchObject({ content: "tin nhắn 5" });
    expect(messages[10]).toMatchObject({ role: "user", content: "câu hỏi" });
  });

  it("rejects an empty message or course without touching the provider or the gateway", async () => {
    expect(await sendTutorMessageAction({ courseId: "c1", message: "   " })).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(await sendTutorMessageAction({ courseId: "", message: "hỏi" })).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });

  it("maps a gateway failure to aiFailed", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    chatText.mockRejectedValue(new Error("AI provider returned 502"));

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result).toEqual({ ok: false, error: "aiFailed" });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("maps a provider read failure to unknown", async () => {
    getCourse.mockRejectedValue(new Error("Course not found: c1"));

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(chatText).not.toHaveBeenCalled();
  });

  it("returns a canned reply in mock mode without calling the gateway", async () => {
    isSupabaseConfigured.mockReturnValue(false);

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.reply.length).toBeGreaterThan(0);
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });
});
