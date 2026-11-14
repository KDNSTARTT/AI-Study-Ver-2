"use client";

import { FlagBanner } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { reportLibraryDocumentAction } from "@/lib/actions/library";

/**
 * The report intake (pilot scale): one row per user per document, hides
 * nothing — the operator reviews reports, no moderation backend. A repeat
 * report is a provider-side no-op, so the client only flips to the done
 * state; "already reported" surfaces when the row already existed.
 */
export default function ReportButton({ documentId }: { documentId: string }) {
  const t = useTranslations("library");
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function report() {
    if (pending || done) return;
    startTransition(async () => {
      await reportLibraryDocumentAction(documentId);
      // The provider makes a repeat report a no-op (UNIQUE per user per doc),
      // so both outcomes land on the same done state.
      setDone(true);
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={report}
        disabled={pending || done}
        className="btn btn-secondary text-[13px]"
      >
        <FlagBanner size={15} aria-hidden />
        {t("report")}
      </button>
      {done ? (
        <p className="text-muted text-[12px] font-bold">{t("reportDone")}</p>
      ) : (
        <p className="text-muted text-[12px] font-semibold">{t("reportHint")}</p>
      )}
    </div>
  );
}
