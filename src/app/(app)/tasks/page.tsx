import { ListChecks } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-blocks";
import TaskRow from "@/components/tasks/task-row";
import { getDataProvider } from "@/lib/data-provider";
import { daysUntil } from "@/lib/dates";
import type { Task } from "@/lib/types";

const STATUS_ORDER: Record<Task["status"], number> = {
  in_progress: 0,
  todo: 1,
  done: 2,
};

export default async function TasksPage() {
  const provider = getDataProvider();
  const [tasks, courses, t] = await Promise.all([
    provider.getTasks(),
    provider.getCourses(),
    getTranslations("tasks"),
  ]);
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.name;

  const sorted = [...tasks].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (byStatus !== 0) return byStatus;
    return daysUntil(a.deadline) - daysUntil(b.deadline);
  });

  return (
    <div className="mx-auto max-w-[860px]">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: tasks.length })}
      />
      <section className="card mt-4">
        {tasks.length === 0 ? (
          <EmptyState
            title={t("empty")}
            hint={t("emptyHint")}
            icon={<ListChecks size={26} aria-hidden />}
          />
        ) : (
          <div className="flex flex-col">
            {sorted.map((task) => (
              <TaskRow key={task.id} task={task} courseName={courseName(task.courseId)} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
