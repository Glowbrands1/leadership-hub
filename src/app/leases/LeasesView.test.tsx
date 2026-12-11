import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LeasesView } from "./LeasesView";

describe("Leases", () => {
  it("shows only the BCS Lease Book", async () => {
    const user = userEvent.setup();
    render(<LeasesView />);
    expect(
      screen.getByRole("heading", { level: 1, name: "BCS Lease Book" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Lease portfolio" }),
    ).not.toBeInTheDocument();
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
