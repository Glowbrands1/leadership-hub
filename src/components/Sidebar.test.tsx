import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

let path = "/meetings";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

const links = () => screen.getAllByRole("link").map((a) => a.textContent);

describe("Sidebar", () => {
  it("shows the whole navigation and the assistants by default (admins and existing roles)", () => {
    render(<Sidebar />);
    expect(screen.getAllByRole("navigation", { name: "Primary" })[0]).toBeTruthy();
    expect(links()).toEqual(expect.arrayContaining(["Home", "L10 Meeting", "Meetings", "Business Plan", "Org Chart", "Salon Details", "Leases", "Financials", "Ask Sunny", "Ask Bubbles"]));
  });
  it("shows only Meetings to a meetings-only person (no assistants, no other pages)", () => {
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
