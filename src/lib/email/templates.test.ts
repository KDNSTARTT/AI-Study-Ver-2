import { describe, expect, it } from "vitest";

import { buildOtpEmail, buildPasswordResetEmail } from "./templates";

describe("email templates", () => {
  it("the reset email carries the reset link in html and text, with the validity window", () => {
    const email = buildPasswordResetEmail({
      resetUrl: "https://app.example.com/reset-password?token=abc",
      minutes: 60,
    });

    expect(email.subject).toContain("mật khẩu");
    expect(email.html).toContain("https://app.example.com/reset-password?token=abc");
    expect(email.text).toContain("https://app.example.com/reset-password?token=abc");
    expect(email.html).toContain("60");
    expect(email.text).toContain("60");
  });

  it("the OTP email carries the 6-digit code and its validity window", () => {
    const email = buildOtpEmail({ code: "012345", minutes: 10 });

    expect(email.subject).toContain("012345");
    expect(email.html).toContain("012345");
    expect(email.text).toContain("012345");
    expect(email.text).toContain("10");
  });

  it("email copy holds no em-dash (the UI-copy rule extends to user-facing emails)", () => {
    for (const email of [
      buildPasswordResetEmail({ resetUrl: "https://app.example.com/reset-password?token=abc" }),
      buildOtpEmail({ code: "012345" }),
    ]) {
      expect(email.subject.includes("—")).toBe(false);
      expect(email.subject.includes("–")).toBe(false);
      expect(email.html.includes("—")).toBe(false);
      expect(email.text.includes("—")).toBe(false);
    }
  });
});
