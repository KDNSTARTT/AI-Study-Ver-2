"use client";

import { useTranslations } from "next-intl";
import {
  Exam,
  PencilSimple,
  Plus,
  Sparkle,
  SpinnerGap,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import Dialog from "@/components/ui/dialog";
import { generateQuizAction } from "@/lib/actions/ai";
import GenerateInVietnamese from "./generate-in-vietnamese";
import { appendQuizQuestionAction, updateQuizQuestionAction } from "@/lib/actions/quiz";
import { QUIZ_QUESTION_LIMIT } from "@/lib/constants";
import type { Quiz, QuizQuestion } from "@/lib/types";

type QuestionDraft = {
  id: string;
  type: QuizQuestion["type"];
  prompt: string;
  options: string[];
  answerIndex: number;
  answer: boolean;
  acceptedAnswers: string;
  explanation: string;
  topic: string;
};

function toDraft(question: QuizQuestion): QuestionDraft {
  return {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    options: question.type === "mcq" ? [...question.options] : [],
    answerIndex: question.type === "mcq" ? question.answerIndex : 0,
    answer: question.type === "true_false" ? question.answer : true,
    acceptedAnswers: question.type === "fill" ? question.acceptedAnswers.join("\n") : "",
    explanation: question.explanation,
    topic: question.topic,
  };
}

function fromDraft(draft: QuestionDraft): QuizQuestion {
  const explanation = draft.explanation.trim();
  const topic = draft.topic.trim();
  if (draft.type === "mcq") {
    return {
      id: draft.id,
      type: "mcq",
      prompt: draft.prompt.trim(),
      explanation,
      topic,
      options: draft.options.map((option) => option.trim()),
      answerIndex: draft.answerIndex,
    };
  }
  if (draft.type === "true_false") {
    return {
      id: draft.id,
      type: "true_false",
      prompt: draft.prompt.trim(),
      explanation,
      topic,
      answer: draft.answer,
    };
  }
  return {
    id: draft.id,
    type: "fill",
    prompt: draft.prompt.trim(),
    explanation,
    topic,
    acceptedAnswers: draft.acceptedAnswers
      .split("\n")
      .map((answer) => answer.trim())
      .filter(Boolean),
  };
}

function newQuestionDraft(): QuestionDraft {
  return {
    id: "",
    type: "mcq",
    prompt: "",
    options: ["", ""],
    answerIndex: 0,
    answer: true,
    acceptedAnswers: "",
    explanation: "",
    topic: "",
  };
}

export default function LessonQuiz({ lessonId, quiz }: { lessonId: string; quiz: Quiz | null }) {
  const t = useTranslations("quiz");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [dialog, setDialog] = useState<
    null | { kind: "edit"; draft: QuestionDraft; version?: number } | { kind: "confirm" } | { kind: "overwrite" }
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [generateInVietnamese, setGenerateInVietnamese] = useState(false);
  const [generating, startGenerating] = useTransition();
  const [saving, startSaving] = useTransition();

  const busy = generating || saving;

  function generate() {
    if (busy) return;
    setActionError(null);
    if (quiz && quiz.source !== "ai") {
      setDialog({ kind: "overwrite" });
      return;
    }
    if (quiz) {
      setDialog({ kind: "confirm" });
      return;
    }
    runGeneration();
  }

  function runGeneration() {
    if (busy) return;
    const overwriteEdited = dialog?.kind === "overwrite";
    setActionError(null);
    startGenerating(async () => {
      const result = await generateQuizAction(lessonId, {
        generateInVietnamese,
        ...(overwriteEdited && { overwriteEdited }),
      });
      setDialog(null);
      if (!result.ok) {
        setActionError(
          t(result.error === "noAnalysis" ? "noAnalysis" : result.error === "aiFailed" ? "aiFailed" : "actionFailed"),
        );
        return;
      }
      setGenerateInVietnamese(false);
      router.refresh();
    });
  }

  function saveQuestion() {
    if (busy || dialog?.kind !== "edit" || !quiz) return;
    const { draft, version } = dialog;
    const question = fromDraft(draft);
    setActionError(null);
    startSaving(async () => {
      const result = version === undefined
        ? await appendQuizQuestionAction(quiz.id, question)
        : await updateQuizQuestionAction(quiz.id, version, question);
      if (!result.ok) {
        setActionError(result.error === "questionLimitReached"
          ? t("questionLimitReached", { count: QUIZ_QUESTION_LIMIT })
          : t(result.error === "unknown" ? "actionFailed" : result.error));
        if (result.error === "quizChanged") {
          setDialog(null);
          router.refresh();
        }
        return;
      }
      setDialog(null);
      router.refresh();
    });
  }

  const dialogTitle =
    dialog?.kind === "edit"
      ? t(dialog.version === undefined ? "addQuestion" : "editQuestion")
      : dialog?.kind === "overwrite"
        ? t("overwriteConfirmTitle")
        : dialog?.kind === "confirm"
          ? t("regenerateConfirmTitle")
          : "";

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="bg-primary-soft text-primary flex size-9 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
          <Exam size={18} aria-hidden />
        </span>
        <h2 className="font-display text-ink text-[16px] font-bold">{t("title")}</h2>
        {quiz && (
          <>
            <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
              {t("questions", { count: quiz.questions.length })}
            </span>
            {quiz.source !== "ai" && (
              <span className="bg-primary-soft text-primary rounded-full px-2.5 py-1 text-[10.5px] font-extrabold">
                {tCommon(quiz.source === "ai_edited" ? "sourceAiEdited" : "sourceManual")}
              </span>
            )}
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actionError && dialog?.kind !== "edit" && (
            <span className="text-red flex items-center gap-1 text-[12px] font-bold">
              <WarningCircle size={13} aria-hidden />
              {actionError}
            </span>
          )}
          {quiz && (
            <>
              <Link href={`/quiz/${quiz.id}`} className="btn btn-primary">
                <Exam size={16} aria-hidden />
                {t("openQuiz")}
              </Link>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
                setActionError(null);
                setDialog({ kind: "edit", draft: newQuestionDraft() });
              }}>
                <Plus size={16} aria-hidden />
                {t("addQuestion")}
              </button>
            </>
          )}
          <GenerateInVietnamese checked={generateInVietnamese} disabled={busy} onChange={setGenerateInVietnamese} />
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={generate}>
            {generating ? (
              <SpinnerGap size={16} className="animate-spin" aria-hidden />
            ) : (
              <Sparkle size={16} weight="fill" aria-hidden />
            )}
            {generating ? t("generating") : quiz ? t("regenerate") : t("generate")}
          </button>
        </div>
      </div>

      {!quiz && <p className="text-muted mt-3 text-[13px] font-semibold">{t("quizEmpty")}</p>}

      {quiz && (
        <div className="mt-3 flex flex-col">
          {quiz.questions.map((question, index) => (
            <div
              key={question.id}
              className="border-border flex items-center gap-3 border-b border-dashed py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <div className="text-ink truncate text-[13.5px] font-extrabold">
                  {index + 1}. {question.prompt}
                </div>
                <div className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] font-semibold">
                  <span className="bg-surface-2 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold">
                    {question.type === "mcq" ? "MCQ" : question.type === "true_false" ? "T/F" : "FILL"}
                  </span>
                  {question.topic && <span className="truncate">{question.topic}</span>}
                </div>
              </div>
              <button
                type="button"
                aria-label={t("editQuestion")}
                title={t("editQuestion")}
                className="text-muted hover:bg-primary-soft hover:text-primary flex size-8 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft disabled:cursor-default disabled:opacity-60"
                disabled={busy}
                onClick={() => {
                  setActionError(null);
                  setDialog({ kind: "edit", draft: toDraft(question), version: quiz.version });
                }}
              >
                <PencilSimple size={15} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={dialog !== null}
        onClose={() => {
          if (!busy) {
            if (dialog?.kind === "edit") setActionError(null);
            setDialog(null);
          }
        }}
        title={dialogTitle}
      >
        {dialog?.kind === "edit" && (
          <div className="flex flex-col gap-3.5">
            {dialog.version === undefined && (
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("questionTypeLabel")}
                </span>
                <select
                  className="input cursor-pointer"
                  value={dialog.draft.type}
                  onChange={(event) => {
                    const type = event.target.value as QuestionDraft["type"];
                    setDialog({ ...dialog, draft: { ...dialog.draft, type } });
                  }}
                >
                  <option value="mcq">{t("questionTypeMcq")}</option>
                  <option value="true_false">{t("questionTypeTrueFalse")}</option>
                  <option value="fill">{t("questionTypeFill")}</option>
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("promptLabel")}
              </span>
              <textarea
                className="input min-h-[64px] resize-y"
                value={dialog.draft.prompt}
                onChange={(event) =>
                  setDialog((prev) =>
                    prev?.kind === "edit" ? { ...prev, draft: { ...prev.draft, prompt: event.target.value } } : prev,
                  )
                }
              />
            </label>

            {dialog.draft.type === "mcq" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                    {t("optionsLabel")}
                  </span>
                  {dialog.draft.options.map((option, optionIndex) => (
                    <input
                      key={optionIndex}
                      className="input"
                      aria-label={t("optionNumber", { number: optionIndex + 1 })}
                      value={option}
                      onChange={(event) =>
                        setDialog((prev) => {
                          if (prev?.kind !== "edit") return prev;
                          const options = prev.draft.options.map((value, i) =>
                            i === optionIndex ? event.target.value : value,
                          );
                          return { ...prev, draft: { ...prev.draft, options } };
                        })
                      }
                    />
                  ))}
                  {dialog.version === undefined && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy || dialog.draft.options.length >= 6}
                        onClick={() => setDialog({
                          ...dialog, draft: { ...dialog.draft, options: [...dialog.draft.options, ""] },
                        })}
                      >
                        {t("addOption")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy || dialog.draft.options.length <= 2}
                        onClick={() => {
                          const options = dialog.draft.options.slice(0, -1);
                          const answerIndex = Math.min(dialog.draft.answerIndex, options.length - 1);
                          setDialog({ ...dialog, draft: { ...dialog.draft, options, answerIndex } });
                        }}
                      >
                        {t("removeOption")}
                      </button>
                    </div>
                  )}
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                    {t("correctOptionLabel")}
                  </span>
                  <select
                    className="input cursor-pointer"
                    value={dialog.draft.answerIndex}
                    onChange={(event) =>
                      setDialog((prev) =>
                        prev?.kind === "edit"
                          ? { ...prev, draft: { ...prev.draft, answerIndex: Number(event.target.value) } }
                          : prev,
                      )
                    }
                  >
                    {dialog.draft.options.map((option, optionIndex) => (
                      <option key={optionIndex} value={optionIndex}>
                        {optionIndex + 1}. {option}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {dialog.draft.type === "true_false" && (
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("correctOptionLabel")}
                </span>
                <select
                  className="input cursor-pointer"
                  value={String(dialog.draft.answer)}
                  onChange={(event) =>
                    setDialog((prev) =>
                      prev?.kind === "edit"
                        ? { ...prev, draft: { ...prev.draft, answer: event.target.value === "true" } }
                        : prev,
                    )
                  }
                >
                  <option value="true">{t("trueOption")}</option>
                  <option value="false">{t("falseOption")}</option>
                </select>
              </label>
            )}

            {dialog.draft.type === "fill" && (
              <label className="flex flex-col gap-1.5">
                <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                  {t("acceptedAnswersLabel")}
                </span>
                <textarea
                  className="input min-h-[64px] resize-y"
                  value={dialog.draft.acceptedAnswers}
                  onChange={(event) =>
                    setDialog((prev) =>
                      prev?.kind === "edit"
                        ? { ...prev, draft: { ...prev.draft, acceptedAnswers: event.target.value } }
                        : prev,
                    )
                  }
                />
              </label>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("explanationLabel")}
              </span>
              <textarea
                className="input min-h-[56px] resize-y"
                value={dialog.draft.explanation}
                onChange={(event) =>
                  setDialog((prev) =>
                    prev?.kind === "edit" ? { ...prev, draft: { ...prev.draft, explanation: event.target.value } } : prev,
                  )
                }
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("topicLabel")}
              </span>
              <input
                className="input"
                value={dialog.draft.topic}
                onChange={(event) =>
                  setDialog((prev) =>
                    prev?.kind === "edit" ? { ...prev, draft: { ...prev.draft, topic: event.target.value } } : prev,
                  )
                }
              />
            </label>

            {actionError && <p role="alert" className="text-red text-[12px] font-bold">{actionError}</p>}
            <div className="flex items-center justify-end gap-3">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
                setActionError(null);
                setDialog(null);
              }}>
                {t("cancel")}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={saveQuestion}>
                {saving ? <SpinnerGap size={16} className="animate-spin" aria-hidden /> : null}
                {saving ? t("savingQuestion") : t("saveQuestion")}
              </button>
            </div>
          </div>
        )}

        {(dialog?.kind === "confirm" || dialog?.kind === "overwrite") && (
          <div className="flex flex-col gap-4">
            <p className="text-ink-2 text-[13.5px] font-semibold">
              {dialog.kind === "overwrite" ? t("overwriteConfirmBody") : t("regenerateConfirmBody")}
            </p>
            <GenerateInVietnamese checked={generateInVietnamese} disabled={busy} onChange={setGenerateInVietnamese} />
            <div className="flex items-center justify-end gap-3">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog(null)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                className={`btn ${dialog.kind === "overwrite" ? "btn-danger" : "btn-primary"}`}
                disabled={busy}
                onClick={runGeneration}
              >
                {generating ? (
                  <SpinnerGap size={16} className="animate-spin" aria-hidden />
                ) : (
                  <Sparkle size={16} weight="fill" aria-hidden />
                )}
                {generating ? t("generating") : dialog.kind === "overwrite" ? t("overwrite") : t("regenerate")}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}
