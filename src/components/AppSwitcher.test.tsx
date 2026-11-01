import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppSwitcher } from "./AppSwitcher";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

describe("Sidebar: the switcher is added and the existing buttons are unchanged", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("without settings the Ask Sunny and Ask Bubbles buttons still open the Home assistant panel", async () => {
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const aside = within(screen.getByRole("complementary"));
    expect(aside.getByRole("button", { name: "Switch app — current: Leadership Hub" })).toBeInTheDocument();
    expect(aside.getByRole("link", { name: "Ask Sunny" })).toHaveAttribute("href", "/?assistant=sunny#assistant");
    expect(aside.getByRole("link", { name: "Ask Bubbles" })).toHaveAttribute("href", "/?assistant=bubbles#assistant");
  });

  it("with the settings the existing buttons still open the configured address in a new tab", async () => {
    vi.stubEnv("NEXT_PUBLIC_ASK_SUNNY_URL", "https://sunny.example.test");
    vi.stubEnv("NEXT_PUBLIC_ASK_BUBBLES_URL", "https://bubbles.example.test");
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const aside = within(screen.getByRole("complementary"));
    const button = aside.getByRole("link", { name: "Ask Sunny" });
    expect(button).toHaveAttribute("href", "https://sunny.example.test");
    expect(button).toHaveAttribute("target", "_blank");
    expect(button).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("the primary navigation items are unchanged", async () => {
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const nav = within(screen.getByRole("navigation", { name: "Primary" }));
    expect(nav.getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Meetings", "Business Plan", "Org Chart", "Salon Details", "Leases", "Financials"]);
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
