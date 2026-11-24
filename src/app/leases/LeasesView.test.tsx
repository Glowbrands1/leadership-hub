import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LEASES } from "@/lib/data/leases";
import { LeasesView, leaseSummary } from "./LeasesView";

describe("Leases", () => {
  it("summarizes the portfolio", () => {
    expect(leaseSummary(LEASES, "2026-10-21")).toEqual({
      active: 6,
      expiring: 2,
      noticesDue: 1,
      monthlyRent: 54_050,
    });
  });

  it("filters by region and shows the selected lease's terms", async () => {
    const user = userEvent.setup();
    render(<LeasesView />);
    expect(screen.getByTestId("lease-rent")).toHaveTextContent("$54,050");
    await user.selectOptions(screen.getByLabelText("Region"), "KS");
    expect(
      within(screen.getByRole("table", { name: "Leases" })).getAllByRole("row"),
    ).toHaveLength(3);
    expect(screen.getByTestId("lease-rent")).toHaveTextContent("$19,000");
    await user.click(screen.getByRole("row", { name: /Wichita East/ }));
    expect(
      screen.getByRole("heading", { name: "Key terms · Wichita East" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Second amendment.pdf" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Second amendment.pdf" }),
    ).toBeInTheDocument();
  });

  it("adds a lease", async () => {
    const user = userEvent.setup();
    render(<LeasesView />);
    await user.click(screen.getByRole("button", { name: "Add lease" }));
    const dialog = screen.getByRole("dialog", { name: "Add lease" });
    const submit = within(dialog).getByRole("button", { name: "Add lease" });
    expect(submit).toBeDisabled();
    await user.type(
      within(dialog).getByLabelText("Landlord"),
      "Test Landlord LLC",
    );
    await user.type(within(dialog).getByLabelText("Monthly rent"), "6,500");
    await user.click(submit);
    expect(screen.getByText("Test Landlord LLC")).toBeInTheDocument();
    expect(screen.getByTestId("lease-active")).toHaveTextContent("7");
  });
});

describe("Leases tabs", () => {
  it("switches between the lease portfolio and the BCS Lease Book", async () => {
    const user = userEvent.setup();
    render(<LeasesView />);
    expect(screen.getByRole("table", { name: "Leases" })).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "BCS Lease Book" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "BCS Lease Book" }));
    expect(
      screen.queryByRole("table", { name: "Leases" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add lease" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("book-stores")).toHaveTextContent("7");
    await user.click(screen.getByRole("tab", { name: "Store files" }));
    expect(
      screen.getByRole("heading", { name: "Parties & premises" }),
    ).toBeInTheDocument();
  });
});

describe("Compare terms filter", () => {
  it("shows only the weak ratings, and hides terms with none", async () => {
    const user = userEvent.setup();
    render(<LeasesView />);
    await user.click(screen.getByRole("tab", { name: "BCS Lease Book" }));
    await user.click(screen.getByRole("tab", { name: "Compare terms" }));
    expect(screen.getAllByText("Strong").length).toBeGreaterThan(1);
    expect(
      screen.getByRole("heading", { name: "Exclusive protection" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Weak spots only" }));
    expect(
      screen.queryByRole("heading", { name: "Exclusive protection" }),
    ).not.toBeInTheDocument();
    // Only the key's "Strong: good for us" remains; no Strong or Fair rating pills.
    expect(screen.queryAllByText(/^Strong$/)).toHaveLength(0);
    expect(screen.getAllByText(/^Weak$/).length).toBe(29);
  });
});
