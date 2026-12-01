import { expect, it } from "vitest";
import { mockDataProvider } from "./data";

it("shows progress for the surviving demo courses after deleting a seeded course", async () => {
  const before = (await mockDataProvider.getDashboard()).courseProgress;
  const removed = before[1];
  expect(await mockDataProvider.deleteCourse(removed.courseId)).toBe(true);
  const expected = before.filter(({ courseId }) => courseId !== removed.courseId);
  expect((await mockDataProvider.getDashboard()).courseProgress).toEqual(expected);
  expect((await mockDataProvider.getProgress()).courseMastery).toEqual(expected);
});
