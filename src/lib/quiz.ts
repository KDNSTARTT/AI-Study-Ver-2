// Pure quiz scoring, shared by the client runner (display) and the submit
// server action (authoritative scoring for quiz_attempts).
import type { QuizQuestion } from "./types";

export function isAnswerCorrect(question: QuizQuestion, given: string | null): boolean {
  if (given === null || given.trim() === "") return false;
  if (question.type === "mcq") return question.answerIndex === Number(given);
  if (question.type === "true_false") return String(question.answer) === given;
  const normalize = (s: string) => s.trim().toLowerCase().normalize("NFC").replace(/\s+/g, " ").replace(",", ".");
  const answer = normalize(given);
  return question.acceptedAnswers.some((accepted) => normalize(accepted) === answer);
}

/**
 * Fill percentage for the quiz progress bar. `index` is the zero-based question
 * the student is looking at, so the bar counts the question in progress: the
 * first question already shows movement and the last one reaches 100.
 */
export function quizProgressPct(index: number, total: number): number {
  if (total <= 0) return 0;
  const position = Math.min(Math.max(index, 0), total - 1);
  return Math.round(((position + 1) / total) * 100);
}
