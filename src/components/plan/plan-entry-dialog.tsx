"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";

import Dialog from "@/components/ui/dialog";
import { saveStudyPlanEntryAction } from "@/lib/actions/plan";
import { studyPlanDay } from "@/lib/study-plan";
import type { Course, PlanActivity, StudyPlanEntry, StudyPlanTarget } from "@/lib/types";

export const PLAN_ACTIVITY_LABELS = {
  lesson: "activityLesson",
  flashcards: "activityFlashcards",
  quiz: "activityQuiz",
  review: "activityReview",
} as const;

export default function PlanEntryDialog({
  entry, defaultDate, courses, targets, onClose, onSave,
}: {
  entry?: StudyPlanEntry;
  defaultDate: string;
  courses: Course[];
  targets: StudyPlanTarget[];
  onClose: () => void;
  onSave: (date: string) => void;
}) {
  const t = useTranslations("plan");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [date, setDate] = useState(entry ? entry.calendarDay ?? studyPlanDay(new Date(entry.date)) : defaultDate);
  const [minutes, setMinutes] = useState(String(entry?.plannedMinutes ?? 30));
  const [activity, setActivity] = useState<PlanActivity>(entry?.activity ?? "review");
  const [courseId, setCourseId] = useState(entry?.courseId ?? "");
  const [targetId, setTargetId] = useState(entry?.targetId ?? "");
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const options = targets.filter((target) => target.courseId === courseId && target.activity === activity);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(false);
    startTransition(async () => {
      const result = await saveStudyPlanEntryAction({
        id: entry?.id, title, date, activity, courseId: courseId || undefined,
        targetId: targetId || undefined, plannedMinutes: Number(minutes),
      }).catch(() => ({ ok: false }));
      if (result.ok) onSave(date);
      else setError(true);
    });
  }

  return (
    <Dialog open onClose={onClose} title={t(entry ? "editEntry" : "addEntry")}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <label className="flex flex-col gap-1 text-[13px] font-bold">
          {t("entryTitle")}
          <input className="input" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("entryDate")}
            <input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("entryMinutes")}
            <input className="input" type="number" min={1} max={120} required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-[13px] font-bold">
          {t("entryCourse")}
          <select className="input cursor-pointer" value={courseId} onChange={(e) => { setCourseId(e.target.value); setTargetId(""); }}>
            <option value="">{t("noCourse")}</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-bold">
          {t("entryActivity")}
          <select className="input cursor-pointer" value={activity} onChange={(e) => { setActivity(e.target.value as PlanActivity); setTargetId(""); }}>
            {Object.entries(PLAN_ACTIVITY_LABELS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        {activity !== "review" && courseId && (
          <label className="flex flex-col gap-1 text-[13px] font-bold">
            {t("entryTarget")}
            <select className="input cursor-pointer" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">{t("manualTarget")}</option>
              {targetId && !options.some((option) => option.id === targetId) && (
                <option value={targetId}>{t("currentTarget")}</option>
              )}
              {options.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
            </select>
            {options.length === 0 && <span className="text-muted text-[12px]">{t("noTargets")}</span>}
          </label>
        )}
        {error && <p className="text-red text-[13px] font-bold" role="alert">{t("saveFailed")}</p>}
        <div className="flex justify-end">
          <button type="submit" className="btn btn-primary" disabled={pending}>{t("saveEntry")}</button>
        </div>
      </form>
    </Dialog>
  );
}
