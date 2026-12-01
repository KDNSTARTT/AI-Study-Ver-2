"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Check, Plus } from "@phosphor-icons/react/dist/ssr";

import { createCourseAction } from "@/lib/actions/courses";
import type { CourseColor } from "@/lib/types";

import Dialog from "@/components/ui/dialog";
import SectionCard from "@/components/ui/section-card";

const COLORS: CourseColor[] = ["primary", "amber", "green"];

const SWATCH_CLASS: Record<CourseColor, string> = {
  primary: "bg-primary",
  amber: "bg-amber",
  green: "bg-green",
};

export default function AddCourseForm({ className, inDialog = false }: { className?: string; inDialog?: boolean }) {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const [name, setName] = useState("");
  const [examDate, setExamDate] = useState("");
  const [goal, setGoal] = useState("");
  const [color, setColor] = useState<CourseColor>("primary");
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending) return;
    startTransition(async () => {
      setCreated(false);
      setFailed(false);
      const result = await createCourseAction({
        name, goal, color, examDate,
        ...(examDate ? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
      });
      if (!result.ok) {
        setFailed(true);
        return;
      }
      setName("");
      setExamDate("");
      setGoal("");
      setColor("primary");
      setCreated(true);
      setOpen(false);
      router.refresh();
    });
  }

  const form = (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
            {t("fieldName")}
          </span>
          <input
            className="input"
            value={name}
            maxLength={80}
            placeholder={t("fieldNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
            {t("fieldExam")}
          </span>
          <input
            className="input"
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
          />
        </label>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
          {t("fieldColor")}
        </span>
        <div className="flex gap-2">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={color === c}
              aria-label={t(`courseColors.${c}`)}
              onClick={() => setColor(c)}
              className={`size-[30px] cursor-pointer rounded-full shadow-[inset_0_-3px_0_rgba(42,33,25,0.18),inset_0_2px_0_rgba(255,255,255,0.35)] transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
                SWATCH_CLASS[c]
              } ${color === c ? "outline-ink outline-[2.5px] outline-offset-[2.5px]" : ""}`}
            />
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
          {t("fieldGoal")}
        </span>
        <textarea
          className="input min-h-[62px] resize-y"
          value={goal}
          maxLength={200}
          placeholder={t("fieldGoalPlaceholder")}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || pending}>
          <Plus size={17} weight="bold" aria-hidden />
          {t("createCourse")}
        </button>
        {failed && !pending && (
          <span role="alert" className="text-red text-[12.5px] font-bold">{t("courseCreateFailed")}</span>
        )}
        {created && !inDialog && !pending && (
          <span role="status" className="text-green inline-flex items-center gap-1 text-[12.5px] font-bold">
            <Check size={14} weight="bold" aria-hidden />
            {t("courseCreated")}
          </span>
        )}
      </div>
    </form>
  );

  if (inDialog) {
    return (
      <>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          <Plus size={17} weight="bold" aria-hidden />
          {t("createCourse")}
        </button>
        <Dialog open={open} onClose={() => setOpen(false)} title={t("addCourseTitle")}>
          {form}
        </Dialog>
      </>
    );
  }

  return (
    <SectionCard title={t("addCourseTitle")} className={className}>
      {form}
    </SectionCard>
  );
}
