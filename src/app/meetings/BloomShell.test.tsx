import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import { mmddyyyy } from "@/lib/meetings/bloom";
import { MEETING_LEADER, MEMBERS } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import type { LoadedMeeting, MeetingInfo, RecapRow } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// The parts every page of a Bloom-style meeting shares (the DM L10s; the owner's request, 15 Nov 2026): Meeting Notes
// under the agenda, "Last meeting's summary" on top, and the New Issue bar at the bottom. Synthetic data only.
const info = (key: string, name: string): MeetingInfo => ({ key, name, team: "Test team", cadence: "Tuesdays · 90 min", description: "" });
const ok = (version: number): SaveOutcome => ({ ok: true, version, updatedAt: "2026-11-01T00:00:00Z" });
const recap = (over: Partial<RecapRow> = {}): RecapRow => ({
  id: "r1",
  meeting_key: "stc-dm",
  session_id: "s1",
  held_at: "2026-11-10T16:00:00Z",
  rating_avg: 8.5,
  attendee_count: 2,
  duration_seconds: 3480,
  cascade: "Share the new schedule",
  attendees: [
    { name: "Avery Quill", rating: 9 },
    { name: "Bo Lark", rating: 8 },
  ],
  open_todos: [],
  resolved_issues: ["Front desk coverage"],
  ...over,
});

