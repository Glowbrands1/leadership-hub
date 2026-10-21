import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routeQuestion } from "./AssistantPanel";
import { HomeView } from "./HomeView";

describe("Home", () => {
  it("filters locations and KPIs by region and period", async () => {
    const user = userEvent.setup();
    render(<HomeView />);
    const table = screen.getByRole("table", { name: "Locations" });
    expect(within(table).getAllByRole("row")).toHaveLength(7);
    const weekRevenue = screen.getByTestId("kpi-revenue").textContent;

    await user.selectOptions(screen.getByLabelText("Region"), "MO");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByTestId("kpi-revenue").textContent).not.toBe(weekRevenue);

    await user.selectOptions(screen.getByLabelText("Period"), "ytd");
    expect(screen.getByTestId("kpi-revenue")).toHaveTextContent(/\$\d/);
  });

  it("shows HVAC status per location and links to salon details", () => {
    render(<HomeView />);
    const row = screen.getByRole("row", { name: /Overland Park/ });
    expect(within(row).getByText("Overdue")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "View" })).toHaveAttribute("href", "/salon?location=overland-park");
  });

  it("routes assistant questions to Sunny or Bubbles", async () => {
    expect(routeQuestion("Which stores are low on lavender soap?")).toBe("Bubbles");
    expect(routeQuestion("Where is the L10 report?")).toBe("Sunny");
    expect(routeQuestion("anything", "Bubbles")).toBe("Bubbles");

    const user = userEvent.setup();
    render(<HomeView />);
    await user.type(screen.getByLabelText("Message"), "Pull last week's ops report{Enter}");
    const convo = screen.getByRole("list", { name: "Conversation" });
    expect(within(convo).getByText("Pull last week's ops report")).toBeInTheDocument();
    expect(within(convo).getByText(/Sunny isn't connected to this preview yet/)).toBeInTheDocument();
  });
});
