"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { chatText } from "@/lib/ai/chat";
import { buildTutorMessages, type TutorContext } from "@/lib/ai/prompts";
import {
  TUTOR_CONVERSATION_RENAME_MAX,
  TUTOR_CONVERSATION_TITLE_MAX,
  TUTOR_TURN_CONTENT_MAX,
} from "@/lib/constants";
import {
  createD1SessionUserResolver,
  getDataProvider,
} from "@/lib/data-provider";
import { createRateLimiter } from "@/lib/rate-limit";
import { mockCannedTutorReply } from "@/lib/mock/data";
import { d1Env, isD1EnvPresent } from "@/lib/cloudflare/config";
import { D1Client } from "@/lib/cloudflare/d1-client";
import type { TutorConversationTurn } from "@/lib/types";

export type TutorActionError = "invalid" | "rateLimited" | "aiFailed" | "unknown" | "readOnly";

export type TutorActionResult =
  | { ok: true; reply: string; conversationId: string | null }
  | { ok: false; error: TutorActionError };

export interface TutorTurn {
  role: "user" | "assistant";
  content: string;
}

// Single process, single map (audit F5): a per-user 20-turns-per-hour window
// in front of the paid gateway call. Revisit with a shared store only for a
// multi-instance deployment.
const tutorTurnLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });

const tutorInputSchema = z.object({
  courseId: z.string().trim().min(1),
  message: z.string().trim().min(1).max(2_000),
  // the conversation to append to; omitted = start a new one
  conversationId: z.string().trim().min(1).max(100).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4_000),
      }),
    )
    .max(20)
    .default([]),
});

/** Auto-title: the first user message, cut to the product cap. */
function conversationTitle(message: string): string {
  return message.slice(0, TUTOR_CONVERSATION_TITLE_MAX);
}

/**
 * Persists one finished turn (user message + reply). Best-effort, like the
 * quiz session recording: a history-write failure must never cost the user
 * their reply, so it degrades to conversationId null and a server log.
 */
