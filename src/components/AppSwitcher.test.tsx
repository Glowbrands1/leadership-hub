import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppSwitcher } from "./AppSwitcher";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

describe("Sidebar", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("the big Ask Sunny / Ask Bubbles buttons are gone: the Switch app menu replaces them", async () => {
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const aside = within(screen.getByRole("complementary"));
    expect(aside.getByRole("button", { name: "Switch app — current: Leadership Hub" })).toBeInTheDocument();
    expect(aside.queryByRole("link", { name: "Ask Sunny" })).toBeNull();
    expect(aside.queryByRole("link", { name: "Ask Bubbles" })).toBeNull();
  });

  it("the primary navigation items are unchanged", async () => {
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const nav = within(screen.getByRole("navigation", { name: "Primary" }));
    // AI Training added on purpose (30 Nov 2026); the app switcher still adds nothing to the primary nav.
    expect(nav.getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Meetings", "Calendar", "Business Plan", "Reference", "Quarterly Tracker", "AI Training", "Org Chart", "Salon Details", "Leases", "BCS Lease Book", "STC Lease Book", "Financials"]);
  });
});

describe("AppSwitcher bar variant", () => {
  it("lists only the other apps as plain links", () => {
    render(<AppSwitcher />);
    const nav = screen.getByRole("navigation", { name: "Switch app" });
    expect(Array.from(nav.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Ask Sunny", "Ask Bubbles"]);
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });
});
