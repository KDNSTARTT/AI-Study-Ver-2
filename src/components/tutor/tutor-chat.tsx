"use client";

import {
  Archive,
  ArrowCounterClockwise,
  Check,
  PaperPlaneRight,
  PencilSimple,
  Plus,
  Sparkle,
  Trash,
  X,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import Dialog from "@/components/ui/dialog";
import {
  deleteTutorConversationAction,
  renameTutorConversationAction,
  sendTutorMessageAction,
  setTutorConversationArchivedAction,
  type TutorActionError,
  type TutorTurn,
} from "@/lib/actions/tutor";
import { TUTOR_CONVERSATION_RENAME_MAX } from "@/lib/constants";
import type { TutorConversation, TutorConversationList } from "@/lib/types";

const ERROR_KEY: Record<TutorActionError, string> = {
  invalid: "errorInvalid",
  rateLimited: "errorRateLimited",
  aiFailed: "errorAi",
  unknown: "errorUnknown",
  readOnly: "readOnly",
};

const SUGGESTION_KEYS = ["suggest1", "suggest2", "suggest3"] as const;

type HistoryTab = "active" | "archive";

const ICON_BUTTON_CLASS =
  "text-muted hover:bg-surface-2 hover:text-primary flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--r-btn)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft disabled:cursor-default disabled:opacity-60";

const DELETE_BUTTON_CLASS = ICON_BUTTON_CLASS.replace(
  "hover:bg-surface-2 hover:text-primary",
  "hover:bg-red-soft hover:text-red",
);

/**
 * The tutor workspace: the conversation history sidebar (Phase 7) beside the
 * chat. The conversation list comes from the server (two ordered lists) and
 * refreshes through router.refresh() after every mutation; the open
 * conversation lives in this component's state, seeded from the picked
 * conversation and appended by every send. Sending without an open
 * conversation creates one server-side; appending to an archived conversation
 * auto-unarchives it.
 */
export default function TutorChat({
  courses,
  conversations,
}: {
  courses: { id: string; name: string }[];
  conversations: TutorConversationList;
}) {
  const t = useTranslations("tutor");
  const router = useRouter();
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [history, setHistory] = useState<TutorTurn[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<HistoryTab>("active");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<TutorActionError | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TutorConversation | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const conversation = conversations.active.find(({ id }) => id === activeId)
    ?? conversations.archived.find(({ id }) => id === activeId);
  const readOnly = Boolean(conversation && (conversation.readOnly || !conversation.courseId));
  const canSend = !readOnly && courses.some(({ id }) => id === courseId);

  if (courses.length === 0 && conversations.active.length === 0 && conversations.archived.length === 0) {
    return (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("emptyCourses")}
      </div>
    );
  }

  function selectConversation(conversation: TutorConversation) {
    if (busy || sending || conversation.id === activeId) return;
    setError(null);
    setActionError(false);
    setActiveId(conversation.id);
    setHistory(conversation.messages);
    if (conversation.courseId) setCourseId(conversation.courseId);
  }

  function newConversation() {
    if (busy || sending) return;
    setError(null);
    setActionError(false);
    setActiveId(null);
    setHistory([]);
    setDraft("");
  }

  async function send(question: string) {
    const message = question.trim();
    if (!message || sending || !canSend) return;
    setError(null);
    setDraft("");
    const nextHistory: TutorTurn[] = [...history, { role: "user", content: message }];
    setHistory(nextHistory);
    setSending(true);
    try {
      const result = await sendTutorMessageAction({
        courseId,
        message,
        conversationId: activeId ?? undefined,
      });
      if (result.ok) {
        setHistory([...nextHistory, {
          role: "assistant", content: result.reply, sources: result.sources, noEvidence: result.noEvidence,
        }]);
        // null means the history write failed; the reply still stands and the
        // next send retries as a new conversation
        if (result.conversationId) setActiveId(result.conversationId);
        router.refresh();
      } else {
        setHistory(nextHistory.slice(0, -1));
        setError(result.error);
        if (result.error === "readOnly") router.refresh();
      }
    } catch {
      setError("aiFailed");
    } finally {
      setSending(false);
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      });
    }
  }

  async function saveRename(conversationId: string) {
    const next = renameDraft.trim();
    if (!next || next.length > TUTOR_CONVERSATION_RENAME_MAX) return;
    setBusy(true);
    setActionError(false);
    const result = await renameTutorConversationAction(conversationId, next);
    setBusy(false);
    setRenamingId(null);
    if (!result.ok) {
      setActionError(true);
      return;
    }
    router.refresh();
  }

  async function toggleArchive(conversation: TutorConversation) {
    setBusy(true);
    setActionError(false);
    const result = await setTutorConversationArchivedAction(conversation.id, conversation.archivedAt === null);
    setBusy(false);
    if (!result.ok) {
      setActionError(true);
      return;
    }
    router.refresh();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setBusy(true);
    setActionError(false);
    const result = await deleteTutorConversationAction(id);
    setBusy(false);
    setDeleteTarget(null);
    if (!result.ok) {
      setActionError(true);
      return;
    }
    if (id === activeId) {
      setActiveId(null);
      setHistory([]);
    }
    router.refresh();
  }

  const rows = tab === "active" ? conversations.active : conversations.archived;

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:items-start">
      <aside className="card order-2 flex flex-col gap-3 p-4 sm:p-5 lg:order-1">
        <h2 className="text-muted text-[12px] font-extrabold uppercase tracking-[0.5px]">
          {t("historyTitle")}
        </h2>

        <button
          type="button"
          onClick={newConversation}
          disabled={sending || busy}
          className="btn btn-secondary w-full disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={16} aria-hidden />
          {t("newConversation")}
        </button>

        <div role="tablist" aria-label={t("historyTitle")} className="bg-surface-2 flex gap-1 rounded-full p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "active"}
            onClick={() => setTab("active")}
            className={`flex-1 cursor-pointer rounded-full px-3 py-1.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
              tab === "active" ? "bg-surface text-primary" : "text-muted hover:text-ink"
            }`}
          >
            {t("tabActive")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "archive"}
            onClick={() => setTab("archive")}
            className={`flex-1 cursor-pointer rounded-full px-3 py-1.5 text-[12px] font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
              tab === "archive" ? "bg-surface text-primary" : "text-muted hover:text-ink"
            }`}
          >
            {t("tabArchive")}
          </button>
        </div>

        {actionError && (
          <p role="alert" className="bg-red-soft text-red rounded-[var(--r-btn)] px-3 py-2 text-[12.5px] font-bold">
            {t("actionError")}
          </p>
        )}

        {rows.length === 0 ? (
          <p className="text-muted px-1 py-2 text-[12.5px] font-semibold">
            {t(tab === "active" ? "emptyActive" : "emptyArchive")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {rows.map((conversation) => {
              const isActive = conversation.id === activeId;
              return (
                <li key={conversation.id}>
                  {renamingId === conversation.id ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        value={renameDraft}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void saveRename(conversation.id);
                          if (event.key === "Escape") setRenamingId(null);
                        }}
                        placeholder={t("renamePlaceholder")}
                        aria-label={t("renamePlaceholder")}
                        maxLength={TUTOR_CONVERSATION_RENAME_MAX}
                        className="border-border bg-surface text-ink placeholder:text-muted min-w-0 flex-1 rounded-[var(--r-btn)] border px-2.5 py-1.5 text-[12.5px] font-bold focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
                      />
                      <button
                        type="button"
                        aria-label={t("save")}
                        title={t("save")}
                        disabled={busy}
                        onClick={() => void saveRename(conversation.id)}
                        className={ICON_BUTTON_CLASS}
                      >
                        <Check size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={t("cancel")}
                        title={t("cancel")}
                        disabled={busy}
                        onClick={() => setRenamingId(null)}
                        className={ICON_BUTTON_CLASS}
                      >
                        <X size={14} aria-hidden />
                      </button>
                    </div>
                  ) : (
                    <div
                      className={`flex items-center gap-0.5 rounded-[var(--r-btn)] p-0.5 ${
                        isActive ? "bg-primary-soft" : "hover:bg-surface-2"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectConversation(conversation)}
                        aria-current={isActive ? "true" : undefined}
                        title={conversation.title}
                        className={`min-w-0 flex-1 cursor-pointer truncate rounded-[var(--r-btn)] px-2 py-1.5 text-left text-[13px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
                          isActive ? "text-primary" : "text-ink"
                        }`}
                      >
                        {conversation.title}
                      </button>
                      <button
                        type="button"
                        aria-label={t("rename")}
                        title={t("rename")}
                        disabled={busy || sending || conversation.readOnly}
                        onClick={() => {
                          setRenamingId(conversation.id);
                          setRenameDraft(conversation.title);
                        }}
                        className={ICON_BUTTON_CLASS}
                      >
                        <PencilSimple size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={t(conversation.archivedAt ? "unarchive" : "archive")}
                        title={t(conversation.archivedAt ? "unarchive" : "archive")}
                        disabled={busy || sending || conversation.readOnly}
                        onClick={() => void toggleArchive(conversation)}
                        className={ICON_BUTTON_CLASS}
                      >
                        {conversation.archivedAt ? (
                          <ArrowCounterClockwise size={14} aria-hidden />
                        ) : (
                          <Archive size={14} aria-hidden />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={t("delete")}
                        title={t("delete")}
                        disabled={busy || sending || conversation.readOnly}
                        onClick={() => setDeleteTarget(conversation)}
                        className={DELETE_BUTTON_CLASS}
                      >
                        <Trash size={14} aria-hidden />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="card order-1 flex flex-col gap-3 p-4 sm:p-5 lg:order-2">
        <div className="flex items-center gap-2">
          <label htmlFor="tutor-course" className="text-muted text-[12px] font-extrabold uppercase tracking-[0.5px]">
            {t("courseLabel")}
          </label>
          <select
            id="tutor-course"
            value={courseId}
            disabled={readOnly || sending || courses.length === 0}
            onChange={(event) => {
              setCourseId(event.target.value);
              setActiveId(null);
              setHistory([]);
              setError(null);
            }}
            className="border-border bg-surface text-ink rounded-[var(--r-btn)] px-2.5 py-1.5 text-[13px] font-bold focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
          >
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>

        <div
          ref={listRef}
          aria-live="polite"
          className="border-border flex max-h-[480px] min-h-[280px] flex-col gap-2.5 overflow-y-auto rounded-[var(--r-card)] border p-3"
        >
          {history.length === 0 && canSend && (
            <div className="flex flex-col items-center gap-2.5 py-8 text-center">
              <span className="bg-primary-soft text-primary flex size-12 items-center justify-center rounded-full">
                <Sparkle size={22} weight="fill" aria-hidden />
              </span>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTION_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => void send(t(key))}
                    className="bg-surface-2 text-ink-2 hover:text-primary cursor-pointer rounded-full px-3 py-1.5 text-[12.5px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {history.map((turn, index) => (
            <div
              key={index}
              className={`max-w-[85%] rounded-[var(--r-card)] px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap ${
                turn.role === "user"
                  ? "bg-primary-soft text-ink self-end font-semibold"
                  : "bg-surface-2 text-ink-2 self-start"
              }`}
            >
              {turn.noEvidence && <p className="text-muted mb-2 font-semibold">{t("noEvidence")}</p>}
              <p>{turn.content}</p>
              {!!turn.sources?.length && (
                <div className="border-border mt-2 border-t pt-2 text-[12.5px] whitespace-normal">
                  <p className="text-muted font-bold">{t("sources")}</p>
                  <ol className="list-decimal pl-5">
                    {turn.sources.map(({ materialId, materialName, page }) => (
                      <li key={`${materialId}:${page}`} className="wrap-anywhere">
                        {materialName}{page !== null && ` (${t("sourcePage", { page })})`}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ))}
          {sending && (
            <div className="bg-surface-2 text-muted self-start rounded-[var(--r-card)] px-3.5 py-2.5 text-[13.5px] font-semibold">
              {t("sending")}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="bg-red-soft text-red rounded-[var(--r-btn)] px-3 py-2 text-[12.5px] font-bold">
            {t(ERROR_KEY[error])}
          </p>
        )}

        {readOnly && <p className="text-muted text-[13px] font-semibold">{t("readOnly")}</p>}
        {!readOnly && !canSend && <p className="text-muted text-[13px] font-semibold">{t("emptyCourses")}</p>}
        {canSend && <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <input
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            maxLength={2_000}
            className="border-border bg-surface text-ink placeholder:text-muted min-w-0 flex-1 rounded-[var(--r-btn)] border px-3 py-2.5 text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft"
          />
          <button
            type="submit"
            disabled={sending || draft.trim().length === 0}
            className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PaperPlaneRight size={16} aria-hidden />
            {t("send")}
          </button>
        </form>}
      </section>

      <Dialog
        open={deleteTarget !== null}
        onClose={() => {
          if (!busy) setDeleteTarget(null);
        }}
        title={t("deleteConfirmTitle")}
      >
        {deleteTarget && (
          <div className="flex flex-col gap-4">
            <p className="text-ink-2 text-[13.5px] font-semibold">{t("deleteConfirmBody")}</p>
            <div className="flex items-center justify-end gap-3">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>
                {t("cancel")}
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void confirmDelete()}>
                {t("delete")}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
