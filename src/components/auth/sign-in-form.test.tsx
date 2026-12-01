// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { replace, refresh, signInAction, signUpAction, searchState } = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  signInAction: vi.fn(),
  signUpAction: vi.fn(),
  searchState: { value: "" },
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
  useSearchParams: () => new URLSearchParams(searchState.value),
}));

vi.mock("@/lib/actions/auth", () => ({
  signInAction,
  signUpAction,
}));

import SignInForm from "./sign-in-form";

beforeEach(() => {
  replace.mockClear();
  refresh.mockClear();
  signInAction.mockReset();
  signUpAction.mockReset();
  searchState.value = "";
});

afterEach(cleanup);

describe("SignInForm (self-built auth)", () => {
  it("renders email and password only: no Google button, no divider, no email-confirm screen", () => {
    render(<SignInForm />);

    expect(screen.getByLabelText("fieldEmail")).toBeDefined();
    expect(screen.getByLabelText("fieldPassword")).toBeDefined();
    // Catalog keys removed with the OAuth flow must not render anywhere.
    expect(screen.queryByText("googleButton")).toBeNull();
    expect(screen.queryByText("orDivider")).toBeNull();
    expect(screen.queryByText("checkEmailTitle")).toBeNull();
  });

  it("submits sign-in and navigates into the app on success", async () => {
    signInAction.mockResolvedValue({ ok: true });
    render(<SignInForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "student@example.com" },
    });
    fireEvent.change(screen.getByLabelText("fieldPassword"), {
      target: { value: "right-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(signInAction).toHaveBeenCalledWith("student@example.com", "right-password");
    expect(refresh).toHaveBeenCalled();
  });

  it("maps an action error key to the catalog through the alert", async () => {
    signInAction.mockResolvedValue({ ok: false, error: "rate_limited" });
    render(<SignInForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "student@example.com" },
    });
    fireEvent.change(screen.getByLabelText("fieldPassword"), {
      target: { value: "whatever" },
    });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));

    await waitFor(() => expect(signInAction).toHaveBeenCalled());
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("rate_limited");
    expect(replace).not.toHaveBeenCalled();
  });

  it("submits corrected credentials on the first click after a server error", async () => {
    signInAction.mockResolvedValueOnce({ ok: false, error: "invalid_credentials" });
    signInAction.mockResolvedValueOnce({ ok: true });
    render(<SignInForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "student@example.com" },
    });
    const password = screen.getByLabelText("fieldPassword");
    fireEvent.change(password, { target: { value: "wrong-password" } });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));
    expect((await screen.findByRole("alert")).textContent).toBe("invalid_credentials");

    fireEvent.change(password, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));
    expect(screen.getByText("errPasswordRequired")).toBeDefined();
    expect(signInAction).toHaveBeenCalledTimes(1);

    fireEvent.change(password, { target: { value: "right-password" } });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(signInAction).toHaveBeenCalledTimes(2);
    expect(signInAction).toHaveBeenLastCalledWith("student@example.com", "right-password");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("signs up and routes to the OTP verify screen (no session before verification)", async () => {
    signUpAction.mockResolvedValue({ ok: true, needsVerification: true });
    render(<SignInForm />);

    // In sign-in mode the submit button reads "signIn", so the single
    // "signUp"-named button is the mode toggle.
    fireEvent.click(screen.getByRole("button", { name: "signUp" }));
    fireEvent.change(screen.getByLabelText("fieldName"), { target: { value: "Minh Anh" } });
    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByLabelText("fieldPassword"), {
      target: { value: "bright-future" },
    });
    fireEvent.click(screen.getByRole("button", { name: "signUp" }));

    await waitFor(() => expect(signUpAction).toHaveBeenCalledWith({
      email: "new@example.com",
      password: "bright-future",
      fullName: "Minh Anh",
    }));
    expect(replace).toHaveBeenCalledWith("/verify-email?email=new%40example.com");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("routes an unverified sign-in to the verify screen instead of the app", async () => {
    signInAction.mockResolvedValue({ ok: false, error: "unverified" });
    render(<SignInForm />);

    fireEvent.change(screen.getByLabelText("fieldEmail"), {
      target: { value: "pending@example.com" },
    });
    fireEvent.change(screen.getByLabelText("fieldPassword"), {
      target: { value: "right-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "signIn" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/verify-email?email=pending%40example.com"));
    expect(screen.getByRole("alert").textContent).toBe("unverified");
  });

  it("offers the forgot-password link", () => {
    render(<SignInForm />);

    const link = screen.getByRole("link", { name: "forgotPassword" });
    expect(link.getAttribute("href")).toBe("/forgot-password");
  });

  it("shows the Google button only when the server config enables it", () => {
    const { rerender } = render(<SignInForm googleEnabled={false} />);
    expect(screen.queryByRole("link", { name: "googleButton" })).toBeNull();

    rerender(<SignInForm googleEnabled={true} />);
    const google = screen.getByRole("link", { name: "googleButton" });
    expect(google.getAttribute("href")).toBe("/auth/google/start");
  });

  it("surfaces the OAuth error from the URL through the alert", () => {
    searchState.value = "error=google_failed";
    render(<SignInForm />);

    expect(screen.getByRole("alert").textContent).toBe("google_failed");
  });
});
