"use client";

import { ClipboardText, NotePencil } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { createMaterialAction } from "@/lib/actions/materials";

import Dialog from "@/components/ui/dialog";

type CourseOption = { id: string; name: string };

export default function PasteTextDialog({
  courses,
  courseId,
  triggerLabel,
  triggerClassName,
}: {
  courses: CourseOption[];
  /** when set, the course is fixed (course detail page) and the select is hidden */
  courseId?: string;
  triggerLabel: string;
  triggerClassName: string;
}) {
  const t = useTranslations("materials");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [selectedCourse, setSelectedCourse] = useState(courseId ?? courses[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!text.trim() || pending) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("courseId", courseId ?? selectedCourse);
      formData.set("name", name.trim() || t("pasteNameDefault"));
      formData.set("text", text);
      const res = await createMaterialAction(formData);
      if (!res.ok) {
        setError(t(res.error === "emptyText" ? "emptyText" : "failed"));
        return;
      }
      setText("");
      setName("");
      setError(null);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        className={`cursor-pointer ${triggerClassName}`}
        onClick={() => setOpen(true)}
      >
        <ClipboardText size={16} aria-hidden />
        {triggerLabel}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("pasteTitle")}>
        <form onSubmit={submit} className="flex flex-col gap-3.5">
          {!courseId && courses.length > 1 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("fieldCourse")}
              </span>
              <select
                className="input cursor-pointer"
                value={selectedCourse}
                onChange={(e) => setSelectedCourse(e.target.value)}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("fieldName")}
            </span>
            <input
              className="input"
              value={name}
              maxLength={120}
              placeholder={t("fieldNamePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("fieldText")}
            </span>
            <textarea
              className="input min-h-[150px] resize-y"
              style={{ fontWeight: 400 }}
              value={text}
              placeholder={t("textPlaceholder")}
              onChange={(e) => setText(e.target.value)}
            />
            <span className="text-muted self-end text-[11.5px] font-bold">
              {t("words", { count: wordCount })}
            </span>
          </div>

          <div className="flex items-center justify-end gap-3">
            {error && <span className="text-red mr-auto text-[12px] font-bold">{error}</span>}
            <button type="submit" className="btn btn-primary" disabled={!text.trim() || pending}>
              <NotePencil size={16} weight="bold" aria-hidden />
              {pending ? t("submitting") : t("submit")}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
