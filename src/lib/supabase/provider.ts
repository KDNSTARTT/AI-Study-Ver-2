// Real-mode DataProvider: the same contract as src/lib/mock/data.ts, backed by
// Postgres. Every query runs through the signed-in user's session, so RLS — not
// this file — decides which rows are visible; user_id is never passed in from
// the caller.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { CourseInput, DataProvider, MaterialInput } from "../data-provider";
import type { AnalysisResult, FlashcardsResult, LessonResult, QuizResult } from "../ai/schemas";
import { daysUntil } from "../dates";
import { deriveGaps, GAP_ACCURACY_THRESHOLD, SEVERITY_ORDER } from "../gaps";
import { scoreFocus } from "../focus";
import { XP_PER_SESSION_KIND, dayIsoOf, deriveAchievements, startOfLocalWeek, streakFromSessionDays } from "../gamification";
import type { Achievement } from "../gamification";
import { minutesFromElapsed } from "../sessions";
import { applyRating } from "../srs";
import { createSupabaseServerClient } from "./server";
import {
  toCourse,
  toFlashcard,
  toKnowledgeGap,
  toLesson,
  toMaterial,
  toMaterialAnalysis,
  toPlanEntry,
  toProfile,
  toQuiz,
  toQuizAttempt,
  toStudySession,
  toTask,
  type CourseRow,
  type FlashcardRow,
  type KnowledgeGapRow,
  type LessonRow,
  type MaterialAnalysisRow,
  type MaterialRow,
  type ProfileActivity,
  type ProfileRow,
  type QuizAttemptRow,
  type QuizRow,
  type StudyPlanEntryRow,
  type StudySessionRow,
  type TaskRow,
} from "./mappers";
import type {
  Course,
  CourseDetail,
  DashboardData,
  DeadlineItem,
  DayHours,
  Flashcard,
  KnowledgeGap,
  Lesson,
  Material,
  MaterialAnalysis,
  ProgressData,
  Quiz,
  QuizAttempt,
  ReviewSuggestion,
  SessionKind,
  SrsRating,
  StudyPlanEntry,
  StudySession,
  Task,
} from "../types";

const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

/** Sunday-first start of the current week — the VN convention the mock uses. */
function startOfWeek(): Date {
  return startOfLocalWeek(new Date());
}

