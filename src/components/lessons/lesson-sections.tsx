import { useTranslations } from "next-intl";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr";

import type { LessonSection } from "@/lib/types";

export default function LessonSections({ sections }: { sections: LessonSection[] }) {
  const t = useTranslations("lessons");

  return (
    <div className="flex flex-col gap-[18px]">
      {sections.map((section, index) => (
        <section key={index} className="card">
          <h2 className="font-display text-ink text-[18px] leading-snug font-bold">
            {section.heading}
          </h2>
          <div className="mt-2 flex flex-col gap-2.5">
            {section.paragraphs.map((paragraph, i) => (
              <p key={i} className="text-ink text-[15px] leading-relaxed">
                {paragraph}
              </p>
            ))}
          </div>
          <div className="bg-surface-2 mt-4 rounded-[var(--r-core)] p-4">
            <div className="text-muted text-[11px] font-extrabold tracking-[0.5px] uppercase">
              {t("keyPoints")}
            </div>
            <ul className="mt-2 flex flex-col gap-1.5">
              {section.keyPoints.map((keyPoint, i) => (
                <li key={i} className="text-ink-2 flex items-start gap-2 text-[13.5px] font-bold">
                  <CheckCircle
                    size={15}
                    weight="fill"
                    className="text-green mt-0.5 shrink-0"
                    aria-hidden
                  />
                  {keyPoint}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}
