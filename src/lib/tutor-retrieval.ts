import type { TutorPassage } from "./types";

const MAX_PASSAGE_CHARS = 900;
const PASSAGE_OVERLAP = 130;
const STOP_WORDS = new Set(
  "a an and are as about at be by can could did do does for from had has have how i in is it me of on or please should that the their this to was were what when where which who why will with would you your bai bang biet cac cai can co con cua cung da dang day de den dieu duoc gi giai giup hoac hay hon la lam lieu luc mot nao nay ne neu nhieu nhu nhung no qua rat ra roi sao se sau su tai thay the thi theo toi tra tren trong tu va van vao ve vay vi voi xin".split(" "),
);

type Turn = { role: "user" | "assistant"; content: string };
export type TutorSearchQuery = { question: string[]; previous: string[] };

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/\bk[\s\p{Pd}]+means\b/gu, "kmeans");
}

export function tutorTerms(text: string): string[] {
  return fold(text).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
}

function keywords(text: string, limit: number): string[] {
  return [...new Set(tutorTerms(text).filter((term) => !STOP_WORDS.has(term) && term.length <= 48))].slice(0, limit);
}

function questionIntent(message: string): "topic" | "reference" | "pivot" {
  const text = fold(message).trim().replace(/[.!?…]+$/u, "").trimEnd();
  if (/^(?:vi sao|tai sao|sao vay|the nao|why|how|how so)$/u.test(text)
    || /^(?:vay|the thi|con neu|no co|dieu do|tai sao vay|so|(?:does|can|would) (?:it|that)|why is that)\b/u.test(text)) {
    return "reference";
  }
  if (/^(?:what about|how about|and|(?:the )?con)\b/u.test(text)) {
    return /\b(?:it|that|this|dieu do|cai do|no)\b/u.test(text) ? "reference" : "pivot";
  }
  return "topic";
}

export function tutorSearchQuery(message: string, history: Turn[]): TutorSearchQuery {
  const question = keywords(message, 16);
  const intent = questionIntent(message);
  if (intent === "topic") return { question, previous: [] };

  let topic: string[] = [];
  for (const turn of history.slice(-6)) {
    if (turn.role !== "user") continue;
    const terms = keywords(turn.content, 10);
    if (!terms.length) continue;
    const turnIntent = questionIntent(turn.content);
    if (turnIntent === "topic" || (turnIntent === "pivot" && !terms.some((term) => topic.includes(term)))) {
      topic = terms;
    }
  }
  // A pivot with a new subject starts its own search. An elliptical question
  // or reference keeps the latest subject from the saved conversation.
  const inherits = intent === "reference" || !question.length || question.some((term) => topic.includes(term));
  const previous = inherits ? topic.filter((term) => !question.includes(term)) : [];
  return { question, previous };
}

export function isTutorOverview(message: string): boolean {
  const request = fold(message).trim().replace(/^(?:(?:hay|vui long|please|can you|could you)\s+)+/u, "")
    .replace(/[.!?…]+$/u, "").trimEnd();
  const vietnameseOverview = /^(?:tong quan|tom tat|khai quat|de cuong)(?: (?:ve |cua |cho )?(?:noi dung )?(?:mon(?: hoc)?|khoa hoc)(?: nay)?)?$/u;
  const englishOverview = /^(?:overview|summari[sz]e|outline|give me an overview)(?: (?:of )?(?:(?:the|this) )?(?:whole |entire )?(?:course|subject)(?: materials?| content)?)?$/u;
  const studyPrompt = /^(?:mon nay hoc gi|giai thich (?:cac )?khai niem chinh (?:cua|trong) mon(?: hoc)?(?: nay)?|tao (?:cho toi )?(?:vai )?cau hoi on tap|nhung diem nao de nham lan|explain the key concepts of this course|give me a few practice questions|which parts are easy to mix up)$/u;
  return vietnameseOverview.test(request) || englishOverview.test(request) || studyPrompt.test(request);
}

function chunk(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + MAX_PASSAGE_CHARS, text.length);
    if (end < text.length) {
      const boundary = Math.max(text.lastIndexOf("\n", end), text.lastIndexOf(" ", end));
      if (boundary > start + MAX_PASSAGE_CHARS * 0.75) end = boundary;
    }
    const piece = text.slice(start, end).trim();
    if (piece) pieces.push(piece);
    if (end === text.length) break;
    start = end - PASSAGE_OVERLAP;
  }
  return pieces;
}

export function splitTutorPassages(rawText: string, pageStarts?: number[]): Pick<TutorPassage, "page" | "text">[] {
  if (!pageStarts?.length) return chunk(rawText).map((text) => ({ text, page: null }));
  return pageStarts.flatMap((start, index) =>
    chunk(rawText.slice(start, pageStarts[index + 1])).map((text) => ({ text, page: index + 1 })),
  );
}
