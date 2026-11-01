import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.fn();
vi.mock("./actions", () => ({ signIn: (...args: unknown[]) => signIn(...args) }));

import { LoginForm } from "./LoginForm";

const GENERIC = "That email and password did not work.";

describe("LoginForm", () => {
  beforeEach(() => signIn.mockReset());

  it("keeps the typed email and shows the generic error after a failed attempt", async () => {
    signIn.mockResolvedValue({ error: GENERIC, email: "pat@example.com" });
    const user = userEvent.setup();
    render(<LoginForm next="/" />);
    await user.type(screen.getByLabelText("Email"), "pat@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(GENERIC);
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveValue("pat@example.com"));
    // The password is never kept.
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-describedby", alert.id);
    // The email, password and next fields reached the action unchanged.
    const form = signIn.mock.calls[0][1] as FormData;
    expect(form.get("email")).toBe("pat@example.com");
    expect(form.get("password")).toBe("wrong-password");
    expect(form.get("next")).toBe("/");
  });

  it("passes next through to the action", async () => {
    signIn.mockResolvedValue({});
    const user = userEvent.setup();
    render(<LoginForm next="/meetings" />);
    await user.type(screen.getByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "x");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(signIn).toHaveBeenCalled());
    expect((signIn.mock.calls[0][1] as FormData).get("next")).toBe("/meetings");
  });

  it("gives the submit button an accessible name that changes and disables while signing in", async () => {
    let finish: (v: object) => void = () => {};
    signIn.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<LoginForm next="/" />);
    const button = screen.getByRole("button", { name: "Sign in" });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("type", "submit");
    await user.type(screen.getByLabelText("Email"), "a@b.co");
    await user.type(screen.getByLabelText("Password"), "x");
    await user.click(button);
    const busy = await screen.findByRole("button", { name: "Signing in…" });
    expect(busy).toBeDisabled();
    finish({ error: GENERIC, email: "a@b.co" });
    await screen.findByRole("button", { name: "Sign in" });
  });

  it("labels the show-password toggle and reflects its state", async () => {
    const user = userEvent.setup();
    render(<LoginForm next="/" />);
    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  });

  it("shows no error before any attempt", () => {
    render(<LoginForm next="/" />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
