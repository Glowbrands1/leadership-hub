import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { resolveAppLinks } from "@/lib/app-links";
import { AppSwitchMenu } from "./AppSwitchMenu";

const links = () => resolveAppLinks({ sunny: "https://sunny.example.test", bubbles: "https://bubbles.example.test" });
const trigger = () => screen.getByRole("button", { name: "Switch app — current: Leadership Hub" });

describe("AppSwitchMenu", () => {
  it("is a closed button showing the current app, labelled for screen readers", () => {
    render(<AppSwitchMenu links={links()} />);
    expect(trigger()).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveTextContent("Switch app");
    expect(trigger()).toHaveTextContent("Leadership Hub");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens with the three entries: the current app is highlighted and not a link, the other two are same-tab links", async () => {
    const user = userEvent.setup();
    render(<AppSwitchMenu links={links()} />);
    await user.click(trigger());
    const menu = within(screen.getByRole("menu", { name: "Switch app" }));
    const items = menu.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent?.replace("current", "").trim())).toEqual(["Leadership Hub", "Ask Sunny", "Ask Bubbles"]);
    expect(items[0].tagName).toBe("SPAN");
    expect(items[0]).toHaveAttribute("aria-current", "page");
    expect(items[0]).toHaveAttribute("aria-disabled", "true");
    expect(items[0]).not.toHaveAttribute("href");
    expect(items[1]).toHaveAttribute("href", "https://sunny.example.test");
    expect(items[2]).toHaveAttribute("href", "https://bubbles.example.test");
    for (const i of items.slice(1)) expect(i).not.toHaveAttribute("target");
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
  });

  it("opens upward on a desktop rail and downward on a phone's top row (positioning classes)", async () => {
    const user = userEvent.setup();
    render(<AppSwitchMenu links={links()} />);
    await user.click(trigger());
    const cls = screen.getByRole("menu").className;
    expect(cls).toContain("bottom-full");
    expect(cls).toContain("max-[847px]:top-full");
  });

  it("works from the keyboard: Enter opens and focuses the first link, arrows move, Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    render(<AppSwitchMenu links={links()} />);
    trigger().focus();
    await user.keyboard("{Enter}");
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(screen.getByRole("menuitem", { name: "Ask Sunny" })).toHaveFocus(); // the current app is skipped
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Ask Bubbles" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Ask Sunny" })).toHaveFocus(); // wraps
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Ask Bubbles" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("menuitem", { name: "Ask Sunny" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Ask Bubbles" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("Space opens it too, and ArrowUp from the button opens it on the last entry", async () => {
    const user = userEvent.setup();
    render(<AppSwitchMenu links={links()} />);
    trigger().focus();
    await user.keyboard(" ");
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.keyboard("{ArrowUp}");
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(screen.getByRole("menuitem", { name: "Ask Bubbles" })).toHaveFocus();
  });

  it("closes on a click outside, on choosing a link, and when the button is pressed again", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button>elsewhere</button>
        <AppSwitchMenu links={links()} />
      </>,
    );
    await user.click(trigger());
    await user.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(screen.queryByRole("menu")).toBeNull();
    await user.click(trigger());
    await user.click(screen.getByRole("menuitem", { name: "Ask Sunny" }));
    expect(screen.queryByRole("menu")).toBeNull();
    await user.click(trigger());
    await user.click(trigger());
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
