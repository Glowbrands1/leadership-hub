import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MEETING_CATALOG, MEETING_KEYS, MEMBERS } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import { MAX_AVATARS, MeetingList } from "./MeetingList";

// The Meetings page's list, laid out like Bloom Growth's Meetings panel (the owner's request, 15 Nov 2026). It replaces
// MeetingCards: the same rule (only the meetings the database returns get a link; the others have none) is checked here.
const info = (key: keyof typeof MEETING_CATALOG) => ({ key, ...MEETING_CATALOG[key] });
const all = MEETING_KEYS.map(info);
const links = () => screen.queryAllByRole("link").map((a) => a.getAttribute("href"));

describe("MeetingList", () => {
  it("someone on every meeting gets one row per meeting, each linking to it as before, in the usual order, and no Others tab", () => {
    render(<MeetingList meetings={all} />);
    expect(screen.getByRole("searchbox", { name: "Search by title or attendee" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("heading", { name: "My meetings" })).toBeInTheDocument();
    expect(links()).toEqual(MEETING_KEYS.map((k) => `/meetings/${k}`));
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(MEETING_KEYS.map((k) => MEETING_CATALOG[k].name));
    // The DM L10s' minutes are their agenda's total (cadenceLabel, 15 Nov 2026); the others are as stored.
    expect(screen.getByText("STC District Managers · Tuesdays · 58 min")).toBeInTheDocument();
    expect(screen.getByText("BCS District Managers · Tuesdays · 70 min")).toBeInTheDocument();
    expect(screen.getByText("Executive Team · Mondays · 90 min")).toBeInTheDocument();
  });

  // Others grew from 4 to 7 on 17 Nov 2026 (the three STC SD L10s).
  it("a stc-dm-only manager: My meetings (1) links to it; Others (7) lists the rest with no link at all", async () => {
    const user = userEvent.setup();
    render(<MeetingList meetings={[info("stc-dm")]} />);
    expect(screen.getByRole("tab", { name: "My meetings (1)" })).toHaveAttribute("aria-selected", "true");
    expect(links()).toEqual(["/meetings/stc-dm"]);
    await user.click(screen.getByRole("tab", { name: "Others (7)" }));
    expect(links()).toEqual([]);
    const rows = within(screen.getByRole("list", { name: "Others" })).getAllByRole("listitem").filter((li) => li.dataset.locked);
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      expect(row.innerHTML).not.toMatch(/href=/);
      expect(row).toHaveTextContent("locked: you are not a member of this meeting");
    }
    expect(screen.getByText("Only the meetings you're a member of are unlocked.")).toBeInTheDocument();
  });

  it("search filters by meeting name or by attendee, and says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<MeetingList meetings={all} />);
    const search = screen.getByRole("searchbox", { name: "Search by title or attendee" });
    await user.type(search, "maint");
    expect(links()).toEqual(["/meetings/maintenance"]);
    // An attendee on the STC DM L10 and her own SD L10 only (by full name, and by first name). Was the STC DM L10 alone
    // until 17 Nov 2026, when each STC DM got her district's SD L10.
    const only = MEMBERS["stc-sd-one"][0];
    expect(MEETING_KEYS.filter((k) => MEMBERS[k].includes(only))).toEqual(["stc-dm", "stc-sd-one"]);
    await user.clear(search);
    await user.type(search, displayName(only));
    expect(links()).toEqual(["/meetings/stc-dm", "/meetings/stc-sd-one"]);
    await user.clear(search);
    await user.type(search, only.toLowerCase());
    expect(links()).toContain("/meetings/stc-dm");
    await user.clear(search);
    await user.type(search, "zzzz");
    expect(links()).toEqual([]);
    expect(screen.getByText("No meetings match your search.")).toBeInTheDocument();
  });

  it("the A–Z toggle sorts by name and back to the usual order", async () => {
    const user = userEvent.setup();
    render(<MeetingList meetings={all} />);
    const names = () => screen.getAllByRole("link").map((a) => a.textContent ?? "");
    const usual = names();
    const az = screen.getByRole("button", { name: "A–Z" });
    expect(az).toHaveAttribute("aria-pressed", "false");
    await user.click(az);
    expect(az).toHaveAttribute("aria-pressed", "true");
    expect(names()).toEqual([...usual].sort((a, b) => a.localeCompare(b)));
    await user.click(az);
    expect(names()).toEqual(usual);
  });

  it("shows up to four initials avatars with the full name on hover", () => {
    render(<MeetingList meetings={all} />);
    for (const key of MEETING_KEYS) {
      const avatars = within(screen.getByRole("list", { name: `Attendees of ${MEETING_CATALOG[key].name}` })).getAllByRole("listitem");
      const full = MEMBERS[key].map(displayName);
      expect(avatars).toHaveLength(Math.min(MAX_AVATARS, full.length));
      expect(avatars.map((a) => a.getAttribute("title"))).toEqual(full.slice(0, MAX_AVATARS));
      expect(avatars[0].textContent).toMatch(/^[A-Z]{1,2}$/);
    }
  });

  it('"+N" opens the full attendee list on click, hover or keyboard, and Esc closes it', async () => {
    const user = userEvent.setup();
    render(<MeetingList meetings={all} />);
    const key = MEETING_KEYS.find((k) => MEMBERS[k].length > MAX_AVATARS)!;
    const name = MEETING_CATALOG[key].name;
    const full = MEMBERS[key].map(displayName);
    const more = screen.getByRole("button", { name: `Show all ${full.length} attendees of ${name}` });
    expect(more).toHaveTextContent(`+${full.length - MAX_AVATARS}`);
    expect(more).toHaveAttribute("aria-expanded", "false");
    const list = () => screen.queryByRole("list", { name: `All attendees of ${name}` });

    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(within(list()!).getAllByRole("listitem").map((li) => li.lastChild?.textContent)).toEqual(full);
    await user.keyboard("{Escape}");
    expect(list()).toBeNull();
    expect(more).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(list()).not.toBeNull();
    await user.keyboard("{Escape}");
    expect(list()).toBeNull();

    await user.unhover(more); // the pointer is still on "+N" from the click above
    await user.hover(more);
    expect(list()).not.toBeNull();
    await user.unhover(more);
    expect(list()).toBeNull();
  });

  it('the "+N" list is portalled out of the panel (a card below clipped it) and opens above when there is no room below', async () => {
    const user = userEvent.setup();
    render(<MeetingList meetings={all} />);
    const key = MEETING_KEYS.find((k) => MEMBERS[k].length > MAX_AVATARS)!;
    const name = MEETING_CATALOG[key].name;
    const more = screen.getByRole("button", { name: new RegExp(`^Show all \\d+ attendees of ${name}$`) });
    await user.click(more);
    const list = screen.getByRole("list", { name: `All attendees of ${name}` });
    // Not inside the meetings panel (the owner's report, 15 Nov 2026): a child of the page, fixed next to its button.
    expect(screen.getByRole("region", { name: "Meetings" }).contains(list)).toBe(false);
    expect(list.parentElement).toBe(document.body);
    expect(list.style.position).toBe("fixed");
    expect(list).toHaveAttribute("data-placement", "below");
    expect(list.className).toContain("max-h-64");
    expect(list.className).toContain("overflow-y-auto");
    await user.keyboard("{Escape}");
    // A button near the bottom of the window: the list opens upwards.
    const rect = { top: window.innerHeight - 40, bottom: window.innerHeight - 8, left: 900, right: 932, width: 32, height: 32, x: 900, y: window.innerHeight - 40, toJSON: () => ({}) };
    more.getBoundingClientRect = () => rect as DOMRect;
    await user.click(more);
    const up = screen.getByRole("list", { name: `All attendees of ${name}` });
    expect(up).toHaveAttribute("data-placement", "above");
    expect(up.style.bottom).toBe(`${window.innerHeight - rect.top + 4}px`);
  });

  it("shows nothing for someone who is on no meeting (the page keeps its own message)", () => {
    const { container } = render(<MeetingList meetings={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
