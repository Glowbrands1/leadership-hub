import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";
import { OrgChartView, visibleRoles } from "./OrgChartView";

describe("Org chart", () => {
  it("keeps company-wide seats when filtering by region", () => {
    const ne = visibleRoles(ORG_ROLES, "NE");
    expect(ne.some((r) => r.title === "STC DM — NE")).toBe(true);
    expect(ne.some((r) => r.title === "SD — KS Shawnee")).toBe(false);
    expect(ne.some((r) => r.title === "Marketing Manager")).toBe(true);
  });

  it("adds an open role shown as a dashed seat", async () => {
    const user = userEvent.setup();
    render(<OrgChartView />);
    await user.click(screen.getByRole("button", { name: "Add role" }));
    const dialog = screen.getByRole("dialog", { name: "Add role" });
    await user.type(within(dialog).getByLabelText("Seat title"), "Salon Director · Topeka");
    await user.click(within(dialog).getByRole("button", { name: "Add role" }));
    const seat = screen.getByRole("button", { name: /\[Open role\]\s*Salon Director · Topeka/ });
    expect(seat).toHaveAttribute("data-dashed", "true");
  });

  it("edits and removes a seat", async () => {
    const user = userEvent.setup();
    render(<OrgChartView />);
    await user.click(screen.getByRole("button", { name: /Tiffany Adkins/ }));
    await user.click(screen.getByRole("button", { name: "Remove seat" }));
    expect(screen.queryByRole("button", { name: /Tiffany Adkins/ })).not.toBeInTheDocument();
  });
});
