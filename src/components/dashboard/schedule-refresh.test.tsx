// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ScheduleRefresh from "./schedule-refresh";
import { courseTimeZone } from "@/lib/milestones";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("refreshes once on foregrounding a Dashboard that missed its milestone", () => {
  vi.useFakeTimers();
  const start = new Date("2026-12-01T01:00:00Z");
  vi.setSystemTime(start);
  const timeZone = courseTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  render(<ScheduleRefresh nextDueAt="2026-12-01T02:00:00.000Z" timeZone={timeZone} renderedAt={start.getTime()} />);
  act(() => vi.advanceTimersByTime(1));
  expect(router.refresh).not.toHaveBeenCalled();

  vi.setSystemTime(new Date("2026-12-01T02:30:00Z"));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(router.refresh).toHaveBeenCalledOnce();
});
