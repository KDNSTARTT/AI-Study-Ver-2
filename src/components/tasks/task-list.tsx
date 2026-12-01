"use client";

import { ListChecks, Plus } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import Dialog from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/state-blocks";
import { deleteTaskAction } from "@/lib/actions/tasks";
import type { Course, Task } from "@/lib/types";
import TaskDialog from "./task-dialog";
import TaskRow from "./task-row";

export default function TaskList({ tasks, courses }: { tasks: Task[]; courses: Course[] }) {
  const t = useTranslations("tasks");
  const router = useRouter();
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function add() {
    setError(false);
    setEditing("new");
  }

  function confirmDelete() {
    if (!deleting || pending) return;
    setError(false);
    startTransition(async () => {
      const result = await deleteTaskAction(deleting.id).catch(() => ({ ok: false }));
      if (!result.ok) {
        setError(true);
        return;
      }
      setDeleting(null);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn btn-primary" onClick={add}>
          <Plus size={16} aria-hidden />
          {t("addTask")}
        </button>
      </div>
      <section className="card">
        {tasks.length === 0 ? (
          <div className="flex flex-col items-center gap-4">
            <EmptyState
              className="w-full"
              title={t("empty")}
              hint={t("emptyHint")}
              icon={<ListChecks size={26} aria-hidden />}
            />
            <button type="button" className="btn btn-primary" onClick={add}>
              <Plus size={16} aria-hidden />
              {t("addTask")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col">
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                courseName={courses.find((course) => course.id === task.courseId)?.name}
                onEdit={() => {
                  setError(false);
                  setEditing(task);
                }}
                onDelete={() => {
                  setError(false);
                  setDeleting(task);
                }}
              />
            ))}
          </div>
        )}
      </section>
      {editing && (
        <TaskDialog
          task={editing === "new" ? undefined : editing}
          courses={courses}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
      {deleting && (
        <Dialog open onClose={() => setDeleting(null)} title={t("deleteTask")}>
          <p className="text-ink-2 break-words text-[14px] font-semibold">
            {t("deleteHint", { name: deleting.title })}
          </p>
          {error && <p className="text-red text-[13px] font-bold" role="alert">{t("deleteFailed")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => setDeleting(null)}>
              {t("cancel")}
            </button>
            <button type="button" className="btn btn-danger" disabled={pending} onClick={confirmDelete}>
              {t(pending ? "deleting" : "confirmDelete")}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
