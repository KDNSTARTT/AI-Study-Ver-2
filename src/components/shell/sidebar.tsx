"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ComponentType } from "react";
import {
  ArrowsClockwise,
  BookOpenText,
  Books,
  CalendarCheck,
  Cards,
  ChartLineUp,
  Files,
  Flame,
  GraduationCap,
  GameController,
  HouseSimple,
  ListChecks,
  Chats,
  Stack,
} from "@phosphor-icons/react/dist/ssr";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { activeNavHref } from "@/lib/nav";

type NavIcon = ComponentType<{
  size?: number;
  weight?: "light" | "fill";
  className?: string;
}>;

type NavItem = { href: string; labelKey: string; Icon: NavIcon };

export interface SidebarSummary {
  streak: number;
  dueCards: number;
  openTasks: number;
}

const STUDY_ITEMS: NavItem[] = [
  { href: "/", labelKey: "dashboard", Icon: HouseSimple },
  { href: "/courses", labelKey: "courses", Icon: Books },
  { href: "/materials", labelKey: "materials", Icon: Files },
  { href: "/lessons", labelKey: "lessons", Icon: BookOpenText },
  { href: "/library", labelKey: "library", Icon: Stack },
  { href: "/review/flashcards", labelKey: "flashcards", Icon: Cards },
  { href: "/review", labelKey: "review", Icon: ArrowsClockwise },
  { href: "/tutor", labelKey: "tutor", Icon: Chats },
  { href: "/minigames", labelKey: "minigames", Icon: GameController },
];

const TRACKING_ITEMS: NavItem[] = [
  { href: "/plan", labelKey: "plan", Icon: CalendarCheck },
  { href: "/tasks", labelKey: "tasks", Icon: ListChecks },
  { href: "/progress", labelKey: "progress", Icon: ChartLineUp },
];

const WIDTH_KEY = "ai-study-sidebar-width";
const WIDTH_EVENT = "ai-study-sidebar-width-changed";
const WIDTH_DEFAULT = 236;
const WIDTH_MIN = 220;
const WIDTH_MAX = 340;

function clampWidth(value: number): number {
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, value));
}

// Width lives in localStorage behind useSyncExternalStore: SSR renders the
// default (no hydration mismatch), drags update an in-memory override that is
// committed to localStorage when the drag ends.
let pendingWidth: number | null = null;

function readStoredWidth(): number {
  const stored = Number(window.localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(stored) && stored > 0 ? clampWidth(stored) : WIDTH_DEFAULT;
}

function getWidthSnapshot(): number {
  return pendingWidth ?? readStoredWidth();
}

function subscribeToWidth(onChange: () => void): () => void {
  window.addEventListener(WIDTH_EVENT, onChange);
  return () => window.removeEventListener(WIDTH_EVENT, onChange);
}

function setPendingWidth(value: number) {
  pendingWidth = clampWidth(value);
  window.dispatchEvent(new Event(WIDTH_EVENT));
}

function commitWidth() {
  if (pendingWidth !== null) {
    window.localStorage.setItem(WIDTH_KEY, String(pendingWidth));
  }
  pendingWidth = null;
  window.dispatchEvent(new Event(WIDTH_EVENT));
}

function resetWidth() {
  pendingWidth = null;
  window.localStorage.removeItem(WIDTH_KEY);
  window.dispatchEvent(new Event(WIDTH_EVENT));
}

function NavGroup({
  label,
  items,
  labelPrefix,
  activeHref,
  hrefOverrides,
}: {
  label: string;
  items: NavItem[];
  labelPrefix: string;
  activeHref: string | null;
  /** Base href → rendered href, e.g. carrying the Mini games course scope. */
  hrefOverrides?: Record<string, string>;
}) {
  const t = useTranslations("nav");
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-muted px-3 text-[10.5px] font-extrabold uppercase tracking-[1.1px]">
        {label}
      </div>
      {items.map(({ href, labelKey, Icon }) => {
        const active = href === activeHref;
        return (
          <Link
            key={`${labelPrefix}-${href}`}
            href={hrefOverrides?.[href] ?? href}
            aria-current={active ? "page" : undefined}
            className={`flex cursor-pointer items-center gap-[11px] rounded-[var(--r-btn)] px-3 py-[9px] text-[13.5px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3.5px] focus-visible:ring-primary-soft ${
              active
                ? "bg-primary-soft text-primary font-extrabold"
                : "text-ink-2 hover:bg-surface hover:text-ink"
            }`}
          >
            <Icon
              size={19}
              weight={active ? "fill" : "light"}
              className={active ? "text-primary" : "text-muted"}
            />
            {t(labelKey)}
          </Link>
        );
      })}
    </div>
  );
}

