import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { fixtureSales } from "@/lib/figures/fixture";
import type { SalesLoad } from "@/lib/figures/data.server";
import { SalesTotalsPanel } from "./SalesTotalsPanel";

const dates = ["2026-11-02", "2026-11-01"];
const load = async (d: string | null): Promise<SalesLoad> => {
  const asOf = d ?? dates[0];
  return { ok: true, dates, asOf, rows: fixtureSales(asOf) };
};

describe("Sales Totals view", () => {
  it("opens on Month to Date with the newest date, the window text, and the same controls as Ask Sunny", async () => {
    render(<SalesTotalsPanel load={load} />);
    expect(await screen.findByTestId("sales-totals-panel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Month to Date", pressed: true })).toBeInTheDocument();
    for (const l of ["Sales date", "Chain scope", "Metric", "Salons"]) expect(screen.getByLabelText(l)).toBeInTheDocument();
    expect(within(screen.getByLabelText("Sales date")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Mon, Nov 2, 2026", "Sun, Nov 1, 2026"]);
    expect(screen.getByTestId("sales-window")).toHaveTextContent("Month to date · Sun, Nov 1, 2026 through Mon, Nov 2, 2026");
    expect(screen.getByText("All 15 salons in this delivery")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Sales Totals by salon" })).toBeInTheDocument();
  });

  it("switches to Previous Day and to one salon, and loads another date", async () => {
    const user = userEvent.setup();
    render(<SalesTotalsPanel load={load} />);
    await screen.findByTestId("sales-totals-panel");
    await user.click(screen.getByRole("button", { name: "Previous Day" }));
    expect(screen.getByTestId("sales-window")).toHaveTextContent("Previous day · Mon, Nov 2, 2026");
    await user.selectOptions(screen.getByLabelText("Sales date"), "2026-11-01");
    expect(await screen.findByText(/Previous day · Sun, Nov 1, 2026/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Salons"), screen.getAllByRole("option", { name: /Lawrence/ })[0] as HTMLOptionElement);
    expect(screen.getByText("Lawrence")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Sales Totals by salon" })).getAllByRole("row")).toHaveLength(2);
  });

  it("says plainly when nothing has been received or it cannot be loaded", async () => {
    const { unmount } = render(<SalesTotalsPanel load={async () => ({ ok: true, dates: [], asOf: null, rows: [] })} />);
    expect(await screen.findByText(/No Sales Totals report has been received yet/)).toBeInTheDocument();
    unmount();
    render(<SalesTotalsPanel load={async () => ({ ok: false })} />);
    expect(await screen.findByText(/could not be loaded just now/)).toBeInTheDocument();
  });
});
