import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";
import { SalonDetailsApp } from "./SalonDetailsApp";

// Fictional panel schedule for the fixture salon (no company data).
function withElectrical(): SalonDataset {
  const data = makeFixture();
  data.SALONS["KS-TST"].electrical = {
    asOf: "1/2/25",
    source: "Demo panel schedule, checked against demo photos.",
    contact: "Demo Electric · 555-0100",
    panels: [
      { id: "A", make: "Demo", model: "", rating: "", location: "", feeds: "Lights and beds" },
      { id: "B", make: "Demo", model: "B-200", rating: "200A", location: "Back room", feeds: "Rooftop unit" },
    ],
    circuits: [
      { panel: "A", brk: [3], amps: 20, rooms: ["1", "2", "3"], desc: "Room lights", label: "LIGHTS", flag: "" },
      { panel: "A", brk: [1], amps: 30, rooms: ["1"], desc: "Bed", label: "", flag: "" },
      { panel: "A", brk: [2], amps: 30, rooms: ["4"], desc: "Bed", label: "", flag: "Schedule says 30A, the breaker reads 20A" },
      { panel: "A", brk: [5], amps: 20, rooms: ["Office"], desc: "Office outlets", label: "", flag: "" },
      { panel: "B", brk: [1, 3, 5], amps: 50, rooms: ["RTU:North"], desc: "North rooftop unit", label: "", flag: "" },
      { panel: "B", brk: ["Main"], amps: 200, poles: 3, rooms: [], desc: "Main breaker", label: "", flag: "" },
    ],
  };
  return data;
}

const NAMES: Record<string, RegExp> = { "KS-TST": /Testville/, "NE-DMO": /Demo City/ };

/** Opens a salon from the rail, then a tab, then (on the floor plan) a room, the way a person would. */
async function setup(data = withElectrical(), code = "KS-TST", tab = "Electrical & Wiring", room?: string) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data} today={TODAY} />);
  await user.click(within(screen.getByRole("complementary", { name: "Salons" })).getByRole("button", { name: NAMES[code] }));
  await user.click(screen.getByRole("tab", { name: new RegExp("^" + tab) }));
  if (room) await user.click(document.querySelector<SVGGElement>(`.plan .rm[data-room="${room}"]`)!);
  return user;
}

const panel = () => screen.getByRole("tabpanel");

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
});

describe("Electrical & Wiring", () => {
  it("shows the panels and breakers, without the Not built badge", async () => {
    await setup();
    expect(screen.getByRole("tab", { name: "Electrical & Wiring" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /^Vendors\s*Not built$/ })).toBeInTheDocument();
    const p = panel();
    expect(within(p).getByText("Demo panel schedule, checked against demo photos.")).toBeInTheDocument();
    expect(within(p).getByText("Electrician: Demo Electric · 555-0100")).toBeInTheDocument();
    expect(within(p).getByText("1 to confirm")).toBeInTheDocument();

    const a = screen.getByTestId("wir-panel-A");
    expect(within(a).getByRole("heading", { name: "Panel A" })).toBeInTheDocument();
    expect(within(a).getAllByText("not on file")).toHaveLength(2);
    const rows = within(a).getAllByRole("row").slice(1);
    // Sorted by breaker number, like her page.
    expect(rows.map((r) => r.querySelector("td")?.textContent)).toEqual(["1", "2", "3", "5"]);
    expect(rows[0]).toHaveTextContent("Room 1");
    expect(rows[0]).toHaveTextContent("Bed · Instant 1000");
    expect(rows[1]).toHaveTextContent("Bed · room empty");
    expect(rows[1]).toHaveClass("wir-flag");
    expect(rows[1]).toHaveTextContent("Check: Schedule says 30A, the breaker reads 20A");
    expect(rows[2]).toHaveTextContent("Rooms 1–3");
    expect(within(rows[3]).getByRole("button", { name: "Office" })).toBeInTheDocument();

    const b = screen.getByTestId("wir-panel-B");
    expect(within(b).getByText("Demo · B-200")).toBeInTheDocument();
    const bRows = within(b).getAllByRole("row").slice(1);
    expect(bRows[0]).toHaveTextContent("1 · 3 · 550A3North RTU");
    expect(bRows[1]).toHaveTextContent("Main200A3—Main breaker");
  });

  it("filters by panel and by search", async () => {
    const user = await setup();
    await user.selectOptions(screen.getByRole("combobox", { name: "Panel" }), "B");
    expect(screen.queryByTestId("wir-panel-A")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Panel" }), "");
    const search = screen.getByRole("searchbox", { name: "Search breakers" });
    await user.type(search, "rm 4");
    expect(within(screen.getByTestId("wir-panel-A")).getAllByRole("row")).toHaveLength(2);
    expect(within(screen.getByTestId("wir-panel-B")).getByText("No breakers match.")).toBeInTheDocument();
    expect(search).toHaveFocus();
    await user.clear(search);
    await user.type(search, "200a");
    expect(within(screen.getByTestId("wir-panel-B")).getAllByRole("row")).toHaveLength(2);
  });

  it("links a room to the floor plan, where the room lists its breakers", async () => {
    const user = await setup();
    const rows = within(screen.getByTestId("wir-panel-A")).getAllByRole("row");
    await user.click(within(rows[3]).getByRole("button", { name: "3" }));
    expect(window.location.search).toBe("?salon=KS-TST&tab=plan&room=3");
    const detail = panel();
    expect(within(detail).getByText("Breakers")).toBeInTheDocument();
    expect(within(detail).getByText("A-3")).toBeInTheDocument();
    expect(within(detail).getByText("(shared)")).toBeInTheDocument();
  });

  it("goes to the HVAC tab from a rooftop unit", async () => {
    const user = await setup();
    await user.click(screen.getByRole("button", { name: "North RTU" }));
    expect(screen.getByRole("tab", { name: "HVAC" })).toHaveAttribute("aria-selected", "true");
  });

  it("says when a room has no breaker on the schedules", async () => {
    await setup(withElectrical(), "KS-TST", "Floor Plan", "5");
    expect(within(panel()).getByText("No breaker on the panel schedules for this room.")).toBeInTheDocument();
  });

  it("keeps the planned-contents card for a salon without panel schedules", async () => {
    await setup(withElectrical(), "NE-DMO");
    expect(screen.getByRole("tab", { name: /^Electrical & Wiring\s*Not built$/ })).toBeInTheDocument();
    expect(within(panel()).getByText("Not built yet")).toBeInTheDocument();
    expect(within(panel()).queryByText("Breakers")).not.toBeInTheDocument();
  });

  it("shows nothing about breakers in a room of a salon without panel schedules", async () => {
    await setup(makeFixture(), "KS-TST", "Floor Plan", "1");
    expect(within(panel()).queryByText("Breakers")).not.toBeInTheDocument();
  });
});
