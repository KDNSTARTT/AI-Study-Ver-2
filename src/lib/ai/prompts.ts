// One prompt builder per AI content type. Prompts carry no user identity;
// content language follows the material text (see the plan decision), and the
// meta rules (JSON shape, repair behavior) live in src/lib/ai/chat.ts.

import { sampleText } from "./chat";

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
