import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotSignedInError } from "@/lib/data-provider";
import {
  deleteTutorConversationAction,
  renameTutorConversationAction,
  sendTutorMessageAction,
  setTutorConversationArchivedAction,
} from "./tutor";

const {
  chatText,
  getCourse,
  getMaterials,
  getMaterialAnalyses,
  getTutorConversation,
  searchTutorPassages,
  createTutorConversation,
  appendTutorTurn,
  renameTutorConversation,
  setTutorConversationArchived,
  deleteTutorConversation,
  isD1EnvPresent,
  d1Env,
  resolveTutorUser,
  limiterCheck,
  revalidatePath,
} = vi.hoisted(() => ({
  chatText: vi.fn(),
  getCourse: vi.fn(),
  getMaterials: vi.fn(),
  getMaterialAnalyses: vi.fn(),
  getTutorConversation: vi.fn(),
  searchTutorPassages: vi.fn(),
  createTutorConversation: vi.fn(),
  appendTutorTurn: vi.fn(),
  renameTutorConversation: vi.fn(),
  setTutorConversationArchived: vi.fn(),
  deleteTutorConversation: vi.fn(),
  isD1EnvPresent: vi.fn(),
  d1Env: vi.fn(),
  resolveTutorUser: vi.fn(),
  limiterCheck: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/ai/chat", () => ({ chatText }));
vi.mock("@/lib/cloudflare/config", () => ({ isD1EnvPresent, d1Env }));
vi.mock("@/lib/rate-limit", () => ({
  createRateLimiter: () => ({ check: limiterCheck }),
}));

vi.mock("@/lib/data-provider", () => {
  class NotSignedInError extends Error {
    constructor() {
      super("Not signed in");
      this.name = "NotSignedInError";
    }
  }
  return {
    NotSignedInError,
    createD1SessionUserResolver: () => resolveTutorUser,
    getDataProvider: () => ({
      getCourse,
      getMaterials,
      getMaterialAnalyses,
      getTutorConversation,
      searchTutorPassages,
      createTutorConversation,
      appendTutorTurn,
      renameTutorConversation,
      setTutorConversationArchived,
      deleteTutorConversation,
    }),
  };
});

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
  it("blocks deleted-course history before requesting an AI reply", async () => {
    getTutorConversation.mockResolvedValue({ id: "old", courseId: null, readOnly: true });
    await expect(sendTutorMessageAction({ courseId: "c1", conversationId: "old", message: "Continue" }))
      .resolves.toEqual({ ok: false, error: "readOnly" });
    expect(chatText).not.toHaveBeenCalled();
    expect(appendTutorTurn).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    isD1EnvPresent.mockReturnValue(true);
    d1Env.mockReturnValue({ accountId: "a", databaseId: "d", apiToken: "t" });
    resolveTutorUser.mockResolvedValue({ userId: "u1", displayName: "Tester" });
    limiterCheck.mockReturnValue({ allowed: true, retryAfterMs: 0 });
    getCourse.mockResolvedValue(COURSE);
    getMaterials.mockResolvedValue(COURSE.materials);
    getMaterialAnalyses.mockResolvedValue(ANALYSES);
    getTutorConversation.mockResolvedValue({ id: "conv-7", courseId: "c1", messages: [] });
    searchTutorPassages.mockResolvedValue([]);
    chatText.mockResolvedValue("Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.");
    createTutorConversation.mockImplementation(async (input: {
      courseId: string | null;
      title: string;
      messages: { role: string; content: string; at: string }[];
    }) => ({
      id: "conv-1",
      courseId: input.courseId,
      title: input.title,
      messages: input.messages,
      archivedAt: null,
      createdAt: "2026-10-11T00:00:00.000Z",
      updatedAt: "2026-10-11T00:00:00.000Z",
    }));
    appendTutorTurn.mockImplementation(async (id: string) => ({
      id,
      messages: [],
      archivedAt: null,
    }));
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
      conversationId: "conv-1",
      noEvidence: true,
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
    // Fifteen stored turns are over the prompt's ten-turn cap.
    const history = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `tin nhắn ${i}`,
    }));

    getTutorConversation.mockResolvedValue({ id: "conv-7", courseId: "c1", messages: history });
    await sendTutorMessageAction({ courseId: "c1", message: "câu hỏi", conversationId: "conv-7" });

    const { messages } = chatText.mock.calls[0][0] as { messages: unknown[] };
    expect(messages).toHaveLength(11);
    // The prompt keeps the NEWEST turns, not the first ones.
    expect(messages[0]).toMatchObject({ content: "tin nhắn 5" });
    expect(messages[10]).toMatchObject({ role: "user", content: "câu hỏi" });
  });

  it("uses only the selected saved conversation for a follow-up search and model history", async () => {
    const messages = [{ role: "user", content: "Vì sao K-means mắc ở cực tiểu cục bộ?" }];
    getTutorConversation.mockResolvedValue({ id: "conv-7", courseId: "c1", messages });
    await sendTutorMessageAction({ courseId: "c1", conversationId: "conv-7", message: "Vậy chạy nhiều lần có giúp không?" });
    expect(searchTutorPassages).toHaveBeenLastCalledWith("c1", {
      question: expect.any(Array), previous: expect.arrayContaining(["kmeans", "cuc", "tieu"]),
    });
    expect(chatText.mock.lastCall?.[0].messages[0]).toEqual(messages[0]);

    await sendTutorMessageAction({
      courseId: "c1", message: "Vậy chạy nhiều lần có giúp không?",
      history: [{ role: "user", content: "K-means malicious client history" }],
    });
    expect(searchTutorPassages).toHaveBeenLastCalledWith("c1", { question: expect.any(Array), previous: [] });
    expect(chatText.mock.lastCall?.[0].messages).toEqual([{ role: "user", content: "Vậy chạy nhiều lần có giúp không?" }]);
  });

  it("labels only citations from the passages placed in this turn and persists validated sources", async () => {
    searchTutorPassages.mockResolvedValue([
      { materialId: "pdf", materialName: "PDF", page: 7, text: "J = sum squared distances." },
      { materialId: "legacy", materialName: "Legacy", page: null, text: "Use random restarts." },
    ]);
    let priorMarker = "";
    chatText.mockImplementation(async ({ system }: { system: string }) => {
      expect(system).toContain("J = sum squared distances.");
      const markers = [...system.matchAll(/^\[\[T:[a-f0-9]+:\d+\]\]/gm)].map(([marker]) => marker);
      expect(markers).toHaveLength(2);
      const historyMarker = priorMarker;
      priorMarker = markers[0];
      const displayed = historyMarker ? markers.map((marker) => marker.slice(1, -1)) : markers;
      return `Formula. ${displayed[0]} Restarts. ${displayed[1]} ${historyMarker} [T:00000000:9]`;
    });
    const first = await sendTutorMessageAction({ courseId: "c1", message: "K-means formula?" });
    const second = await sendTutorMessageAction({ courseId: "c1", message: "K-means formula?" });
    const sources = [{ materialId: "pdf", materialName: "PDF", page: 7 }, { materialId: "legacy", materialName: "Legacy", page: null }];
    expect(first).toMatchObject({ ok: true, reply: "Formula. [1] Restarts. [2]", sources });
    expect(second).toMatchObject({ ok: true, reply: "Formula. [1] Restarts. [2]", sources });
    expect(createTutorConversation.mock.lastCall?.[0].messages[1]).toMatchObject({ content: "Formula. [1] Restarts. [2]", sources });
  });

  it("marks general knowledge as unsupported when lexical hits lack evidence but preserves overview context", async () => {
    searchTutorPassages.mockResolvedValue([{ materialId: "m", materialName: "Notes", page: null, text: "K-means groups points." }]);
    chatText.mockResolvedValueOnce("[[NO_EVIDENCE]]\nA general answer.");
    expect(await sendTutorMessageAction({ courseId: "c1", message: "What is the K-means objective formula?" }))
      .toMatchObject({ ok: true, noEvidence: true, reply: "A general answer." });
    searchTutorPassages.mockResolvedValue([]);
    for (const message of [
      "Tóm tắt môn học", "Giải thích khái niệm chính của môn này", "Tạo cho tôi vài câu hỏi ôn tập",
      "Những điểm nào dễ nhầm lẫn?", "Explain the key concepts of this course",
      "Give me a few practice questions", "Which parts are easy to mix up?", "Could you summarize the course?",
      "Tóm tắt nội dung môn học", "Summarize the course materials.",
    ]) {
      const overview = await sendTutorMessageAction({ courseId: "c1", message });
      expect(overview).toEqual({ ok: true, reply: "Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.", conversationId: "conv-1" });
      expect(chatText.mock.lastCall?.[0].system).toContain("Hội tụ = giới hạn tổng riêng.");
    }
  });

  it.each(["Summarize the neutrino oscillation formula.", "Tóm tắt công thức dao động neutrino."])(
    "shows the evidence notice for a specific summary even when the model omits it: %s",
    async (message) => {
      chatText.mockResolvedValue("General information about neutrino oscillations.");
      expect(await sendTutorMessageAction({ courseId: "c1", message })).toMatchObject({
        ok: true, noEvidence: true, reply: "General information about neutrino oscillations.",
      });
      expect(chatText.mock.lastCall?.[0].system).toContain("Support specific answers with the retrieved original passages.");
      expect(createTutorConversation.mock.lastCall?.[0].messages[1]).toMatchObject({ noEvidence: true });
    },
  );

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

  it("maps an unauthenticated session to unknown before the context reads or the gateway", async () => {
    resolveTutorUser.mockRejectedValue(new NotSignedInError());

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });

  it("maps a D1 failure in the session join to unknown instead of a hard error (audit T1)", async () => {
    resolveTutorUser.mockRejectedValue(new Error("D1 network down"));

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result).toEqual({ ok: false, error: "unknown" });
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });

  it("returns a canned reply in mock mode without calling the gateway", async () => {
    isD1EnvPresent.mockReturnValue(false);

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.reply.length).toBeGreaterThan(0);
    expect(getCourse).not.toHaveBeenCalled();
    expect(chatText).not.toHaveBeenCalled();
  });

  it("persists the turn as a new conversation when no conversationId is given", async () => {
    const result = await sendTutorMessageAction({ courseId: "c1", message: "Tiêu chuẩn so sánh là gì?" });

    expect(createTutorConversation).toHaveBeenCalledTimes(1);
    const input = createTutorConversation.mock.calls[0][0] as {
      courseId: string | null;
      title: string;
      messages: { role: string; content: string }[];
    };
    expect(input.courseId).toBe("c1");
    expect(input.title).toBe("Tiêu chuẩn so sánh là gì?");
    expect(input.messages).toEqual([
      { role: "user", content: "Tiêu chuẩn so sánh là gì?", at: expect.any(String) },
      {
        role: "assistant",
        content: "Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.",
        at: expect.any(String),
        noEvidence: true,
      },
    ]);
    expect(appendTutorTurn).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, conversationId: "conv-1" });
  });

  it("caps the auto title at 60 characters", async () => {
    const long = "x".repeat(100);

    await sendTutorMessageAction({ courseId: "c1", message: long });

    const input = createTutorConversation.mock.calls[0][0] as { title: string };
    expect(input.title).toHaveLength(60);
  });

  it("appends the turn to the existing conversation when a conversationId is given", async () => {
    const result = await sendTutorMessageAction({
      courseId: "c1",
      message: "câu hỏi tiếp theo",
      conversationId: "conv-7",
    });

    expect(createTutorConversation).not.toHaveBeenCalled();
    expect(appendTutorTurn).toHaveBeenCalledTimes(1);
    const [id, turns] = appendTutorTurn.mock.calls[0] as [string, { role: string; content: string }[]];
    expect(id).toBe("conv-7");
    expect(turns).toEqual([
      { role: "user", content: "câu hỏi tiếp theo", at: expect.any(String) },
      {
        role: "assistant",
        content: "Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.",
        at: expect.any(String),
        noEvidence: true,
      },
    ]);
    expect(result).toMatchObject({ ok: true, conversationId: "conv-7" });
  });

  it("keeps the reply when the history write fails (best-effort persistence)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    createTutorConversation.mockRejectedValue(new Error("insert failed"));

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.reply).toBe("Tiêu chuẩn so sánh giúp xét hội tụ của chuỗi số dương.");
      expect(result.conversationId).toBeNull();
    }
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("persists the canned turn in mock mode too", async () => {
    isD1EnvPresent.mockReturnValue(false);

    const result = await sendTutorMessageAction({ courseId: "c1", message: "hỏi" });

    expect(createTutorConversation).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, conversationId: "conv-1" });
  });
});

