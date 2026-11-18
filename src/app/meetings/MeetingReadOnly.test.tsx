import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

const info: MeetingInfo = { key: "leadership", name: "Leadership L10", team: "Executive Team", cadence: "Mondays", description: "" };
// An old version that was saved in the middle of a live meeting: its clock must not come back to life.
const initial = (): LoadedMeeting => ({
  version: 2,
  updatedAt: "2026-10-26T20:00:00Z",
  doc: {
    weekEndings: ["10/25/2026"], scorecard: [{ id: "s1", metric: "Sample metric", owner: "Pat", goal: "≥ 5%", goalValue: 5, higherIsBetter: true, format: "percent", weeks: [3] }],
    rocks: [], headlines: [], todos: [], issues: [{ id: "i1", title: "Old issue", notes: "", resolved: false }], attendees: [], cascade: "", vto: { purpose: "Old purpose" }, seats: [],
    timer: { started: true, running: true, startedAt: 1, accum: 0, leader: "u1", leaderLabel: "pat@example.com", sessionId: "S", ended: false },
  },
});
const viewer = { id: "u1", label: "pat@example.com", name: "Pat" };

function show() {
  const save = vi.fn() as unknown as SaveFn;
  const end = vi.fn() as unknown as EndFn;
  const user = userEvent.setup();
  render(<MeetingView info={info} initial={initial()} save={save} end={end} viewer={viewer} pollMs={0} debounceMs={0} today="2026-11-01" readOnly={{ version: 2, savedAtLabel: "Mon, Oct 26, 2026, 3:00 PM CDT", historyHref: "/meetings/leadership/history" }} />);
  return { user, save, end };
}

describe("MeetingView, read-only (an old version)", () => {
  it("says clearly it is an old version and that nothing is live", () => {
    show();
    expect(screen.getByTestId("history-banner")).toHaveTextContent("You are looking at version 2 from Mon, Oct 26, 2026, 3:00 PM CDT; nothing here is live.");
    expect(screen.getByRole("link", { name: "Back to version history" })).toHaveAttribute("href", "/meetings/leadership/history");
  });
  it("has no clock, leader, Start, save status, sign-out or History link, even though the old document was mid-meeting", () => {
    show();
    for (const name of [/Start meeting/, /Pause/, /Resume/, /Reset the meeting clock/, /Sign out/]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByTestId("clock")).toBeNull();
    expect(screen.queryByTestId("save-status")).toBeNull();
    expect(screen.queryByText(/is leading|You're leading/)).toBeNull();
    expect(screen.queryByRole("link", { name: "History" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to IDS" })).toBeNull();
  });
  it("shows the old content but every control inside it is disabled, and nothing is ever saved", async () => {
    const { user, save, end } = show();
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    expect(screen.getByText("Old issue")).toBeInTheDocument();
    expect(screen.getByLabelText("Identify a new issue")).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Delete Old issue/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Solve Old issue/ })).toBeDisabled();
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: "Business Plan" }));
    expect(screen.getByDisplayValue("Old purpose")).toBeDisabled();
    await new Promise((r) => setTimeout(r, 40));
    expect(save).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });
  it("keyboard shortcuts do nothing (no start, no section moves that would write)", async () => {
    const { user, save } = show();
    await user.keyboard(" ");
    await user.keyboard("n");
    await user.keyboard("i");
    await new Promise((r) => setTimeout(r, 40));
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("section-position")).toHaveTextContent("Section 1 of 5");
  });
  it("can still be read section by section (Next / Back and the agenda stay usable)", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "Scorecard →" }));
    expect(screen.getByTestId("section-position")).toHaveTextContent("Section 2 of 5");
    for (const cell of screen.getAllByRole("button", { name: /^Sample metric / })) expect(cell).toBeDisabled();
  });
});

describe("MeetingView, live", () => {
  it("has a History link in the header", () => {
    render(<MeetingView info={info} initial={initial()} save={vi.fn() as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={viewer} pollMs={0} today="2026-11-01" />);
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute("href", "/meetings/leadership/history");
  });
});

describe("MeetingView, read-only, as the history page renders it", () => {
  it("needs no save or end function at all (a server page cannot pass functions to it)", () => {
    render(<MeetingView info={info} initial={initial()} viewer={viewer} pollMs={0} today="2026-11-01" readOnly={{ version: 2, savedAtLabel: "x", historyHref: "/h" }} />);
    expect(screen.getByTestId("history-banner")).toBeInTheDocument();
  });
});

describe("MeetingView, read-only: due-status colours", () => {
  it("shows Overdue / Due soon / Done badges (words, not just colour) in an old version, judged as of the day it was saved", async () => {
    const doc = initial().doc;
    doc.todos = [
      { id: "t1", text: "Late to-do", owner: "Pat", done: false, dueDate: "2026-10-20" },
      { id: "t2", text: "Soon to-do", owner: "Pat", done: false, dueDate: "2026-10-28" },
      { id: "t3", text: "Finished to-do", owner: "Pat", done: true, dueDate: "2026-10-01" },
    ];
    const user = userEvent.setup();
    render(<MeetingView info={{ ...info, key: "stc-dm" }} initial={{ version: 2, updatedAt: null, doc }} viewer={viewer} pollMs={0} today="2026-10-26" readOnly={{ version: 2, savedAtLabel: "x", historyHref: "/h" }} />);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /To-do List/i }) /* "To-do List" in the STC DM L10's Bloom agenda since 15 Nov 2026 */);
    const row = (t: string) => within(screen.getByText(t).closest("li")!);
    expect(row("Late to-do").getByText("Overdue")).toBeInTheDocument();
    expect(row("Soon to-do").getByText("Due soon")).toBeInTheDocument();
    expect(row("Finished to-do").getByText("Done")).toBeInTheDocument();
  });
});

