import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routeQuestion } from "./AssistantPanel";
import { HomeView } from "./HomeView";
import type { MeetingSummary } from "@/lib/meetings/summary";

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

  describe("L10 counts from the real meetings", () => {
    const summary = (over: Partial<MeetingSummary> = {}): MeetingSummary => ({ key: "leadership", name: "Leadership L10", openIssues: 5, openTodos: 2, offTrackRocks: 1, byLocation: {}, ...over });

    it("keeps the original per-location counts when meetings data is not available", () => {
      render(<HomeView meetings={null} />);
      const row = screen.getByRole("row", { name: /Overland Park/ });
      expect(within(row).getByRole("link", { name: /^\d+$/ })).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Open L10 items" })).not.toBeInTheDocument();
    });

    it("shows open items per meeting from the real data, and a dash where items are not tied to a location", () => {
      render(<HomeView meetings={[summary(), summary({ key: "stc-dm", name: "STC DM L10", openIssues: 3, openTodos: 0, offTrackRocks: 0 })]} />);
      const card = within(screen.getByRole("region", { name: "Open L10 items" }));
      expect(card.getByRole("link", { name: "Leadership L10" })).toHaveAttribute("href", "/meetings/leadership");
      expect(card.getByText("5 issues · 2 to-dos · 1 rocks off track")).toBeInTheDocument();
      expect(card.getByText("3 issues · 0 to-dos · 0 rocks off track")).toBeInTheDocument();
      const row = screen.getByRole("row", { name: /Overland Park/ });
      expect(within(row).getByTitle("Meeting items are not tied to a location yet")).toHaveTextContent("—");
    });

    it("counts per location once items carry a location", () => {
      render(<HomeView meetings={[summary({ byLocation: { "overland-park": 3 } })]} />);
      const row = screen.getByRole("row", { name: /Overland Park/ });
      expect(within(row).getByRole("link", { name: "3" })).toBeInTheDocument();
      expect(within(screen.getByRole("row", { name: /Lincoln/ })).getByRole("link", { name: "0" })).toBeInTheDocument();
    });
  });
});
