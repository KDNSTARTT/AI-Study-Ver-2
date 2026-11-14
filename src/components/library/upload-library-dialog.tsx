"use client";

import { FileArrowUp, UploadSimple } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { uploadLibraryDocumentAction } from "@/lib/actions/library";
import { MAX_MATERIAL_BYTES } from "@/lib/constants";
import type { School, Subject } from "@/lib/types";

import Dialog from "@/components/ui/dialog";
import FilterableSelect from "@/components/library/filterable-select";

const ERROR_KEY: Record<string, string> = {
  missingCatalog: "errMissingCatalog",
  unsupportedFile: "errUnsupportedFile",
  fileTooLarge: "errFileTooLarge",
  noTextLayer: "errNoTextLayer",
  parseFail: "errParseFail",
  wordCountTooLow: "errWordCountTooLow",
  duplicate: "errDuplicate",
  htmlTooLarge: "errHtmlTooLarge",
  aiFailed: "errAiFailed",
  unknown: "errUnknown",
};

/**
 * The library upload dialog (phase 9c Task 7): school/subject from the
 * curated catalogs, optional short course code, and the file. The deterministic
 * gate and the AI review run server-side; the AI's reject reason is the
 * product's content and renders as-is, nothing is stored on a reject.
 */
export default function UploadLibraryDialog({
  schools,
  subjects,
  triggerLabel,
  triggerClassName,
}: {
  schools: School[];
  subjects: Subject[];
  triggerLabel: string;
  triggerClassName: string;
}) {
  const t = useTranslations("library");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [schoolId, setSchoolId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiReject, setAiReject] = useState<{ reason: string; suggestedSubject: string } | null>(null);
  const [done, setDone] = useState<{ xpAwarded: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function reset() {
    setFile(null);
    setError(null);
    setAiReject(null);
    setDone(null);
  }

  function pickFile(picked: File | null) {
    reset();
    if (!picked) return;
    if (picked.size > MAX_MATERIAL_BYTES) {
      setError(t("errFileTooLarge"));
      return;
    }
    setFile(picked);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    reset();
    startTransition(async () => {
      const formData = new FormData();
      formData.set("schoolId", schoolId);
      formData.set("subjectId", subjectId);
      formData.set("courseCode", courseCode);
      if (file) formData.set("file", file);
      const result = await uploadLibraryDocumentAction(formData);
      if (!result.ok) {
        if (result.error === "aiRejected") {
          setAiReject({ reason: result.aiReason, suggestedSubject: result.suggestedSubject });
          return;
        }
        setError(t(ERROR_KEY[result.error] ?? "errUnknown"));
        return;
      }
      // The stored document appears after the refresh; the dialog stays on the
      // success note (the XP outcome) until the user closes it.
      setDone({ xpAwarded: result.xpAwarded });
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
          <div className="flex flex-col gap-1.5">
            <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("fieldSchool")}
            </span>
            <FilterableSelect
              selectLabel={t("fieldSchool")}
              searchLabel={t("searchSchool")}
              noMatchLabel={t("searchNoMatch")}
              allLabel={t("filterAll")}
              value={schoolId}
              onChange={(next) => {
                setSchoolId(next);
                setSubjectId("");
              }}
              options={schools.map((school) => ({ value: school.id, label: school.name }))}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("fieldSubject")}
            </span>
            <FilterableSelect
              selectLabel={t("fieldSubject")}
              searchLabel={t("searchSubject")}
              noMatchLabel={t("searchNoMatch")}
              allLabel={t("filterAll")}
              value={subjectId}
              onChange={(next) => setSubjectId(next)}
              options={subjects.map((subject) => ({ value: subject.id, label: subject.name }))}
            />
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("fieldCourseCode")}
            </span>
            <input
              type="text"
              className="input"
              value={courseCode}
              onChange={(e) => setCourseCode(e.target.value)}
              maxLength={30}
              placeholder="MI2021"
            />
          </label>

          <label className="border-border hover:border-primary focus-within:border-primary focus-within:shadow-[0_0_0_3.5px_var(--primary-soft)] flex cursor-pointer flex-col items-center gap-1 rounded-[var(--r-btn)] border-[1.5px] border-dashed px-4 py-5 text-center transition-colors duration-150">
            <FileArrowUp size={22} className="text-muted" aria-hidden />
            <span className="text-ink-2 max-w-full truncate text-[13px] font-extrabold">
              {file ? file.name : t("fieldFile")}
            </span>
            <span className="text-muted text-[11.5px] font-semibold">{t("uploadHint")}</span>
            <input
              type="file"
              accept=".pdf,.docx,.txt"
              className="sr-only"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
          </label>

          {error && (
            <p role="alert" className="bg-red-soft text-red rounded-[10px] px-3.5 py-2.5 text-[13px] font-bold">
              {error}
            </p>
          )}
          {aiReject && (
            <div role="alert" className="bg-red-soft rounded-[10px] px-3.5 py-2.5">
              <p className="text-red font-display text-[13.5px] font-bold">{t("aiRejectedTitle")}</p>
              <p className="text-ink-2 mt-1 text-[12.5px] font-semibold">
                {t("aiRejectedReason", { reason: aiReject.reason })}
              </p>
              <p className="text-muted mt-1 text-[11.5px] font-bold">
                {t("suggestedSubjectHint", { subject: aiReject.suggestedSubject })}
              </p>
            </div>
          )}
          {done && (
            <div className="bg-green-soft rounded-[10px] px-3.5 py-2.5">
              <p className="text-green font-display text-[13.5px] font-bold">{t("uploadDone")}</p>
              <p className="text-ink-2 mt-1 text-[12.5px] font-semibold">
                {done.xpAwarded ? t("xpAwarded") : t("xpNotAwarded")}
              </p>
            </div>
          )}

          {done ? (
            <button
              type="button"
              className="btn btn-secondary w-full"
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              {tCommon("close")}
            </button>
          ) : (
            <button type="submit" className="btn btn-primary w-full" disabled={pending || !file}>
              {t("uploadSubmit")}
            </button>
          )}
        </form>
      </Dialog>
    </>
  );
}
