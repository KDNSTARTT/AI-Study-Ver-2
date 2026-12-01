// Guards the mock review suggestions against drifting from the real provider
// and from the product spec (§12 Review lists: due cards, weak topics,
// wrongly-answered questions, stale content, exam-related knowledge — no
// task-based suggestion). A drift here is invisible in unit tests because the
// mock is demo data, but it makes the mock walkthrough lie about real behavior.
import { describe, expect, it } from "vitest";

import { mockDataProvider } from "./data";

describe("mock review suggestions parity", () => {
  it("emits the same kinds the real provider can emit, and no task suggestion", async () => {
    const suggestions = await mockDataProvider.getReviewSuggestions();
    const kinds = suggestions.map((s) => s.kind);

    // spec §12 has no task-based review suggestion; the real provider never emits it
    expect(kinds).not.toContain("task");
    // the stale branch must be walkable in mock mode, like it is in real mode
    expect(kinds).toContain("stale");
    expect(new Set(kinds)).toEqual(
      new Set(["gap", "due_cards", "retake_quiz", "stale"]),
    );
  });

  it("gives every suggestion the values its catalog templates interpolate", async () => {
    const suggestions = await mockDataProvider.getReviewSuggestions();
    const byKind = Object.fromEntries(suggestions.map((s) => [s.kind, s.values]));

    expect(byKind.gap).toMatchObject({ topic: expect.any(String), pct: expect.any(Number), severity: expect.any(String), course: expect.any(String) });
    expect(byKind.due_cards).toMatchObject({ count: expect.any(Number), course: expect.any(String) });
    expect(byKind.retake_quiz).toMatchObject({ quizTitle: expect.any(String), pct: expect.any(Number), course: expect.any(String) });
    expect(byKind.stale).toMatchObject({ quizTitle: expect.any(String), count: expect.any(Number), course: expect.any(String) });
  });
});

// The mock profile is derived from its own recorded rows (sessions + XP
// ledger), never canned: after a quiz and a review the displayed XP must be a
// number that actually moved.
describe("mock gamification parity", () => {
  it("derives the profile XP and streak from the demo sessions and ledger, not a canned value", async () => {
    const profile = await mockDataProvider.getProfile();

    // The old canned profile said xp 2340, streak 6/21.
    expect(profile.xp).not.toBe(2340);
    expect(profile.streakCurrent).not.toBe(6);
    // The demo world has one session per day for the last 7 days: a 7-day
    // streak, one XP rule amount per session.
    expect(profile.streakCurrent).toBe(7);
    expect(profile.streakLongest).toBe(7);
    expect(profile.xp).toBe(10 + 30 + 20 + 10 + 10 + 15 + 30);
  });

  it("moves the XP total after a quiz and a review, awarding each session once", async () => {
    const before = (await mockDataProvider.getProfile()).xp;

    const quiz = await mockDataProvider.recordStudySession({ kind: "quiz", elapsedMs: 10 * 60_000 });
    await mockDataProvider.awardXp({ source: "quiz", eventKey: `session:${quiz.id}` });
    const afterQuiz = (await mockDataProvider.getProfile()).xp;
    expect(afterQuiz).toBe(before + 20);

    const review = await mockDataProvider.recordStudySession({ kind: "review", elapsedMs: 5 * 60_000 });
    await mockDataProvider.awardXp({ source: "review", eventKey: `session:${review.id}` });
    const afterReview = (await mockDataProvider.getProfile()).xp;
    expect(afterReview).toBe(afterQuiz + 10);

    // Re-awarding the same event must not add a second award.
    await mockDataProvider.awardXp({ source: "review", eventKey: `session:${review.id}` });
    expect((await mockDataProvider.getProfile()).xp).toBe(afterReview);
  });

  it("derives achievements from the demo rows", async () => {
    const achievements = await mockDataProvider.getAchievements();

    // The demo world studies the last 7 days straight: the first-session and
    // streak badges unlock, the quiz-count badge stays locked.
    expect(achievements.find((a) => a.id === "first-session")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "streak-3")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "streak-7")?.unlockedAt).toBeTruthy();
    expect(achievements.find((a) => a.id === "quiz-10")?.unlockedAt).toBeNull();
  });

  it("counts lessons completed from the demo lesson sessions", async () => {
    const progress = await mockDataProvider.getProgress();

    // The demo world has two kind "lesson" sessions; the quiz/review sessions
    // this suite records elsewhere must not change that count.
    expect(progress.totals.lessonsCompleted).toBe(2);
  });
});

