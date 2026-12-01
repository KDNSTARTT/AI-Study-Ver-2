// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CoursesPage from "./page";
import CourseDetailPage from "./[id]/page";
import DashboardPage from "../page";
import type { Course } from "@/lib/types";
import { D1Client } from "@/lib/cloudflare/d1-client";
import { createD1DataProvider } from "@/lib/cloudflare/provider";
import { createTestDb, sqliteTransport } from "@/lib/cloudflare/sqlite-testing";
import en from "../../../../messages/en.json";
import viMessages from "../../../../messages/vi.json";

const { getCourses, getCourse, createCourseAction, saveMilestone, deleteMilestone, refresh, request } = vi.hoisted(() => ({
  getCourses: vi.fn(),
  getCourse: vi.fn(),
  createCourseAction: vi.fn(),
  saveMilestone: vi.fn(),
  deleteMilestone: vi.fn(),
  refresh: vi.fn(),
  request: { locale: "vi" as "vi" | "en" },
}));

const catalogs = { vi: viMessages, en };
const dataProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data-provider", () => ({ getDataProvider: dataProvider }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "courses" | "common" | "materials" | "dashboard") =>
    createTranslator({ locale: request.locale, messages: catalogs[request.locale], namespace }),
  getLocale: async () => request.locale,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }), notFound: vi.fn() }));
vi.mock("@/lib/session-profile", () => ({
  getSessionProvider: () => dataProvider() ?? ({
    getCourses,
    getCourse,
    getMaterialAnalyses: async () => [],
    getLinkedLessonIds: async () => ({}),
  }),
  getSessionProfile: async () => ({ displayName: "Test account" }),
}));
vi.mock("@/components/dashboard/deadline-list", () => ({ default: () => null }));
vi.mock("@/components/dashboard/today-focus", () => ({ default: () => null }));
vi.mock("@/components/dashboard/schedule-refresh", () => ({ default: () => null }));
vi.mock("@/components/dashboard/progress-ring", () => ({ default: () => null }));
vi.mock("@/components/dashboard/streak-card", () => ({ default: () => null }));
vi.mock("@/components/dashboard/study-chart", () => ({ default: () => null }));
vi.mock("@/lib/actions/courses", () => ({ createCourseAction }));
vi.mock("@/lib/actions/course-milestones", () => ({
  saveCourseMilestoneAction: saveMilestone,
  deleteCourseMilestoneAction: deleteMilestone,
}));
vi.mock("@/components/materials/paste-text-dialog", () => ({ default: () => null }));
vi.mock("@/components/materials/upload-material-dialog", () => ({ default: () => null }));

