import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import GapGame from "@/components/minigames/gap-game";
import { getSessionProvider } from "@/lib/session-profile";

export default async function GapGamePage() {
  const t = await getTranslations("minigames");
  const cards = (await getSessionProvider().getDueFlashcards()).map((card) => ({
    front: card.front,
    back: card.back,
  }));

  return (
    <div>
      <PageHeader title={t("gapTitle")} subtitle={t("gapDesc")} />
      <GapGame cards={cards} />
    </div>
  );
}
