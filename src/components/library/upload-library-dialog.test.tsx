// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { uploadLibraryDocumentAction, refresh } = vi.hoisted(() => ({
  uploadLibraryDocumentAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/lib/actions/library", () => ({
  uploadLibraryDocumentAction,
}));

import UploadLibraryDialog from "./upload-library-dialog";

const SCHOOLS = [{ id: "s1", name: "Trường A", shortName: "TA" }];
const SUBJECTS = [{ id: "sub1", name: "Giải tích" }];

// jsdom lacks HTMLDialogElement.showModal (the tutor-chat test precedent); the
// stub never sets the open attribute, so the dialog's contents count as hidden
// for role queries — everything inside queries `within(dialogEl)`.
Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value: vi.fn(), configurable: true });
Object.defineProperty(HTMLDialogElement.prototype, "close", { value: vi.fn(), configurable: true });

function dialogEl(): HTMLElement {
  const dialog = document.querySelector("dialog");
  expect(dialog).toBeTruthy();
  return dialog as unknown as HTMLElement;
}

function openDialog() {
  render(<UploadLibraryDialog schools={SCHOOLS} subjects={SUBJECTS} triggerLabel="uploadCta" triggerClassName="" />);
  fireEvent.click(screen.getByRole("button", { name: "uploadCta" }));
  return within(dialogEl());
}

function pickFile(name: string, size = 10) {
  const file = new File(["nội dung"], name, { type: "text/plain" });
  if (size !== 10) Object.defineProperty(file, "size", { value: size });
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

function fillCatalog(dialog: ReturnType<typeof within>) {
  fireEvent.focus(dialog.getByLabelText("searchSchool"));
  fireEvent.click(dialog.getByRole("option", { name: "Trường A", hidden: true }));
  fireEvent.focus(dialog.getByLabelText("searchSubject"));
  fireEvent.click(dialog.getByRole("option", { name: "Giải tích", hidden: true }));
}

beforeEach(() => {
  uploadLibraryDocumentAction.mockReset();
  refresh.mockClear();
});

afterEach(cleanup);

describe("UploadLibraryDialog", () => {
  it("suggests schools in a combobox under the search box, by their full name", () => {
    const dialog = openDialog();

    fireEvent.focus(dialog.getByLabelText("searchSchool"));
    const options = dialog.getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    expect(options).toEqual(["filterAll", "Trường A"]);
    expect(options.join(" ")).not.toContain("TA");
  });

  it("clears the subject box when a school pick resets the subject", () => {
    const dialog = openDialog();

    // The subject is picked first, then the school changes: the dialog resets
    // the subject in its own state, so the subject input must follow it.
    fireEvent.focus(dialog.getByLabelText("searchSubject"));
    fireEvent.click(dialog.getByRole("option", { name: "Giải tích", hidden: true }));
    expect((dialog.getByLabelText("searchSubject") as HTMLInputElement).value).toBe("Giải tích");

    fireEvent.focus(dialog.getByLabelText("searchSchool"));
    fireEvent.click(dialog.getByRole("option", { name: "Trường A", hidden: true }));
    expect((dialog.getByLabelText("searchSubject") as HTMLInputElement).value).toBe("");
  });

  it("keeps the submit disabled until a file is picked", () => {
    const dialog = openDialog();

    expect((dialog.getByRole("button", { name: "uploadSubmit", hidden: true }) as HTMLButtonElement).disabled).toBe(true);
    pickFile("tai-lieu.txt");
    expect((dialog.getByRole("button", { name: "uploadSubmit", hidden: true }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("rejects an oversized pick client-side without calling the action", () => {
    const dialog = openDialog();
    pickFile("big.pdf", 21 * 1024 * 1024);

    expect(dialog.getByText("errFileTooLarge")).toBeTruthy();
    expect((dialog.getByRole("button", { name: "uploadSubmit", hidden: true }) as HTMLButtonElement).disabled).toBe(true);
    expect(uploadLibraryDocumentAction).not.toHaveBeenCalled();
  });

  it("sends the form and shows the XP success note", async () => {
    uploadLibraryDocumentAction.mockResolvedValue({ ok: true, id: "doc-new", xpAwarded: true, suggestedSubject: "Giải tích" });
    const dialog = openDialog();
    pickFile("tai-lieu.txt");
    fillCatalog(dialog);
    fireEvent.click(dialog.getByRole("button", { name: "uploadSubmit", hidden: true }));

    await waitFor(() => expect(uploadLibraryDocumentAction).toHaveBeenCalledTimes(1));
    const formData = uploadLibraryDocumentAction.mock.calls[0][0] as FormData;
    expect(formData.get("schoolId")).toBe("s1");
    expect(formData.get("subjectId")).toBe("sub1");
    expect(formData.get("file")).toBeTruthy();
    await waitFor(() => expect(dialog.getByText("uploadDone")).toBeTruthy());
    expect(dialog.getByText("xpAwarded")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the not-awarded note when the daily XP cap already ran out", async () => {
    uploadLibraryDocumentAction.mockResolvedValue({ ok: true, id: "doc-new", xpAwarded: false, suggestedSubject: "Giải tích" });
    const dialog = openDialog();
    pickFile("tai-lieu.txt");
    fillCatalog(dialog);
    fireEvent.click(dialog.getByRole("button", { name: "uploadSubmit", hidden: true }));

    await waitFor(() => expect(dialog.getByText("xpNotAwarded")).toBeTruthy());
  });

  it("renders the AI reject reason and the suggested subject, storing nothing", async () => {
    uploadLibraryDocumentAction.mockResolvedValue({
      ok: false,
      error: "aiRejected",
      aiReason: "Văn bản chỉ chứa quảng cáo.",
      suggestedSubject: "Marketing",
    });
    const dialog = openDialog();
    pickFile("tai-lieu.txt");
    fillCatalog(dialog);
    fireEvent.click(dialog.getByRole("button", { name: "uploadSubmit", hidden: true }));

    await waitFor(() => expect(dialog.getByText("aiRejectedTitle")).toBeTruthy());
    const alert = dialog.getByRole("alert", { hidden: true });
    expect(alert.textContent).toContain("Văn bản chỉ chứa quảng cáo.");
    expect(alert.textContent).toContain("Marketing");
  });

  it("maps a deterministic gate error to its catalog message", async () => {
    uploadLibraryDocumentAction.mockResolvedValue({ ok: false, error: "duplicate" });
    const dialog = openDialog();
    pickFile("tai-lieu.txt");
    fillCatalog(dialog);
    fireEvent.click(dialog.getByRole("button", { name: "uploadSubmit", hidden: true }));

    await waitFor(() => expect(dialog.getByText("errDuplicate")).toBeTruthy());
  });
});
