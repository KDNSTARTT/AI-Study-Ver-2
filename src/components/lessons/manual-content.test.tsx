// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Flashcard, Quiz } from "@/lib/types";
import viMessages from "../../../messages/vi.json";
import enMessages from "../../../messages/en.json";
import QuizRunner from "../quiz/quiz-runner";
import LessonFlashcards from "./lesson-flashcards";
import LessonQuiz from "./lesson-quiz";

const { addCard, addQuestion, generateCards, generateQuiz, submit, refresh } = vi.hoisted(() => ({
  addCard: vi.fn(), addQuestion: vi.fn(), generateCards: vi.fn(), generateQuiz: vi.fn(),
  submit: vi.fn(), refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/actions/ai", () => ({ generateFlashcardsAction: generateCards, generateQuizAction: generateQuiz }));
vi.mock("@/lib/actions/flashcards", () => ({
  createManualFlashcardAction: addCard, deleteFlashcardAction: vi.fn(), updateFlashcardAction: vi.fn(),
}));
vi.mock("@/lib/actions/quiz", () => ({
  appendQuizQuestionAction: addQuestion, updateQuizQuestionAction: vi.fn(), submitQuizAttemptAction: submit,
}));
Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value(this: HTMLDialogElement) { this.open = true; } });
Object.defineProperty(HTMLDialogElement.prototype, "close", { value(this: HTMLDialogElement) { this.open = false; } });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const quiz: Quiz = {
  id: "quiz", lessonId: "lesson", courseId: "course", title: "Quiz", source: "ai", version: 2,
  questions: [{ id: "q", type: "true_false", prompt: "Is 1 odd?", topic: "", explanation: "", answer: true }],
};

describe.each([["vi", viMessages, "Tạo bằng tiếng Việt"], ["en", enMessages, "Generate in Vietnamese"]] as const)(
  "practice language (%s)", (locale, messages, languageLabel) => {
    it.each([false, true])("passes the selected language on first generation (%s)", async (generateInVietnamese) => {
      generateCards.mockResolvedValue({ ok: true });
      generateQuiz.mockResolvedValue({ ok: true, quizId: "quiz" });
      const cards = render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LessonFlashcards lessonId="lesson" cards={[]} />
        </NextIntlClientProvider>,
      );
      const cardLanguage = screen.getByRole<HTMLInputElement>("checkbox", { name: languageLabel });
      expect(cardLanguage.checked).toBe(false);
      if (generateInVietnamese) fireEvent.click(cardLanguage);
      fireEvent.click(screen.getByRole("button", { name: messages.flashcards.generate }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(generateCards).toHaveBeenCalledWith("lesson", { generateInVietnamese });
      cards.unmount();

      render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LessonQuiz lessonId="lesson" quiz={null} />
        </NextIntlClientProvider>,
      );
      const quizLanguage = screen.getByRole<HTMLInputElement>("checkbox", { name: languageLabel });
      expect(quizLanguage.checked).toBe(false);
      if (generateInVietnamese) fireEvent.click(quizLanguage);
      fireEvent.click(screen.getByRole("button", { name: messages.quiz.generate }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
      expect(generateQuiz).toHaveBeenCalledWith("lesson", { generateInVietnamese });
    });

    it("carries Vietnamese into deck regeneration and edited quiz overwrite", async () => {
      generateCards.mockResolvedValue({ ok: true });
      generateQuiz.mockResolvedValue({ ok: true, quizId: "quiz" });
      const card: Flashcard = {
        id: "card", lessonId: "lesson", courseId: "course", front: "What is a series?", back: "A sum.",
        topic: "", source: "ai", srs: { dueAt: "2026-11-27", reps: 0, intervalDays: 0, ease: 2.5, lapses: 0 },
      };
      const cards = render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LessonFlashcards lessonId="lesson" cards={[card]} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("checkbox", { name: languageLabel }));
      fireEvent.click(screen.getByRole("button", { name: messages.flashcards.regenerate }));
      const deckDialog = within(screen.getByRole("dialog"));
      expect(deckDialog.getByRole<HTMLInputElement>("checkbox", { name: languageLabel }).checked).toBe(true);
      expect(generateCards).not.toHaveBeenCalled();
      fireEvent.click(deckDialog.getByRole("button", { name: messages.flashcards.regenerate }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(generateCards).toHaveBeenCalledWith("lesson", { generateInVietnamese: true });
      cards.unmount();

      render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LessonQuiz lessonId="lesson" quiz={{ ...quiz, source: "ai_edited" }} />
        </NextIntlClientProvider>,
      );
      fireEvent.click(screen.getByRole("checkbox", { name: languageLabel }));
      fireEvent.click(screen.getByRole("button", { name: messages.quiz.regenerate }));
      const quizDialog = within(screen.getByRole("dialog", { name: messages.quiz.overwriteConfirmTitle }));
      expect(quizDialog.getByRole<HTMLInputElement>("checkbox", { name: languageLabel }).checked).toBe(true);
      expect(generateQuiz).not.toHaveBeenCalled();
      fireEvent.click(quizDialog.getByRole("button", { name: messages.quiz.overwrite }));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
      expect(generateQuiz).toHaveBeenCalledWith("lesson", { generateInVietnamese: true, overwriteEdited: true });
    });
  },
);

it("saves a manual card from an empty deck and keeps an invalid draft open", async () => {
  addCard.mockResolvedValue({ ok: true });
  render(
    <NextIntlClientProvider locale="vi" messages={viMessages}>
      <LessonFlashcards lessonId="lesson" cards={[]} />
    </NextIntlClientProvider>,
  );
  const copy = viMessages.flashcards;
  fireEvent.click(screen.getByRole("button", { name: copy.addCard }));
  const dialog = within(screen.getByRole("dialog", { name: copy.addCard }));
  const save = dialog.getByRole("button", { name: copy.saveCard });
  fireEvent.click(save);
  expect(dialog.getByRole("alert").textContent).toBe(copy.actionFailed);
  expect(addCard).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByLabelText(copy.front), { target: { value: "Front" } });
  fireEvent.change(dialog.getByLabelText(copy.back), { target: { value: "Back" } });
  fireEvent.click(save);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(addCard).toHaveBeenCalledWith("lesson", { front: "Front", back: "Back", topic: "" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("adds a fill-in question through the existing editor and shows validation there", async () => {
  addQuestion.mockResolvedValueOnce({ ok: false, error: "invalidQuestions" }).mockResolvedValueOnce({ ok: true });
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <LessonQuiz lessonId="lesson" quiz={quiz} />
    </NextIntlClientProvider>,
  );
  const copy = enMessages.quiz;
  fireEvent.click(screen.getByRole("button", { name: copy.addQuestion }));
  const dialog = within(screen.getByRole("dialog", { name: copy.addQuestion }));
  fireEvent.change(dialog.getByLabelText(copy.questionTypeLabel), { target: { value: "fill" } });
  fireEvent.change(dialog.getByLabelText(copy.promptLabel), { target: { value: "What is 2 + 2?" } });
  fireEvent.click(dialog.getByRole("button", { name: copy.saveQuestion }));
  expect((await dialog.findByRole("alert")).textContent).toBe(copy.invalidQuestions);
  fireEvent.change(dialog.getByLabelText(copy.acceptedAnswersLabel), { target: { value: "4\nfour" } });
  fireEvent.click(dialog.getByRole("button", { name: copy.saveQuestion }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(addQuestion).toHaveBeenLastCalledWith("quiz", expect.objectContaining({
    type: "fill", prompt: "What is 2 + 2?", acceptedAnswers: ["4", "four"],
  }));
});

it("submits the version the runner opened and replaces stale submission with a reload button", async () => {
  submit.mockResolvedValue({ ok: false, error: "quizChanged" });
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <QuizRunner quiz={quiz} />
    </NextIntlClientProvider>,
  );
  const copy = enMessages.quiz;
  fireEvent.click(screen.getByRole("button", { name: copy.trueOption }));
  fireEvent.click(screen.getByRole("button", { name: copy.submit }));
  expect((await screen.findByRole("alert")).textContent).toBe(copy.quizChanged);
  expect(submit).toHaveBeenCalledWith("quiz", 2, ["true"], expect.any(Number));
  expect(screen.getByRole("button", { name: copy.reloadQuiz })).toBeDefined();
  expect(screen.queryByRole("button", { name: copy.submit })).toBeNull();
});