function TodayCard({ summary }: { summary: SidebarSummary }) {
  const t = useTranslations("sidebar");
  const linkRow =
    "hover:bg-surface focus-visible:ring-primary-soft -mx-1.5 flex cursor-pointer items-center gap-2 rounded-[var(--r-btn)] px-1.5 py-1 text-[13px] font-bold text-ink-2 transition-colors duration-150 hover:text-ink focus-visible:outline-none focus-visible:ring-[3.5px]";

  return (
    <div className="bg-surface-2 rounded-[var(--r-core)] p-3 shadow-[inset_0_-2px_0_rgba(42,33,25,0.05),inset_0_1px_0_rgba(255,255,255,0.8)]">
      <div className="text-muted px-0.5 text-[10.5px] font-extrabold uppercase tracking-[1.1px]">
        {t("todayTitle")}
      </div>
      <div className="mt-1.5 flex flex-col gap-0.5">
        <span className="text-red flex items-center gap-2 px-0.5 text-[13px] font-extrabold">
          <Flame size={15} weight="fill" aria-hidden />
          {t("streakDays", { count: summary.streak })}
        </span>
        <Link href="/review/flashcards" className={linkRow}>
          <Cards size={15} className="text-muted" aria-hidden />
          {t("dueCards", { count: summary.dueCards })}
        </Link>
        <Link href="/tasks" className={linkRow}>
          <ListChecks size={15} className="text-muted" aria-hidden />
          {t("openTasks", { count: summary.openTasks })}
        </Link>
      </div>
    </div>
  );
}

export default function Sidebar({
  name,
  summary,
}: {
  name: string;
  summary: SidebarSummary;
}) {
  const t = useTranslations("nav");
  const tSidebar = useTranslations("sidebar");
  const tShell = useTranslations("shell");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeHref = activeNavHref(pathname, [...STUDY_ITEMS, ...TRACKING_ITEMS].map((i) => i.href));
  // Returning to Mini games from inside the games keeps the chosen course
  // scope; from anywhere else the hub opens with its default (All courses).
  const minigamesHref = pathname.startsWith("/minigames")
    ? (() => {
        const course = searchParams.get("course");
        return course ? `/minigames?course=${encodeURIComponent(course)}` : "/minigames";
      })()
    : "/minigames";
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const width = useSyncExternalStore(subscribeToWidth, getWidthSnapshot, () => WIDTH_DEFAULT);
  const [dragging, setDragging] = useState(false);
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (!dragging) return;
    function onMove(event: PointerEvent) {
      if (!dragState.current) return;
      setPendingWidth(dragState.current.startWidth + (event.clientX - dragState.current.startX));
    }
    function onUp() {
      dragState.current = null;
      setDragging(false);
      commitWidth();
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragging]);

  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("select-none");
    document.body.style.cursor = "col-resize";
    return () => {
      document.body.classList.remove("select-none");
      document.body.style.cursor = "";
    };
  }, [dragging]);

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    dragState.current = { startX: event.clientX, startWidth: width };
    setDragging(true);
  }

  return (
    <aside
      className="border-border relative sticky top-0 flex h-screen shrink-0 flex-col gap-4 border-r px-4 py-5"
      style={{ width }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={tSidebar("resizeHandle")}
        aria-valuenow={width}
        aria-valuemin={WIDTH_MIN}
        aria-valuemax={WIDTH_MAX}
        tabIndex={0}
        title={tSidebar("resizeReset")}
        onPointerDown={startDrag}
        onDoubleClick={resetWidth}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setPendingWidth(width - 16);
          if (e.key === "ArrowRight") setPendingWidth(width + 16);
        }}
        className="group absolute -right-[5px] top-0 z-10 h-full w-[9px] cursor-col-resize touch-none focus-visible:outline-none"
      >
        <span
          className={`absolute left-1/2 top-1/2 h-14 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-150 ${
            dragging ? "bg-primary" : "bg-transparent group-hover:bg-border group-focus-visible:bg-border"
          }`}
        />
      </div>

      <Link
        href="/"
        className="focus-visible:ring-primary-soft flex cursor-pointer items-center gap-2.5 rounded-[var(--r-btn)] px-1 py-1 focus-visible:outline-none focus-visible:ring-[3.5px]"
      >
        <span className="bg-primary shadow-[var(--shadow-clay)] flex size-9 items-center justify-center rounded-[var(--r-btn)]">
          <GraduationCap size={20} weight="fill" className="text-white" />
        </span>
        <span className="font-display text-ink truncate text-[17px] font-extrabold">
          {tCommon("appName")}
        </span>
      </Link>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-5 overflow-y-auto">
        <NavGroup
          label={t("groupStudy")}
          items={STUDY_ITEMS}
          labelPrefix="study"
          activeHref={activeHref}
          hrefOverrides={{ "/minigames": minigamesHref }}
        />
        <NavGroup
          label={t("groupTracking")}
          items={TRACKING_ITEMS}
          labelPrefix="tracking"
          activeHref={activeHref}
        />
      </nav>

      <TodayCard summary={summary} />

      <div className="border-border flex items-center gap-2.5 border-t pt-3">
        <span className="bg-primary-soft text-primary font-display flex size-9 items-center justify-center rounded-full text-[13px] font-bold">
          {initials}
        </span>
        <span className="min-w-0">
          <span className="text-ink block truncate text-[13.5px] font-bold">{name}</span>
          <span className="text-muted block text-[11.5px]">{tShell("userRole")}</span>
        </span>
      </div>
    </aside>
  );
}
