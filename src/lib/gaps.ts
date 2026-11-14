import type { GapSeverity, GapStatus, KnowledgeGap, Material, MaterialAnalysis, QuizAttempt } from "./types";

/** A topic counts as a gap while its recent accuracy stays below this. */
export const GAP_ACCURACY_THRESHOLD = 70;

/** Most recent answers per (course, topic) the gap rule considers. */
export const GAP_ANSWER_WINDOW = 20;

/** The derived row the recompute step upserts for one (course, topic). */
export interface GapCandidate {
  courseId: string;
  topic: string;
  accuracyPct: number;
  severity: GapSeverity;
  status: GapStatus;
  lastSeenAt: string;
}

export interface DeriveGapsOptions {
  /**
   * Current gap rows, matched on (courseId, topic): an open gap that recovered
   * to the threshold auto-closes to "mastered" (row kept, evidence updated), a
   * mastered gap that regressed reopens. A passing topic without an existing
   * row creates nothing.
   */
  existing?: Pick<KnowledgeGap, "courseId" | "topic" | "status">[];
}

type GapAttempt = Pick<QuizAttempt, "courseId" | "completedAt" | "perQuestion">;

function severityFor(accuracyPct: number): GapSeverity {
  if (accuracyPct < 50) return "high";
  if (accuracyPct < 60) return "medium";
  return "low";
}

/** Worst-first severity ranking (high 0 → low 2), the one shared ordering for
 * gap sorting across the gap engine, Today's Focus and the Review screen. */
export const SEVERITY_ORDER: Record<GapSeverity, number> = { high: 0, medium: 1, low: 2 };

interface TopicStats {
  courseId: string;
  topic: string;
  answers: { correct: boolean; completedAt: string }[];
}

/**
 * The gap rule (pure): per (course, topic), accuracy over the most recent
 * GAP_ANSWER_WINDOW answers; below GAP_ACCURACY_THRESHOLD it is an open gap
 * (severity high < 50, medium < 60, low < 70), at or above it an existing open
 * row auto-closes. Entries without a topic (pre-Phase-4 attempts) and empty or
 * whitespace topics are skipped — they cannot key a gap; topics are trimmed
 * before grouping so padded variants of one topic stay one gap.
 */
export function deriveGaps(
  attempts: GapAttempt[],
  options: DeriveGapsOptions = {},
): GapCandidate[] {
  const existingStatus = new Map<string, GapStatus>();
  for (const gap of options.existing ?? []) {
    existingStatus.set(JSON.stringify([gap.courseId, gap.topic]), gap.status);
  }

  const topics = new Map<string, TopicStats>();
  const ordered = [...attempts].sort(
    (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime(),
  );
  for (const attempt of ordered) {
    for (const perQuestion of attempt.perQuestion) {
      const raw = typeof perQuestion.topic === "string" ? perQuestion.topic : "";
      const topic = raw.trim();
      if (topic === "") continue;
      const key = JSON.stringify([attempt.courseId, topic]);
      let stats = topics.get(key);
      if (!stats) {
        stats = { courseId: attempt.courseId, topic, answers: [] };
        topics.set(key, stats);
      }
      stats.answers.push({ correct: perQuestion.correct, completedAt: attempt.completedAt });
    }
  }

  const candidates: GapCandidate[] = [];
  for (const stats of topics.values()) {
    const window = stats.answers.slice(-GAP_ANSWER_WINDOW);
    const correct = window.filter((answer) => answer.correct).length;
    const accuracyPct = Math.round((correct / window.length) * 100);
    const lastSeenAt = window[window.length - 1].completedAt;
    const current = existingStatus.get(JSON.stringify([stats.courseId, stats.topic]));
    if (accuracyPct >= GAP_ACCURACY_THRESHOLD) {
      // Passing: only an already-tracked row is kept (auto-closed or stays
      // mastered); a passing topic that never was a gap creates no row.
      if (current === undefined) continue;
      candidates.push({
        courseId: stats.courseId,
        topic: stats.topic,
        accuracyPct,
        severity: severityFor(accuracyPct),
        status: "mastered",
        lastSeenAt,
      });
    } else {
      candidates.push({
        courseId: stats.courseId,
        topic: stats.topic,
        accuracyPct,
        severity: severityFor(accuracyPct),
        status: "open",
        lastSeenAt,
      });
    }
  }

  return candidates.sort((a, b) => {
    const bySeverity = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    return bySeverity !== 0 ? bySeverity : a.accuracyPct - b.accuracyPct;
  });
}

export interface GapSourceMatch {
  materialId: string;
  analysis: MaterialAnalysis;
}

/** Exact match, or either string being a prefix of the other, trimmed and case-insensitive. */
function topicMatches(candidate: string, topic: string): boolean {
  const from = candidate.trim().toLowerCase();
  const target = topic.trim().toLowerCase();
  if (!from || !target) return false;
  return from === target || from.startsWith(target) || target.startsWith(from);
}

/**
 * The gap-to-source rule (pure): a gap is only (course, topic), so generated
 * content must draw from an ANALYZED material of that course whose analysis
 * topics or key concepts match the gap topic exactly or by close prefix.
 * First match in input order wins; the caller passes the course's materials
 * and analyses. A gap with no match must not reach the AI with a bare topic.
 */
export function findGapSource(input: {
  topic: string;
  materials: Pick<Material, "id" | "status">[];
  analyses: MaterialAnalysis[];
}): GapSourceMatch | null {
  const topic = typeof input.topic === "string" ? input.topic : "";
  if (topic.trim() === "") return null;
  for (const material of input.materials) {
    if (material.status !== "analyzed") continue;
    const analysis = input.analyses.find((item) => item.materialId === material.id);
    if (!analysis) continue;
    const hit = [...analysis.topics, ...analysis.keyConcepts].some((candidate) =>
      topicMatches(candidate, topic),
    );
    if (hit) return { materialId: material.id, analysis };
  }
  return null;
}
