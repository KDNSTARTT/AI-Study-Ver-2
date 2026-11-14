// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { replace, refresh, verifyOtpAction, resendOtpAction } = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  verifyOtpAction: vi.fn(),
  resendOtpAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => {
    if (key === "verifySubtitle" && values) return `${key}:${values.email}`;
    return key;
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
  useSearchParams: () => new URLSearchParams("email=student@example.com"),
}));

vi.mock("@/lib/actions/auth", () => ({
  verifyOtpAction,
  resendOtpAction,
}));

import VerifyEmailForm from "./verify-email-form";

beforeEach(() => {
  replace.mockClear();
  refresh.mockClear();
  verifyOtpAction.mockReset();
  resendOtpAction.mockReset();
});

afterEach(cleanup);

describe("VerifyEmailForm", () => {
  it("shows the destination email from the URL and verifies the code into the app", async () => {
    verifyOtpAction.mockResolvedValue({ ok: true });
    render(<VerifyEmailForm />);

    expect(screen.getByText("verifySubtitle:student@example.com")).toBeDefined();
    fireEvent.change(screen.getByLabelText("fieldOtp"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "verifySubmit" }));

    await waitFor(() => expect(verifyOtpAction).toHaveBeenCalledWith("student@example.com", "123456"));
    expect(replace).toHaveBeenCalledWith("/");
    expect(refresh).toHaveBeenCalled();
  });

  it("rejects a non-6-digit code client-side", () => {
    render(<VerifyEmailForm />);

    fireEvent.change(screen.getByLabelText("fieldOtp"), { target: { value: "12ab" } });
    fireEvent.click(screen.getByRole("button", { name: "verifySubmit" }));

    expect(verifyOtpAction).not.toHaveBeenCalled();
    expect(screen.getByText("errOtpRequired")).toBeDefined();
  });

  it("maps otp_expired to the alert", async () => {
    verifyOtpAction.mockResolvedValue({ ok: false, error: "otp_expired" });
    render(<VerifyEmailForm />);

    fireEvent.change(screen.getByLabelText("fieldOtp"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "verifySubmit" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("otp_expired"));
  });

  it("re-sends the code on demand and confirms it", async () => {
    resendOtpAction.mockResolvedValue({ ok: true });
    render(<VerifyEmailForm />);

    fireEvent.click(screen.getByRole("button", { name: "resendOtp" }));

    await waitFor(() => expect(resendOtpAction).toHaveBeenCalledWith("student@example.com"));
    expect(screen.getByText("resendSent")).toBeDefined();
  });

  it("surfaces a failed resend through the alert", async () => {
    resendOtpAction.mockResolvedValue({ ok: false, error: "email_failed" });
    render(<VerifyEmailForm />);

    fireEvent.click(screen.getByRole("button", { name: "resendOtp" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("email_failed"));
  });
});
