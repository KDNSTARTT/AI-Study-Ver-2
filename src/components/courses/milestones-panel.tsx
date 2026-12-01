"use client";

import { PencilSimple, Plus, Trash } from "@phosphor-icons/react/dist/ssr";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { deleteCourseMilestoneAction, saveCourseMilestoneAction } from "@/lib/actions/course-milestones";
import type { CourseMilestone } from "@/lib/types";
import Dialog from "@/components/ui/dialog";
import SectionCard from "@/components/ui/section-card";
import { formatMilestone, MilestoneStatus } from "./course-schedule";
import { useScheduleClock } from "./schedule-clock";

function localDateTime(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

type Editor = { mode: "create" } | { mode: "edit" | "delete"; milestone: CourseMilestone };

export default function MilestonesPanel({
  courseId, milestones, renderedAt,
}: {
  courseId: string;
  milestones: CourseMilestone[];
  renderedAt: number;
}) {
  const t = useTranslations("courses");
  const locale = useLocale();
  const router = useRouter();
  const { now, timeZone } = useScheduleClock(milestones, renderedAt);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function open(next: Editor) {
    const item = "milestone" in next ? next.milestone : undefined;
    const parts = item ? localDateTime(new Date(item.dueAt)).split("T") : [];
    setName(item ? item.name ?? t("defaultMilestone") : "");
    setDay(item?.calendarDay ?? parts[0] ?? "");
    setTime(item?.calendarDay ? "" : parts[1] ?? "");
    setFailed(false);
    setEditor(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || pending) return;
    setFailed(false);

    if (editor.mode === "delete") {
      const milestoneId = editor.milestone.id;
      startTransition(async () => {
        const result = await deleteCourseMilestoneAction(courseId, milestoneId);
        if (!result.ok) {
          setFailed(true);
          return;
        }
        setEditor(null);
        router.refresh();
      });
      return;
    }

    const entered = `${day}T${time}`;
    const local = new Date(entered);
    if (!name.trim() || !Number.isFinite(local.getTime()) || localDateTime(local) !== entered) {
      setFailed(true);
      return;
    }
    const original = editor.mode === "edit" ? editor.milestone : undefined;
    const dueAt = original && !original.calendarDay && localDateTime(new Date(original.dueAt)) === entered
      ? original.dueAt
      : local.toISOString();

    startTransition(async () => {
      const result = await saveCourseMilestoneAction(courseId, original?.id, { name, dueAt });
      if (!result.ok) {
        setFailed(true);
        return;
      }
      setEditor(null);
      router.refresh();
    });
  }

  const mode = editor?.mode ?? "create";
  const dialogTitle = mode === "delete" ? t("deleteMilestone") : mode === "edit" ? t("editMilestone") : t("addMilestone");

  return (
    <SectionCard
      title={t("milestonesTitle")}
      action={
        <button type="button" className="btn btn-primary" onClick={() => open({ mode: "create" })}>
          <Plus size={16} aria-hidden />
          {t("addMilestone")}
        </button>
      }
    >
      {milestones.length ? (
        <ul>
          {[...milestones].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)).map((milestone) => (
            <li key={milestone.id} className="border-border flex flex-wrap items-center gap-2 border-b border-dashed py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="text-ink break-words text-[14px] font-extrabold">{milestone.name ?? t("defaultMilestone")}</p>
                <time dateTime={milestone.calendarDay ?? milestone.dueAt} className="text-muted text-[13px] font-semibold">
                  {formatMilestone(milestone, locale, timeZone)}
                </time>
              </div>
              <MilestoneStatus milestone={milestone} now={now} timeZone={timeZone} />
              <button type="button" className="btn btn-ghost" aria-label={t("editMilestone")} onClick={() => open({ mode: "edit", milestone })}>
                <PencilSimple size={16} aria-hidden />
              </button>
              <button type="button" className="btn btn-danger" aria-label={t("deleteMilestone")} onClick={() => open({ mode: "delete", milestone })}>
                <Trash size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted text-[13px] font-semibold">{t("noSchedule")}</p>}

      <Dialog open={editor !== null} onClose={() => setEditor(null)} title={dialogTitle}>
        <form onSubmit={submit} className="flex flex-col gap-3.5">
          {mode === "delete" ? (
            <p className="text-ink-2 break-words text-[14px] font-semibold">{t("deleteMilestonePrompt", { name })}</p>
          ) : (
            <>
              <label className="text-muted flex flex-col gap-1.5 text-[13px] font-bold">
                {t("milestoneName")}
                <input className="input" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-muted flex flex-col gap-1.5 text-[13px] font-bold">
                  {t("milestoneDate")}
                  <input className="input" type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
                </label>
                <label className="text-muted flex flex-col gap-1.5 text-[13px] font-bold">
                  {t("milestoneTime")}
                  <input className="input" type="time" required value={time} onChange={(event) => setTime(event.target.value)} />
                </label>
              </div>
            </>
          )}
          {failed && <p role="alert" className="text-red text-[13px] font-bold">{t(mode === "delete" ? "milestoneDeleteFailed" : "milestoneSaveFailed")}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => setEditor(null)}>{t("milestoneCancel")}</button>
            <button type="submit" disabled={pending || (mode !== "delete" && (!name.trim() || !day || !time))} className={`btn ${mode === "delete" ? "btn-danger" : "btn-primary"}`}>
              {t(mode === "delete" ? "deleteMilestone" : "saveMilestone")}
            </button>
          </div>
        </form>
      </Dialog>
    </SectionCard>
  );
}
