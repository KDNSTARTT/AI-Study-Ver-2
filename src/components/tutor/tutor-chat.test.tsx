// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, sendTutorMessageAction, renameTutorConversationAction, setTutorConversationArchivedAction, deleteTutorConversationAction } =
  vi.hoisted(() => ({
    refresh: vi.fn(),
    sendTutorMessageAction: vi.fn(),
    renameTutorConversationAction: vi.fn(),
    setTutorConversationArchivedAction: vi.fn(),
    deleteTutorConversationAction: vi.fn(),
  }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { page: number }) =>
    key === "sourcePage" ? `page ${values?.page}` : key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/lib/actions/tutor", () => ({
  sendTutorMessageAction,
  renameTutorConversationAction,
  setTutorConversationArchivedAction,
  deleteTutorConversationAction,
}));

import TutorChat from "./tutor-chat";
import type { TutorConversationList } from "@/lib/types";

const COURSES = [
  { id: "c1", name: "Giải tích 2" },
  { id: "c2", name: "Xác suất thống kê" },
];

const CONVERSATIONS: TutorConversationList = {
  active: [
    {
      id: "conv-1",
      courseId: "c1",
      title: "Hội thoại một",
      messages: [
        { role: "user", content: "câu 1", at: "2026-10-11T01:00:00.000Z" },
        {
          role: "assistant", content: "trả lời 1", at: "2026-10-11T01:00:01.000Z",
          sources: [{ materialId: "pdf", materialName: "Course slides", page: 4 },
            { materialId: "legacy", materialName: "Legacy notes", page: null }],
        },
      ],
      archivedAt: null,
      createdAt: "2026-10-11T01:00:00.000Z",
      updatedAt: "2026-10-11T01:00:01.000Z",
    },
    {
      id: "conv-2",
      courseId: "c2",
      title: "Hội thoại hai",
      messages: [],
      archivedAt: null,
      createdAt: "2026-10-11T02:00:00.000Z",
      updatedAt: "2026-10-11T02:00:00.000Z",
    },
  ],
  archived: [
    {
      id: "conv-3",
      courseId: null,
      title: "Hội thoại lưu trữ",
      messages: [{ role: "user", content: "câu đã lưu trữ", at: "2026-10-10T00:00:00.000Z" }],
      archivedAt: "2026-10-10T00:00:00.000Z",
      createdAt: "2026-10-10T00:00:00.000Z",
      updatedAt: "2026-10-10T00:00:00.000Z",
    },
  ],
};

// jsdom lacks HTMLDialogElement.showModal and Element.scrollTo: the delete
// confirm renders a <dialog> and the chat scrolls its list after every send.
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value: vi.fn(), configurable: true });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { value: vi.fn(), configurable: true });
  Object.defineProperty(Element.prototype, "scrollTo", { value: vi.fn(), configurable: true });
});

