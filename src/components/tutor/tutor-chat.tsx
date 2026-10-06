"use client";

import { PaperPlaneRight, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { sendTutorMessageAction, type TutorActionError, type TutorTurn } from "@/lib/actions/tutor";

const ERROR_KEY: Record<TutorActionError, string> = {
  invalid: "errorInvalid",
  rateLimited: "errorRateLimited",
  aiFailed: "errorAi",
  unknown: "errorUnknown",
};

const SUGGESTION_KEYS = ["suggest1", "suggest2", "suggest3"] as const;

/**
 * The tutor chat: the course picker, the message list, the suggestion chips
 * and the input. The conversation lives in this component's state (the client
 * carries the recent turns; nothing is persisted server-side) and every send
 * goes through the tutor server action.
 */
export default function TutorChat({ courses }: { courses: { id: string; name: string }[] }) {
  const t = useTranslations("tutor");
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [history, setHistory] = useState<TutorTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<TutorActionError | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  if (courses.length === 0) {
    return (
      <div className="card text-muted flex items-center justify-center px-6 py-16 text-center text-[13.5px] font-semibold">
        {t("emptyCourses")}
      </div>
    );
  }

  async function send(question: string) {
    const message = question.trim();
    if (!message || sending || !courseId) return;
    setError(null);
    setDraft("");
    const nextHistory: TutorTurn[] = [...history, { role: "user", content: message }];
    setHistory(nextHistory);
    setSending(true);
    try {
      const result = await sendTutorMessageAction({
        courseId,
        message,
        history: nextHistory.slice(0, -1),
      });
      if (result.ok) {
        setHistory([...nextHistory, { role: "assistant", content: result.reply }]);
      } else {
        setError(result.error);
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

  return (
    <div className="card flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <label htmlFor="tutor-course" className="text-muted text-[12px] font-extrabold uppercase tracking-[0.5px]">
          {t("courseLabel")}
        </label>
        <select
          id="tutor-course"
          value={courseId}
          onChange={(event) => {
            setCourseId(event.target.value);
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
        {history.length === 0 && (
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
            {turn.content}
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

      <form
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
      </form>
    </div>
  );
}
