import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import TaskList from "@/components/tasks/task-list";
import { getSessionProvider } from "@/lib/session-profile";
import { daysUntil } from "@/lib/dates";
import type { Task } from "@/lib/types";

const STATUS_ORDER: Record<Task["status"], number> = {
  in_progress: 0,
  todo: 1,
  done: 2,
};

export default async function TasksPage() {
  const provider = getSessionProvider();
  const [tasks, courses, t] = await Promise.all([
    provider.getTasks(),
    provider.getCourses(),
    getTranslations("tasks"),
  ]);

  const sorted = [...tasks].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (byStatus !== 0) return byStatus;
    return daysUntil(a.deadline) - daysUntil(b.deadline);
  });

  return (
    <div>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        count={t("count", { count: tasks.length })}
      />
      <TaskList tasks={sorted} courses={courses} />
    </div>
  );
}