describe("TutorChat conversation history", () => {
  it("keeps deleted-course history readable even when there are no courses left", () => {
    const archived = [{ ...CONVERSATIONS.archived[0], readOnly: true }];
    render(<TutorChat courses={[]} conversations={{ active: [], archived }} />);
    fireEvent.click(screen.getByRole("tab", { name: "tabArchive" }));
    fireEvent.click(screen.getByRole("button", { name: archived[0].title }));
    expect(screen.getByText(archived[0].messages[0].content)).toBeDefined();
    expect(screen.getByText("readOnly")).toBeDefined();
    expect(screen.queryByRole("button", { name: "send" })).toBeNull();
  });

  afterEach(cleanup);

  beforeEach(() => {
    refresh.mockClear();
    sendTutorMessageAction.mockReset();
    renameTutorConversationAction.mockReset();
    setTutorConversationArchivedAction.mockReset();
    deleteTutorConversationAction.mockReset();
  });

  const rowOf = (title: string) =>
    within(screen.getByRole("button", { name: title }).closest("li") as HTMLElement);

  it("lists active conversations and shows the archived ones only under the archive tab", () => {
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    expect(screen.getByRole("button", { name: "Hội thoại một" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hội thoại hai" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hội thoại lưu trữ" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "tabArchive" }));

    expect(screen.getByRole("button", { name: "Hội thoại lưu trữ" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hội thoại một" })).toBeNull();
  });

  it("loads a conversation's messages into the chat when clicked", () => {
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(screen.getByRole("button", { name: "Hội thoại một" }));

    expect(screen.getByText("câu 1")).toBeTruthy();
    expect(screen.getByText("trả lời 1")).toBeTruthy();
    const sources = screen.getAllByRole("listitem").filter((item) => item.parentElement?.tagName === "OL");
    expect(sources.map((item) => item.textContent)).toEqual(["Course slides (page 4)", "Legacy notes"]);
    // the suggestion chips belong to the fresh state, not a loaded conversation
    expect(screen.queryByText("suggest1")).toBeNull();
  });

  it("starts a fresh conversation from the new-conversation button", () => {
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(screen.getByRole("button", { name: "Hội thoại một" }));
    expect(screen.getByText("câu 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "newConversation" }));

    expect(screen.queryByText("câu 1")).toBeNull();
    expect(screen.getByText("suggest1")).toBeTruthy();
  });

  it("sends with the active conversation id so the turn appends to it", async () => {
    sendTutorMessageAction.mockResolvedValue({ ok: true, reply: "trả lời mới", conversationId: "conv-1" });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(screen.getByRole("button", { name: "Hội thoại một" }));
    fireEvent.change(screen.getByPlaceholderText("placeholder"), { target: { value: "câu hỏi tiếp" } });
    fireEvent.click(screen.getByRole("button", { name: "send" }));

    await waitFor(() =>
      expect(sendTutorMessageAction).toHaveBeenCalledWith(
        expect.objectContaining({ conversationId: "conv-1", message: "câu hỏi tiếp" }),
      ),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the evidence notice before an unsupported answer", async () => {
    sendTutorMessageAction.mockResolvedValue({ ok: true, reply: "general answer", noEvidence: true, conversationId: "conv-1" });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);
    fireEvent.change(screen.getByPlaceholderText("placeholder"), { target: { value: "unsupported question" } });
    fireEvent.click(screen.getByRole("button", { name: "send" }));

    const reply = await screen.findByText("general answer");
    expect(reply.previousElementSibling?.textContent).toBe("noEvidence");
    expect(screen.queryByText("sources")).toBeNull();
  });

  it("sends without a conversation id in the fresh state (the server creates one)", async () => {
    sendTutorMessageAction.mockResolvedValue({ ok: true, reply: "trả lời mới", conversationId: "conv-9" });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.change(screen.getByPlaceholderText("placeholder"), { target: { value: "câu đầu tiên" } });
    fireEvent.click(screen.getByRole("button", { name: "send" }));

    await waitFor(() =>
      expect(sendTutorMessageAction).toHaveBeenCalledWith(
        expect.objectContaining({ conversationId: undefined, message: "câu đầu tiên" }),
      ),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("renames a conversation inline through the server action", async () => {
    renameTutorConversationAction.mockResolvedValue({ ok: true });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(rowOf("Hội thoại một").getByRole("button", { name: "rename" }));
    const input = screen.getByPlaceholderText("renamePlaceholder") as HTMLInputElement;
    expect(input.value).toBe("Hội thoại một");
    fireEvent.change(input, { target: { value: "  Tên mới  " } });
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() =>
      expect(renameTutorConversationAction).toHaveBeenCalledWith("conv-1", "Tên mới"),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("archives a conversation through the server action", async () => {
    setTutorConversationArchivedAction.mockResolvedValue({ ok: true });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(rowOf("Hội thoại một").getByRole("button", { name: "archive" }));

    await waitFor(() =>
      expect(setTutorConversationArchivedAction).toHaveBeenCalledWith("conv-1", true),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("deletes a conversation after the confirm dialog", async () => {
    deleteTutorConversationAction.mockResolvedValue({ ok: true });
    render(<TutorChat courses={COURSES} conversations={CONVERSATIONS} />);

    fireEvent.click(rowOf("Hội thoại một").getByRole("button", { name: "delete" }));

    const dialog = document.querySelector("dialog");
    expect(dialog).toBeTruthy();
    const dialogEl = dialog as HTMLDialogElement;
    expect(within(dialogEl).getByText("deleteConfirmTitle")).toBeTruthy();

    // the stubbed showModal never sets the open attribute, so the dialog's
    // contents count as hidden for role queries
    fireEvent.click(within(dialogEl).getByRole("button", { name: "delete", hidden: true }));

    await waitFor(() => expect(deleteTutorConversationAction).toHaveBeenCalledWith("conv-1"));
    expect(refresh).toHaveBeenCalled();
  });
});
