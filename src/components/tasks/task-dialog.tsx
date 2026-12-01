"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";

import Dialog from "@/components/ui/dialog";
import { saveTaskAction } from "@/lib/actions/tasks";
import { studyPlanDay } from "@/lib/study-plan";
import type { Course, Task } from "@/lib/types";

const LEVELS = [1, 2, 3, 4, 5] as const;

export default function TaskDialog({
  task,
  courses,
  onClose,
  onSaved,
}: {
  task?: Task;
  courses: Course[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("tasks");
  const [title, setTitle] = useState(task?.title ?? "");
  const [deadline, setDeadline] = useState(task ? studyPlanDay(new Date(task.deadline)) : studyPlanDay(new Date()));
  const [minutes, setMinutes] = useState(String(task?.estimatedMinutes ?? 30));
  const [courseId, setCourseId] = useState(task?.courseId ?? "");
  const [priority, setPriority] = useState(String(task?.priority ?? 3));
  const [difficulty, setDifficulty] = useState(String(task?.difficulty ?? 3));
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(false);
    startTransition(async () => {
      const result = await saveTaskAction({
        id: task?.id,
        title,
        deadline,
        courseId: courseId || undefined,
        priority: Number(priority),
        difficulty: Number(difficulty),
        estimatedMinutes: Number(minutes),
      }).catch(() => ({ ok: false }));
      if (result.ok) onSaved();
      else setError(true);
    });
  }

  return (
    <Dialog open onClose={onClose} title={t(task ? "editTask" : "addTask")}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <label className="flex flex-col gap-1 text-[13px] font-bold">
          {t("taskTitle")}
          <input className="input" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("taskDeadline")}
            <input className="input" type="date" required value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("taskMinutes")}
            <input className="input" type="number" min={1} required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("taskPriority")}
            <select className="input cursor-pointer" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {LEVELS.map((level) => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-[13px] font-bold">
            {t("taskDifficulty")}
            <select className="input cursor-pointer" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              {LEVELS.map((level) => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-[13px] font-bold">
          {t("taskCourse")}
          <select className="input cursor-pointer" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">{t("noCourse")}</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{course.name}</option>
            ))}
          </select>
        </label>
        {error && <p className="text-red text-[13px] font-bold" role="alert">{t("saveFailed")}</p>}
        <div className="flex justify-end">
          <button type="submit" className="btn btn-primary" disabled={pending}>{t("saveTask")}</button>
        </div>
      </form>
    </Dialog>
  );
}
