"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { retryMaterialCleanupAction } from "@/lib/actions/deletion";

export default function MaterialCleanupNotice() {
  const t = useTranslations("deletion");
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <section className="card mb-[18px] flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-muted text-[13px] font-bold">{t(failed ? "cleanupRemaining" : "cleanupPending")}</p>
      <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => startTransition(async () => {
        const complete = await retryMaterialCleanupAction();
        setFailed(!complete);
        router.refresh();
      })}>{t(pending ? "cleaning" : "retry")}</button>
    </section>
  );
}
