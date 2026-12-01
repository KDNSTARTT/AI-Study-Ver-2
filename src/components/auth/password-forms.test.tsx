// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { replace, refresh, requestPasswordResetAction, resetPasswordAction, requestPasswordChangeAction } = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  requestPasswordResetAction: vi.fn(),
  resetPasswordAction: vi.fn(),
  requestPasswordChangeAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
  useSearchParams: () => new URLSearchParams("token=test-token"),
}));

vi.mock("@/lib/actions/auth", () => ({
  requestPasswordResetAction,
  resetPasswordAction,
  requestPasswordChangeAction,
}));

import ForgotPasswordForm from "./forgot-password-form";
import ResetPasswordForm from "./reset-password-form";
import ChangePasswordForm from "./change-password-form";

beforeEach(() => {
  replace.mockClear();
  refresh.mockClear();
  requestPasswordResetAction.mockReset();
  resetPasswordAction.mockReset();
  requestPasswordChangeAction.mockReset();
});

afterEach(cleanup);

describe("ForgotPasswordForm", () => {
  it("sends the reset request and shows the anti-enumeration success panel", async () => {
    requestPasswordResetAction.mockResolvedValue({ ok: true });
    render(<ForgotPasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "student@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "forgotSubmit" }));

    await waitFor(() =>
      expect(requestPasswordResetAction).toHaveBeenCalledWith("student@example.com"),
    );
    expect(screen.getByText("forgotSuccess")).toBeDefined();
    expect(replace).not.toHaveBeenCalled();
  });

  it("maps action errors to the alert", async () => {
    requestPasswordResetAction.mockResolvedValue({ ok: false, error: "rate_limited" });
    render(<ForgotPasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "student@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "forgotSubmit" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("rate_limited"));
  });
});

describe("ResetPasswordForm", () => {
  it("resets with the token from the URL and routes into the app", async () => {
    resetPasswordAction.mockResolvedValue({ ok: true });
    render(<ResetPasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldNewPassword"), {
      target: { value: "brand-new-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "resetSubmit" }));

    await waitFor(() =>
      expect(resetPasswordAction).toHaveBeenCalledWith("test-token", "brand-new-password"),
    );
    expect(replace).toHaveBeenCalledWith("/");
    expect(refresh).toHaveBeenCalled();
  });

  it("rejects a too-short password client-side without calling the action", async () => {
    render(<ResetPasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldNewPassword"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "resetSubmit" }));

    expect(resetPasswordAction).not.toHaveBeenCalled();
    expect(screen.getByText("errPasswordShort")).toBeDefined();
  });

  it("maps same_password to the alert", async () => {
    resetPasswordAction.mockResolvedValue({ ok: false, error: "same_password" });
    render(<ResetPasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldNewPassword"), {
      target: { value: "brand-new-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "resetSubmit" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("same_password"));
  });
});

describe("ChangePasswordForm", () => {
  it("submits both passwords to request a code", async () => {
    requestPasswordChangeAction.mockResolvedValue({ ok: true, requestId: "request" });
    render(<ChangePasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldCurrentPassword"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("fieldNewPassword"), {
      target: { value: "next-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "changePasswordSendCode" }));

    await waitFor(() =>
      expect(requestPasswordChangeAction).toHaveBeenCalledWith("current-password", "next-password"),
    );
    expect(await screen.findByLabelText("fieldOtp")).toBeDefined();
  });

  it("maps wrong_current_password to the alert", async () => {
    requestPasswordChangeAction.mockResolvedValue({ ok: false, error: "wrong_current_password" });
    render(<ChangePasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldCurrentPassword"), {
      target: { value: "wrong" },
    });
    fireEvent.change(screen.getByLabelText("fieldNewPassword"), {
      target: { value: "next-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "changePasswordSendCode" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("wrong_current_password"),
    );
  });

  it("rejects a too-short new password client-side", async () => {
    render(<ChangePasswordForm />);

    fireEvent.change(screen.getByLabelText("fieldCurrentPassword"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("fieldNewPassword"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "changePasswordSendCode" }));

    expect(requestPasswordChangeAction).not.toHaveBeenCalled();
    expect(screen.getByText("errPasswordShort")).toBeDefined();
  });
});
