import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const changePassword = vi.fn();
vi.mock("./actions", () => ({ changePassword: (...a: unknown[]) => changePassword(...a) }));

import { PasswordForm } from "./PasswordForm";

describe("PasswordForm", () => {
  beforeEach(() => changePassword.mockReset());

  it("has three labelled password fields with the right autocomplete hints", () => {
    render(<PasswordForm />);
    expect(screen.getByLabelText("Current password")).toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByLabelText("New password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("New password again")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByText(/At least 12 characters/)).toBeInTheDocument();
  });
  it("shows an error as an alert, marks the fields invalid, and never puts a typed password back in the page", async () => {
    changePassword.mockResolvedValue({ error: "Your current password was not correct." });
    const user = userEvent.setup();
    render(<PasswordForm />);
    await user.type(screen.getByLabelText("Current password"), "secret-old-pw");
    await user.type(screen.getByLabelText("New password"), "secret-new-passphrase");
    await user.type(screen.getByLabelText("New password again"), "secret-new-passphrase");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your current password was not correct.");
    expect(screen.getByLabelText("Current password")).toHaveAttribute("aria-invalid", "true");
    expect(document.body.innerHTML).not.toContain("secret-new-passphrase");
    expect(document.body.innerHTML).not.toContain("secret-old-pw");
  });
  it("shows a clear success message with a way back", async () => {
    changePassword.mockResolvedValue({ done: true });
    const user = userEvent.setup();
    render(<PasswordForm />);
    await user.type(screen.getByLabelText("Current password"), "x");
    await user.type(screen.getByLabelText("New password"), "y");
    await user.type(screen.getByLabelText("New password again"), "y");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByTestId("password-done")).toHaveTextContent("Your password was changed. Other devices were signed out.");
    expect(screen.getByRole("link", { name: "Back to meetings" })).toHaveAttribute("href", "/meetings");
  });
  it("can show and hide the typed passwords", async () => {
    const user = userEvent.setup();
    render(<PasswordForm />);
    await user.click(screen.getByRole("button", { name: "Show passwords" }));
    expect(screen.getByLabelText("New password")).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide passwords" }));
    expect(screen.getByLabelText("New password")).toHaveAttribute("type", "password");
  });
});
