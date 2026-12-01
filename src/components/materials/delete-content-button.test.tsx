// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DeleteContentButton from "./delete-content-button";

const { deleteStudyContentAction, refresh, replace } = vi.hoisted(() => ({
  deleteStudyContentAction: vi.fn(), refresh: vi.fn(), replace: vi.fn(),
}));
vi.mock("@/lib/actions/deletion", () => ({ deleteStudyContentAction }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string, values?: { name: string }) => values ? `${key} ${values.name}` : key }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value(this: HTMLDialogElement) { this.open = true; } });
Object.defineProperty(HTMLDialogElement.prototype, "close", { value(this: HTMLDialogElement) { this.open = false; } });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each(["material", "course"] as const)("names the %s and only deletes after confirmation", async (kind) => {
  deleteStudyContentAction.mockResolvedValue(true);
  render(<DeleteContentButton kind={kind} id="item" name="Calculus" />);
  const trigger = screen.getByRole("button", { name: `delete_${kind}` });
  fireEvent.click(trigger);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(`details_${kind} Calculus`)).toBeDefined();
  fireEvent.click(dialog.getByRole("button", { name: "cancel" }));
  expect(deleteStudyContentAction).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  fireEvent.click(dialog.getByRole("button", { name: "confirm" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(deleteStudyContentAction).toHaveBeenCalledWith(kind, "item");
  if (kind === "course") expect(replace).toHaveBeenCalledWith("/courses");
});
