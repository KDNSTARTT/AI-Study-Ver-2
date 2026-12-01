"use client";

import { useTranslations } from "next-intl";
import {
  ArrowsClockwise,
  CheckCircle,
  PencilSimple,
  SpinnerGap,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import Dialog from "@/components/ui/dialog";
import LessonSections from "@/components/lessons/lesson-sections";
import { generateLessonAction } from "@/lib/actions/ai";
import { updateLessonSectionsAction } from "@/lib/actions/lessons";
import type { Lesson, LessonSection } from "@/lib/types";

/** Editor draft: paragraphs joined by blank lines, key points one per line. */
interface DraftSection {
  heading: string;
  paragraphs: string;
  keyPoints: string;
}

function toDraft(sections: LessonSection[]): DraftSection[] {
  return sections.map((section) => ({
    heading: section.heading,
    paragraphs: section.paragraphs.join("\n\n"),
    keyPoints: section.keyPoints.join("\n"),
  }));
}

function fromDraft(drafts: DraftSection[]): LessonSection[] {
  return drafts.map((draft) => ({
    heading: draft.heading.trim(),
    paragraphs: draft.paragraphs
      .split(/\n{2,}/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean),
    keyPoints: draft.keyPoints
      .split("\n")
      .map((keyPoint) => keyPoint.trim())
      .filter(Boolean),
  }));
}

export default function LessonBody({ lesson }: { lesson: Lesson }) {
  const t = useTranslations("lessons");
  const router = useRouter();

  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<DraftSection[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const [dialog, setDialog] = useState<null | "confirm" | "overwrite">(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generating, startGenerating] = useTransition();

  function startEdit() {
    setDrafts(toDraft(lesson.sections));
    setSaveError(null);
    setEditing(true);
  }

  function save() {
    if (saving) return;
    const sections = fromDraft(drafts);
    const valid =
      sections.length > 0 &&
      sections.every(
        (section) => section.heading && section.paragraphs.length > 0 && section.keyPoints.length > 0,
      );
    if (!valid) {
      setSaveError(t("editInvalid"));
      return;
    }
    setSaveError(null);
    startSaving(async () => {
      const result = await updateLessonSectionsAction(lesson.id, sections);
      if (!result.ok) {
        setSaveError(t("actionFailed"));
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  function regenerate() {
    if (generating) return;
    setGenerateError(null);
    // the dialog was only opened for the source the user confirmed on
    const overwrite = dialog === "overwrite";
    startGenerating(async () => {
      const result = await generateLessonAction(lesson.materialId, {
        regenerateLessonId: lesson.id,
        overwriteEdited: overwrite,
      });
      setDialog(null);
      if (!result.ok) {
        if (result.error === "needsOverwriteConfirm") {
          setGenerateError(t("overwriteConfirmTitle"));
          router.refresh();
        } else {
          setGenerateError(t(result.error === "aiFailed" ? "aiFailed" : "actionFailed"));
        }
        return;
      }
      router.refresh();
    });
  }

  function requestRegenerate() {
    setGenerateError(null);
    setDialog(lesson.source === "ai" ? "confirm" : "overwrite");
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {generateError && (
          <span className="text-red mr-auto flex items-center gap-1 text-[12px] font-bold">
            <WarningCircle size={13} aria-hidden />
            {generateError}
          </span>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={generating || saving}
          onClick={requestRegenerate}
        >
          <ArrowsClockwise size={16} weight="bold" aria-hidden />
          {t("regenerate")}
        </button>
        {!editing && (
          <button type="button" className="btn btn-secondary" disabled={generating} onClick={startEdit}>
            <PencilSimple size={16} weight="bold" aria-hidden />
            {t("edit")}
          </button>
        )}
      </div>

      {editing ? (
        <div className="flex flex-col gap-[18px]">
          <div className="card flex flex-wrap items-center justify-between gap-3">
            {saveError ? (
              <span className="text-red flex items-center gap-1 text-[12.5px] font-bold">
                <WarningCircle size={14} aria-hidden />
                {saveError}
              </span>
            ) : (
              <span />
            )}
            <div className="flex gap-2.5">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => setEditing(false)}
              >
                {t("cancel")}
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
                {saving ? <SpinnerGap size={16} className="animate-spin" aria-hidden /> : <CheckCircle size={16} weight="bold" aria-hidden />}
                {saving ? t("saving") : t("save")}
              </button>
            </div>
          </div>

          {drafts.map((draft, index) => (
            <section key={index} className="card flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("heading")}
                </span>
                <input
                  className="input"
                  value={draft.heading}
                  onChange={(event) =>
                    setDrafts((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, heading: event.target.value } : item)),
                    )
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("paragraphs")}
                </span>
                <textarea
                  className="input min-h-[120px] resize-y"
                  value={draft.paragraphs}
                  onChange={(event) =>
                    setDrafts((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, paragraphs: event.target.value } : item)),
                    )
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("keyPoints")}
                </span>
                <textarea
                  className="input min-h-[72px] resize-y"
                  value={draft.keyPoints}
                  onChange={(event) =>
                    setDrafts((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, keyPoints: event.target.value } : item)),
                    )
                  }
                />
              </label>
            </section>
          ))}
        </div>
      ) : (
        <LessonSections sections={lesson.sections} />
      )}

      <Dialog
        open={dialog !== null}
        onClose={() => {
          if (!generating) setDialog(null);
        }}
        title={dialog === "overwrite" ? t("overwriteConfirmTitle") : t("regenerateConfirmTitle")}
      >
        <p className="text-ink-2 text-[13.5px] font-semibold">
          {dialog === "overwrite" ? t("overwriteConfirmBody") : t("regenerateConfirmBody")}
        </p>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={generating}
            onClick={() => setDialog(null)}
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            className={`btn ${dialog === "overwrite" ? "btn-danger" : "btn-primary"}`}
            disabled={generating}
            onClick={regenerate}
          >
            {generating ? (
              <SpinnerGap size={16} className="animate-spin" aria-hidden />
            ) : (
              <ArrowsClockwise size={16} weight="bold" aria-hidden />
            )}
            {generating ? t("generating") : dialog === "overwrite" ? t("overwrite") : t("regenerate")}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