// Tutor conversation history (Phase 7): the mock mirrors the real provider's
// semantics — auto-ordered lists, the 10-active cap pruning the oldest active
// row (archived rows are exempt), append clearing the archived flag.
describe("mock tutor conversations parity", () => {
  it("creates, lists newest-first, renames, archives, appends with auto-unarchive and deletes", async () => {
    const baseActive = (await mockDataProvider.getTutorConversations()).active.length;

    const conv = await mockDataProvider.createTutorConversation({
      courseId: "course-calc2",
      title: "Câu hỏi kiểm tra",
      messages: [{ role: "user", content: "hỏi", at: "2026-10-11T00:00:00.000Z" }],
    });
    expect(conv.id).toBeTruthy();
    expect(conv.archivedAt).toBeNull();

    const after = await mockDataProvider.getTutorConversations();
    expect(after.active).toHaveLength(baseActive + 1);
    expect(after.active[0].id).toBe(conv.id);

    await mockDataProvider.renameTutorConversation(conv.id, "Tên mới");
    expect(
      (await mockDataProvider.getTutorConversations()).active.find((c) => c.id === conv.id)?.title,
    ).toBe("Tên mới");

    await mockDataProvider.setTutorConversationArchived(conv.id, true);
    expect(
      (await mockDataProvider.getTutorConversations()).archived.map((c) => c.id),
    ).toContain(conv.id);

    const appended = await mockDataProvider.appendTutorTurn(conv.id, [
      { role: "user", content: "hỏi tiếp", at: "2026-10-11T01:00:00.000Z" },
      { role: "assistant", content: "đáp tiếp", at: "2026-10-11T01:00:01.000Z" },
    ]);
    expect(appended.archivedAt).toBeNull();
    expect(appended.messages).toHaveLength(3);
    expect(
      (await mockDataProvider.getTutorConversations()).active.map((c) => c.id),
    ).toContain(conv.id);

    await mockDataProvider.deleteTutorConversation(conv.id);
    expect(
      (await mockDataProvider.getTutorConversations()).active.find((c) => c.id === conv.id),
    ).toBeUndefined();
  });

  it("caps the active list at 10 by pruning the oldest active, never an archived one", async () => {
    const kept = await mockDataProvider.createTutorConversation({
      courseId: null,
      title: "cuộc giá trị",
      messages: [],
    });
    await mockDataProvider.setTutorConversationArchived(kept.id, true);

    const made: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await mockDataProvider.createTutorConversation({
        courseId: null,
        title: `cuộc ${i}`,
        messages: [],
      });
      made.push(c.id);
    }

    const list = await mockDataProvider.getTutorConversations();
    expect(list.active).toHaveLength(10);
    expect(list.archived.map((c) => c.id)).toContain(kept.id);
    // sliding window: the earliest of the 12 was pruned, the newest survives
    expect(list.active.map((c) => c.id)).not.toContain(made[0]);
    expect(list.active.map((c) => c.id)).toContain(made[made.length - 1]);
  });
});

