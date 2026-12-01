// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import viMessages from "../../../messages/vi.json";

const actions = vi.hoisted(() => ({
  requestPasswordChangeAction: vi.fn(),
  resendPasswordChangeOtpAction: vi.fn(),
  changePasswordAction: vi.fn(),
}));

vi.mock("@/lib/actions/auth", () => actions);

import ChangePasswordForm from "./change-password-form";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ChangePasswordForm", () => {
  it.each([
    { locale: "en", messages: en },
    { locale: "vi", messages: viMessages },
  ])("renders the password and OTP steps in $locale", async ({ locale, messages }) => {
    const copy = messages.auth;
    actions.requestPasswordChangeAction.mockResolvedValue({ ok: true, requestId: "request" });
    actions.resendPasswordChangeOtpAction.mockResolvedValue({ ok: true });
    actions.changePasswordAction
      .mockResolvedValueOnce({ ok: false, error: "otp_expired" })
      .mockResolvedValueOnce({ ok: true });
    render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <ChangePasswordForm />
      </NextIntlClientProvider>,
    );

    const send = screen.getByRole("button", { name: copy.changePasswordSendCode });
    fireEvent.click(send);
    expect(screen.getByText(copy.errPasswordShort)).toBeDefined();
    expect(actions.requestPasswordChangeAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(copy.fieldCurrentPassword), { target: { value: "current-password" } });
    fireEvent.change(screen.getByLabelText(copy.fieldNewPassword), { target: { value: "new-password" } });
    fireEvent.click(send);

    const otp = await screen.findByLabelText(copy.fieldOtp);
    expect(document.activeElement).toBe(otp);
    expect(screen.queryByLabelText(copy.fieldCurrentPassword)).toBeNull();
    expect(screen.getByText(copy.changePasswordCodeSent)).toBeDefined();
    expect(actions.requestPasswordChangeAction).toHaveBeenCalledWith("current-password", "new-password");
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: copy.changePasswordSubmit });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(screen.getByText(copy.errOtpRequired)).toBeDefined();
    expect(actions.changePasswordAction).not.toHaveBeenCalled();
    fireEvent.change(otp, { target: { value: "123456" } });
    fireEvent.click(confirm);
    expect((await screen.findByRole("alert")).textContent).toBe(copy.otp_expired);

    const resend = screen.getByRole<HTMLButtonElement>("button", { name: copy.resendOtp });
    await waitFor(() => expect(resend.disabled).toBe(false));
    fireEvent.click(resend);
    expect(await screen.findByText(copy.resendSent)).toBeDefined();
    expect(actions.resendPasswordChangeOtpAction).toHaveBeenCalledWith("request");
    expect((otp as HTMLInputElement).value).toBe("");
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.change(otp, { target: { value: "987654" } });
    fireEvent.click(confirm);
    expect(await screen.findByText(copy.changePasswordSuccess)).toBeDefined();
    expect(actions.changePasswordAction.mock.calls).toEqual([["request", "123456"], ["request", "987654"]]);
    expect((screen.getByLabelText(copy.fieldNewPassword) as HTMLInputElement).value).toBe("");
  });

  it.each([
    { locale: "en", messages: en, sending: "Sending code...", resending: "Resending code...", confirming: "Confirming code..." },
    { locale: "vi", messages: viMessages, sending: "Đang gửi mã...", resending: "Đang gửi lại mã...", confirming: "Đang xác nhận mã..." },
  ])("shows pending actions in $locale and retains the code after a failed resend", async ({
    locale, messages, sending, resending, confirming,
  }) => {
    const copy = messages.auth;
    const requested = Promise.withResolvers<{ ok: true; requestId: string }>();
    const resent = Promise.withResolvers<{ ok: false; error: "email_failed" }>();
    const confirmed = Promise.withResolvers<{ ok: true }>();
    actions.requestPasswordChangeAction.mockReturnValue(requested.promise);
    actions.resendPasswordChangeOtpAction.mockReturnValue(resent.promise);
    actions.changePasswordAction.mockReturnValue(confirmed.promise);
    render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <ChangePasswordForm />
      </NextIntlClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(copy.fieldCurrentPassword), { target: { value: "current-password" } });
    fireEvent.change(screen.getByLabelText(copy.fieldNewPassword), { target: { value: "new-password" } });
    fireEvent.click(screen.getByRole("button", { name: copy.changePasswordSendCode }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: sending }).disabled).toBe(true);
    requested.resolve({ ok: true, requestId: "request" });

    const otp = await screen.findByLabelText<HTMLInputElement>(copy.fieldOtp);
    const resend = screen.getByRole<HTMLButtonElement>("button", { name: copy.resendOtp });
    await waitFor(() => expect(resend.disabled).toBe(false));
    fireEvent.change(otp, { target: { value: "123456" } });
    fireEvent.click(resend);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: resending }).disabled).toBe(true);
    resent.resolve({ ok: false, error: "email_failed" });

    expect((await screen.findByRole("alert")).textContent).toBe(copy.email_failed);
    expect(otp.value).toBe("123456");
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: copy.changePasswordSubmit });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: confirming }).disabled).toBe(true);
    confirmed.resolve({ ok: true });
    expect(await screen.findByText(copy.changePasswordSuccess)).toBeDefined();
  });
});
