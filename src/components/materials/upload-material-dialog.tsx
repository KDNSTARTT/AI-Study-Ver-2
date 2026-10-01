"use client";

import { FileArrowUp, UploadSimple } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { createMaterialAction } from "@/lib/actions/materials";
import { MAX_MATERIAL_BYTES } from "@/lib/constants";

import Dialog from "@/components/ui/dialog";

type CourseOption = { id: string; name: string };

function detectType(fileName: string): "pdf" | "docx" | "txt" | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".txt")) return "txt";
  return null;
}

export default function UploadMaterialDialog({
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
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [selectedCourse, setSelectedCourse] = useState(courseId ?? courses[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function pickFile(picked: File | null) {
    setError(null);
    if (!picked || !detectType(picked.name)) {
      setFile(null);
      setName("");
      setError(t("unsupportedFile"));
      return;
    }
    if (picked.size > MAX_MATERIAL_BYTES) {
      setFile(null);
      setName("");
      setError(t("fileTooLarge"));
      return;
    }
    setFile(picked);
    setName(picked.name.replace(/\.[^.]+$/, ""));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const type = file ? detectType(file.name) : null;
    if (!file || !type || pending) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("courseId", courseId ?? selectedCourse);
      formData.set("name", name.trim() || file.name);
      formData.set("file", file);
      const res = await createMaterialAction(formData);
      if (!res.ok) {
        setError(
          t(
            res.error === "fileTooLarge"
              ? "fileTooLarge"
              : res.error === "unsupportedFile"
                ? "unsupportedFile"
                : res.error === "parseFail"
                  ? "parseFail"
                  : "failed",
          ),
        );
        return;
      }
      setFile(null);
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
        <UploadSimple size={16} aria-hidden />
        {triggerLabel}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("uploadTitle")}>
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

          <label className="border-border hover:border-primary focus-within:border-primary focus-within:shadow-[0_0_0_3.5px_var(--primary-soft)] flex cursor-pointer flex-col items-center gap-1 rounded-[var(--r-btn)] border-[1.5px] border-dashed px-4 py-5 text-center transition-colors duration-150">
            <FileArrowUp size={22} className="text-muted" aria-hidden />
            <span className="text-ink-2 max-w-full truncate text-[13px] font-extrabold">
              {file ? file.name : t("fieldFile")}
            </span>
            <span className="text-muted text-[11.5px] font-semibold">{t("fileHint")}</span>
            <input
              type="file"
              accept=".pdf,.docx,.txt"
              className="sr-only"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
          </label>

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

          <div className="flex items-center justify-end gap-3">
            {error && <span className="text-red mr-auto text-[12px] font-bold">{error}</span>}
            <button type="submit" className="btn btn-primary" disabled={!file || pending}>
              <FileArrowUp size={16} weight="bold" aria-hidden />
              {pending ? t("submitting") : t("submit")}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
