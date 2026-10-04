// One prompt builder per AI content type. Prompts carry no user identity;
// content language follows the material text (see the plan decision), and the
// meta rules (JSON shape, repair behavior) live in src/lib/ai/chat.ts.

import { sampleText } from "./chat";
import type { AnalysisResult } from "./schemas";

/** Normalizes raw extracted text into the analysis input: trimmed and capped at the 24k sampled budget. */
export function prepareAnalysisInput(rawText: string): string {
  return sampleText(rawText.trim());
}

export function buildAnalysisMessages(materialText: string): { system: string; user: string } {
  return {
    system: [
      "You analyze course materials for university students and reply with a single JSON object and nothing else.",
      "The JSON object has exactly these keys:",
      '- "summary": string with 2-4 sentences describing what the material teaches.',
      '- "topics": array of 3-8 short topic names, in study order.',
      '- "keyConcepts": array of 3-8 key definitions, facts or formulas worth memorizing.',
      '- "keywords": array of 5-12 short search terms.',
      '- "reviewQuestions": array of 4-8 questions a student should be able to answer after studying this material.',
      "Write every value in the same language as the material text.",
      "The material text may be a partial excerpt of a larger document; analyze only what is given and keep every array non-empty.",
    ].join("\n"),
    user: `Material text:\n\n${materialText}`,
  };
}

/** The lesson is generated from the analysis result, not the raw text (plan decision). */
export function buildLessonMessages(analysis: AnalysisResult): { system: string; user: string } {
  return {
    system: [
      "You turn a course-material analysis into a study lesson for university students and reply with a single JSON object and nothing else.",
      "The JSON object has exactly these keys:",
      '- "title": short lesson title.',
      '- "summary": string with 1-3 sentences describing what the lesson covers.',
      '- "estimatedMinutes": integer, a realistic reading time between 10 and 90.',
      '- "sections": array of 4-8 lesson sections, each a JSON object with:',
      '  - "heading": short section title,',
      '  - "paragraphs": array of 2-4 explanation paragraphs,',
      '  - "keyPoints": array of 2-5 short takeaways to remember.',
      "Base the lesson only on the provided analysis; do not invent topics it does not mention.",
      "Write every value in the same language as the analysis content.",
    ].join("\n"),
    user: `Analysis of the material:\n\n${JSON.stringify(analysis, null, 2)}`,
  };
}

export interface LessonOutline {
  title: string;
  summary: string;
  sections: { heading: string; keyPoints: string[] }[];
}

/** Flashcards come from the analysis plus the lesson outline (plan decision), keeping prompts small. */
export function buildFlashcardsMessages(
  analysis: AnalysisResult,
  lesson: LessonOutline,
  options?: { topic?: string },
): {
  system: string;
  user: string;
} {
  const topic = options?.topic?.trim();
  // Topic-scoped variant (gap generation): constrain the scope and pin the
  // card topic so "practice this topic" filters find the new deck.
  const scope = topic
    ? [
        `Generate cards for the single weak topic "${topic}" ONLY; do not cover the rest of the lesson.`,
        `Set every card's "topic" exactly to "${topic}" and produce 8-12 cards.`,
      ]
    : [];
  return {
    system: [
      "You create study flashcards for university students from a course-material analysis and the lesson outline built from it, and reply with a single JSON object and nothing else.",
      "The JSON object has exactly one key:",
      '- "cards": array of 12-20 flashcard objects, each with:',
      '  - "front": a question or a term to recall,',
      '  - "back": the answer in 1-3 sentences,',
      '  - "topic": the lesson section heading the card belongs to.',
      "Cover every section of the lesson; base every card on the provided analysis and do not invent facts beyond it.",
      "Do not repeat the same question; vary the cards across sections.",
      "Write every value in the same language as the analysis content.",
      ...scope,
    ].join("\n"),
    user: `Analysis:\n${JSON.stringify(analysis, null, 2)}\n\nLesson outline:\n${JSON.stringify(lesson, null, 2)}`,
  };
}

/** The quiz comes from the analysis plus the lesson outline (same input as flashcards). */
export function buildQuizMessages(
  analysis: AnalysisResult,
  lesson: LessonOutline,
  options?: { topic?: string },
): {
  system: string;
  user: string;
} {
  const topic = options?.topic?.trim();
  // Topic-scoped variant (gap generation): fewer questions, all on the topic.
  const scope = topic
    ? [
        `Generate questions for the single weak topic "${topic}" ONLY; do not cover the rest of the lesson.`,
        'Set every question\'s "topic" exactly to "' + topic + '" and produce 4-6 questions.',
      ]
    : [];
  return {
    system: [
      "You create a practice quiz for university students from a course-material analysis and the lesson outline built from it, and reply with a single JSON object and nothing else.",
      "The JSON object has exactly these keys:",
      '- "title": short quiz title.',
      '- "questions": array of 6-8 questions mixing these three types:',
      '  - {"type": "mcq", "prompt": question, "options": array of exactly 4 answer options, "answerIndex": index of the correct option, "explanation": why it is correct, "topic": the lesson section tested}',
      '  - {"type": "true_false", "prompt": statement to judge, "answer": true or false, "explanation", "topic"}',
      '  - {"type": "fill", "prompt": statement with ___ for the blank, "acceptedAnswers": array of 1-4 acceptable answers, "explanation", "topic"}',
      "Use each of the three types at least once when the material allows; base every question on the provided analysis and outline and do not invent facts beyond them.",
      "Write every value in the same language as the analysis content.",
      ...scope,
    ].join("\n"),
    user: `Analysis:\n${JSON.stringify(analysis, null, 2)}\n\nLesson outline:\n${JSON.stringify(lesson, null, 2)}`,
  };
}
