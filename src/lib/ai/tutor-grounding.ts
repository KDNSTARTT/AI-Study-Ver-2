import { randomUUID } from "node:crypto";
import { z } from "zod";

import { TUTOR_TURN_CONTENT_MAX } from "../constants";
import type { TutorPassage, TutorSource } from "../types";

const NO_EVIDENCE = "[[NO_EVIDENCE]]";
const CITATION_MARKER = /\[{1,2}T:[^\]\r\n]*(?:\]{1,2}|$)/g;
const MARKER_KEY = /^\[\[?(T:[a-f0-9]{12}:[1-4])\]\]?$/;

export const tutorSourcesSchema = z.array(z.object({
  materialId: z.string().min(1),
  materialName: z.string(),
  page: z.number().int().positive().nullable(),
})).max(4);

const replySchema = z.object({
  reply: z.string().trim().min(1).max(TUTOR_TURN_CONTENT_MAX),
  sources: tutorSourcesSchema.optional(),
  noEvidence: z.literal(true).optional(),
});

export function markTutorPassages(passages: TutorPassage[]) {
  const nonce = randomUUID().replaceAll("-", "").slice(0, 12);
  return passages.slice(0, 4).map((passage, index) => ({
    ...passage,
    marker: `[[T:${nonce}:${index + 1}]]`,
  }));
}

export type MarkedTutorPassage = ReturnType<typeof markTutorPassages>[number];

export function parseTutorReply(raw: string, passages: MarkedTutorPassage[], overviewHasContext: boolean) {
  const byMarker = new Map(passages.map(({ marker, materialId, materialName, page }) =>
    [marker.slice(2, -2), { materialId, materialName, page }]));
  const text = raw.trim().slice(0, TUTOR_TURN_CONTENT_MAX);
  const reportsNoEvidence = text.includes(NO_EVIDENCE);
  const sources: TutorSource[] = [];
  const reply = text.replaceAll(NO_EVIDENCE, "").replace(CITATION_MARKER, (marker) => {
    // The gateway model may preserve the exact ID but emit one bracket pair.
    const key = marker.match(MARKER_KEY)?.[1];
    const source = key ? byMarker.get(key) : undefined;
    if (!source || reportsNoEvidence) return "";
    const existing = sources.findIndex(({ materialId, page }) => materialId === source.materialId && page === source.page);
    if (existing >= 0) return `[${existing + 1}]`;
    return `[${sources.push(source)}]`;
  });
  return replySchema.parse({
    reply,
    ...(sources.length ? { sources } : {}),
    ...(reportsNoEvidence || (!sources.length && !overviewHasContext) ? { noEvidence: true } : {}),
  });
}
