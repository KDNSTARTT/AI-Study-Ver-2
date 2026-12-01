import type { FocusAction, FocusActionKey, FocusStat, GapSeverity, KnowledgeGap, PlanActivity } from "./types";
import { GAP_ACCURACY_THRESHOLD, SEVERITY_ORDER } from "./gaps";

/**
 * The Today's Focus scoring rule (pure, unit-tested, no AI): every real signal
 * becomes one candidate with a score; the highest scores become the primary
 * action and up to three alternatives. Ties break in candidate order:
 * gaps first, then due cards, exam, task, plan.
 */

export interface FocusCourse {
  id: string;
  name: string;
  code?: string;
  examDate?: string;
  examName?: string;
  examDays?: number;
}

export interface FocusTask {
  id: string;
  title: string;
  deadline: string;
  priority: number;
  estimatedMinutes: number;
  status: string;
}

export interface FocusPlanEntry {
  id: string;
  activity: PlanActivity;
  title: string;
  plannedMinutes: number;
  status: string;
  date: string;
}

export interface FocusInput {
  now: Date;
  courses: FocusCourse[];
  tasks: FocusTask[];
  /** this week's entries, already week-filtered by the caller */
  planEntries: FocusPlanEntry[];
  gaps: KnowledgeGap[];
  /** per-course due card counts (count > 0) */
  dueCards: { courseId: string; count: number }[];
  lastAttemptPct: number | null;
}

export interface FocusResult {
  primary: FocusAction | null;
  alternatives: FocusAction[];
  stats: FocusStat[];
}

/** Whole days between the base day and the target day (negative = past). */
function daysBetween(base: Date, targetIso: string): number {
  const target = new Date(targetIso);
  const from = new Date(base);
  target.setHours(0, 0, 0, 0);
  from.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - from.getTime()) / 86_400_000);
}

const SEVERITY_BASE: Record<GapSeverity, number> = { high: 60, medium: 45, low: 30 };
/** Fixed tiebreak order for equal scores. */
const KEY_ORDER: FocusActionKey[] = ["fixGap", "reviewDueCards", "examPrep", "nextTask", "plannedEntry"];

const EXAM_WINDOW_DAYS = 30;
const TASK_WINDOW_DAYS = 7;

interface Candidate {
  key: FocusActionKey;
  score: number;
  values: Record<string, string | number>;
  href: string;
}

function buildCandidates(input: FocusInput): { list: Candidate[]; dueTotal: number } {
  const list: Candidate[] = [];

  // Worst open gap: severity base + accuracy shortfall + staleness (capped).
  const [gap] = [...input.gaps]
    .filter((g) => g.status === "open")
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.accuracyPct - b.accuracyPct,
    );
  if (gap) {
    const daysSince = Math.max(0, -daysBetween(input.now, gap.lastSeenAt));
    const course = input.courses.find((c) => c.id === gap.courseId);
    list.push({
      key: "fixGap",
      score:
        SEVERITY_BASE[gap.severity] +
        (100 - gap.accuracyPct) / 10 +
        Math.min(daysSince, 14) / 2,
      values: {
        topic: gap.topic,
        pct: Math.round(gap.accuracyPct),
        course: course?.name ?? gap.courseId,
      },
      href: `/review/flashcards?course=${gap.courseId}&topic=${encodeURIComponent(gap.topic)}`,
    });
  }

  // Due cards across all courses, deep-linked to the fullest deck.
  const dueTotal = input.dueCards.reduce((sum, d) => sum + d.count, 0);
  const [topDue] = [...input.dueCards].sort((a, b) => b.count - a.count);
  if (topDue && topDue.count > 0) {
    const course = input.courses.find((c) => c.id === topDue.courseId);
    list.push({
      key: "reviewDueCards",
      score: 40 + Math.min(dueTotal, 30) / 3,
      values: { count: dueTotal, course: course?.name ?? topDue.courseId },
      href: `/review/flashcards?course=${topDue.courseId}`,
    });
  }

  // Nearest exam inside the 30-day window.
  const exams = upcomingExams(input)
    .filter((c) => c.days >= 0 && c.days <= EXAM_WINDOW_DAYS)
    .sort((a, b) => a.days - b.days);
  const exam = exams[0];
  if (exam) {
    list.push({
      key: "examPrep",
      score: 50 + ((EXAM_WINDOW_DAYS - exam.days) / EXAM_WINDOW_DAYS) * 20,
      values: { target: exam.examName ?? exam.code ?? exam.name, count: exam.days },
      href: `/courses/${exam.id}`,
    });
  }

  // Nearest undone task deadline within a week (overdue stays in the
  // deadlines list, where it already turns red).
  const [task] = input.tasks
    .filter((t) => t.status !== "done")
    .map((t) => ({ ...t, days: daysBetween(input.now, t.deadline) }))
    .filter((t) => t.days >= 0 && t.days <= TASK_WINDOW_DAYS)
    .sort((a, b) => a.days - b.days);
  if (task) {
    list.push({
      key: "nextTask",
      score: 30 + (TASK_WINDOW_DAYS - task.days) + Math.min(task.priority, 5),
      values: { taskTitle: task.title, count: task.days, minutes: task.estimatedMinutes },
      href: "/tasks",
    });
  }

  // Next planned entry — guidance, never urgency.
  const [entry] = [...input.planEntries]
    .filter((e) => e.status !== "done")
    .sort((a, b) => a.date.localeCompare(b.date));
  if (entry) {
    list.push({
      key: "plannedEntry",
      score: 20 + Math.min(entry.plannedMinutes, 90) / 30,
      values: { entryTitle: entry.title, minutes: entry.plannedMinutes },
      href: "/plan",
    });
  }

  return { list, dueTotal };
}

function upcomingExams(input: FocusInput) {
  return input.courses.flatMap((course) => {
    const { examDate } = course;
    if (!examDate || Date.parse(examDate) <= input.now.getTime()) return [];
    return [{ ...course, examDate, days: course.examDays ?? daysBetween(input.now, examDate) }];
  }).sort((a, b) => Date.parse(a.examDate) - Date.parse(b.examDate));
}

function buildStats(input: FocusInput, dueTotal: number): FocusStat[] {
  const stats: FocusStat[] = [];
  if (input.lastAttemptPct === null) {
    stats.push({ key: "recentAccuracyEmpty", values: {} });
  } else {
    stats.push({
      key: "recentAccuracy",
      values: { pct: Math.round(input.lastAttemptPct) },
      warn: input.lastAttemptPct < GAP_ACCURACY_THRESHOLD,
    });
  }
  stats.push({ key: "dueCards", values: { count: dueTotal } });
  const [nextExam] = upcomingExams(input);
  if (nextExam) {
    stats.push({
      key: "nextExam",
      values: { code: nextExam.examName ?? nextExam.code ?? nextExam.name, count: nextExam.days },
      warn: true,
    });
  }
  return stats;
}

export function scoreFocus(input: FocusInput): FocusResult {
  const { list, dueTotal } = buildCandidates(input);

  const ordered = [...list].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return KEY_ORDER.indexOf(a.key) - KEY_ORDER.indexOf(b.key);
  });

  const toAction = ({ key, values, href }: Candidate): FocusAction => ({ key, values, href });

  return {
    primary: ordered[0] ? toAction(ordered[0]) : null,
    alternatives: ordered.slice(1, 4).map(toAction),
    stats: buildStats(input, dueTotal),
  };
}
