import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteRecapButton } from "./DeleteRecapButton";

const label = "Leadership L10 recap from Nov 2, 2026";

describe("DeleteRecapButton", () => {
  it("names the recap, asks first with Cancel focused, and Escape cancels without deleting", async () => {
    const remove = vi.fn();
    const user = userEvent.setup();
    render(<DeleteRecapButton id="r1" label={label} remove={remove} />);
    await user.click(screen.getByRole("button", { name: `Delete the ${label}` }));
    const dialog = screen.getByRole("dialog", { name: `Delete the ${label}?` });
    expect(within(dialog).getByText(/An admin can restore it/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Delete the ${label}` }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes this recap on confirm and closes", async () => {
    const remove = vi.fn().mockResolvedValue({ ok: true, already: false });
    const user = userEvent.setup();
    render(<DeleteRecapButton id="r1" label={label} remove={remove} />);
    await user.click(screen.getByRole("button", { name: `Delete the ${label}` }));
    await user.click(screen.getByRole("button", { name: "Delete recap" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("r1"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says why when it fails, and keeps the dialog open", async () => {
    const remove = vi.fn().mockResolvedValue({ ok: false, kind: "forbidden", message: "Only hub admins can delete recaps." });
    const user = userEvent.setup();
    render(<DeleteRecapButton id="r1" label={label} remove={remove} />);
    await user.click(screen.getByRole("button", { name: `Delete the ${label}` }));
    await user.click(screen.getByRole("button", { name: "Delete recap" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Only hub admins can delete recaps.");
  });
});
