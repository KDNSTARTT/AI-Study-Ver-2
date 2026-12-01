"use client";

import { Check, PencilSimple, Trash } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { setTaskStatusAction } from "@/lib/actions/tasks";
import { daysUntil } from "@/lib/dates";
import type { Task } from "@/lib/types";

export default function TaskRow({
  task,
  courseName,
  onEdit,
  onDelete,
}: {
  task: Task;
  courseName?: string;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const t = useTranslations("tasks");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const done = task.status === "done";
  const daysLeft = daysUntil(task.deadline);
  const urgency =
    task.status !== "done" && daysLeft <= 2
      ? "bg-red-soft text-red"
      : task.status !== "done" && daysLeft <= 5
        ? "bg-amber-soft text-amber"
        : "bg-surface-2 text-muted";

  const difficulty =
    task.difficulty <= 2 ? t("difficultyEasy") : task.difficulty <= 3 ? t("difficultyMedium") : t("difficultyHard");

  function toggle() {
    if (pending) return;
    startTransition(async () => {
      await setTaskStatusAction(task.id, done ? "todo" : "done");
      router.refresh();
    });
  }

  return (
    <div
      className={`border-border flex items-start gap-3 border-b border-dashed py-3.5 last:border-b-0 ${
        pending ? "opacity-60" : ""
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? t("statusDone") : t("statusTodo")}
        disabled={pending}
        onClick={toggle}
        className={`mt-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
          done ? "bg-green-soft text-green border-transparent" : "border-border bg-surface hover:border-primary"
        }`}
      >
        {done && <Check size={13} weight="bold" aria-hidden />}
      </button>

      <div className="min-w-0 flex-1">
        <div
          className={`text-[14px] font-extrabold ${done ? "text-muted line-through" : "text-ink"}`}
        >
          {task.title}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] font-bold">
          {courseName && (
            <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5">
              {courseName}
            </span>
          )}
          <span className={`rounded-full px-2.5 py-0.5 ${urgency}`}>
            {daysLeft < 0 ? t("overdue") : t("daysLeft", { count: daysLeft })}
          </span>
          <span className="text-muted">{difficulty}</span>
          <span className="text-muted">
            {tCommon("minutes", { count: task.estimatedMinutes })}
          </span>
          {task.status === "in_progress" && (
            <span className="bg-amber-soft text-amber rounded-full px-2.5 py-0.5">
              {t("statusInProgress")}
            </span>
          )}
        </div>
      </div>

      <div className="mt-0.5 flex shrink-0 items-center gap-1">
        <span
          title={t("priorityLabel", { value: task.priority })}
          className="flex items-center gap-1"
          aria-label={t("priorityLabel", { value: task.priority })}
        >
          {Array.from({ length: 5 }, (_, i) => (
            <span
              key={i}
              className={`size-[7px] rounded-full ${i < task.priority ? "bg-primary" : "bg-surface-2"}`}
            />
          ))}
        </span>
        <button
          type="button"
          aria-label={t("editTask")}
          title={t("editTask")}
          disabled={pending}
          onClick={() => onEdit(task)}
          className="text-muted hover:bg-primary-soft hover:text-primary flex size-8 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <PencilSimple size={16} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("deleteTask")}
          title={t("deleteTask")}
          disabled={pending}
          onClick={() => onDelete(task)}
          className="text-muted hover:bg-red-soft hover:text-red flex size-8 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
        >
          <Trash size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
