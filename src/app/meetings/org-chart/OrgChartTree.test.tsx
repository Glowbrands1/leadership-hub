import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";
import { buildOrgTree } from "@/lib/meetings/orgTree";
import { OrgChartTree } from "./OrgChartTree";

describe("Company org chart (L10)", () => {
  const root = buildOrgTree(ORG_ROLES)!;

  it("starts with the top seat open, expands all, collapses all, and shows responsibilities and open seats", async () => {
    const user = userEvent.setup();
    render(<OrgChartTree root={root} />);
    expect(screen.getByTestId("seat-count")).toHaveTextContent(/43 seats · \d+ open/);
    expect(screen.getByText("Marina Lowe")).toBeInTheDocument();
    expect(screen.getByText("Strategic Dev")).toBeInTheDocument();
    expect(screen.queryByText("Colette Shaw")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByText("Colette Shaw")).toBeInTheDocument();
    expect(screen.getAllByText("Open seat").length).toBeGreaterThan(3);
    expect(screen.getByText("Bristol Vance")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    // As in Lovable, collapsing keeps the top seat open.
    expect(screen.queryByText("Colette Shaw")).not.toBeInTheDocument();
    expect(screen.getByText("Marina Lowe")).toBeInTheDocument();
  });

  it("opens one branch at a time", async () => {
    const user = userEvent.setup();
    render(<OrgChartTree root={root} />);
    expect(screen.getByText("Marina Lowe")).toBeInTheDocument();
    expect(screen.queryByText("Colette Shaw")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Expand Marina Lowe/ }));
    expect(screen.getByText("Colette Shaw")).toBeInTheDocument();
  });
});
