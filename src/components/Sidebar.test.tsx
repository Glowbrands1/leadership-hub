import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

let path = "/meetings";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

const links = () => screen.getAllByRole("link").map((a) => a.textContent);

describe("Sidebar", () => {
  it("shows the whole navigation by default (admins and existing roles), without the old big Ask Sunny / Ask Bubbles buttons", () => {
    render(<Sidebar />);
    expect(screen.getAllByRole("navigation", { name: "Primary" })[0]).toBeTruthy();
    expect(links()).toEqual(expect.arrayContaining(["Home", "Meetings", "Business Plan", "Reference", "Quarterly Tracker", "Org Chart", "Salon Details", "Leases", "Financials"]));
    expect(links()).not.toContain("Ask Sunny");
    expect(links()).not.toContain("Ask Bubbles");
  });
  it("shows only Meetings to a meetings-only person (no switcher, no other pages)", () => {
    render(<Sidebar mode="managers" footer={<button>Sign out</button>} />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    expect(Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Meetings", "/meetings"]]);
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
  it("shows Reporting just before Financials when switched on, never to a meetings-only person", () => {
    const { unmount } = render(<Sidebar showReporting />);
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    const labels = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
    expect(labels.indexOf("Reporting")).toBe(labels.indexOf("Financials") - 1);
    expect(nav.querySelector('a[href="/reporting"]')).toBeTruthy();
    unmount();
    render(<Sidebar mode="managers" showReporting />);
    expect(screen.queryByRole("link", { name: "Reporting" })).toBeNull();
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
    for (const mode of ["managers", "pending"] as const) {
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
    for (const mode of ["full", "managers", "pending"] as const) {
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
  });
});
