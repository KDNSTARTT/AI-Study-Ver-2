"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { SignOut } from "@phosphor-icons/react/dist/ssr";

import { signOutAction } from "@/lib/actions/auth";

export default function SignOutButton() {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      aria-label={t("signOut")}
      title={t("signOut")}
      disabled={pending}
      onClick={() => startTransition(() => signOutAction())}
      className="border-border text-muted hover:bg-red-soft hover:text-red focus-visible:ring-primary-soft flex size-9 cursor-pointer items-center justify-center rounded-full border bg-surface transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] disabled:opacity-60"
    >
      <SignOut size={16} weight="light" aria-hidden />
    </button>
  );
}
