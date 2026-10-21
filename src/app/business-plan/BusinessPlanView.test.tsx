import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BusinessPlanView } from "./BusinessPlanView";

describe("Business plan", () => {
  it("edits and saves the plan", async () => {
    const user = userEvent.setup();
    render(<BusinessPlanView />);
    await user.click(screen.getByRole("button", { name: "Edit plan" }));
    const target = screen.getByLabelText("10-year target");
    await user.clear(target);
    await user.type(target, "30 salons");
    await user.click(screen.getByRole("button", { name: "Save plan" }));
    expect(screen.getByText("30 salons")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit plan" })).toBeInTheDocument();
  });

  it("discards edits on cancel", async () => {
    const user = userEvent.setup();
    render(<BusinessPlanView />);
    await user.click(screen.getByRole("button", { name: "Edit plan" }));
    await user.clear(screen.getByLabelText("Guarantee"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/Love your glow/)).toBeInTheDocument();
  });
});
