"use client";

import { useTranslations } from "next-intl";
import {
  Cards,
  PencilSimple,
  Plus,
  Sparkle,
  SpinnerGap,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import Dialog from "@/components/ui/dialog";
import { generateFlashcardsAction } from "@/lib/actions/ai";
import GenerateInVietnamese from "./generate-in-vietnamese";
import { createManualFlashcardAction, deleteFlashcardAction, updateFlashcardAction } from "@/lib/actions/flashcards";
import type { Flashcard } from "@/lib/types";

interface CardDraft {
  front: string;
  back: string;
  topic: string;
}

export default function LessonFlashcards({
  lessonId,
  cards,
}: {
  lessonId: string;
  cards: Flashcard[];
}) {
  const t = useTranslations("flashcards");
  const router = useRouter();

  const [dialog, setDialog] = useState<null | { kind: "edit"; card?: Flashcard; draft: CardDraft } | { kind: "delete"; card: Flashcard } | { kind: "regenerate" }>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [generateInVietnamese, setGenerateInVietnamese] = useState(false);
  const [generating, startGenerating] = useTransition();
  const [saving, startSaving] = useTransition();

  const busy = generating || saving;

  function generate() {
    if (busy) return;
    setActionError(null);
    if (cards.length > 0) {
      setDialog({ kind: "regenerate" });
      return;
    }
    runGeneration();
  }

  function runGeneration() {
    if (busy) return;
    setActionError(null);
    startGenerating(async () => {
      const result = await generateFlashcardsAction(lessonId, { generateInVietnamese });
      setDialog(null);
      if (!result.ok) {
        setActionError(t(result.error === "noAnalysis" ? "noAnalysis" : result.error === "aiFailed" ? "aiFailed" : "actionFailed"));
        return;
      }
      setGenerateInVietnamese(false);
      router.refresh();
    });
  }

  function saveCard() {
    if (busy || dialog?.kind !== "edit") return;
    const { card, draft } = dialog;
    if (!draft.front.trim() || !draft.back.trim()) {
      setActionError(t("actionFailed"));
      return;
    }
    setActionError(null);
    startSaving(async () => {
      const result = card
        ? await updateFlashcardAction(card.id, draft)
        : await createManualFlashcardAction(lessonId, draft);
      if (!result.ok) {
        setActionError(t("actionFailed"));
        return;
      }
      setDialog(null);
      router.refresh();
    });
  }

  function deleteCard() {
    if (busy || dialog?.kind !== "delete") return;
    const { card } = dialog;
    setActionError(null);
    startSaving(async () => {
      const result = await deleteFlashcardAction(card.id);
      setDialog(null);
      if (!result.ok) {
        setActionError(t("actionFailed"));
        return;
      }
      router.refresh();
    });
  }

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="bg-primary-soft text-primary flex size-9 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
          <Cards size={18} aria-hidden />
        </span>
        <h2 className="font-display text-ink text-[16px] font-bold">{t("deckTitle")}</h2>
        <span className="bg-surface-2 text-muted rounded-full px-2.5 py-1 text-[11.5px] font-extrabold">
          {t("cardCount", { count: cards.length })}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actionError && dialog?.kind !== "edit" && (
            <span className="text-red flex items-center gap-1 text-[12px] font-bold">
              <WarningCircle size={13} aria-hidden />
              {actionError}
            </span>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => {
              setActionError(null);
              setDialog({ kind: "edit", draft: { front: "", back: "", topic: "" } });
            }}
          >
            <Plus size={16} aria-hidden />
            {t("addCard")}
          </button>
          <GenerateInVietnamese checked={generateInVietnamese} disabled={busy} onChange={setGenerateInVietnamese} />
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={generate}>
            {generating ? (
              <SpinnerGap size={16} className="animate-spin" aria-hidden />
            ) : (
              <Sparkle size={16} weight="fill" aria-hidden />
            )}
            {generating ? t("generating") : cards.length > 0 ? t("regenerate") : t("generate")}
          </button>
        </div>
      </div>

      {cards.length === 0 ? (
        <p className="text-muted mt-3 text-[13px] font-semibold">{t("deckEmpty")}</p>
      ) : (
        <div className="mt-3 flex flex-col">
          {cards.map((card) => (
            <div
              key={card.id}
              className="border-border flex items-center gap-3 border-b border-dashed py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <div className="text-ink truncate text-[13.5px] font-extrabold">{card.front}</div>
                <div className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] font-semibold">
                  {card.source !== "ai" && (
                    <span className="bg-primary-soft text-primary rounded-full px-2 py-0.5 text-[10.5px] font-extrabold">
                      {card.source === "ai_edited" ? t("editedBadge") : t("manualBadge")}
                    </span>
                  )}
                  {card.topic && <span className="truncate">{card.topic}</span>}
                </div>
              </div>
              <button
                type="button"
                aria-label={t("editCard")}
                title={t("editCard")}
                className="text-muted hover:bg-primary-soft hover:text-primary flex size-8 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft disabled:cursor-default disabled:opacity-60"
                disabled={busy}
                onClick={() => {
                  setActionError(null);
                  setDialog({ kind: "edit", card, draft: { front: card.front, back: card.back, topic: card.topic } });
                }}
              >
                <PencilSimple size={15} aria-hidden />
              </button>
              <button
                type="button"
                aria-label={t("deleteCard")}
                title={t("deleteCard")}
                className="text-muted hover:bg-red-soft hover:text-red flex size-8 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft disabled:cursor-default disabled:opacity-60"
                disabled={busy}
                onClick={() => setDialog({ kind: "delete", card })}
              >
                <Trash size={15} aria-hidden />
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
        title={
          dialog?.kind === "edit"
            ? t(dialog.card ? "editCard" : "addCard")
            : dialog?.kind === "delete"
              ? t("deleteConfirmTitle")
              : t("regenerateConfirmTitle")
        }
      >
        {dialog?.kind === "edit" && (
          <div className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("front")}
              </span>
              <input
                className="input"
                value={dialog.draft.front}
                onChange={(event) =>
                  setDialog((prev) =>
                    prev?.kind === "edit" ? { ...prev, draft: { ...prev.draft, front: event.target.value } } : prev,
                  )
                }
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
                {t("back")}
              </span>
              <textarea
                className="input min-h-[88px] resize-y"
                value={dialog.draft.back}
                onChange={(event) =>
                  setDialog((prev) =>
                    prev?.kind === "edit" ? { ...prev, draft: { ...prev.draft, back: event.target.value } } : prev,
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
              <button type="button" className="btn btn-primary" disabled={busy} onClick={saveCard}>
                {saving ? <SpinnerGap size={16} className="animate-spin" aria-hidden /> : null}
                {saving ? t("savingCard") : t("saveCard")}
              </button>
            </div>
          </div>
        )}
        {dialog?.kind === "delete" && (
          <div className="flex flex-col gap-4">
            <p className="text-ink-2 text-[13.5px] font-semibold">{t("deleteConfirmBody")}</p>
            <div className="flex items-center justify-end gap-3">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog(null)}>
                {t("cancel")}
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={deleteCard}>
                {t("deleteCard")}
              </button>
            </div>
          </div>
        )}
        {dialog?.kind === "regenerate" && (
          <div className="flex flex-col gap-4">
            <p className="text-ink-2 text-[13.5px] font-semibold">{t("regenerateConfirmBody")}</p>
            <GenerateInVietnamese checked={generateInVietnamese} disabled={busy} onChange={setGenerateInVietnamese} />
            <div className="flex items-center justify-end gap-3">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog(null)}>
                {t("cancel")}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={runGeneration}>
                {generating ? <SpinnerGap size={16} className="animate-spin" aria-hidden /> : <Sparkle size={16} weight="fill" aria-hidden />}
                {generating ? t("generating") : t("regenerate")}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}
