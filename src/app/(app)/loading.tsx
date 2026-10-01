import { getTranslations } from "next-intl/server";

import { ScreenSkeleton } from "@/components/ui/state-blocks";

export default async function AppLoading() {
  const t = await getTranslations("common");
  return <ScreenSkeleton label={t("loading")} />;
}