// The mock must not lie about the phase 9c rules: the demo user is level 1,
// so downloads land on the wallet rejection with data-only wallet info, and
// the browse/preview surfaces behave like the D1 provider's.
describe("mock library parity", () => {
  it("lists the demo documents newest first, filterable by school and subject, without preview payloads", async () => {
    const cards = await mockDataProvider.getLibraryDocuments();
    expect(cards.map((c) => c.id)).toEqual(["lib-demo-3", "lib-demo-2", "lib-demo-1"]);
    expect(cards[0]).toMatchObject({ type: "pdf", downloadsCount: expect.any(Number) });
    expect(cards[0]).not.toHaveProperty("text");
    expect(cards[0]).not.toHaveProperty("previewHtml");

    const bySchool = await mockDataProvider.getLibraryDocuments({ schoolId: "school-bkhn" });
    expect(bySchool.map((c) => c.id)).toEqual(["lib-demo-2", "lib-demo-1"]);
    const bySubject = await mockDataProvider.getLibraryDocuments({ subjectId: "subject-vi-mo" });
    expect(bySubject.map((c) => c.id)).toEqual(["lib-demo-3"]);
  });

  it("serves the catalogs and the per-type preview data", async () => {
    const catalog = await mockDataProvider.getLibraryCatalog();
    expect(catalog.schools.length).toBeGreaterThanOrEqual(2);
    expect(catalog.subjects.length).toBeGreaterThanOrEqual(3);

    const txt = await mockDataProvider.getLibraryDocument("lib-demo-1");
    expect(txt.text).toContain("CHUỖI SỐ");
    const docx = await mockDataProvider.getLibraryDocument("lib-demo-2");
    expect(docx.previewHtml).toContain("BST");
    const pdf = await mockDataProvider.getLibraryDocument("lib-demo-3");
    expect(pdf.pdfPageCount).toBeUndefined(); // mock has no rendered images

    await expect(mockDataProvider.getLibraryDocument("lib-404")).rejects.toThrow(
      /Library document not found/,
    );
  });

  it("mirrors the wallet rules: a level-1 demo user is rejected with data-only info and no spend", async () => {
    const result = await mockDataProvider.downloadLibraryDocument("lib-demo-1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("insufficientCredits");
    expect(result.wallet.balance).toBe(0);
    expect(result.wallet.level).toBe(1);
    expect(result.wallet.nextLevelUpAmount).toBe(5);
    expect(result.wallet.weeklyAmount).toBe(0);
    // A rejection never spends: the card's counter is untouched.
    const card = (await mockDataProvider.getLibraryDocuments()).find((c) => c.id === "lib-demo-1");
    expect(card?.downloadsCount).toBe(12);
  });

  it("reports a document once (repeat reports are a no-op) and refuses unknown ids", async () => {
    await mockDataProvider.reportLibraryDocument("lib-demo-3");
    await mockDataProvider.reportLibraryDocument("lib-demo-3");
    await expect(mockDataProvider.reportLibraryDocument("lib-404")).rejects.toThrow(
      /Library document not found/,
    );
  });

  it("stores an upload like the real provider: catalog probes, row, capped XP award", async () => {
    await expect(
      mockDataProvider.createLibraryDocument({
        schoolId: "school-404",
        subjectId: "subject-giai-tich",
        title: "Tài liệu",
        type: "txt",
        fileBytes: new TextEncoder().encode("nội dung"),
        fileHash: "hash-1",
        rawText: "nội dung",
        wordCount: 60,
      }),
    ).rejects.toThrow(/School not found/);

    const first = await mockDataProvider.createLibraryDocument({
      schoolId: "school-bkhn",
      subjectId: "subject-giai-tich",
      title: "Tài liệu của tôi",
      type: "txt",
      fileBytes: new TextEncoder().encode("nội dung"),
      fileHash: "hash-1",
      rawText: "nội dung",
      wordCount: 60,
    });
    expect(first.xpAwarded).toBe(true);
    const stored = await mockDataProvider.getLibraryDocument(first.id);
    expect(stored).toMatchObject({ title: "Tài liệu của tôi", schoolName: "Trường Đại học Bách khoa Hà Nội" });

    await expect(
      mockDataProvider.findLibraryDocumentByHash("hash-1"),
    ).resolves.toEqual({ id: first.id });
    await expect(mockDataProvider.findLibraryDocumentByHash("hash-miss")).resolves.toBeNull();
  });
});
