import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MEETING_CATALOG, MEETING_KEYS, cadenceLabel } from "@/lib/meetings/config";
import { MeetingCards } from "./MeetingCards";

const info = (key: keyof typeof MEETING_CATALOG) => ({ key, ...MEETING_CATALOG[key] });
const all = MEETING_KEYS.map(info);

describe("MeetingCards", () => {
  it("an admin sees five unlocked cards, each with an Open link, and the subtitle above them", () => {
    render(<MeetingCards meetings={all} />);
    expect(screen.getByText("Only the meetings you're a member of are unlocked.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Open / }).map((a) => a.getAttribute("href"))).toEqual(MEETING_KEYS.map((k) => `/meetings/${k}`));
    expect(screen.queryByText(/Locked/)).toBeNull();
    expect(screen.getByText("STC District Managers · Tuesdays · 58 min")).toBeInTheDocument();
    expect(screen.getByText("BCS District Managers · Tuesdays · 70 min")).toBeInTheDocument();
    expect(screen.getByText("Executive Team · Mondays · 90 min")).toBeInTheDocument();
  });

  it("a stc-dm-only manager sees one unlocked and four locked cards, with no links to the four", () => {
    render(<MeetingCards meetings={[info("stc-dm")]} />);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/meetings/stc-dm"]);
    const cards = screen.getAllByRole("listitem").filter((li) => li.querySelector("h2"));
    expect(cards).toHaveLength(5);
    expect(cards.map((c) => c.querySelector("h2")?.textContent)).toEqual(MEETING_KEYS.map((k) => MEETING_CATALOG[k].name));
    const locked = screen.getAllByText("Locked: you are not a member of this meeting");
    expect(locked).toHaveLength(4);
    for (const key of ["leadership", "bcs-dm", "bcs-gm", "maintenance"] as const) {
      const card = screen.getByRole("region", { name: `${MEETING_CATALOG[key].name} (locked)` });
      expect(within(card).queryByRole("link")).toBeNull();
      expect(card.innerHTML).not.toContain(`/meetings/${key}`);
      expect(card).toHaveAttribute("data-locked", "true");
      // Same wording and member chips as an open card.
      expect(within(card).getByText(MEETING_CATALOG[key].description)).toBeInTheDocument();
      // The BCS DM L10's minutes are its agenda's total since 15 Nov 2026 (cadenceLabel); the others are as stored.
      expect(within(card).getByText(`${MEETING_CATALOG[key].team} · ${cadenceLabel(key, MEETING_CATALOG[key].cadence)}`)).toBeInTheDocument();
      expect(within(card).getByRole("list", { name: "Members" }).children.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("a locked card has a disabled, unavailable 'Locked' button that is not a link and cannot be focused by Tab", () => {
    render(<MeetingCards meetings={[info("leadership")]} />);
    const buttons = screen.getAllByRole("button", { name: "Locked" });
    expect(buttons).toHaveLength(4);
    for (const b of buttons) {
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute("aria-disabled", "true");
      expect(b.closest("a")).toBeNull();
      expect(b).not.toHaveAttribute("href");
    }
  });

  it("shows nothing for someone who is on no meeting (the page keeps its own message)", () => {
    const { container } = render(<MeetingCards meetings={[]} />);
    expect(container.querySelectorAll("h2")).toHaveLength(0);
  });
});
