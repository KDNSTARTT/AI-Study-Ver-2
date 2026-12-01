"use client";

import { ArrowRight, GraduationCap } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

import { EmptyState } from "@/components/ui/state-blocks";
import { libraryHref, normalizeCatalogSearch } from "@/lib/library-browse";
import type { LibrarySchool } from "@/lib/types";

export default function UniversityDirectory({ schools }: { schools: LibrarySchool[] }) {
  const t = useTranslations("library");
  const [search, setSearch] = useState("");
  const needle = normalizeCatalogSearch(search.trim());
  const visible = schools.filter((school) =>
    normalizeCatalogSearch(school.name).includes(needle) ||
    normalizeCatalogSearch(school.shortName ?? "").includes(needle),
  );

  return (
    <>
      <div className="mb-4 max-w-sm">
        <input
          type="search"
          className="input"
          aria-label={t("searchSchool")}
          placeholder={t("searchSchool")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {visible.length === 0 ? (
        <section className="card">
          <EmptyState title={t("searchNoMatch")} />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {visible.map((school) => (
            <Link
              key={school.id}
              href={libraryHref(school.id)}
              className="card focus-visible:ring-primary-soft flex cursor-pointer items-start gap-3 transition-transform duration-200 motion-safe:hover:-translate-y-[2px] active:translate-y-0 focus-visible:outline-none focus-visible:ring-[3.5px]"
            >
              <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-[var(--r-btn)]">
                <GraduationCap size={20} weight="fill" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="card-title">{school.name}</h2>
                <p className="text-muted mt-1 text-[13px] font-semibold">
                  {school.shortName && <>{school.shortName} · </>}
                  <span>{t("count", { count: school.documentCount })}</span>
                </p>
              </div>
              <ArrowRight size={15} className="text-primary mt-1 shrink-0" aria-hidden />
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
