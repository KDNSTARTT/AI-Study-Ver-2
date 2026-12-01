"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { watchSchedule } from "@/components/courses/schedule-clock";
import { COURSE_TIME_ZONE_COOKIE, courseTimeZone, nextScheduleChange } from "@/lib/milestones";

export default function ScheduleRefresh({
  nextDueAt, timeZone, renderedAt,
}: {
  nextDueAt?: string;
  timeZone: string;
  renderedAt: number;
}) {
  const router = useRouter();
  useEffect(() => {
    let refreshing = false;
    return watchSchedule(() => {
      if (refreshing) return;
      const localZone = courseTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (localZone !== timeZone) {
        document.cookie = `${COURSE_TIME_ZONE_COOKIE}=${localZone}; Path=/; Max-Age=31536000; SameSite=Lax`;
        refreshing = true;
        router.refresh();
        return;
      }
      if (!nextDueAt) return;
      const next = nextScheduleChange(nextDueAt, new Date(renderedAt), localZone);
      if (Date.now() < next) return next;
      refreshing = true;
      router.refresh();
    });
  }, [nextDueAt, timeZone, renderedAt, router]);
  return null;
}
