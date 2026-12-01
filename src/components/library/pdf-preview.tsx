"use client";

import { CaretLeft, CaretRight, ListNumbers, Minus, Plus } from "@phosphor-icons/react/dist/ssr";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { LIBRARY_PDF_PREVIEW_MAX_PAGES } from "@/lib/constants";

const MIN_ZOOM = 40;
const MAX_ZOOM = 150;
const FIT_ZOOM = 100;
const ZOOM_STEP = 10;

export default function PdfPreview({ documentId, pageCount }: { documentId: string; pageCount: number }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const navigationId = useId();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(FIT_ZOOM);
  const [imageRatio, setImageRatio] = useState<string>();
  const imageRef = useRef<HTMLImageElement>(null);
  const zoomLabel = new Intl.NumberFormat(locale, { style: "percent" }).format(zoom / FIT_ZOOM);
  const canPan = zoom > FIT_ZOOM && !failed;
  const previewCount = Math.min(pageCount, LIBRARY_PDF_PREVIEW_MAX_PAGES);
  const pages = Array.from({ length: previewCount }, (_, index) => index + 1);

  function rememberImageRatio(image: HTMLImageElement | null) {
    if (image?.naturalWidth && image.naturalHeight) setImageRatio(`${image.naturalWidth} / ${image.naturalHeight}`);
  }

  function selectPage(value: number) {
    // The first image can finish before React attaches its load listener.
    rememberImageRatio(imageRef.current);
    setFailed(false);
    setPage(value);
  }

  return (
    <div className="min-w-0 space-y-3 [overflow-anchor:none]">
      <div className="bg-surface sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 py-2">
        <button
          type="button"
          className="btn btn-secondary"
          aria-expanded={open}
          aria-controls={navigationId}
          onClick={() => setOpen(!open)}
        >
          <ListNumbers size={17} aria-hidden />
          {t("previewPages")}
        </button>
        <div role="group" aria-label={t("previewZoom")} className="flex items-center gap-1">
          <button type="button" className="btn btn-secondary size-11 !p-0" disabled={zoom === MIN_ZOOM}
            aria-label={t("previewZoomOut")} onClick={() => setZoom((value) => Math.max(MIN_ZOOM, value - ZOOM_STEP))}>
            <Minus size={16} aria-hidden />
          </button>
          <button type="button" className="btn btn-secondary h-11 min-w-16 !p-0 tabular-nums"
            aria-label={t("previewResetZoom")} title={t("previewResetZoom")} onClick={() => setZoom(FIT_ZOOM)}>
            <span aria-live="polite">{zoomLabel}</span>
          </button>
          <button type="button" className="btn btn-secondary size-11 !p-0" disabled={zoom === MAX_ZOOM}
            aria-label={t("previewZoomIn")} onClick={() => setZoom((value) => Math.min(MAX_ZOOM, value + ZOOM_STEP))}>
            <Plus size={16} aria-hidden />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary" disabled={page === 1}
            aria-label={t("previewPreviousPage")} onClick={() => selectPage(page - 1)}>
            <CaretLeft size={16} aria-hidden />
          </button>
          <span className="text-muted text-[13px] font-bold" aria-live="polite">
            {t("previewPagePosition", { page, total: previewCount })}
          </span>
          <button type="button" className="btn btn-secondary" disabled={page === previewCount}
            aria-label={t("previewNextPage")} onClick={() => selectPage(page + 1)}>
            <CaretRight size={16} aria-hidden />
          </button>
        </div>
      </div>
      <div className={open ? "grid min-w-0 gap-3 lg:grid-cols-[9rem_minmax(0,1fr)]" : "min-w-0"}>
        <div id={navigationId} hidden={!open}>
          {open && (
            <>
              <select aria-label={t("previewPages")} value={page}
                onChange={(event) => selectPage(Number(event.target.value))}
                className="bg-surface border-border text-ink focus-visible:ring-primary-soft w-full rounded-[var(--r-btn)] border p-2 text-[13px] font-bold focus-visible:ring-2 lg:hidden">
                {pages.map((value) => <option key={value} value={value}>{t("previewPage", { page: value })}</option>)}
              </select>
              <nav aria-label={t("previewPages")}
                className="bg-surface-2 hidden max-h-[32rem] space-y-1 overflow-y-auto rounded-[var(--r-core)] p-2 lg:block">
                {pages.map((value) => (
                  <button key={value} type="button" aria-current={page === value ? "page" : undefined}
                    className={`focus-visible:ring-primary-soft block w-full cursor-pointer rounded-[var(--r-btn)] px-3 py-2 text-left text-[13px] font-bold focus-visible:ring-2 ${page === value ? "bg-primary-soft text-primary" : "text-ink-2 hover:bg-surface"}`}
                    onClick={() => selectPage(value)}>
                    {t("previewPage", { page: value })}
                  </button>
                ))}
              </nav>
            </>
          )}
        </div>
        <div className="bg-surface-2 focus-visible:outline-primary min-w-0 overflow-x-auto rounded-[var(--r-core)]"
          role={canPan ? "region" : undefined} aria-label={canPan ? t("previewPdfTitle") : undefined}
          tabIndex={canPan ? 0 : undefined}>
          {failed ? (
            <p role="status" className="text-muted px-4 py-8 text-center text-[13px] font-bold">
              {t("previewPageUnavailable")}
            </p>
          ) : (
            <div className="mx-auto" style={{ width: `${zoom}%`, aspectRatio: imageRatio }}>
              {/* A direct same-origin image request carries the reader's session. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img key={page} ref={imageRef} className="block h-auto w-full" alt={t("previewPage", { page })}
                src={`/library/${encodeURIComponent(documentId)}/preview/${page}`}
                onLoad={(event) => rememberImageRatio(event.currentTarget)}
                onError={() => setFailed(true)} />
            </div>
          )}
        </div>
      </div>
      {pageCount > previewCount && (
        <p className="text-muted text-[13px] font-semibold">
          {t("previewLimit", { preview: previewCount, total: pageCount })}{" "}
          <a href="#library-download" className="text-primary font-extrabold underline underline-offset-2">
            {t("previewDownloadMore")}
          </a>
        </p>
      )}
    </div>
  );
}
