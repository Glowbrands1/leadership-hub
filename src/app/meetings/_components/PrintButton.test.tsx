import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PrintButton } from "./PrintButton";

describe("PrintButton", () => {
  it("opens the browser's print window, where Save as PDF is a choice, and is hidden when printing", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<PrintButton />);
    const button = screen.getByRole("button", { name: "Export PDF" });
    expect(button).toHaveClass("print:hidden");
    await userEvent.setup().click(button);
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});