/** Local-time ISO day (YYYY-MM-DD) for a Date. */
function localDayIso(date: Date): string {
  return dayIsoOf(date.toISOString());
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** A list query: `data` is an array (empty when nothing matches). */
function rows<T>(result: { data: T[] | null; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return result.data ?? [];
}

/** A single-row query where "no row" is a legitimate outcome, not an error. */
function maybeOne<T>(result: { data: T | null; error: { message: string } | null }): T | null {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export function createSupabaseDataProvider(): DataProvider {
  /** Session-scoped client; resolved lazily to keep the factory synchronous. */
  async function db(): Promise<SupabaseClient> {
    return createSupabaseServerClient();
  }

  /** User id taken from the session (never from caller input). */
  async function currentUserId(supabase: SupabaseClient): Promise<string> {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new Error("Not signed in");
    return data.user.id;
  }

  async function currentProfile(supabase: SupabaseClient): Promise<ProfileRow> {
    const userId = await currentUserId(supabase);
    const row = maybeOne(
      await supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    ) as ProfileRow | null;
    // The handle_new_user trigger creates the row, so this is a real fault.
    if (!row) throw new Error(`Profile not found for user ${userId}`);
    return row;
  }

  /** Total and this-week XP, both summed from the append-only ledger — never
   * read from the profiles cache columns. */
  async function xpTotals(supabase: SupabaseClient): Promise<{ total: number; thisWeek: number }> {
    const ledger = rows<{ amount: number; awarded_at: string }>(
      await supabase.from("xp_ledger").select("amount, awarded_at"),
    );
    const weekStart = startOfWeek().getTime();
    let total = 0;
    let thisWeek = 0;
    for (const row of ledger) {
      total += row.amount;
      if (new Date(row.awarded_at).getTime() >= weekStart) thisWeek += row.amount;
    }
    return { total, thisWeek };
  }

  /** Derives the profile's activity numbers from the append-only rows: XP
   * totals from the ledger, streak and last active day from the recorded
   * session days. This is the read path — the profiles cache columns are
   * written on award but never the displayed value. */
  async function deriveProfileActivity(supabase: SupabaseClient): Promise<ProfileActivity> {
    const [totals, sessionData] = await Promise.all([
      xpTotals(supabase),
      supabase.from("study_sessions").select("started_at"),
    ]);
    const days = [
      ...new Set(
        rows<{ started_at: string }>(sessionData).map((r) => localDayIso(new Date(r.started_at))),
      ),
    ].sort();
    const streak = streakFromSessionDays(days, localDayIso(new Date()));
    return {
      xp: totals.total,
      xpThisWeek: totals.thisWeek,
      streakCurrent: streak.current,
      streakLongest: streak.longest,
      lastActiveDate: days.length > 0 ? days[days.length - 1] : "",
    };
  }

  /** Recomputes the profiles cache columns from their append-only sources: XP
   * from the ledger sum, streaks from the recorded session days. The cache is
   * never the displayed value (reads sum the ledger again). */
  async function refreshProfileCache(supabase: SupabaseClient, userId: string): Promise<void> {
    const [ledgerData, sessionData] = await Promise.all([
      supabase.from("xp_ledger").select("amount"),
      supabase.from("study_sessions").select("started_at"),
    ]);
    const total = rows<{ amount: number }>(ledgerData).reduce((sum, r) => sum + r.amount, 0);
    const days = [
      ...new Set(
        rows<{ started_at: string }>(sessionData).map((r) => localDayIso(new Date(r.started_at))),
      ),
    ];
    const streak = streakFromSessionDays(days, localDayIso(new Date()));
    const { error } = await supabase
      .from("profiles")
      .update({
        xp: total,
        streak_current: streak.current,
        streak_longest: streak.longest,
        last_active_date: localDayIso(new Date()),
      })
      .eq("id", userId);
    if (error) throw new Error(error.message);
  }

  /** Weekly hours, Sunday-first, summed from study_sessions. */
  function weeklyHoursFrom(
    sessions: { minutes: number; started_at: string }[],
  ): DayHours[] {
    const weekStart = startOfWeek();
    return WEEKDAY_LABELS.map((label, i) => {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + i);
      const key = localDayIso(day);
      const minutes = sessions
        .filter((s) => localDayIso(new Date(s.started_at)) === key)
        .reduce((sum, s) => sum + s.minutes, 0);
      return { date: key, label, hours: round1(minutes / 60) };
    });
  }

  return {
    async getProfile() {
      const supabase = await db();
      const [profile, activity] = await Promise.all([
        currentProfile(supabase),
        deriveProfileActivity(supabase),
      ]);
      return toProfile(profile, activity);
    },

    async getCourses(): Promise<Course[]> {
      const supabase = await db();
      const data = rows<CourseRow>(
        await supabase.from("courses").select("*").order("created_at"),
      );
      return data.map(toCourse);
    },

    async getCourse(id: string): Promise<CourseDetail> {
      const supabase = await db();
      const courseRow = maybeOne(
        await supabase.from("courses").select("*").eq("id", id).maybeSingle(),
      ) as CourseRow | null;
      if (!courseRow) throw new Error(`Course not found: ${id}`);

      const [materialData, lessonData, cardData, quizData, attemptData] =
        await Promise.all([
          supabase
            .from("materials")
            .select("*")
            .eq("course_id", id)
            .order("uploaded_at", { ascending: false }),
          supabase.from("lessons").select("*").eq("course_id", id).order("created_at"),
          supabase.from("flashcards").select("id, lesson_id, due_at").eq("course_id", id),
          supabase.from("quizzes").select("id, lesson_id").eq("course_id", id),
          supabase.from("quiz_attempts").select("score_pct").eq("course_id", id),
        ]);

      const materials = rows<MaterialRow>(materialData).map(toMaterial);
      const cards = rows<{ id: string; lesson_id: string | null; due_at: string }>(cardData);
      const quizByLesson = new Map(
        rows<{ id: string; lesson_id: string | null }>(quizData)
          .filter((q) => q.lesson_id !== null)
          .map((q) => [q.lesson_id as string, q.id]),
      );
      const lessons = rows<LessonRow>(lessonData).map((r) =>
        toLesson(r, {
          flashcardCount: cards.filter((c) => c.lesson_id === r.id).length,
          quizId: quizByLesson.get(r.id),
        }),
      );

      // No attempts yet → null, matching the mock's "no quiz data" contract.
      const scores = rows<{ score_pct: number }>(attemptData).map((a) => a.score_pct);
      const accuracyPct =
        scores.length > 0
          ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length)
          : null;

      return {
        course: toCourse(courseRow),
        materials,
        lessons,
        accuracyPct,
        dueCards: cards.filter((c) => new Date(c.due_at) <= new Date()).length,
      };
    },

    async getMaterials(courseId?: string): Promise<Material[]> {
      const supabase = await db();
      const query = supabase
        .from("materials")
        .select("*")
        .order("uploaded_at", { ascending: false });
      const data = rows<MaterialRow>(
        await (courseId ? query.eq("course_id", courseId) : query),
      );
      return data.map(toMaterial);
    },

    async getMaterialAnalysisInput(
      materialId: string,
    ): Promise<{ courseId: string; name: string; rawText: string | null } | null> {
      const supabase = await db();
      const row = maybeOne(
        await supabase
          .from("materials")
          .select("course_id, name, raw_text")
          .eq("id", materialId)
          .maybeSingle(),
      ) as { course_id: string; name: string; raw_text: string | null } | null;
      if (!row) return null;
      return { courseId: row.course_id, name: row.name, rawText: row.raw_text };
    },

    async getMaterialAnalyses(courseId?: string): Promise<MaterialAnalysis[]> {
      const supabase = await db();
      const analysisRows = rows<MaterialAnalysisRow>(
        await supabase.from("material_analyses").select("*").order("generated_at"),
      );
      if (courseId === undefined) return analysisRows.map(toMaterialAnalysis);
      // material_analyses carries no course_id: scope through the materials of the course
      const materialRows = rows<{ id: string }>(
        await supabase.from("materials").select("id").eq("course_id", courseId),
      );
      const materialIds = new Set(materialRows.map((m) => m.id));
      return analysisRows
        .filter((analysis) => materialIds.has(analysis.material_id))
        .map(toMaterialAnalysis);
    },

    async upsertAnalysis(materialId: string, analysis: AnalysisResult): Promise<void> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      // select-then-update-or-insert: no unique constraint on material_id,
      // so .upsert() would happily write a second row per material.
      const existing = maybeOne(
        await supabase
          .from("material_analyses")
          .select("id")
          .eq("material_id", materialId)
          .maybeSingle(),
      ) as { id: string } | null;
      const payload = {
        summary: analysis.summary,
        topics: analysis.topics,
        key_concepts: analysis.keyConcepts,
        keywords: analysis.keywords,
        review_questions: analysis.reviewQuestions,
        generated_at: new Date().toISOString(),
      };
      if (existing) {
        maybeOne(
          await supabase
            .from("material_analyses")
            .update(payload)
            .eq("id", existing.id)
            .select("id")
            .maybeSingle(),
        );
        return;
      }
      maybeOne(
        await supabase
          .from("material_analyses")
          .insert({ user_id: userId, material_id: materialId, ...payload })
          .select("id")
          .maybeSingle(),
      );
    },

    async updateMaterialStatus(
      materialId: string,
      status: Material["status"],
      errorMessage?: string,
    ): Promise<void> {
      const supabase = await db();
      maybeOne(
        await supabase
          .from("materials")
          .update({ status, error_message: errorMessage ?? null })
          .eq("id", materialId)
          .select("id")
          .maybeSingle(),
      );
    },

    async getLesson(id: string): Promise<Lesson> {
      const supabase = await db();
      const lessonRow = maybeOne(
        await supabase.from("lessons").select("*").eq("id", id).maybeSingle(),
      ) as LessonRow | null;
      if (!lessonRow) throw new Error(`Lesson not found: ${id}`);

      const [cardData, quizData] = await Promise.all([
        supabase.from("flashcards").select("id").eq("lesson_id", id),
        supabase.from("quizzes").select("id").eq("lesson_id", id).maybeSingle(),
      ]);

      return toLesson(lessonRow, {
        flashcardCount: rows<{ id: string }>(cardData).length,
        quizId: (maybeOne(quizData) as { id: string } | null)?.id,
      });
    },

    async getLessonForMaterial(materialId: string): Promise<Lesson | null> {
      const supabase = await db();
      const lessonRows = rows<LessonRow>(
        await supabase
          .from("lessons")
          .select("*")
          .eq("material_id", materialId)
          .order("created_at")
          .limit(1),
      );
      const lessonRow = lessonRows[0];
      if (!lessonRow) return null;

      const [cardData, quizData] = await Promise.all([
        supabase.from("flashcards").select("id").eq("lesson_id", lessonRow.id),
        supabase.from("quizzes").select("id").eq("lesson_id", lessonRow.id).maybeSingle(),
      ]);
      return toLesson(lessonRow, {
        flashcardCount: rows<{ id: string }>(cardData).length,
        quizId: (maybeOne(quizData) as { id: string } | null)?.id,
      });
    },

    async createLesson(materialId: string, lesson: LessonResult): Promise<Lesson> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const materialRow = maybeOne(
        await supabase.from("materials").select("course_id").eq("id", materialId).maybeSingle(),
      ) as { course_id: string } | null;
      if (!materialRow) throw new Error(`Material not found: ${materialId}`);

      const row = maybeOne(
        await supabase
          .from("lessons")
          .insert({
            user_id: userId,
            course_id: materialRow.course_id,
            material_id: materialId,
            title: lesson.title,
            summary: lesson.summary,
            estimated_minutes: lesson.estimatedMinutes,
            sections: lesson.sections,
            source: "ai",
          })
          .select("*")
          .maybeSingle(),
      ) as LessonRow | null;
      if (!row) throw new Error("createLesson failed");
      return toLesson(row, { flashcardCount: 0 });
    },

    async updateLesson(
      lessonId: string,
      lesson: LessonResult,
      source: "ai" | "ai_edited",
    ): Promise<void> {
      const supabase = await db();
      maybeOne(
        await supabase
          .from("lessons")
          .update({
            title: lesson.title,
            summary: lesson.summary,
            estimated_minutes: lesson.estimatedMinutes,
            sections: lesson.sections,
            source,
          })
          .eq("id", lessonId)
          .select("id")
          .maybeSingle(),
      );
    },

    async getDueFlashcards(courseId?: string): Promise<Flashcard[]> {
      const supabase = await db();
      const query = supabase
        .from("flashcards")
        .select("*")
        .lte("due_at", new Date().toISOString())
        .order("due_at");
      const data = rows<FlashcardRow>(
        await (courseId ? query.eq("course_id", courseId) : query),
      );
      return data.map(toFlashcard);
    },

    async getLessonFlashcards(lessonId: string): Promise<Flashcard[]> {
      const supabase = await db();
      // flashcards has no created_at column; due_at orders upcoming cards first
      const data = rows<FlashcardRow>(
        await supabase.from("flashcards").select("*").eq("lesson_id", lessonId).order("due_at"),
      );
      return data.map(toFlashcard);
    },

    async createFlashcards(lessonId: string, cards: FlashcardsResult["cards"]): Promise<void> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const lessonRow = maybeOne(
        await supabase.from("lessons").select("course_id").eq("id", lessonId).maybeSingle(),
      ) as { course_id: string } | null;
      if (!lessonRow) throw new Error(`Lesson not found: ${lessonId}`);

      rows<{ id: string }>(
        await supabase
          .from("flashcards")
          .insert(
            cards.map((card) => ({
              user_id: userId,
              course_id: lessonRow.course_id,
              lesson_id: lessonId,
              front: card.front,
              back: card.back,
              topic: card.topic,
              source: "ai",
            })),
          )
          .select("id"),
      );
    },

    async updateFlashcard(
      cardId: string,
      data: { front: string; back: string; topic: string },
    ): Promise<void> {
      const supabase = await db();
      // only an unedited AI card flips to ai_edited; a manual card keeps its source
      const current = maybeOne(
        await supabase.from("flashcards").select("source").eq("id", cardId).maybeSingle(),
      ) as { source: string } | null;
      if (!current) throw new Error(`Flashcard not found: ${cardId}`);
      const source = current.source === "ai" ? "ai_edited" : current.source;

      maybeOne(
        await supabase
          .from("flashcards")
          .update({ front: data.front, back: data.back, topic: data.topic, source })
          .eq("id", cardId)
          .select("id")
          .maybeSingle(),
      );
    },

    async deleteFlashcard(cardId: string): Promise<void> {
      const supabase = await db();
      maybeOne(
        await supabase.from("flashcards").delete().eq("id", cardId).select("id").maybeSingle(),
      );
    },

    async deleteAiFlashcardsByLesson(lessonId: string): Promise<void> {
      const supabase = await db();
      rows<{ id: string }>(
        await supabase
          .from("flashcards")
          .delete()
          .eq("lesson_id", lessonId)
          .eq("source", "ai")
          .select("id"),
      );
    },

    async getQuiz(id: string): Promise<Quiz> {
      const supabase = await db();
      const data = maybeOne(
        await supabase.from("quizzes").select("*").eq("id", id).maybeSingle(),
      ) as QuizRow | null;
      if (!data) throw new Error(`Quiz not found: ${id}`);
      return toQuiz(data);
    },

    async getQuizForLesson(lessonId: string): Promise<Quiz | null> {
      const supabase = await db();
      const data = rows<QuizRow>(
        await supabase.from("quizzes").select("*").eq("lesson_id", lessonId).order("created_at").limit(1),
      );
      const quizRow = data[0];
      return quizRow ? toQuiz(quizRow) : null;
    },

    async createQuiz(lessonId: string, quiz: QuizResult): Promise<Quiz> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const lessonRow = maybeOne(
        await supabase.from("lessons").select("course_id").eq("id", lessonId).maybeSingle(),
      ) as { course_id: string } | null;
      if (!lessonRow) throw new Error(`Lesson not found: ${lessonId}`);

      const row = maybeOne(
        await supabase
          .from("quizzes")
          .insert({
            user_id: userId,
            course_id: lessonRow.course_id,
            lesson_id: lessonId,
            title: quiz.title,
            questions: quiz.questions.map((question) => ({ ...question, id: randomUUID() })),
            source: "ai",
          })
          .select("*")
          .maybeSingle(),
      ) as QuizRow | null;
      if (!row) throw new Error("createQuiz failed");
      return toQuiz(row);
    },

    async updateQuiz(
      quizId: string,
      questions: Quiz["questions"],
      source: "ai" | "ai_edited",
    ): Promise<void> {
      const supabase = await db();
      maybeOne(
        await supabase
          .from("quizzes")
          .update({ questions, source })
          .eq("id", quizId)
          .select("id")
          .maybeSingle(),
      );
    },

    async insertQuizAttempt(input: {
      quizId: string;
      courseId: string;
      scorePct: number;
      correctCount: number;
      totalCount: number;
      perQuestion: QuizAttempt["perQuestion"];
    }): Promise<QuizAttempt> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const row = maybeOne(
        await supabase
          .from("quiz_attempts")
          .insert({
            user_id: userId,
            quiz_id: input.quizId,
            course_id: input.courseId,
            score_pct: input.scorePct,
            correct_count: input.correctCount,
            total_count: input.totalCount,
            per_question: input.perQuestion,
          })
          .select("*")
          .maybeSingle(),
      ) as QuizAttemptRow | null;
      if (!row) throw new Error("insertQuizAttempt failed");
      return toQuizAttempt(row);
    },

    async recomputeGaps(courseId: string): Promise<void> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const [attemptData, gapData] = await Promise.all([
        supabase.from("quiz_attempts").select("*").eq("course_id", courseId),
        supabase.from("knowledge_gaps").select("*").eq("course_id", courseId),
      ]);
      const candidates = deriveGaps(rows<QuizAttemptRow>(attemptData).map(toQuizAttempt), {
        existing: rows<KnowledgeGapRow>(gapData).map(toKnowledgeGap),
      });
      if (candidates.length === 0) return;
      await supabase.from("knowledge_gaps").upsert(
        candidates.map((candidate) => ({
          user_id: userId,
          course_id: candidate.courseId,
          topic: candidate.topic,
          accuracy_pct: candidate.accuracyPct,
          severity: candidate.severity,
          status: candidate.status,
          last_seen_at: candidate.lastSeenAt,
        })),
        { onConflict: "user_id,course_id,topic" },
      );
    },

    async getKnowledgeGaps(courseId?: string): Promise<KnowledgeGap[]> {
      const supabase = await db();
      const query = supabase.from("knowledge_gaps").select("*").order("accuracy_pct");
      const data = courseId ? await query.eq("course_id", courseId) : await query;
      return rows<KnowledgeGapRow>(data).map(toKnowledgeGap);
    },

    async getGap(gapId: string): Promise<KnowledgeGap | null> {
      const supabase = await db();
      const data = rows<KnowledgeGapRow>(
        await supabase.from("knowledge_gaps").select("*").eq("id", gapId).limit(1),
      );
      const gapRow = data[0];
      return gapRow ? toKnowledgeGap(gapRow) : null;
    },

    async setGapStatus(gapId: string, status: KnowledgeGap["status"]): Promise<void> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const { error } = await supabase
        .from("knowledge_gaps")
        .update({ status })
        .eq("id", gapId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
    },

    async recordStudySession(input: {
      kind: SessionKind;
      elapsedMs: number;
      courseId?: string;
    }): Promise<StudySession> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const minutes = minutesFromElapsed(input.elapsedMs);
      const startedAt = new Date(Date.now() - minutes * 60_000).toISOString();
      const inserted = maybeOne(
        await supabase
          .from("study_sessions")
          .insert({
            user_id: userId,
            course_id: input.courseId ?? null,
            kind: input.kind,
            started_at: startedAt,
            minutes,
          })
          .select("id")
          .maybeSingle(),
      ) as { id: string } | null;
      if (!inserted) throw new Error("Session insert returned no row");
      return {
        id: inserted.id,
        courseId: input.courseId,
        kind: input.kind,
        startedAt,
        minutes,
      };
    },

    async awardXp(input: { source: SessionKind; eventKey: string }): Promise<void> {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      // App-level double-award guard: xp_ledger has no unique constraint, so
      // "one ledger row per event" is checked here before inserting. Like
      // every read, it is RLS-scoped to the signed-in user.
      const existing = rows<{ id: string }>(
        await supabase
          .from("xp_ledger")
          .select("id")
          .eq("source", input.source)
          .eq("description", input.eventKey)
          .limit(1),
      );
      if (existing.length > 0) return;

      const { error } = await supabase.from("xp_ledger").insert({
        user_id: userId,
        amount: XP_PER_SESSION_KIND[input.source],
        source: input.source,
        description: input.eventKey,
      });
      if (error) throw new Error(error.message);
      await refreshProfileCache(supabase, userId);
    },

    async getAchievements(): Promise<Achievement[]> {
      const supabase = await db();
      const [sessionData, attemptData, ledgerData] = await Promise.all([
        supabase.from("study_sessions").select("started_at, minutes"),
        supabase.from("quiz_attempts").select("completed_at"),
        supabase.from("xp_ledger").select("amount, awarded_at"),
      ]);
      return deriveAchievements({
        sessions: rows<{ started_at: string; minutes: number }>(sessionData).map((r) => ({
          startedAt: r.started_at,
          minutes: r.minutes,
        })),
        quizAttempts: rows<{ completed_at: string }>(attemptData).map((r) => ({
          completedAt: r.completed_at,
        })),
        ledger: rows<{ amount: number; awarded_at: string }>(ledgerData).map((r) => ({
          amount: r.amount,
          awardedAt: r.awarded_at,
        })),
      });
    },

    async getReviewSuggestions(): Promise<ReviewSuggestion[]> {
      const supabase = await db();
      const now = Date.now();

      const [gapData, cardData, quizData, attemptData, courseData] = await Promise.all([
        supabase.from("knowledge_gaps").select("*").eq("status", "open"),
        supabase.from("flashcards").select("course_id, due_at"),
        supabase.from("quizzes").select("id, title, course_id"),
        supabase.from("quiz_attempts").select("quiz_id, score_pct, completed_at"),
        supabase.from("courses").select("id, name"),
      ]);

      const gaps = rows<KnowledgeGapRow>(gapData).map(toKnowledgeGap);
      const cards = rows<{ course_id: string; due_at: string }>(cardData);
      const quizzes = rows<{ id: string; title: string; course_id: string }>(quizData);
      const attempts = rows<{ quiz_id: string; score_pct: number; completed_at: string }>(
        attemptData,
      );
      const courseNames = new Map(
        rows<{ id: string; name: string }>(courseData).map((c) => [c.id, c.name]),
      );
      const courseOf = (courseId: string) => courseNames.get(courseId) ?? courseId;

      const suggestions: ReviewSuggestion[] = [];

      // Worst open gap: highest severity, then lowest accuracy.
      const [topGap] = [...gaps].sort(
        (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.accuracyPct - b.accuracyPct,
      );
      if (topGap) {
        suggestions.push({
          id: topGap.id,
          kind: "gap",
          values: {
            topic: topGap.topic,
            pct: Math.round(topGap.accuracyPct),
            severity: topGap.severity,
            course: courseOf(topGap.courseId),
          },
          href: `/review/flashcards?course=${topGap.courseId}&topic=${encodeURIComponent(topGap.topic)}`,
        });
      }

      // The course with the most cards actually due.
      const dueCards = cards.filter((c) => new Date(c.due_at) <= new Date(now));
      if (dueCards.length > 0) {
        const dueByCourse = new Map<string, number>();
        for (const card of dueCards) {
          dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
        }
        const [courseId, count] = [...dueByCourse.entries()].sort((a, b) => b[1] - a[1])[0];
        suggestions.push({
          id: `due-${courseId}`,
          kind: "due_cards",
          values: { count, course: courseOf(courseId) },
          href: "/review/flashcards",
        });
      }

      // Latest attempt per quiz drives both quiz-based suggestions.
      const latestByQuiz = new Map<string, { score_pct: number; completed_at: string }>();
      for (const attempt of attempts) {
        const current = latestByQuiz.get(attempt.quiz_id);
        if (!current || new Date(attempt.completed_at) > new Date(current.completed_at)) {
          latestByQuiz.set(attempt.quiz_id, attempt);
        }
      }
      const quizOf = (quizId: string) => quizzes.find((q) => q.id === quizId);

      // Weak recent quiz: latest attempt scored below the gap threshold.
      const weak = [...latestByQuiz.entries()]
        .filter(([, attempt]) => attempt.score_pct < GAP_ACCURACY_THRESHOLD)
        .sort((a, b) => new Date(b[1].completed_at).getTime() - new Date(a[1].completed_at).getTime())[0];
      if (weak && quizOf(weak[0])) {
        const quiz = quizOf(weak[0])!;
        suggestions.push({
          id: `retake-${quiz.id}`,
          kind: "retake_quiz",
          values: { quizTitle: quiz.title, pct: Math.round(weak[1].score_pct), course: courseOf(quiz.course_id) },
          href: `/quiz/${quiz.id}`,
        });
      }

      // Stale content: a quiz whose latest attempt is at least a week old
      // (skipping one already suggested above).
      const STALE_AFTER_DAYS = 7;
      const stale = [...latestByQuiz.entries()]
        .filter(
          ([quizId, attempt]) =>
            quizId !== weak?.[0] &&
            now - new Date(attempt.completed_at).getTime() >= STALE_AFTER_DAYS * 86_400_000,
        )
        .sort((a, b) => new Date(a[1].completed_at).getTime() - new Date(b[1].completed_at).getTime())[0];
      if (stale && quizOf(stale[0])) {
        const quiz = quizOf(stale[0])!;
        suggestions.push({
          id: `stale-${quiz.id}`,
          kind: "stale",
          values: {
            quizTitle: quiz.title,
            count: Math.floor((now - new Date(stale[1].completed_at).getTime()) / 86_400_000),
            course: courseOf(quiz.course_id),
          },
          href: `/quiz/${quiz.id}`,
        });
      }

      return suggestions;
    },

    async getTasks(): Promise<Task[]> {
      const supabase = await db();
      const data = rows<TaskRow>(
        await supabase.from("tasks").select("*").order("deadline"),
      );
      return data.map(toTask);
    },

    async getStudyPlan(): Promise<StudyPlanEntry[]> {
      const supabase = await db();
      const data = rows<StudyPlanEntryRow>(
        await supabase.from("study_plan_entries").select("*").order("date"),
      );
      return data.map(toPlanEntry);
    },

    async getProgress(): Promise<ProgressData> {
      const supabase = await db();

      const [sessionData, attemptData, gapData, courseData, lessonSessionData] = await Promise.all([
        supabase
          .from("study_sessions")
          .select("*")
          .gte("started_at", startOfWeek().toISOString())
          .order("started_at", { ascending: false }),
        supabase.from("quiz_attempts").select("*").order("completed_at", { ascending: false }),
        supabase.from("knowledge_gaps").select("*").order("accuracy_pct"),
        supabase.from("courses").select("id, name, color"),
        // All-time lesson reads, not week-windowed (the "lessons completed" stat).
        supabase.from("study_sessions").select("id").eq("kind", "lesson"),
      ]);

      const sessions = rows<StudySessionRow>(sessionData).map(toStudySession);
      const attempts = rows<QuizAttemptRow>(attemptData);
      const gaps = rows<KnowledgeGapRow>(gapData).map(toKnowledgeGap);
      const courses = rows<{ id: string; name: string; color: string }>(courseData);
      const lessonsCompleted = rows<{ id: string }>(lessonSessionData).length;

      const totalMinutes = sessions.reduce((sum, s) => sum + s.minutes, 0);
      const accuracyPct =
        attempts.length > 0
          ? Math.round(attempts.reduce((sum, a) => sum + a.score_pct, 0) / attempts.length)
          : 0;

      return {
        totals: {
          hoursThisWeek: round1(totalMinutes / 60),
          lessonsCompleted,
          sessionsThisWeek: sessions.length,
          accuracyPct,
          // Nothing writes review logs yet — rateFlashcard only moves SRS state.
          cardsReviewed: 0,
          quizzesTaken: attempts.length,
        },
        weeklyHours: weeklyHoursFrom(
          rows<{ minutes: number; started_at: string }>(sessionData),
        ),
        accuracyTrend: attempts
          .slice(0, 6)
          .reverse()
          .map((a) => ({
            label: localDayIso(new Date(a.completed_at)).slice(5),
            pct: Math.round(a.score_pct),
          })),
        courseMastery: courses.map((c) => {
          const own = attempts.filter((a) => a.course_id === c.id);
          return {
            courseId: c.id,
            name: c.name,
            color: c.color as Course["color"],
            percent:
              own.length > 0
                ? Math.round(own.reduce((sum, a) => sum + a.score_pct, 0) / own.length)
                : 0,
          };
        }),
        gaps,
        recentSessions: sessions.slice(0, 10),
      };
    },

    async getDashboard(): Promise<DashboardData> {
      const supabase = await db();
      const now = new Date();
      const todayKey = localDayIso(now);
      const weekStartKey = localDayIso(startOfWeek());

      const [courseData, taskData, planData, cardData, sessionData, attemptData, gapData] =
        await Promise.all([
          supabase.from("courses").select("*").order("created_at"),
          supabase.from("tasks").select("*").order("deadline"),
          supabase.from("study_plan_entries").select("*").order("date"),
          supabase.from("flashcards").select("id, course_id, due_at"),
          supabase
            .from("study_sessions")
            .select("minutes, started_at")
            .gte("started_at", startOfWeek().toISOString()),
          supabase
            .from("quiz_attempts")
            .select("score_pct")
            .order("completed_at", { ascending: false })
            .limit(1),
          supabase.from("knowledge_gaps").select("*"),
        ]);

      const courses = rows<CourseRow>(courseData).map(toCourse);
      const tasks = rows<TaskRow>(taskData).map(toTask);
      const studyPlan = rows<StudyPlanEntryRow>(planData).map(toPlanEntry);
      const cards = rows<{ id: string; course_id: string; due_at: string }>(cardData);
      const sessions = rows<{ minutes: number; started_at: string }>(sessionData);
      const lastAttempt = rows<{ score_pct: number }>(attemptData)[0];
      const gaps = rows<KnowledgeGapRow>(gapData).map(toKnowledgeGap);

      const dueByCourse = new Map<string, number>();
      for (const card of cards) {
        if (new Date(card.due_at) <= now) {
          dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
        }
      }
      const courseNames = new Map(courses.map((c) => [c.id, c.name]));

      const deadlines: DeadlineItem[] = [
        ...tasks
          .filter((t) => t.status !== "done" && daysUntil(t.deadline) >= 0)
          .map((t) => ({
            id: t.id,
            kind: "task" as const,
            title: t.title,
            courseId: t.courseId ?? "",
            courseName: t.courseId ? (courseNames.get(t.courseId) ?? t.courseId) : "",
            dueAt: t.deadline,
            daysLeft: daysUntil(t.deadline),
          })),
        ...courses
          .filter((c) => c.code)
          .map((c) => ({
            id: `exam-${c.id}`,
            kind: "exam" as const,
            title: c.name,
            courseId: c.id,
            courseName: c.name,
            courseCode: c.code,
            dueAt: c.examDate,
            daysLeft: daysUntil(c.examDate),
          })),
      ]
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 4);

      // p.date is a local-midnight ISO string, whose UTC date part is not the
      // entry's calendar day — round-trip it back to a local day key before
      // comparing with weekStartKey/todayKey.
      const thisWeek = studyPlan.filter((p) => {
        const dayKey = localDayIso(new Date(p.date));
        return dayKey >= weekStartKey && dayKey <= todayKey;
      });
      const doneMinutes = thisWeek
        .filter((p) => p.status === "done")
        .reduce((sum, p) => sum + p.plannedMinutes, 0);
      const plannedMinutes = thisWeek.reduce((sum, p) => sum + p.plannedMinutes, 0);

      // Real scoring: gaps, due cards, exam proximity, task
      // deadlines and the week's plan compete; no AI call involved.
      const todayFocus = scoreFocus({        now,
        courses: courses.map((c) => ({
          id: c.id,
          name: c.name,
          code: c.code,
          examDate: c.examDate || undefined,
        })),
        tasks,
        planEntries: thisWeek,
        gaps,
        dueCards: [...dueByCourse].map(([courseId, count]) => ({ courseId, count })),
        lastAttemptPct: lastAttempt ? Math.round(lastAttempt.score_pct) : null,
      });
      const activity = await deriveProfileActivity(supabase);

      return {
        todayFocus,
        deadlines,
        weeklyHours: weeklyHoursFrom(sessions),
        courseProgress: courses.map((c) => {
          const own = studyPlan.filter((p) => p.courseId === c.id);
          return {
            courseId: c.id,
            name: c.name,
            color: c.color,
            percent:
              own.length > 0
                ? Math.round((own.filter((p) => p.status === "done").length / own.length) * 100)
                : 0,
          };
        }),
        completion: {
          pct: plannedMinutes > 0 ? Math.round((doneMinutes / plannedMinutes) * 100) : 0,
          doneHours: round1(doneMinutes / 60),
          plannedHours: round1(plannedMinutes / 60),
        },
        streak: {
          current: activity.streakCurrent,
          longest: activity.streakLongest,
        },
        xp: { total: activity.xp, thisWeek: activity.xpThisWeek },
      };
    },

    // ---------- writes ----------

    async createCourse(input: CourseInput) {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const row = maybeOne(
        await supabase
          .from("courses")
          .insert({
            user_id: userId,
            name: input.name,
            color: input.color,
            goal: input.goal,
            exam_date: input.examDate,
            description: "",
          })
          .select("*")
          .maybeSingle(),
      );
      if (!row) throw new Error("createCourse failed");
      return toCourse(row as CourseRow);
    },

    async createMaterial(input: MaterialInput) {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      // Text already extracted upstream; extraction failures land
      // here as { extractionError } so the row records what went
      // wrong instead of silently losing the upload.
      const hasExtractionError = typeof input.extractionError === "string";
      if (input.fileBytes && !hasExtractionError) {
        // Insert first to get an id, then upload the file under it
        // — a failed upload rolls the row back so no orphan rows.
        const seed = maybeOne(
          await supabase
            .from("materials")
            .insert({
              user_id: userId,
              course_id: input.courseId,
              name: input.name,
              type: input.type,
              status: "error",
              error_message: "Upload failed",
            })
            .select("id")
            .maybeSingle(),
        ) as { id: string } | null;
        if (!seed) throw new Error("createMaterial failed");
        const storagePath = `${userId}/${seed.id}.${input.type}`;
        const { error: uploadError } = await supabase.storage
          .from("materials")
          .upload(
            storagePath,
            Buffer.from(input.fileBytes),
            { contentType: input.contentType ?? "application/octet-stream" },
          );
        if (uploadError) {
          await supabase.from("materials").delete().eq("id", seed.id as string);
          throw new Error(uploadError.message);
        }
        const row = maybeOne(
          await supabase
            .from("materials")
            .update({
              status: "pending",
              error_message: null,
              storage_path: storagePath,
              raw_text: input.text,
              pages: input.pages,
              word_count: input.wordCount,
            })
            .eq("id", seed.id)
            .select("*")
            .maybeSingle(),
        ) as MaterialRow | null;
        if (!row) throw new Error("createMaterial failed");
        return toMaterial(row);
      }
      const row = maybeOne(
        await supabase
          .from("materials")
          .insert({
            user_id: userId,
            course_id: input.courseId,
            name: input.name,
            type: input.type,
            status: hasExtractionError ? "error" : "pending",
            storage_path: null,
            raw_text: input.text,
            pages: input.pages,
            word_count: input.wordCount,
            error_message: input.extractionError ?? null,
          })
          .select("*")
          .maybeSingle(),
      );
      if (!row) throw new Error("createMaterial failed");
      return toMaterial(row as MaterialRow);
    },

    async setTaskStatus(taskId: string, status: Task["status"]) {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const { error } = await supabase
        .from("tasks")
        .update({ status })
        .eq("id", taskId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
    },

    async setPlanEntryStatus(entryId: string, status: StudyPlanEntry["status"]) {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const { error } = await supabase
        .from("study_plan_entries")
        .update({ status })
        .eq("id", entryId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
    },

    async rateFlashcard(cardId: string, rating: SrsRating) {
      const supabase = await db();
      const userId = await currentUserId(supabase);
      const card = maybeOne(
        await supabase
          .from("flashcards")
          .select("ease, interval_days, due_at, reps, lapses")
          .eq("id", cardId)
          .eq("user_id", userId)
          .maybeSingle(),
      ) as Pick<
        FlashcardRow,
        "ease" | "interval_days" | "due_at" | "reps" | "lapses"
      > | null;
      if (!card) throw new Error(`Flashcard not found: ${cardId}`);

      const next = applyRating(
        {
          ease: card.ease,
          intervalDays: card.interval_days,
          dueAt: card.due_at,
          reps: card.reps,
          lapses: card.lapses,
        },
        rating,
      );

      const { error } = await supabase
        .from("flashcards")
        .update({
          ease: next.ease,
          interval_days: next.intervalDays,
          due_at: next.dueAt,
          reps: next.reps,
          lapses: next.lapses,
        })
        .eq("id", cardId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
    },
  };
}
