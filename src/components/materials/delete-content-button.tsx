"use client";

import { Trash } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Dialog from "@/components/ui/dialog";
import { deleteStudyContentAction } from "@/lib/actions/deletion";

export default function DeleteContentButton({ kind, id, name }: { kind: "material" | "course"; id: string; name: string }) {
  const t = useTranslations("deletion");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const label = t(`delete_${kind}`);

  function confirm() {
    if (pending) return;
    setError(false);
    startTransition(async () => {
      if (!await deleteStudyContentAction(kind, id)) {
        setError(true);
        return;
      }
      setOpen(false);
      if (kind === "course") router.replace("/courses");
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className="btn btn-danger" aria-label={label} title={label} disabled={pending} onClick={() => { setError(false); setOpen(true); }}>
        <Trash size={16} aria-hidden />
        {kind === "course" && label}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={label}>
        <p className="text-ink-2 break-words text-[14px] font-semibold">{t(`details_${kind}`, { name })}</p>
        {error && <p role="alert" className="text-red text-[13px] font-bold">{t("failed")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => setOpen(false)}>{t("cancel")}</button>
          <button type="button" className="btn btn-danger" disabled={pending} onClick={confirm}>{t(pending ? "deleting" : "confirm")}</button>
        </div>
      </Dialog>
    </>
  );
}
