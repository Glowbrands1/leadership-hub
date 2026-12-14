import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import { SalonDetailsApp } from "./SalonDetailsApp";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => {
  const params = new URLSearchParams();
  return { usePathname: () => "/salon", useRouter: () => ({ replace: vi.fn(), push }), useSearchParams: () => params };
});

function setup() {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={makeFixture()} today={TODAY} />);
  return user;
}

const rail = () => screen.getByRole("complementary", { name: "Salons" });
const panel = () => screen.getByRole("tabpanel");

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  push.mockReset();
});

describe("SalonDetailsApp", () => {
  it("opens on the Portfolio with portfolio tabs and totals", () => {
    setup();
    expect(screen.getByRole("heading", { level: 2, name: "Portfolio" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All Salons", "HVAC", "All Data Gaps", "Bed Models & Lamps"]);
    expect(within(rail()).getByRole("button", { name: "Portfolio · 2 salons" })).toHaveAttribute("aria-current", "true");
    expect(within(panel()).getByText("numbered rooms").previousSibling).toHaveTextContent("6");
  });

  it("opens a salon from the rail and keeps the address bar in sync", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    expect(screen.getByRole("heading", { level: 2, name: "Testville" })).toBeInTheDocument();
    // Lease and Documents moved to Leases → STC Lease Book (Dec 2026).
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).not.toEqual(expect.arrayContaining(["Lease"]));
    expect(screen.getAllByRole("tab")).toHaveLength(9);
    expect(window.location.search).toBe("?salon=KS-TST&tab=overview");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(window.location.search).toBe("?salon=KS-TST&tab=hvac");
    expect(screen.getByRole("tab", { name: "HVAC" })).toHaveAttribute("aria-selected", "true");
  });

  it("selects floor-plan rooms by click and keyboard, and flags pending records with both values", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    await user.click(screen.getByRole("tab", { name: "Floor Plan" }));
    expect(screen.getByRole("heading", { level: 3, name: "Room 1" })).toBeInTheDocument();

    // jsdom does not derive names from SVG <title>; browsers do (checked in the e2e suite).
    const room = (id: string) => document.querySelector<SVGGElement>(`.plan .rm[data-room="${id}"]`)!;
    const room2 = room("2");
    expect(room2).toHaveAccessibleDescription("Awaiting confirmation: D-T1");
    await user.click(room2);
    expect(screen.getByRole("heading", { level: 3, name: "Room 2" })).toBeInTheDocument();
    const detail = document.getElementById("detail")!;
    expect(within(detail).getAllByText(/Pending confirmation · D-T1/).length).toBeGreaterThan(0);
    expect(within(detail).getByText("Demo Faster 40 · SN T-999")).toBeInTheDocument(); // source record kept for comparison
    expect(within(detail).getByText("Demo Faster 40 · SN T-200")).toBeInTheDocument(); // value shown

    room("3").focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 3, name: "Room 3" })).toBeInTheDocument();
    expect(window.location.search).toBe("?salon=KS-TST&tab=plan&room=3");
  });

  it("shows equipment and HVAC flags without resolving them, and links the HVAC lease summary to the STC Lease Book", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    await user.click(screen.getByRole("tab", { name: "Equipment" }));
    expect(within(panel()).getByText(/Pending confirmation · D-T1/)).toBeInTheDocument();
    // Room 4 is empty but nothing disputes it, so it is not listed as awaiting confirmation.
    expect(within(panel()).queryByText("Shown empty, awaiting confirmation")).toBeNull();

    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(within(panel()).getAllByText(/Disputed · D-T2/).length).toBeGreaterThan(0);
    expect(within(panel()).getByText(/1\.5 tons short/)).toBeInTheDocument(); // 9-ton lease minimum vs 7.5 installed

    // The full lease is in Leases → STC Lease Book; HVAC keeps the "who pays" summary and links there.
    expect(within(panel()).getByTestId("hvac-lease-link")).toHaveAttribute("href", "/leases/stc?salon=KS-TST");
  });

  it("lists every discrepancy on All Data Gaps and opens the related salon", async () => {
    const user = setup();
    await user.click(screen.getByRole("tab", { name: "All Data Gaps" }));
    expect(within(panel()).getByRole("heading", { name: "Awaiting confirmation · 5" })).toBeInTheDocument();
    await user.click(within(panel()).getAllByRole("button", { name: "Open Testville →" })[0]);
    expect(screen.getByRole("heading", { level: 2, name: "Testville" })).toBeInTheDocument();
  });

  it("sends lease and lease-document findings to the STC Lease Book", async () => {
    const user = setup();
    await user.click(screen.getByRole("tab", { name: "All Data Gaps" }));
    const docBox = within(panel()).getByText(/Demo document label/).closest(".pend-box") as HTMLElement;
    await user.click(within(docBox).getByRole("button", { name: "Open Testville →" }));
    expect(push).toHaveBeenLastCalledWith("/leases/stc?salon=KS-TST&view=docs");
    const leaseBox = within(panel()).getByText(/Demo lease status/).closest(".pend-box") as HTMLElement;
    await user.click(within(leaseBox).getByRole("button", { name: "Open Testville →" }));
    expect(push).toHaveBeenLastCalledWith("/leases/stc?salon=KS-TST");
  });

  it("copies the address and confirms with a toast", async () => {
    const user = setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    await user.click(screen.getByRole("button", { name: /Copy address/ }));
    expect(writeText).toHaveBeenCalledWith("100 Example Ave, Testville, KS");
    expect(await screen.findByRole("status")).toHaveTextContent("Copied");
  });

  it("remembers the last salon in this browser", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Demo City/ }));
    expect(window.localStorage.getItem("leadership-hub:v1:salon-details:last")).toBe("NE-DMO");
  });
});

