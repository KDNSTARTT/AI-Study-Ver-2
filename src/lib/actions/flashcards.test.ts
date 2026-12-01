import { beforeEach, expect, it, vi } from "vitest";
import { createManualFlashcardAction } from "./flashcards";

const { createManualFlashcard } = vi.hoisted(() => ({ createManualFlashcard: vi.fn() }));
vi.mock("@/lib/data-provider", () => ({ getDataProvider: () => ({ createManualFlashcard }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
beforeEach(() => createManualFlashcard.mockReset());

it.each(["front", "back", "topic"] as const)("bounds manual flashcard %s", async (field) => {
  expect(await createManualFlashcardAction("lesson", {
    front: "Front", back: "Back", topic: "", [field]: "x".repeat(2001),
  })).toEqual({ ok: false, error: "unknown" });
  expect(createManualFlashcard).not.toHaveBeenCalled();
});

it("trims both card sides and allows an empty topic", async () => {
  expect(await createManualFlashcardAction("lesson", { front: " Front ", back: " Back ", topic: " " }))
    .toEqual({ ok: true });
  expect(createManualFlashcard).toHaveBeenCalledWith("lesson", { front: "Front", back: "Back", topic: "" });
});

it.each([{ front: " ", back: "Back", topic: "" }, { front: "Front", back: "", topic: "" }])(
  "rejects a blank card side before writing",
  async (card) => {
    expect(await createManualFlashcardAction("lesson", card)).toEqual({ ok: false, error: "unknown" });
    expect(createManualFlashcard).not.toHaveBeenCalled();
  },
);
