import { getTranslations } from "next-intl/server";

import MatchGame from "@/components/minigames/match-game";
import PageHeader from "@/components/ui/page-header";
import { getDataProvider } from "@/lib/data-provider";

export default async function MatchGamePage() {
  const t = await getTranslations("minigames");
  const cards = (await getDataProvider().getDueFlashcards()).map((card) => ({
    front: card.front,
    back: card.back,
  }));

  return (
    <div>
      <PageHeader title={t("matchTitle")} subtitle={t("matchDesc")} />
      <MatchGame cards={cards} />
    </div>
  );
}