describe("tutor conversation management actions (Phase 7 Task 2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    renameTutorConversation.mockResolvedValue(undefined);
    setTutorConversationArchived.mockResolvedValue(undefined);
    deleteTutorConversation.mockResolvedValue(undefined);
  });

  it("renames a conversation with the trimmed title", async () => {
    const result = await renameTutorConversationAction("conv-1", "  Ôn chương 1  ");

    expect(result).toEqual({ ok: true });
    expect(renameTutorConversation).toHaveBeenCalledWith("conv-1", "Ôn chương 1");
  });

  it("refuses an empty, missing or oversized rename without touching the provider", async () => {
    expect(await renameTutorConversationAction("conv-1", "   ")).toEqual({ ok: false, error: "invalid" });
    expect(await renameTutorConversationAction("", "tên")).toEqual({ ok: false, error: "invalid" });
    expect(await renameTutorConversationAction("conv-1", "x".repeat(201))).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(renameTutorConversation).not.toHaveBeenCalled();
  });

  it("maps a rename provider failure to unknown", async () => {
    renameTutorConversation.mockRejectedValue(new Error("row missing"));

    expect(await renameTutorConversationAction("conv-1", "tên")).toEqual({ ok: false, error: "unknown" });
  });

  it("archives and unarchives through the provider", async () => {
    expect(await setTutorConversationArchivedAction("conv-1", true)).toEqual({ ok: true });
    expect(setTutorConversationArchived).toHaveBeenCalledWith("conv-1", true);
    expect(await setTutorConversationArchivedAction("conv-1", false)).toEqual({ ok: true });
    expect(setTutorConversationArchived).toHaveBeenCalledWith("conv-1", false);
  });

  it("refuses an archive call without an id and maps a provider failure to unknown", async () => {
    expect(await setTutorConversationArchivedAction("  ", true)).toEqual({ ok: false, error: "invalid" });
    expect(setTutorConversationArchived).not.toHaveBeenCalled();

    setTutorConversationArchived.mockRejectedValue(new Error("rls denied"));
    expect(await setTutorConversationArchivedAction("conv-1", true)).toEqual({ ok: false, error: "unknown" });
  });

  it("deletes a conversation and refuses an empty id", async () => {
    expect(await deleteTutorConversationAction("conv-1")).toEqual({ ok: true });
    expect(deleteTutorConversation).toHaveBeenCalledWith("conv-1");

    expect(await deleteTutorConversationAction("  ")).toEqual({ ok: false, error: "invalid" });
    expect(deleteTutorConversation).toHaveBeenCalledTimes(1);
  });

  it("maps a delete provider failure to unknown", async () => {
    deleteTutorConversation.mockRejectedValue(new Error("delete blocked"));

    expect(await deleteTutorConversationAction("conv-1")).toEqual({ ok: false, error: "unknown" });
  });
});
