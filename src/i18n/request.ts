import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";

import en from "../../messages/en.json";
import vi from "../../messages/vi.json";

// Phase 1 keeps URLs locale-free: the active locale lives in the NEXT_LOCALE
// cookie, switched by the topbar toggle. If URL locales are needed later,
// this file is the only place that changes.
const catalogs = { vi, en } as const;
export type AppLocale = keyof typeof catalogs;

export default getRequestConfig(async () => {
  const store = await cookies();
  const requested = store.get("NEXT_LOCALE")?.value;
  const locale: AppLocale = requested === "en" ? "en" : "vi";
  return { locale, messages: catalogs[locale] };
});
