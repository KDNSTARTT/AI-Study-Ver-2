"use client";

import { DownloadSimple } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { downloadLibraryDocumentAction } from "@/lib/actions/library";
import type { DownloadWalletInfo } from "@/lib/types";

/**
 * The credits-gated download button. A successful action returns the
 * presigned GET URL; the browser fetches R2 directly (the signed query pins
 * response-content-disposition), so the client only nudges the navigation
 * through a temporary anchor — the same click path works for the mock's
 * data: URLs.
 */
export default function DownloadButton({ documentId }: { documentId: string }) {
  const t = useTranslations("library");
  const [wallet, setWallet] = useState<DownloadWalletInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const [pending, startTransition] = useTransition();

  function download() {
    if (pending) return;
    setWallet(null);
    setFailed(false);
    setStarted(false);
    startTransition(async () => {
      const result = await downloadLibraryDocumentAction(documentId);
      if (result.ok) {
        const link = document.createElement("a");
        link.href = result.url;
        link.download = "";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setStarted(true);
        return;
      }
      if (result.reason === "insufficientCredits") {
        setWallet(result.wallet);
        return;
      }
      setFailed(true);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="btn btn-primary" onClick={download} disabled={pending}>
        <DownloadSimple size={17} weight="fill" aria-hidden />
        {t("download")}
      </button>
      {started && <p className="text-green text-[12.5px] font-bold">{t("downloadDone")}</p>}
      {failed && (
        <p role="alert" className="bg-red-soft text-red rounded-[10px] px-3.5 py-2.5 text-[13px] font-bold">
          {t("downloadFailed")}
        </p>
      )}
      {wallet && (
        <div
          role="alert"
          className="bg-amber-soft rounded-[10px] px-3.5 py-2.5 text-[13px] font-bold text-amber"
        >
          <p className="font-display text-[14px] font-bold">{t("walletZeroTitle")}</p>
          <p className="mt-1 text-[12.5px]">
            {t("walletBalance", { balance: wallet.balance })}
            {wallet.weeklyAmount > 0
              ? " " + t("walletNextWeekly", { amount: wallet.weeklyAmount })
              : ""}
            {wallet.nextLevelUpAmount > 0
              ? " " +
                t("walletNextLevel", {
                  amount: wallet.nextLevelUpAmount,
                  level: wallet.level + 1,
                  xp: wallet.xpToNextLevel,
                })
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}