describe("SalonDetailsApp on a phone (the owner's screenshots, 16 Nov 2026)", () => {
  it("the Dimensions table is marked to stack on phones, and every cell names its column; the header separators are only dots", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    await user.click(screen.getByRole("tab", { name: "Dimensions" }));
    const table = within(panel()).getByRole("table");
    expect(table.classList.contains("stack-phone")).toBe(true);
    for (const row of within(table).getAllByRole("row").slice(1)) {
      expect([...row.querySelectorAll("td")].map((td) => td.dataset.label)).toEqual(["Room", "Dimensions", "Level", "Equipment"]);
    }
    // The dots between address, phone and size are their own elements, so phones can hide them (salon-details.css).
    for (const sep of document.querySelectorAll("#head .sub .sep")) expect(sep.textContent).toBe("·");
  });

  it("the tabs keep tablist semantics: one tablist, every tab a button with aria-selected and aria-controls", async () => {
    const user = setup();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    const list = screen.getByRole("tablist", { name: "Sections" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs).toHaveLength(9);
    for (const t of tabs) expect(t).toHaveAttribute("aria-controls", "stc-panel");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(tabs.filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent)).toEqual(["HVAC"]);
  });
});

describe("SalonDetailsApp with sample data", () => {
  it("labels every view as sample data", async () => {
    const user = userEvent.setup();
    render(<SalonDetailsApp data={makeFixture()} today={TODAY} sample />);
    expect(screen.getByTestId("salon-details")).toHaveAttribute("data-sample", "true");
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    await user.click(within(rail()).getByRole("button", { name: /Testville/ }));
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    expect(screen.queryByText(/Read-only view of Marissa/)).not.toBeInTheDocument();
  });

  it("says the Hub is the master for real data", () => {
    setup();
    expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
    expect(screen.getByText(/Salon Details is maintained in the Leadership Hub/)).toBeInTheDocument();
    expect(screen.queryByText(/Read-only view of Marissa/)).not.toBeInTheDocument();
  });
});
