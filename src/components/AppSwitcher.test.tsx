import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAppLinks } from "@/lib/app-links";
import { AppSwitcher } from "./AppSwitcher";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

describe("AppSwitcher", () => {
  it("shows the three apps, marks the hub as the current one, and the others as plain links in the same tab", () => {
    render(<AppSwitcher links={resolveAppLinks({})} />);
    const nav = screen.getByRole("navigation", { name: "Switch app" });
    const items = within(nav).getAllByRole("link");
    expect(items.map((a) => a.textContent)).toEqual(["Leadership Hub", "Ask Sunny", "Ask Bubbles"]);
    expect(within(nav).getByRole("link", { name: "Leadership Hub" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Ask Sunny" })).not.toHaveAttribute("aria-current");
    expect(within(nav).getByRole("link", { name: "Ask Sunny" })).toHaveAttribute("href", "https://ask-sunny.vercel.app");
    expect(within(nav).getByRole("link", { name: "Ask Bubbles" })).toHaveAttribute("href", "https://askbubbles.vercel.app");
    for (const a of items) expect(a).not.toHaveAttribute("target"); // same tab
  });
  it("links to the addresses it is given", () => {
    render(<AppSwitcher links={resolveAppLinks({ sunny: "https://sunny.example.test", bubbles: "https://bubbles.example.test" })} />);
    expect(screen.getByRole("link", { name: "Ask Sunny" })).toHaveAttribute("href", "https://sunny.example.test");
    expect(screen.getByRole("link", { name: "Ask Bubbles" })).toHaveAttribute("href", "https://bubbles.example.test");
  });
});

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
    expect(aside.getByRole("navigation", { name: "Switch app" })).toBeInTheDocument();
    const sunnyLinks = aside.getAllByRole("link", { name: "Ask Sunny" });
    expect(sunnyLinks.map((a) => a.getAttribute("href"))).toEqual(["https://ask-sunny.vercel.app", "/?assistant=sunny#assistant"]);
    const bubblesLinks = aside.getAllByRole("link", { name: "Ask Bubbles" });
    expect(bubblesLinks.map((a) => a.getAttribute("href"))).toEqual(["https://askbubbles.vercel.app", "/?assistant=bubbles#assistant"]);
  });

  it("with the settings the existing buttons still open the configured address in a new tab, and the switcher uses it too", async () => {
    vi.stubEnv("NEXT_PUBLIC_ASK_SUNNY_URL", "https://sunny.example.test");
    vi.stubEnv("NEXT_PUBLIC_ASK_BUBBLES_URL", "https://bubbles.example.test");
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const aside = within(screen.getByRole("complementary"));
    const [switcherSunny, button] = aside.getAllByRole("link", { name: "Ask Sunny" });
    expect(switcherSunny).toHaveAttribute("href", "https://sunny.example.test");
    expect(switcherSunny).not.toHaveAttribute("target");
    expect(button).toHaveAttribute("href", "https://sunny.example.test");
    expect(button).toHaveAttribute("target", "_blank");
    expect(button).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("the primary navigation items are unchanged", async () => {
    vi.resetModules();
    const { Sidebar } = await import("./Sidebar");
    render(<Sidebar />);
    const nav = within(screen.getByRole("navigation", { name: "Primary" }));
    expect(nav.getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "L10 Meeting", "Meetings", "Business Plan", "Org Chart", "Salon Details", "Leases", "Financials"]);
  });
});

describe("AppSwitcher bar variant", () => {
  it("lists only the other apps as plain links", () => {
    render(<AppSwitcher variant="bar" />);
    const nav = screen.getByRole("navigation", { name: "Switch app" });
    expect(Array.from(nav.querySelectorAll("a")).map((a) => a.textContent)).toEqual(["Ask Sunny", "Ask Bubbles"]);
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });
});