function setup(key = "stc-dm", over: { doc?: Record<string, unknown>; recaps?: RecapRow[]; loadProblems?: string[] } = {}) {
  const save = vi.fn().mockResolvedValue(ok(4));
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: over.doc ?? {} };
  const user = userEvent.setup();
  render(<MeetingView info={info(key, "Test L10")} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-15" recaps={over.recaps} loadProblems={over.loadProblems} />);
  const lastDoc = async () => {
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save.mock.calls.at(-1)![2] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { user, save, lastDoc };
}

describe("Bloom-style meeting pages: what every page shares", () => {
  for (const key of ["stc-dm", "bcs-dm"]) {
    it(`${key}: Meeting Notes under the agenda opens the shared notes pad in a side panel; it saves as meetingNotes; Esc closes it`, async () => {
      const { user, lastDoc } = setup(key, { doc: { meetingNotes: "Earlier note" } });
      const agenda = within(screen.getByRole("region", { name: "Agenda" }));
      const button = agenda.getByRole("button", { name: /Meeting Notes/ });
      await user.click(button);
      const panel = screen.getByRole("dialog", { name: "Meeting Notes" });
      // Not inside the agenda card: a fixed panel there was pinned to the card and showed on the left, half off-screen
      // (the owner's report, 15 Nov 2026). It is portalled to the page instead, with its title next to the close button.
      expect(screen.getByRole("region", { name: "Agenda" }).contains(panel)).toBe(false);
      expect(panel.parentElement).toBe(document.body);
      expect(within(panel).getByRole("heading", { name: "Meeting Notes" })).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Close meeting notes" })).toBeInTheDocument();
      const field = within(panel).getByLabelText("Meeting notes");
      expect(field).toHaveValue("Earlier note");
      await user.type(field, " and more");
      await waitFor(async () => expect((await lastDoc()).meetingNotes).toBe("Earlier note and more"));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name: "Meeting Notes" })).toBeNull();
      await waitFor(() => expect(button).toHaveFocus());
    });
  }

  it("Last meeting's summary is collapsed by default and opens on the most recent meeting", async () => {
    // A Bloom import from before the recap: the recap (newer) is the one shown.
    const { user } = setup("stc-dm", { recaps: [recap()], doc: { meetingHistory: [{ id: "b1", source: "bloom-growth", startedAt: "2026-10-01T16:00:00Z", endedAt: null, attendees: [], issuesSolvedCount: 3 }] } });
    const card = screen.getByRole("region", { name: "Last meeting's summary" });
    const toggle = within(card).getByRole("button", { name: /Last meeting's summary/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(card).queryByTestId("last-meeting-summary")).toBeNull();
    expect(toggle).toHaveTextContent(mmddyyyy("2026-11-10T16:00:00Z"));
    await user.click(toggle);
    const body = within(within(card).getByTestId("last-meeting-summary"));
    expect(body.getByText("Meeting rating").nextSibling).toHaveTextContent("8.5");
    expect(body.getByText("Issues solved").nextSibling).toHaveTextContent("1");
    expect(body.getByText("Total time").nextSibling).toHaveTextContent("58m");
    expect(body.getByText("Front desk coverage")).toBeInTheDocument();
    expect(body.getByText("Share the new schedule")).toBeInTheDocument();
    expect(within(body.getByRole("list", { name: "Ratings" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["9Avery Quill", "8Bo Lark"]);
  });

  it("Last meeting's summary renders solved issues stored as { title, owner } (newer recaps) as well as plain titles", async () => {
    const { user } = setup("stc-dm", { recaps: [recap({ resolved_issues: [{ title: "Door lock", owner: "Bo Lark" }, "Old style title"] })] });
    await user.click(screen.getByRole("button", { name: /Last meeting's summary/ }));
    const body = within(screen.getByTestId("last-meeting-summary"));
    expect(body.getByText("Door lock")).toBeInTheDocument();
    expect(body.getByText("Old style title")).toBeInTheDocument();
    expect(body.getByText("Issues solved").nextSibling).toHaveTextContent("2");
  });

  it("Last meeting's summary says so when there is no past meeting yet", async () => {
    const { user } = setup("bcs-dm");
    await user.click(screen.getByRole("button", { name: /Last meeting's summary/ }));
    expect(screen.getByText(/No past meeting yet/)).toBeInTheDocument();
  });

  it("the New Issue bar replaces the floating Add to IDS: owner, the issue, Enter; it saves with the owner and who added it", async () => {
    const { user, lastDoc } = setup("stc-dm");
    expect(screen.queryByRole("button", { name: "Add to IDS" })).toBeNull();
    const bar = within(screen.getByRole("form", { name: "New Issue" }));
    const owners = within(bar.getByLabelText("Issue owner")).getAllByRole("option").map((o) => o.textContent);
    expect(owners.length).toBeGreaterThan(1);
    await user.selectOptions(bar.getByLabelText("Issue owner"), owners[1]!);
    await user.type(bar.getByRole("textbox", { name: "New Issue" }), "Late shift handover{Enter}");
    await waitFor(async () => expect((await lastDoc()).issues.at(-1)).toMatchObject({ title: "Late shift handover", owner: owners[1], resolved: false }));
    expect(bar.getByRole("textbox", { name: "New Issue" })).toHaveValue("");
  });

  it("every attendee can add an issue as themselves: the leader and the signed-in person are owners even when the meeting's people list leaves them out", async () => {
    // The STC DM L10 shows its three DMs only; its leader and anyone else in the meeting could not pick themselves (3 Dec 2026).
    const save = vi.fn().mockResolvedValue(ok(4));
    const user = userEvent.setup();
    render(<MeetingView info={info("stc-dm", "Test L10")} initial={{ version: 3, updatedAt: null, doc: {} }} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u-robin", label: "Robin" }} mentionPeople={[{ id: "u-robin", name: "Robin Vale" }]} pollMs={0} debounceMs={0} today="2026-11-15" />);
    const leader = displayName(MEETING_LEADER["stc-dm"]);
    const bar = within(screen.getByRole("form", { name: "New Issue" }));
    const owners = within(bar.getByLabelText("Issue owner")).getAllByRole("option").map((o) => o.textContent);
    expect(owners).toEqual(expect.arrayContaining([...MEMBERS["stc-dm"].map(displayName), leader, "Robin Vale"]));
    expect(new Set(owners).size).toBe(owners.length);
    // It starts on the signed-in person, and the issue saves as theirs.
    expect(bar.getByLabelText("Issue owner")).toHaveValue("Robin Vale");
    await user.type(bar.getByRole("textbox", { name: "New Issue" }), "Booking gaps{Enter}");
    await waitFor(() => expect((save.mock.calls.at(-1)![2] as { issues: unknown[] }).issues.at(-1)).toMatchObject({ title: "Booking gaps", owner: "Robin Vale", addedBy: "Robin Vale" }));
    // The IDS page's own quick-add offers the same people.
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getAllByRole("button", { name: /· IDS/ })[0]);
    const quick = screen.getAllByLabelText("Issue owner").find((el) => !el.closest('form[aria-label="New Issue"]'))!;
    expect(within(quick).getAllByRole("option").map((o) => o.textContent)).toEqual(owners);
    expect(quick).toHaveValue("Robin Vale");
  });

  it('the New Issue bar is inline at the top of each page, not pinned to the bottom ("why is the issue at the bottom? It should be at the top")', async () => {
    const { user } = setup("stc-dm");
    const bar = () => screen.getByRole("form", { name: "New Issue" });
    // The segue page: right under the "Round-robin: check off each attendee as they share" banner.
    const banner = screen.getByText("Round-robin: check off each attendee as they share.").parentElement!;
    expect(banner.nextElementSibling).toBe(bar());
    expect(bar().className).not.toMatch(/\bfixed\b/);
    expect(bar()).not.toHaveAttribute("data-page-fab");
    // Every other agenda page: right after the section's title and hint.
    for (const section of [/Scorecard/, /Rock Review/, /To-do List/, /· IDS/, /Conclude/]) {
      await user.click(within(screen.getByRole("region", { name: "Agenda" })).getAllByRole("button", { name: section })[0]);
      const heading = screen.getByRole("heading", { level: 2, name: new RegExp(section.source.replace("· ", "")) });
      expect(heading.parentElement!.nextElementSibling, `${section}`).toBe(bar());
    }
    // The "i" shortcut still goes to it.
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard("i");
    expect(within(bar()).getByRole("textbox", { name: "New Issue" })).toHaveFocus();
  });

  it("a side load that failed is said, not shown as empty (24 Nov 2026)", () => {
    setup("stc-dm", { loadProblems: ["the last meeting", "the people list"] });
    expect(screen.getByTestId("load-problems").textContent).toBe("Couldn\u2019t load the last meeting or the people list \u2014 refresh to try again.");
  });

  it("nothing is said when every side load worked", () => {
    setup("stc-dm");
    expect(screen.queryByTestId("load-problems")).toBeNull();
  });

  it("other meetings keep their page as it was: Add to IDS, and no notes, summary or bar", () => {
    setup("leadership");
    expect(screen.getAllByRole("button", { name: "Add to IDS" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("form", { name: "New Issue" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Last meeting's summary" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Agenda" })).queryByRole("button", { name: /Meeting Notes/ })).toBeNull();
  });
});

describe("mmddyyyy", () => {
  it("shows dates as Bloom does", () => {
    expect(mmddyyyy("2026-11-03")).toBe("11-03-2026");
    expect(mmddyyyy("11/3/2026")).toBe("11-03-2026");
    // A time is read in Central: 03:00 UTC on 4 Nov is still 3 Nov there.
    expect(mmddyyyy("2026-11-04T03:00:00Z")).toBe("11-03-2026");
    expect(mmddyyyy("")).toBe("");
  });
});
