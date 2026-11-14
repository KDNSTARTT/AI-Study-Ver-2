import { describe, expect, it } from "vitest";

import { EmailError, createResendTransport, devDeliveryFallbackNotice, resolveAppOrigin, resolveEmailConfig } from "./email";

const KEY = "re_test_secret_key_123";

describe("Resend transport", () => {
  it("posts the exact payload to the Resend API with the bearer key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return { ok: true, status: 200 } as Response;
    }) as typeof fetch;

    const transport = createResendTransport({ apiKey: KEY, from: "AI Study <noreply@example.com>", fetchImpl });
    await transport.send({
      to: "student@example.com",
      subject: "Đặt lại mật khẩu",
      html: "<p>Link</p>",
      text: "Link",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].init.method).toBe("POST");
    const headers = new Headers(calls[0].init.headers as HeadersInit);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      from: "AI Study <noreply@example.com>",
      to: "student@example.com",
      subject: "Đặt lại mật khẩu",
      html: "<p>Link</p>",
      text: "Link",
    });
  });

  it("maps a non-2xx answer to a typed rejection that never echoes the key", async () => {
    const fetchImpl = (async () =>
      ({ ok: false, status: 422, text: async () => "invalid from address" }) as Response) as typeof fetch;
    const transport = createResendTransport({ apiKey: KEY, from: "bad", fetchImpl });

    const error = await transport
      .send({ to: "a@b.c", subject: "s", html: "h", text: "t" })
      .then(
        () => null,
        (err: unknown) => err,
      );
    expect(error).toBeInstanceOf(EmailError);
    const emailError = error as EmailError;
    expect(emailError.kind).toBe("rejected");
    expect(emailError.status).toBe(422);
    expect(emailError.message).toContain("422");
    expect(emailError.message).not.toContain(KEY);
  });

  it("maps a network failure to a request error, also without the key", async () => {
    const fetchImpl = (async () => {
      throw new Error("ECONNREFUSED 127.0.0.1");
    }) as unknown as typeof fetch;
    const transport = createResendTransport({ apiKey: KEY, from: "f", fetchImpl });

    const error = await transport
      .send({ to: "a@b.c", subject: "s", html: "h", text: "t" })
      .then(
        () => null,
        (err: unknown) => err,
      );
    expect(error).toBeInstanceOf(EmailError);
    const emailError = error as EmailError;
    expect(emailError.kind).toBe("request");
    expect(emailError.message).not.toContain(KEY);
  });
});

describe("email config", () => {
  it("throws a typed config error naming the missing vars", () => {
    try {
      resolveEmailConfig({ RESEND_API_KEY: "", EMAIL_FROM: "" });
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(EmailError);
      const emailError = err as EmailError;
      expect(emailError.kind).toBe("config");
      expect(emailError.message).toContain("RESEND_API_KEY");
      expect(emailError.message).toContain("EMAIL_FROM");
    }
  });

  it("resolves a complete config", () => {
    const config = resolveEmailConfig({ RESEND_API_KEY: KEY, EMAIL_FROM: "AI Study <noreply@example.com>" });
    expect(config).toEqual({ apiKey: KEY, from: "AI Study <noreply@example.com>" });
  });
});

describe("resolveAppOrigin (email links cannot derive from the Host header)", () => {
  it("production requires APP_BASE_URL", () => {
    expect(() => resolveAppOrigin({ isProduction: true, appBaseUrl: "", requestOrigin: "https://evil.example.com" })).toThrowError(
      EmailError,
    );
    expect(
      resolveAppOrigin({ isProduction: true, appBaseUrl: "https://app.example.com/", requestOrigin: "" }),
    ).toBe("https://app.example.com");
  });

  it("dev falls back to the request origin and an explicit base wins", () => {
    expect(resolveAppOrigin({ isProduction: false, appBaseUrl: "", requestOrigin: "http://localhost:3000" })).toBe(
      "http://localhost:3000",
    );
    expect(resolveAppOrigin({ isProduction: false, appBaseUrl: "https://app.example.com", requestOrigin: "http://localhost:3000" })).toBe(
      "https://app.example.com",
    );
  });

  it("dev with neither base nor request origin is a config error (links need an absolute origin)", () => {
    expect(() => resolveAppOrigin({ isProduction: false, appBaseUrl: "", requestOrigin: "" })).toThrowError(EmailError);
  });
});

describe("devDeliveryFallbackNotice", () => {
  const message = {
    to: "student@example.com",
    subject: "Mã xác thực AI Study",
    html: "<p>Mã của bạn: 123456</p>",
    text: "Mã xác thực của bạn là 123456 (hết hạn sau 10 phút).",
  };

  it("carries the recipient, the subject and the rendered text (the OTP code or reset link)", () => {
    const notice = devDeliveryFallbackNotice(message);
    expect(notice).toContain("[email] DEV FALLBACK");
    expect(notice).toContain("student@example.com");
    expect(notice).toContain("Mã xác thực AI Study");
    expect(notice).toContain("123456");
  });

  it("prints the plain-text body, never the html", () => {
    const notice = devDeliveryFallbackNotice(message);
    expect(notice).toContain("hết hạn sau 10 phút");
    expect(notice).not.toContain("<p>");
  });
});
