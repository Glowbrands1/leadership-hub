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
});
