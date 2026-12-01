"use client";

import { useEffect, useState } from "react";
import { DEFAULT_COURSE_TIME_ZONE, nextScheduleChange, upcomingMilestone } from "@/lib/milestones";
import type { CourseMilestone } from "@/lib/types";

export function watchSchedule(change: () => number | undefined) {
  let timeout: ReturnType<typeof setTimeout>;
  function refresh() {
    clearTimeout(timeout);
    const next = change();
    if (next !== undefined) timeout = setTimeout(refresh, Math.max(0, next - Date.now()));
  }
  function onVisibility() {
    if (document.visibilityState === "visible") refresh();
  }
  timeout = setTimeout(refresh, 0);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    clearTimeout(timeout);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

export function useScheduleClock(milestones: readonly CourseMilestone[], renderedAt: number) {
  const [clock, setClock] = useState({ now: renderedAt, timeZone: DEFAULT_COURSE_TIME_ZONE });
  useEffect(() => {
    if (!milestones.length) return;
    return watchSchedule(() => {
      const now = new Date();
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      setClock({ now: now.getTime(), timeZone });
      const next = upcomingMilestone(milestones, now);
      return next && nextScheduleChange(next.dueAt, now, timeZone);
    });
  }, [milestones]);
  return { now: new Date(clock.now), timeZone: clock.timeZone };
}