describe("MeetingView, read-only: issue ranks saved before per-person ranking", () => {
  it("an old version with only the shared issue.rank still shows that order, and its rank buttons cannot be used", async () => {
    const doc = initial().doc;
    doc.issues = [
      { id: "i1", title: "Old second", notes: "", resolved: false, rank: 2 },
      { id: "i2", title: "Old first", notes: "", resolved: false, rank: 1 },
      { id: "i3", title: "Unranked", notes: "", resolved: false },
    ];
    const user = userEvent.setup();
    // The Maintenance L10, which keeps per-person ranking (the Leadership L10 numbers on the list since 15 Nov 2026).
    render(<MeetingView info={{ ...info, key: "maintenance", name: "Maintenance L10" }} initial={{ version: 2, updatedAt: null, doc }} viewer={viewer} pollMs={0} today="2026-10-26" readOnly={{ version: 2, savedAtLabel: "x", historyHref: "/h" }} />);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    expect(screen.getByTestId("rank-previous")).toHaveTextContent("Until someone ranks, the top of the list keeps the order from before per-person ranking.");
    const open = within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem");
    expect(open.map((li) => li.querySelector("[data-testid=room-rank]")?.textContent ?? "")).toEqual(["Priority 1", "Priority 2", ""]);
    expect(open[0]).toHaveTextContent("Old first");
    // Shown as they were, inside the read-only (disabled) form.
    for (const b of screen.getAllByRole("button", { name: /^Rank by you/ })) expect(b).toBeDisabled();
  });

  it("the Leadership L10 (numbered on the list): an old shared rank is not shown as this meeting's number", async () => {
    const doc = initial().doc;
    doc.issues = [
      { id: "i1", title: "Old second", notes: "", resolved: false, rank: 2 },
      { id: "i2", title: "Old first", notes: "", resolved: false, rank: 1 },
      { id: "i3", title: "Earlier meeting's #1", notes: "", resolved: false, rank: 1, rankSession: "an-earlier-session" },
    ];
    const user = userEvent.setup();
    render(<MeetingView info={info} initial={{ version: 2, updatedAt: null, doc }} viewer={viewer} pollMs={0} today="2026-10-26" readOnly={{ version: 2, savedAtLabel: "x", historyHref: "/h" }} />);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    // Since 17 Nov 2026 the number comes from the issue's priority mark and priorityOrder (a numbered circle); an old shared rank is none.
    expect(screen.getAllByTestId("priority-number").map((b) => b.textContent)).toEqual(["", "", ""]);
    expect(screen.queryByTestId("rank-previous")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem").map((li) => li.querySelector("button[aria-expanded]")!.textContent)).toEqual(["Old second", "Old first", "Earlier meeting's #1"]);
    for (const b of screen.getAllByRole("button", { name: /^Set priority: / })) expect(b).toBeDisabled();
  });
});

describe("MeetingView: opening on a reference view", () => {
  it("the STC DM L10 has no Reference: no block in the agenda, and a link to a reference view opens the agenda instead", () => {
    const stc: MeetingInfo = { ...info, key: "stc-dm", name: "STC DM L10" };
    render(<MeetingView info={stc} initial={initial()} viewer={viewer} pollMs={0} today="2026-10-26" initialView="accountability" />);
    const agenda = within(screen.getByRole("region", { name: "Agenda" }));
    expect(agenda.queryByText("REFERENCE")).toBeNull();
    expect(agenda.queryByRole("button", { name: "Business Plan" })).toBeNull();
    expect(agenda.queryByRole("button", { name: "Accountability Chart" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Accountability Chart" })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: /AI Best Practice/ })).toBeInTheDocument(); // the first section; titled "AI Best Practice" (no "Segue ·") since its Bloom agenda, 15 Nov 2026
  });

  it("the Leadership L10 keeps its Reference block", () => {
    render(<MeetingView info={info} initial={initial()} viewer={viewer} pollMs={0} today="2026-10-26" />);
    const agenda = within(screen.getByRole("region", { name: "Agenda" }));
    expect(agenda.getByText("REFERENCE")).toBeInTheDocument();
    expect(agenda.getByRole("button", { name: "Business Plan" })).toBeInTheDocument();
  });

  it("initialView=accountability opens the Accountability Chart (the org chart page's edit link)", () => {
    render(<MeetingView info={info} initial={initial()} viewer={viewer} pollMs={0} today="2026-10-26" initialView="accountability" />);
    expect(screen.getByRole("heading", { level: 2, name: "Accountability Chart" })).toBeInTheDocument();
  });
});
