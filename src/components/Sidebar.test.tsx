import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

let path = "/meetings";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

const links = () => screen.getAllByRole("link").map((a) => a.textContent);

describe("Sidebar", () => {
  it("shows the whole navigation by default (admins and existing roles), without the old big Ask Sunny / Ask Bubbles buttons", () => {
    render(<Sidebar />);
    expect(screen.getAllByRole("navigation", { name: "Primary" })[0]).toBeTruthy();
    expect(links()).toEqual(expect.arrayContaining(["Home", "Meetings", "Calendar", "Business Plan", "Reference", "Quarterly Tracker", "AI Training", "Org Chart", "Salon Details", "Leases", "BCS Lease Book", "STC Lease Book", "Financials"]));
    expect(links()).not.toContain("Ask Sunny");
    expect(links()).not.toContain("Ask Bubbles");
  });
  // AI Training was added for meetings-only people too (the owner's choice, 30 Nov 2026: "everyone signed in").
  it("shows only Meetings, Calendar and AI Training to a meetings-only person (no switcher, no other pages)", () => {
    render(<Sidebar mode="managers" footer={<button>Sign out</button>} />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    expect(Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Meetings", "/meetings"], ["Calendar", "/meetings/calendar"], ["AI Training", "/ai-training"]]);
    expect(screen.queryByText("Ask Sunny")).toBeNull();
    expect(screen.queryByText("Ask Bubbles")).toBeNull();
    expect(screen.getByText("Sign out")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Meetings" }).getAttribute("aria-current")).toBe("page");
  });
  it("shows no destinations while the roles load", () => {
    render(<Sidebar mode="pending" />);
    expect(links()).toEqual(["JB & AssociatesLeadership Hub"]);
  });
  it("is hidden on the sign-in and no-access pages", () => {
    path = "/login";
    const { container } = render(<Sidebar mode="managers" />);
    expect(container.innerHTML).toBe("");
    path = "/meetings";
  });

  it("has no Reporting link unless it is switched on for the person (navigation exactly as before)", () => {
    render(<Sidebar />);
    expect(screen.queryByRole("link", { name: "Reporting" })).toBeNull();
  });
  it("shows Reporting just before Financials when switched on, never to a meetings-only or limited person", () => {
    const { unmount } = render(<Sidebar showReporting />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    const labels = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
    expect(labels.indexOf("Reporting")).toBe(labels.indexOf("Financials") - 1);
    expect(nav.querySelector('a[href="/reporting"]')).toBeTruthy();
    unmount();
    for (const mode of ["managers", "salon", "maintenance"] as const) {
      const r = render(<Sidebar mode={mode} showReporting />);
      expect(screen.queryByRole("link", { name: "Reporting" })).toBeNull();
      r.unmount();
    }
  });

  it("shows Salon Details, Leases and AI Training to a salon-only person, and the brand goes to Salon Details", () => {
    render(<Sidebar mode="salon" />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    expect(Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["AI Training", "/ai-training"],
      ["Salon Details", "/salon"],
      ["Leases", "/leases"],
      ["BCS Lease Book", "/leases/bcs"],
      ["STC Lease Book", "/leases/stc"],
    ]);
    expect(screen.getByRole("link", { name: /Leadership Hub/ }).getAttribute("href")).toBe("/salon");
    expect(screen.queryByRole("button", { name: /Switch app/ })).toBeNull();
  });

  it("adds Meetings and Calendar for a Maintenance salon viewer, and no other L10 pages", () => {
    path = "/meetings/maintenance";
    render(<Sidebar mode="maintenance" />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    expect(Array.from(nav.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Meetings", "Calendar", "AI Training", "Salon Details", "Leases", "BCS Lease Book", "STC Lease Book"]);
    expect(screen.queryByRole("link", { name: "Home" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Financials" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Quarterly Tracker" })).toBeNull();
    expect(screen.getByRole("link", { name: /Leadership Hub/ }).getAttribute("href")).toBe("/meetings");
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeTruthy();
    path = "/meetings";
  });
});

describe("Sidebar inside a meeting", () => {
  it("is replaced by one small link back to the hub (a meeting is its own full screen)", () => {
    path = "/meetings/leadership";
    render(<Sidebar />);
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
    // Only the slim "Switch app" links remain.
    expect(screen.getAllByRole("link", { name: "Ask Sunny" })).toHaveLength(1);
    expect(within(screen.getByRole("navigation", { name: "Switch app" })).getByRole("link", { name: "Ask Sunny" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Leadership Hub" })).toHaveAttribute("href", "/");
    path = "/meetings";
  });
  it("stays on the picker, recaps and org chart, and for meetings-only people", () => {
    for (const p of ["/meetings", "/meetings/recaps", "/meetings/org-chart"]) {
      path = p;
      const { unmount } = render(<Sidebar />);
      expect(screen.getAllByRole("navigation", { name: "Primary" }).length).toBe(1);
      unmount();
    }
    path = "/meetings/stc-dm";
    render(<Sidebar mode="managers" />);
    expect(screen.getByRole("link", { name: "Meetings" })).toBeInTheDocument();
    path = "/meetings";
  });
});

describe("Change password links", () => {
  it("is in the slim meeting bar when asked for", () => {
    path = "/meetings/leadership";
    render(<Sidebar passwordLink />);
    expect(screen.getByRole("link", { name: "Change password" })).toHaveAttribute("href", "/account/password");
    path = "/meetings";
  });
  it("is not in the bar by default", () => {
    path = "/meetings/leadership";
    render(<Sidebar />);
    expect(screen.queryByRole("link", { name: "Change password" })).toBeNull();
    path = "/meetings";
  });
  it("sits in the footer for meetings-only people too", () => {
    render(<Sidebar mode="managers" footer={<a href="/account/password">Change password</a>} />);
    expect(screen.getByRole("link", { name: "Change password" })).toBeInTheDocument();
  });
});

describe("Switch app", () => {
  it("puts the Switch app menu at the very bottom of the rail, for everyone except meetings-only people and the loading state", () => {
    const { unmount } = render(<Sidebar footer={<button>Sign out</button>} />);
    const aside = screen.getByRole("complementary");
    const trigger = within(aside).getByRole("button", { name: "Switch app — current: Leadership Hub" });
    // Last control in the rail: after the Ask buttons and the footer (Sign out).
    const controls = Array.from(aside.querySelectorAll("a, button"));
    expect(controls.at(-1)).toBe(trigger);
    expect(controls.indexOf(screen.getByRole("button", { name: "Sign out" }))).toBeLessThan(controls.indexOf(trigger));
    expect(aside.querySelector('nav[aria-label="Switch app"]')).toBeNull(); // nothing left under the logo
    unmount();
    for (const mode of ["managers", "pending", "salon", "maintenance"] as const) {
      const r = render(<Sidebar mode={mode} />);
      expect(screen.queryByRole("button", { name: /Switch app/ })).toBeNull();
      r.unmount();
    }
  });
  it("no longer has the big Ask Sunny / Ask Bubbles buttons: the rail's footer is the footer you pass, then the Switch app menu", () => {
    render(<Sidebar footer={<button>Sign out</button>} />);
    const aside = screen.getByRole("complementary");
    expect(within(aside).queryByRole("link", { name: "Ask Sunny" })).toBeNull();
    expect(within(aside).queryByRole("link", { name: "Ask Bubbles" })).toBeNull();
    const last = Array.from(aside.querySelectorAll("a, button")).slice(-2).map((e) => e.getAttribute("aria-label") ?? e.textContent);
    expect(last).toEqual(["Sign out", "Switch app — current: Leadership Hub"]);
  });
  it("puts the other two apps in the slim meeting bar", () => {
    path = "/meetings/leadership";
    render(<Sidebar />);
    const bar = within(screen.getByRole("navigation", { name: "Switch app" }));
    expect(bar.getAllByRole("link").map((a) => a.textContent)).toEqual(["Ask Sunny", "Ask Bubbles"]);
    path = "/meetings";
  });
  it("gives meetings-only people no switcher inside a meeting either (their sidebar stays)", () => {
    path = "/meetings/stc-dm";
    render(<Sidebar mode="managers" />);
    expect(screen.queryByRole("navigation", { name: "Switch app" })).toBeNull();
    path = "/meetings";
  });
});

describe("the old L10 Meeting tab", () => {
  it("is gone from the navigation in every mode (Meetings replaces it)", () => {
    for (const mode of ["full", "managers", "pending", "salon", "maintenance"] as const) {
      const { unmount } = render(<Sidebar mode={mode} />);
      expect(screen.queryByRole("link", { name: "L10 Meeting" })).toBeNull();
      unmount();
    }
    const { unmount } = render(<Sidebar />);
    expect(screen.getByRole("link", { name: "Meetings" })).toHaveAttribute("href", "/meetings");
    unmount();
  });
});

describe("activeHref", () => {
  it("picks the most specific nav item, so the tracker is not also Meetings", async () => {
    const { activeHref } = await import("./Sidebar");
    expect(activeHref("/meetings/tracker")).toBe("/meetings/tracker");
    expect(activeHref("/meetings/tracker/history/3")).toBe("/meetings/tracker");
    expect(activeHref("/meetings/leadership")).toBe("/meetings");
    expect(activeHref("/")).toBe("/");
    expect(activeHref("/meetingsx")).toBeNull();
    expect(activeHref("/leases/stc")).toBe("/leases/stc");
    expect(activeHref("/leases/bcs")).toBe("/leases/bcs");
    expect(activeHref("/leases/docs/empire/lease.pdf")).toBe("/leases");
  });
});

// Phones (below 847px; a leadership member's request via the owner, 16 Nov 2026): the sidebar is a slim bar with a Menu button
// that opens the nav as a sheet. The layout is CSS (checked at 390px in e2e/mobile.meetings-fixture.spec.ts); these
// check the behaviour.
describe("Sidebar on a phone: the Menu button", () => {
  const menu = () => screen.getByRole("button", { name: "Menu" });
  const sheet = () => document.getElementById("hub-menu")!;
  const setPhone = (phone: boolean) =>
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: phone && q.includes("847"), media: q, addEventListener() {}, removeEventListener() {} }));

  it("opens and closes the sheet with the nav items (same groups), the footer and Switch app; focus goes in and back", async () => {
    const user = userEvent.setup();
    render(<Sidebar footer={<a href="/account/password">Change password</a>} />);
    expect(menu()).toHaveAttribute("aria-expanded", "false");
    expect(menu()).toHaveAttribute("aria-controls", "hub-menu");
    expect(sheet().dataset.open).toBe("false");
    await user.click(menu());
    expect(menu()).toHaveAttribute("aria-expanded", "true");
    expect(sheet().dataset.open).toBe("true");
    const s = within(sheet());
    expect(within(s.getByRole("navigation", { name: "Primary" })).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Meetings", "Calendar", "Business Plan", "Reference", "Quarterly Tracker", "AI Training", "Org Chart", "Salon Details", "Leases", "BCS Lease Book", "STC Lease Book", "Financials"]);
    expect(s.getByText("Overview")).toBeTruthy();
    expect(s.getByText("Operations")).toBeTruthy();
    expect(s.getByRole("link", { name: "Change password" })).toBeTruthy();
    expect(s.getByRole("button", { name: /Switch app/ })).toBeTruthy();
    expect(sheet().contains(document.activeElement)).toBe(true);
    await user.click(menu());
    expect(menu()).toHaveAttribute("aria-expanded", "false");
  });

  it("Esc closes it and focus goes back to the Menu button; so does a tap outside", async () => {
    const user = userEvent.setup();
    render(<Sidebar />);
    await user.click(menu());
    await user.keyboard("{Escape}");
    expect(menu()).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(menu()).toHaveFocus());
    await user.click(menu());
    await user.click(screen.getByTestId("hub-menu-backdrop"));
    expect(menu()).toHaveAttribute("aria-expanded", "false");
  });

  it("a link closes it, and on a phone Meetings goes to /meetings (no pop-up)", async () => {
    setPhone(true);
    path = "/";
    const user = userEvent.setup();
    render(<Sidebar loadMeetings={vi.fn()} />);
    await user.click(menu());
    const meetings = within(sheet()).getByRole("link", { name: "Meetings" });
    let followed = false;
    const onClick = (e: MouseEvent) => {
      followed = !e.defaultPrevented;
      e.preventDefault(); // jsdom: stop the navigation itself
    };
    document.addEventListener("click", onClick);
    await user.click(meetings);
    document.removeEventListener("click", onClick);
    expect(followed).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Meetings" })).toBeNull();
    expect(menu()).toHaveAttribute("aria-expanded", "false");
    vi.unstubAllGlobals();
    path = "/meetings";
  });

  it("is not shown on a meeting page (the slim meeting bar is unchanged) and has no Menu while the roles load without a footer", () => {
    path = "/meetings/stc-dm";
    const { unmount } = render(<Sidebar />);
    expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
    unmount();
    path = "/meetings";
    render(<Sidebar mode="pending" />);
    expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
  });
});