async function persistTurn(input: {
  courseId: string;
  message: string;
  reply: string;
  conversationId: string | undefined;
}): Promise<string | null> {
  const provider = getDataProvider();
  const at = new Date().toISOString();
  const turns: TutorConversationTurn[] = [
    { role: "user", content: input.message, at },
    { role: "assistant", content: input.reply.slice(0, TUTOR_TURN_CONTENT_MAX), at },
  ];
  try {
    if (input.conversationId) {
      await provider.appendTutorTurn(input.conversationId, turns);
      return input.conversationId;
    }
    const conversation = await provider.createTutorConversation({
      courseId: input.courseId,
      title: conversationTitle(input.message),
      messages: turns,
    });
    return conversation.id;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[sendTutorMessageAction] conversation history write failed: ${detail}`);
    return null;
  }
}

async function canContinueConversation(conversationId: string, courseId: string) {
  const { active, archived } = await getDataProvider().getTutorConversations();
  const conversation = active.find(({ id }) => id === conversationId) ?? archived.find(({ id }) => id === conversationId);
  return Boolean(conversation && !conversation.readOnly && conversation.courseId === courseId);
}

/**
 * One tutor turn: builds the bounded course context (analyses + lesson
 * outlines of the chosen course), sends the client-carried conversation
 * through the gateway in text mode, and returns the reply. On success the
 * turn is persisted to the conversation history (Phase 7): a new conversation
 * when no conversationId is given, otherwise an append — best-effort, so a
 * history-write failure never costs the reply itself.
 */
export async function sendTutorMessageAction(input: {
  courseId: string;
  message: string;
  /** conversation to append to; omitted = start a new one (Phase 7 history) */
  conversationId?: string;
  history?: TutorTurn[];
}): Promise<TutorActionResult> {
  const parsed = tutorInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { courseId, message, history } = parsed.data;
  const existingId = parsed.data.conversationId;

  if (!isD1EnvPresent()) {
    if (existingId && !await canContinueConversation(existingId, courseId)) return { ok: false, error: "readOnly" };
    // Mock mode: canned reply after a short delay so the chat stays walkable,
    // persisted to the in-memory history so the demo exercises the same flow.
    await new Promise((resolve) => setTimeout(resolve, 600));
    const reply = mockCannedTutorReply();
    const conversationId = await persistTurn({
      courseId,
      message,
      reply,
      conversationId: parsed.data.conversationId,
    });
    return { ok: true, reply, conversationId };
  }

  // Attribute the turn to the session user for the limiter's per-user window:
  // one session join through the same resolver the provider itself uses. Like
  // every other provider read in this action, any failure (stale/expired
  // cookie or a real D1 error) degrades to "unknown" — the supabase
  // auth.getUser() this replaced answered null on network failures the same
  // way, so a transient D1 hiccup costs a friendly alert, never a hard error.
  const env = d1Env();
  if (!env) return { ok: false, error: "unknown" };
  let userId: string;
  try {
    userId = (await createD1SessionUserResolver(new D1Client(env))()).userId;
  } catch {
    return { ok: false, error: "unknown" };
  }
  // Rate limit before any DB read or gateway call: a runaway loop must not
  // even cost the context queries.
  if (!tutorTurnLimiter.check(userId).allowed) {
    return { ok: false, error: "rateLimited" };
  }

  const provider = getDataProvider();
  let context: TutorContext;
  try {
    if (existingId && !await canContinueConversation(existingId, courseId)) return { ok: false, error: "readOnly" };
    const [course, analyses, materials] = await Promise.all([
      provider.getCourse(courseId),
      provider.getMaterialAnalyses(courseId),
      provider.getMaterials(courseId),
    ]);
    const materialNames = new Map(materials.map((material) => [material.id, material.name]));
    context = {
      courseName: course.course.name,
      analyses: analyses.map((analysis) => ({
        materialName: materialNames.get(analysis.materialId) ?? analysis.materialId,
        summary: analysis.summary,
        topics: analysis.topics,
        keyConcepts: analysis.keyConcepts,
      })),
      lessons: course.lessons.map((lesson) => ({
        title: lesson.title,
        summary: lesson.summary,
        sections: lesson.sections.map((section) => ({
          heading: section.heading,
          keyPoints: section.keyPoints,
        })),
      })),
    };
  } catch {
    return { ok: false, error: "unknown" };
  }

  try {
    const { system, messages } = buildTutorMessages({ context, history, message });
    const reply = await chatText({ system, messages });
    const conversationId = await persistTurn({
      courseId,
      message,
      reply,
      conversationId: parsed.data.conversationId,
    });
    if (existingId && !conversationId && !await canContinueConversation(existingId, courseId)) {
      return { ok: false, error: "readOnly" };
    }
    return { ok: true, reply, conversationId };
  } catch (error) {
    // Gateway failures (request/timeout) never block the UI silently: the
    // error is logged server-side and surfaced as aiFailed in the chat.
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[sendTutorMessageAction] tutor turn failed: ${detail}`);
    return { ok: false, error: "aiFailed" };
  }
}

// ---------- conversation management (Phase 7 Task 2): rename, archive, delete.
// The provider is RLS-scoped in real mode; these only validate and forward.

export type TutorMutationResult = { ok: true } | { ok: false; error: "invalid" | "unknown" };

/** Renames one conversation; the auto-title only applies at creation, so a
 * rename always sticks (until the next rename). */
export async function renameTutorConversationAction(
  conversationId: string,
  title: string,
): Promise<TutorMutationResult> {
  const id = String(conversationId ?? "").trim();
  const next = String(title ?? "").trim();
  if (!id || !next || next.length > TUTOR_CONVERSATION_RENAME_MAX) return { ok: false, error: "invalid" };

  try {
    await getDataProvider().renameTutorConversation(id, next);
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath("/tutor");
  return { ok: true };
}

/** Archives (true) or unarchives (false) one conversation. Archived rows are
 * exempt from the 10-active cap; sending a message auto-unarchives anyway. */
export async function setTutorConversationArchivedAction(
  conversationId: string,
  archived: boolean,
): Promise<TutorMutationResult> {
  const id = String(conversationId ?? "").trim();
  if (!id) return { ok: false, error: "invalid" };

  try {
    await getDataProvider().setTutorConversationArchived(id, archived);
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath("/tutor");
  return { ok: true };
}

/** Deletes one conversation and its messages permanently. */
export async function deleteTutorConversationAction(
  conversationId: string,
): Promise<TutorMutationResult> {
  const id = String(conversationId ?? "").trim();
  if (!id) return { ok: false, error: "invalid" };

  try {
    await getDataProvider().deleteTutorConversation(id);
  } catch {
    return { ok: false, error: "unknown" };
  }

  revalidatePath("/tutor");
  return { ok: true };
}