const course: Course = {
  id: "new-course",
  name: "New course",
  color: "primary",
  goal: "",
  milestones: [],
  description: "",
};

Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
  configurable: true,
  value(this: HTMLDialogElement) { this.open = true; },
});
Object.defineProperty(HTMLDialogElement.prototype, "close", {
  configurable: true,
  value(this: HTMLDialogElement) { this.open = false; },
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each(["vi", "en"] as const)("CoursesPage (%s)", (locale) => {
  const messages = catalogs[locale];

  function localized(page: React.ReactNode) {
    return <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Ho_Chi_Minh">{page}</NextIntlClientProvider>;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    dataProvider.mockReset();
    request.locale = locale;
  });

  it("persists courses created from both pages through the real action and provider", async () => {
    const db = createTestDb();
    try {
      // Each page load gets a new provider, reading the same SQLite database.
      const client = new D1Client({ accountId: "test", databaseId: "test", apiToken: "test" }, sqliteTransport(db));
      dataProvider.mockImplementation(() => createD1DataProvider({
        client,
        resolveUser: async () => ({ userId: "student", displayName: "Test account" }),
      }));
      const actual = await vi.importActual<typeof import("@/lib/actions/courses")>("@/lib/actions/courses");
      createCourseAction.mockImplementation(actual.createCourseAction);
      const label = messages.dashboard.createCourse;
      const fill = (scope: typeof screen | ReturnType<typeof within>, name: string) => {
        fireEvent.change(scope.getByLabelText(messages.dashboard.fieldName), { target: { value: name } });
        fireEvent.click(scope.getByRole("button", { name: label }));
      };

      const dashboard = render(localized(await DashboardPage()));
      fill(screen, "From Dashboard");
      await screen.findByText(messages.dashboard.courseCreated);
      dashboard.unmount();

      const listing = render(localized(await CoursesPage()));
      expect(screen.getByRole("link", { name: /From Dashboard/ })).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: label }));
      fill(within(screen.getByRole("dialog")), "From Courses");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      listing.unmount();

      render(localized(await CoursesPage()));
      for (const name of [/From Dashboard/, /From Courses/]) {
        expect(within(screen.getByRole("link", { name })).getByText(messages.courses.noSchedule)).toBeDefined();
      }
    } finally {
      db.close();
    }
  });

  it("creates an unscheduled course from the empty state and shows it on reload", async () => {
    getCourses.mockResolvedValue([]);
    createCourseAction.mockResolvedValue({ ok: true });
    const { rerender } = render(localized(await CoursesPage()));

    expect(screen.getByText(messages.courses.emptyCourses)).toBeDefined();
    const createLabel = messages.dashboard.createCourse;
    fireEvent.click(screen.getByRole("button", { name: createLabel }));
    const dialog = within(screen.getByRole("dialog"));
    const submit = dialog.getByRole<HTMLButtonElement>("button", { name: createLabel });
    expect(submit.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(messages.dashboard.fieldName), { target: { value: course.name } });
    fireEvent.click(submit);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(createCourseAction).toHaveBeenCalledWith({
      name: course.name, goal: "", color: "primary", examDate: "",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    getCourses.mockResolvedValue([course]);
    rerender(localized(await CoursesPage()));
    expect(within(screen.getByRole("link", { name: /New course/ })).getByText(messages.courses.noSchedule)).toBeDefined();
    expect(screen.getByRole("button", { name: createLabel })).toBeDefined();
  });

  it("shows the same unscheduled state in course detail", async () => {
    getCourse.mockResolvedValue({ course, materials: [], lessons: [], accuracyPct: null, dueCards: 0 });
    render(localized(await CourseDetailPage({ params: Promise.resolve({ id: course.id }) })));
    expect(screen.getByText(messages.courses.noSchedule)).toBeDefined();
  });

  it("submits local times as UTC and can edit or delete a listed milestone", async () => {
    saveMilestone.mockResolvedValue({ ok: true });
    deleteMilestone.mockResolvedValue({ ok: true });
    const dueAt = new Date(2026, 11, 4, 9, 30).toISOString();
    getCourse.mockResolvedValue({
      course: { ...course, milestones: [{ id: "midterm", name: "Midterm", dueAt }] },
      materials: [], lessons: [], accuracyPct: null, dueCards: 0,
    });
    render(localized(await CourseDetailPage({ params: Promise.resolve({ id: course.id }) })));
    const labels = messages.courses;
    const dialog = () => within(screen.getByRole("dialog"));
    const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const change = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
    const submit = () => fireEvent.click(dialog().getByRole("button", { name: labels.saveMilestone }));

    fireEvent.click(screen.getByRole("button", { name: labels.addMilestone }));
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: labels.saveMilestone }).disabled).toBe(true);
    change(labels.milestoneName, "Checkpoint");
    change(labels.milestoneDate, "2026-12-04");
    change(labels.milestoneTime, "09:30");
    submit();
    await closed();
    expect(saveMilestone).toHaveBeenLastCalledWith(course.id, undefined, { name: "Checkpoint", dueAt });

    fireEvent.click(screen.getByRole("button", { name: labels.editMilestone }));
    change(labels.milestoneName, "Updated");
    submit();
    await closed();
    expect(saveMilestone).toHaveBeenLastCalledWith(course.id, "midterm", { name: "Updated", dueAt });

    fireEvent.click(screen.getByRole("button", { name: labels.deleteMilestone }));
    expect(dialog().getByText(/Midterm/)).toBeDefined();
    fireEvent.click(dialog().getByRole("button", { name: labels.deleteMilestone }));
    await closed();
    expect(deleteMilestone).toHaveBeenCalledWith(course.id, "midterm");
  });

  it("moves to the next milestone on return to a backgrounded tab, then completes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-26T08:00:00Z"));
    getCourses.mockResolvedValue([{
      ...course,
      milestones: [
        { id: "first", name: "First checkpoint", dueAt: "2026-11-26T09:00:00.000Z" },
        { id: "second", name: "Second checkpoint", dueAt: "2026-11-26T10:00:00.000Z" },
      ],
    }]);
    render(localized(await CoursesPage()));
    expect(screen.getByText("First checkpoint")).toBeDefined();

    vi.setSystemTime(new Date("2026-11-26T09:30:00Z"));
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByText("Second checkpoint")).toBeDefined();

    act(() => vi.advanceTimersByTime(30 * 60 * 1000));
    expect(screen.getByText(messages.courses.milestoneCompleted)).toBeDefined();
  });
});
