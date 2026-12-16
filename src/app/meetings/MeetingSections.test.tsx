import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// Synthetic data only. These cover what each section does to the saved document.
// A meeting with all seven sections and the leaders on its list. This was "stc-dm" until 13 Nov 2026, when the STC DM
// L10 dropped Headlines and the leaders from its display list (config.ts); "bcs-dm" keeps that shape.
// A meeting that ranks IDS (the DM-type L10s do not; see config.ts IDS_WITHOUT_RANKING) with the standard agenda.
const info: MeetingInfo = { key: "maintenance", name: "Test meeting", team: "Test team", cadence: "Tuesdays", description: "" };
const base = () => ({
  weekEndings: ["10/18/2026", "10/25/2026"],
  scorecard: [{ id: "s1", metric: "Sample metric", owner: "Pat", goal: "≥ 5%", goalValue: 5, higherIsBetter: true, format: "percent", weeks: [3, 6] }],
  rocks: [
    { id: "k1", title: "Company rock", owner: "Company", status: "on-track", lead: "Curt Bowen", milestones: [{ id: "m1", text: "First step", done: false }] },
    { id: "k2", title: "Marissa rock", owner: "Marissa Lempka", status: "on-track", milestones: [] },
  ],
  headlines: [{ id: "h1", kind: "customer", text: "Existing customer headline", author: "Pat" }],
  todos: [{ id: "t1", text: "Existing to-do", owner: "Pat", done: false, due: "Next wk" }],
  issues: [{ id: "i1", title: "Existing issue", notes: "", resolved: false }],
  attendees: [],
  cascade: "",
  vto: {},
  seats: [],
});
const ok = (version: number): SaveOutcome => ({ ok: true, version, updatedAt: "2026-11-01T00:00:00Z" });

function setup(docOverride: Record<string, unknown> = {}, meeting: MeetingInfo = info) {
  const save = vi.fn().mockResolvedValue(ok(4));
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: { ...base(), ...docOverride } };
  const user = userEvent.setup();
  render(<MeetingView info={meeting} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-01" />);
  const open = (name: RegExp) => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name }));
  const lastDoc = async () => {
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save.mock.calls.at(-1)![2] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { user, open, lastDoc, save };
}

describe("scorecard sections", () => {
  it("adds a metric with an empty cell for every week, and removes one", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Scorecard/);
    await user.type(screen.getByLabelText("Metric name"), "New metric");
    await user.type(screen.getByLabelText("Goal"), "≥ 9");
    await user.click(screen.getByRole("button", { name: "Add metric" }));
    let doc = await lastDoc();
    const added = doc.scorecard.find((r: { metric: string }) => r.metric === "New metric");
    expect(added).toMatchObject({ goal: "≥ 9", goalValue: 9, higherIsBetter: true, weeks: [null, null] });
    await user.click(screen.getByRole("button", { name: "Remove metric Sample metric" }));
    await waitFor(async () => expect((await lastDoc()).scorecard.map((r: { metric: string }) => r.metric)).toEqual(["New metric"]));
    doc = await lastDoc();
    expect(doc.scorecard).toHaveLength(1);
  });
});

describe("rock sections", () => {
  it("adds, ticks and removes milestones, and edits notes", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Rock Review/);
    await user.click(screen.getByRole("button", { name: "Edit Company rock" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    await user.type(screen.getByLabelText("Add milestone"), "Second step{Enter}");
    await user.click(screen.getByRole("checkbox", { name: "Milestone done: First step" }));
    await user.type(screen.getByLabelText("Notes for Company rock"), "a note");
    await waitFor(async () => expect((await lastDoc()).rocks[0].notes).toBe("a note"));
    const rock = (await lastDoc()).rocks[0];
    expect(rock.milestones.map((m: { text: string; done: boolean }) => [m.text, m.done])).toEqual([["First step", true], ["Second step", false]]);
    await user.click(screen.getByRole("button", { name: "Delete milestone First step" }));
    await waitFor(async () => expect((await lastDoc()).rocks[0].milestones).toHaveLength(1));
  });
  it("changes status through On track, Off track and Done", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Rock Review/);
    const btn = () => screen.getByRole("button", { name: /Company rock: .*Change status/ });
    await user.click(btn());
    await user.click(btn());
    await waitFor(async () => expect((await lastDoc()).rocks[0].status).toBe("done"));
  });
  it("archives and restores, duplicates a company rock to a person without ticked milestones, and deletes", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Rock Review/);
    await user.click(screen.getByRole("button", { name: "Edit Company rock" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    await user.selectOptions(screen.getByLabelText("Duplicate Company rock to"), "Curt Bowen");
    await waitFor(async () => expect((await lastDoc()).rocks).toHaveLength(3));
    const copy = (await lastDoc()).rocks[2];
    expect(copy).toMatchObject({ title: "Company rock", owner: "Curt Bowen" });
    expect(copy.id).not.toBe("k1");
    await user.click(screen.getByRole("button", { name: "Archive rock" }));
    await waitFor(async () => expect((await lastDoc()).rocks[0].archived).toBe(true));
    expect(screen.getByRole("button", { name: "Show archived (1)" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show archived (1)" }));
    await user.click(screen.getAllByRole("button", { name: "Edit Company rock" })[0]); // the Company section is listed first; the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    await user.click(screen.getByRole("button", { name: "Restore rock" }));
    await waitFor(async () => expect((await lastDoc()).rocks[0].archived).toBeFalsy());
    await user.click(screen.getByRole("button", { name: "Delete rock" }));
    await waitFor(async () => expect((await lastDoc()).rocks.map((r: { id: string }) => r.id)).not.toContain("k1"));
  });
  it("adds a new rock with an owner and a due date", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Rock Review/);
    await user.type(screen.getByLabelText("New rock title"), "Brand new rock");
    await user.selectOptions(screen.getByLabelText("New rock owner"), "Curt Bowen");
    await user.click(screen.getByRole("button", { name: "Add rock" }));
    await waitFor(async () => expect((await lastDoc()).rocks.at(-1)).toMatchObject({ title: "Brand new rock", owner: "Curt Bowen", status: "on-track" }));
  });
});

describe("headlines and to-dos", () => {
  it("People Headlines: one list, each with an owner picked from the bar", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Headlines/);
    expect(screen.queryByRole("heading", { name: "Customer" })).toBeNull();
    await user.selectOptions(screen.getByLabelText("New headline owner"), "Marissa Lempka");
    await user.type(screen.getByLabelText("New headline"), "A new hire{Enter}");
    await waitFor(async () => expect((await lastDoc()).headlines.at(-1)).toMatchObject({ author: "Marissa Lempka", text: "A new hire" }));
    const list = within(screen.getByRole("region", { name: "People Headlines" }));
    // Owner A–Z by default, as in Bloom: Marissa before Pat, though hers was added last.
    expect(list.getAllByRole("listitem").map((l) => l.textContent)).toEqual([expect.stringContaining("A new hire"), expect.stringContaining("Existing customer headline")]);
    await user.click(screen.getByRole("button", { name: "Remove headline Existing customer headline" }));
    await waitFor(async () => expect((await lastDoc()).headlines.map((h: { text: string }) => h.text)).toEqual(["A new hire"]));
  });
  it("adds a to-do with an @mention owner and a due date, ticks and deletes", async () => {
    const { user, open, lastDoc } = setup();
    await open(/To-Do List/);
    await user.type(screen.getByLabelText("New to-do"), "Send the deck @mar");
    expect(screen.getByText("Assigned to Marissa Lempka")).toBeInTheDocument();
    await user.type(screen.getByLabelText("To-do due date"), "2026-11-10");
    await user.click(screen.getByRole("button", { name: "Add to-do" }));
    await waitFor(async () => expect((await lastDoc()).todos.at(-1)).toMatchObject({ text: "Send the deck", owner: "Marissa Lempka", dueDate: "2026-11-10", done: false }));
    await user.click(screen.getByRole("checkbox", { name: "Done: Existing to-do" }));
    await waitFor(async () => expect((await lastDoc()).todos.find((t: { id: string }) => t.id === "t1").done).toBe(true));
    await user.click(screen.getByRole("button", { name: "Delete to-do Existing to-do" }));
    await waitFor(async () => expect((await lastDoc()).todos.find((t: { id: string }) => t.id === "t1")).toBeUndefined());
  });
});

describe("issues (IDS)", () => {
  it("adds, renames, edits notes, deletes", async () => {
    const { user, open, lastDoc } = setup();
    await open(/IDS · Issues/);
    await user.type(screen.getByLabelText("Identify a new issue"), "Brand new issue{Enter}");
    await waitFor(async () => expect((await lastDoc()).issues.at(-1).title).toBe("Brand new issue"));
    await user.click(screen.getByRole("button", { name: "Existing issue" }));
    const detail = within(screen.getByRole("region", { name: "Issue detail" }));
    await user.type(detail.getByLabelText("Issue title"), " (renamed)");
    await user.type(detail.getByLabelText("Discussion notes"), "root cause");
    await waitFor(async () => expect((await lastDoc()).issues[0]).toMatchObject({ title: "Existing issue (renamed)", notes: "root cause" }));
    await user.click(detail.getByRole("button", { name: "Delete issue" }));
    await waitFor(async () => expect((await lastDoc()).issues.map((i: { id: string }) => i.id)).not.toContain("i1"));
  });
  it("shows Solve and Delete on every row; Delete needs a second press and can be cancelled", async () => {
    const { user, open, lastDoc } = setup();
    await open(/IDS · Issues/);
    expect(screen.getByRole("button", { name: "Solve Existing issue" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete Existing issue" }));
    // Nothing is removed by the first press.
    expect(screen.getByText("Delete this issue?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Solve Existing issue" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Keep Existing issue" }));
    expect(screen.getByRole("button", { name: "Delete Existing issue" })).toBeInTheDocument();
    expect(screen.queryByText("Delete this issue?")).toBeNull();
    // Escape also backs out.
    await user.click(screen.getByRole("button", { name: "Delete Existing issue" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByText("Delete this issue?")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Delete Existing issue" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete Existing issue" }));
    await waitFor(async () => expect((await lastDoc()).issues.map((i: { id: string }) => i.id)).not.toContain("i1"));
    expect(screen.queryByRole("button", { name: "Delete Existing issue" })).toBeNull();
  });
  it("deleting the open issue from its row closes the detail", async () => {
    const { user, open } = setup();
    await open(/IDS · Issues/);
    await user.click(screen.getByRole("button", { name: "Existing issue" }));
    expect(screen.getByRole("region", { name: "Issue detail" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete Existing issue" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete Existing issue" }));
    expect(screen.queryByRole("region", { name: "Issue detail" })).toBeNull();
  });
  it("converts an issue to a rock or a headline without solving it", async () => {
    const { user, open, lastDoc } = setup();
    await open(/IDS · Issues/);
    await user.click(screen.getByRole("button", { name: "Existing issue" }));
    const detail = within(screen.getByRole("region", { name: "Issue detail" }));
    await user.click(detail.getByRole("button", { name: "Rock" }));
    await user.click(detail.getByRole("button", { name: "Headline" }));
    await waitFor(async () => {
      const doc = await lastDoc();
      expect(doc.rocks.at(-1)).toMatchObject({ title: "Existing issue", owner: "Company", status: "on-track" });
      expect(doc.headlines.at(-1)).toMatchObject({ kind: "customer", text: "Existing issue", author: "IDS" });
      expect(doc.issues[0].resolved).toBe(false);
    });
  });
  it("searches issues and shows solved ones only on the Recently solved tab", async () => {
    const { user, open, lastDoc } = setup();
    await open(/IDS · Issues/);
    await user.click(screen.getByRole("button", { name: "Solve Existing issue" }));
    expect(screen.getByRole("tab", { name: "Recently solved (1)" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Solved issues" })).toBeNull();
    await waitFor(async () => expect(typeof (await lastDoc()).issues[0].resolvedAt).toBe("string"));
    await user.click(screen.getByRole("tab", { name: "Recently solved (1)" }));
    expect(within(screen.getByRole("list", { name: "Solved issues" })).getByText("Existing issue")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Short term (0)" }));
    await user.type(screen.getByLabelText("Search issues"), "zzz");
    expect(screen.getByText("No open issues match.")).toBeInTheDocument();
  });
  it("keeps short-term and long-term issues on separate tabs and moves an issue between them", async () => {
    const { user, open, lastDoc } = setup();
    await open(/IDS · Issues/);
    expect(screen.getByRole("tab", { name: "Short term (1)" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Existing issue" }));
    await user.click(within(screen.getByRole("region", { name: "Issue detail" })).getByRole("button", { name: "Move to long-term" }));
    await waitFor(async () => expect((await lastDoc()).issues[0].term).toBe("long"));
    expect(screen.getByRole("tab", { name: "Short term (0)" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Long-term (1)" }));
    const long = within(screen.getByRole("list", { name: "Long-term issues" }));
    expect(long.getByText("Existing issue")).toBeInTheDocument();
    // Long-term issues are not ranked, and a new issue typed here is long-term.
    expect(long.queryByRole("button", { name: /^Rank by you/ })).toBeNull();
    await user.type(screen.getByLabelText("Identify a new issue"), "Parked idea");
    await user.click(screen.getByRole("button", { name: "Add issue" }));
    await waitFor(async () => expect((await lastDoc()).issues.at(-1)).toMatchObject({ title: "Parked idea", term: "long" }));
  });
});

describe("business plan tab (editable)", () => {
  const plan = {
    vto: {
      purpose: "Sample purpose",
      niche: "Sample niche",
      coreValues: [{ id: "c1", name: "Sample value", desc: "What it means" }],
      threeYear: [{ id: "t1", text: "Sample three-year goal" }],
      oneYear: [],
      unknownPlanKey: { keep: true },
    },
  };
  const openPlan = (open: (n: RegExp) => Promise<void>) => open(/Business Plan/);

  it("edits the core focus fields and saves them in the meeting document, keeping fields it does not show", async () => {
    const { user, open, lastDoc } = setup(plan);
    await openPlan(open);
    const purpose = screen.getByLabelText("Mission (purpose)");
    await user.clear(purpose);
    await user.type(purpose, "A new purpose");
    await user.type(screen.getByLabelText("10-Year Target"), "25 salons");
    await user.type(screen.getByLabelText("Marketing Strategy"), "Local first");
    await waitFor(async () => expect((await lastDoc()).vto).toMatchObject({ purpose: "A new purpose", tenYear: "25 salons", marketingStrategy: "Local first", niche: "Sample niche" }));
    expect((await lastDoc()).vto.unknownPlanKey).toEqual({ keep: true });
  });
  it("adds, edits and removes core values", async () => {
    const { user, open, lastDoc } = setup(plan);
    await openPlan(open);
    await user.click(screen.getByRole("button", { name: "Add value" }));
    const names = screen.getAllByLabelText("Core value");
    await user.type(names[1], "Second value");
    await user.type(screen.getByLabelText("What Second value means in practice"), "in practice");
    await waitFor(async () => expect((await lastDoc()).vto.coreValues[1]).toMatchObject({ name: "Second value", desc: "in practice" }));
    await user.click(screen.getByRole("button", { name: "Remove core value Sample value" }));
    await waitFor(async () => expect((await lastDoc()).vto.coreValues.map((v: { name: string }) => v.name)).toEqual(["Second value"]));
  });
  it("adds, edits and removes 3-year and 1-year items", async () => {
    const { user, open, lastDoc } = setup(plan);
    await openPlan(open);
    await user.click(screen.getByRole("button", { name: "Add 1-year item" }));
    await user.type(screen.getByLabelText("1-year item"), "Grow memberships");
    await user.type(screen.getByDisplayValue("Sample three-year goal"), " (edited)");
    await waitFor(async () => {
      const vto = (await lastDoc()).vto;
      expect(vto.oneYear.map((i: { text: string }) => i.text)).toEqual(["Grow memberships"]);
      expect(vto.threeYear[0].text).toBe("Sample three-year goal (edited)");
    });
    await user.click(screen.getByRole("button", { name: "Remove 3-year item Sample three-year goal (edited)" }));
    await waitFor(async () => expect((await lastDoc()).vto.threeYear).toEqual([]));
  });
  it("lists the company rocks with their milestone counts (edited in Rock Review)", async () => {
    const { open } = setup(plan);
    await openPlan(open);
    const rocks = within(screen.getByRole("region", { name: "Quarterly Rocks: Company" }));
    expect(rocks.getByText("Company rock")).toBeInTheDocument();
    expect(rocks.getByText(/0\/1 milestones · on-track/)).toBeInTheDocument();
  });
  it("opens empty for a meeting with no plan, and the first edit creates the plan", async () => {
    const { user, open, lastDoc } = setup({ vto: undefined });
    await openPlan(open);
    expect(screen.getByLabelText("Mission (purpose)")).toHaveValue("");
    await user.type(screen.getByLabelText("Niche"), "First entry");
    await waitFor(async () => expect((await lastDoc()).vto).toEqual({ niche: "First entry" }));
  });
});

describe("issue rank control", () => {
  const issues3 = { issues: ["Alpha", "Bravo", "Charlie", "Delta"].map((t, n) => ({ id: `q${n}`, title: `${t} issue`, notes: "", resolved: false })) };
  // Changed on purpose 17 Dec 2026: Maintenance now numbers its issues like Leadership; HR still ranks per person.
  const rankInfo: MeetingInfo = { ...info, key: "hr" };
  const tableRow = (name: string) => within(screen.getAllByTestId("priority-row").find((r) => within(r).queryByRole("rowheader", { name: new RegExp(`^${name}`) }))!);

  it("one press gives your number, the table shows it under you, and a second press clears it (no 1 -> 2 -> 3 cycling)", async () => {
    const { user, open } = setup({}, rankInfo);
    await open(/· Issues/);
    expect(screen.queryByRole("region", { name: "Ranking overview" })).toBeNull();
    const mine = (n: string) => screen.getByRole("button", { name: `Rank by you: ${n}: Existing issue` });
    expect(mine("none")).toHaveTextContent("Rank");
    expect(mine("none")).toHaveAttribute("aria-pressed", "false");
    await user.click(mine("none"));
    expect(mine("1")).toHaveTextContent("You: 1");
    expect(mine("1")).toHaveAttribute("aria-pressed", "true");
    expect(mine("1")).toHaveAttribute("title", "Your #1. Click again to clear it.");
    // The room's #1 is shown on the row, and the table has the pick under the voter's #1.
    expect(screen.getByTestId("room-rank")).toHaveTextContent("Priority 1");
    const table = within(screen.getByRole("region", { name: "Everyone's top three" }));
    expect(table.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Person", "#1", "#2", "#3"]);
    expect(tableRow("u").getAllByRole("cell")[0]).toHaveTextContent("Existing issue");
    // Second press clears, it does not move to 2.
    await user.click(mine("1"));
    expect(mine("none")).toHaveTextContent("Rank");
    expect(screen.queryByTestId("room-rank")).not.toBeInTheDocument();
  });

  it("your 1, 2, 3 move those issues to the top of the list in that order, and the table lists them in your order", async () => {
    const { user, open } = setup(issues3, rankInfo);
    await open(/· Issues/);
    for (const t of ["Delta", "Bravo", "Charlie"]) await user.click(screen.getByRole("button", { name: `Rank by you: none: ${t} issue` }));
    const rows = within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem");
    expect(rows.map((li) => li.querySelector("button[aria-expanded]")!.textContent)).toEqual(["Priority 1 Delta issue", "Priority 2 Bravo issue", "Priority 3 Charlie issue", "Alpha issue"]);
    expect(tableRow("u").getAllByRole("cell").map((c) => c.textContent)).toEqual(["Delta issue", "Bravo issue", "Charlie issue"]);
    // A fourth is refused until one of yours is cleared or solved.
    expect(screen.getByRole("button", { name: "Rank by you: none: Alpha issue" })).toHaveAttribute("aria-disabled", "true");
    // Solving #1 frees that number: the next pick goes to 1 and moves to the top.
    await user.click(screen.getByRole("button", { name: "Solve Delta issue" }));
    await user.click(screen.getByRole("button", { name: "Rank by you: none: Alpha issue" }));
    expect(within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem")[0]).toHaveTextContent("Priority 1 Alpha issue");
  });

  it("the table has a row for every attendee; anyone who has not ranked says so", async () => {
    // This meeting's attendees are its members. Changed on purpose 17 Dec 2026: the tests use the HR L10, the Maintenance
    // L10 having moved to numbering like Leadership.
    const { open } = setup({ issues: [{ id: "x1", title: "Picked issue", notes: "", resolved: false, votes: { "u-colene": { rank: 2, name: "Colene Schildt" } } }] }, rankInfo);
    await open(/· Issues/);
    expect(screen.getAllByTestId("priority-row").map((r) => within(r).getByRole("rowheader").firstChild!.textContent)).toEqual(["Marissa Lempka", "Colene Schildt", "Paulyne Camacho"]);
    expect(screen.getAllByTestId("priority-row")).toHaveLength(3);
    expect(tableRow("Colene Schildt").getAllByRole("cell").map((c) => c.textContent)).toEqual(["—", "Picked issue", "—"]);
    expect(tableRow("Marissa Lempka").getByRole("rowheader")).toHaveTextContent("Not ranked yet");
  });

  it("opens the discussion notes right under the selected issue, and closes them on a second click", async () => {
    const { user, open } = setup(issues3, rankInfo);
    await open(/· Issues/);
    const rowOf = (t: string) => screen.getByRole("button", { name: t }).closest("li")!;
    await user.click(screen.getByRole("button", { name: "Bravo issue" }));
    expect(screen.getByRole("button", { name: "Bravo issue" })).toHaveAttribute("aria-expanded", "true");
    expect(within(rowOf("Bravo issue")).getByLabelText("Discussion notes")).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: "Issue detail" })).toHaveLength(1);
    // Choosing another issue moves the notes to that one.
    await user.click(screen.getByRole("button", { name: "Delta issue" }));
    expect(within(rowOf("Delta issue")).getByLabelText("Discussion notes")).toBeInTheDocument();
    expect(within(rowOf("Bravo issue")).queryByLabelText("Discussion notes")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Delta issue" }));
    expect(screen.queryByRole("region", { name: "Issue detail" })).toBeNull();
  });

  it("keeps the old shared ranks at the top until someone ranks", async () => {
    const { open } = setup({ issues: [{ id: "x2", title: "Unranked", notes: "", resolved: false }, { id: "x1", title: "Old first", notes: "", resolved: false, rank: 1 }] }, rankInfo);
    await open(/· Issues/);
    expect(within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem")[0]).toHaveTextContent("Priority 1 Old first");
    expect(screen.getByTestId("rank-previous")).toHaveTextContent("Until someone ranks, the top of the list keeps the order from before per-person ranking.");
  });

  it("Solve and Delete on the row are unchanged", async () => {
    const { user, open } = setup({}, rankInfo);
    await open(/· Issues/);
    expect(screen.getByRole("button", { name: "Solve Existing issue" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete Existing issue" }));
    expect(screen.getByText("Delete this issue?")).toBeInTheDocument();
  });
});

describe("who added an issue", () => {
  // Invented person: the signed-in viewer is on the meeting's people list under their full name.
  function setupAs(viewerName?: string) {
    const save = vi.fn().mockResolvedValue(ok(4));
    const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: { ...base(), issues: [] } };
    const user = userEvent.setup();
    render(
      <MeetingView info={info} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u-avery", label: "avery@example.test", name: viewerName }} mentionPeople={[{ id: "u-avery", name: "Avery Quill" }]} pollMs={0} debounceMs={0} today="2026-11-01" />,
    );
    const lastDoc = async () => {
      await waitFor(() => expect(save).toHaveBeenCalled());
      return save.mock.calls.at(-1)![2] as { issues: { title: string; addedBy?: string }[] };
    };
    return { user, lastDoc };
  }

  it("saves the adder's full name on an issue added in IDS, and the row shows their initials", async () => {
    const { user, lastDoc } = setupAs("Avery");
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    await user.type(screen.getByLabelText("Identify a new issue"), "New onboarding process");
    await user.click(screen.getByRole("button", { name: "Add issue" }));
    await waitFor(async () => expect((await lastDoc()).issues.at(-1)).toMatchObject({ title: "New onboarding process", addedBy: "Avery Quill" }));
    expect(screen.getByTitle("Added by Avery Quill")).toHaveTextContent("AQ");
  });

  it("saves it on an issue parked with the floating Add to IDS button too", async () => {
    const { user, lastDoc } = setupAs("Avery");
    await user.click(screen.getAllByRole("button", { name: /Add to IDS/ })[0]);
    await user.type(screen.getByLabelText("Short issue title"), "Parked from the scorecard{Enter}");
    await waitFor(async () => expect((await lastDoc()).issues.at(-1)).toMatchObject({ title: "Parked from the scorecard", addedBy: "Avery Quill" }));
  });
});

describe("IDS: move between the lists from the row, and no headlines where the meeting has none (15 Nov 2026)", () => {
  const issues = [
    { id: "a1", title: "Weekly issue", notes: "", resolved: false },
    { id: "a2", title: "Parked issue", notes: "", resolved: false, term: "long" },
    { id: "a3", title: "Done issue", notes: "", resolved: true, resolvedAt: "2026-11-10T12:00:00.000Z" },
  ];

  it("each open row has Long-term / Short term next to Solve; it moves the issue and the tab counts follow", async () => {
    const { user, open, lastDoc } = setup({ issues });
    await open(/IDS · Issues/);
    expect(screen.getByRole("tab", { name: "Short term (1)" })).toBeInTheDocument();
    const shortRow = within(screen.getByRole("list", { name: "Open issues" })).getByRole("listitem");
    const buttons = within(shortRow).getAllByRole("button").map((b) => b.textContent);
    expect(buttons.indexOf("Long-term")).toBe(buttons.indexOf("Solve") + 1); // next to Solve, before Delete
    expect(buttons.indexOf("Delete")).toBeGreaterThan(buttons.indexOf("Long-term"));
    await user.click(within(shortRow).getByRole("button", { name: "Move to long-term: Weekly issue" }));
    expect(screen.getByRole("tab", { name: "Short term (0)" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Long-term (2)" })).toBeInTheDocument();
    await waitFor(async () => expect((await lastDoc()).issues.find((i: { id: string }) => i.id === "a1").term).toBe("long"));
    // And back from the Long-term tab.
    await user.click(screen.getByRole("tab", { name: "Long-term (2)" }));
    await user.click(within(screen.getByRole("list", { name: "Long-term issues" })).getByRole("button", { name: "Move to short term: Parked issue" }));
    expect(screen.getByRole("tab", { name: "Short term (1)" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Long-term (1)" })).toBeInTheDocument();
  });

  it("solved rows have no move button", async () => {
    const { user, open } = setup({ issues });
    await open(/IDS · Issues/);
    await user.click(screen.getByRole("tab", { name: "Recently solved (1)" }));
    const solved = within(screen.getByRole("list", { name: "Solved issues" })).getByRole("listitem");
    expect(within(solved).queryByRole("button", { name: /^Move to/ })).toBeNull();
  });

  // Changed on purpose 15 Nov 2026: the BCS DM L10 took its Bloom Growth agenda, which has no Headlines, so the button goes
  // there too (QA asked to check it); the BCS GM L10 keeps Headlines and the button.
  // Changed on purpose 17 Nov 2026: the BCS GM L10 runs Segue, Scorecard, To-dos, IDS, Conclude (no Headlines, no Rocks),
  // so the meeting that keeps Headlines here is the Maintenance L10, and the GM L10 has neither button.
  it("Convert to Headline shows only where the meeting has a Headlines section: not the STC or BCS DM L10s, still Maintenance", async () => {
    const one = { issues: [issues[0]] };
    for (const [key, name, ids] of [["stc-dm", "STC DM L10", /· IDS/], ["bcs-dm", "BCS DM L10", /· Issues/]] as const) {
      const dm = setup(one, { ...info, key, name });
      await dm.open(ids);
      await dm.user.click(screen.getByRole("button", { name: /Weekly issue/, expanded: false }));
      const detail = within(screen.getByRole("region", { name: "Issue detail" }));
      expect(detail.queryByRole("button", { name: "Headline" })).toBeNull();
      expect(detail.getByRole("button", { name: "To-Do" })).toBeInTheDocument();
      expect(detail.getByRole("button", { name: "Rock" })).toBeInTheDocument();
      cleanup();
    }
    const m = setup(one, { ...info, key: "maintenance", name: "Maintenance L10" });
    await m.open(/IDS · Issues/);
    await m.user.click(screen.getByRole("button", { name: /Weekly issue/, expanded: false }));
    expect(within(screen.getByRole("region", { name: "Issue detail" })).getByRole("button", { name: "Headline" })).toBeInTheDocument();
    cleanup();
    const gm = setup(one, { ...info, key: "bcs-gm", name: "BCS GM L10" });
    await gm.open(/· IDS/);
    await gm.user.click(screen.getByRole("button", { name: /Weekly issue/, expanded: false }));
    const gmDetail = within(screen.getByRole("region", { name: "Issue detail" }));
    expect(gmDetail.queryByRole("button", { name: "Headline" })).toBeNull();
    expect(gmDetail.queryByRole("button", { name: "Rock" })).toBeNull();
    expect(gmDetail.getByRole("button", { name: "To-Do" })).toBeInTheDocument();
  });
});

// QA, 15 Nov 2026: Rock Review edits a rock in a panel on the right (a goal drawer), not inline under the rock.
describe("rock review side panel", () => {
  const panel = () => screen.getByRole("dialog", { name: "Edit rock" });
  it("clicking a rock opens the panel with its fields, and the list stays", async () => {
    const { user, open } = setup();
    await open(/Rock Review/);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit Company rock" }));
    const p = within(panel());
    expect(p.getByLabelText("Rock title")).toHaveValue("Company rock");
    expect(p.getByLabelText("Owner of Company rock")).toHaveValue("Company");
    expect(p.getByLabelText("Due date of Company rock")).toBeInTheDocument();
    expect(p.getByLabelText("Status of Company rock")).toHaveValue("on-track");
    expect(p.getByRole("checkbox", { name: "Milestone done: First step" })).toBeInTheDocument();
    expect(p.getByLabelText("Add milestone")).toBeInTheDocument();
    expect(p.getByLabelText("Notes for Company rock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Company rock" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Edit Marissa rock" })).toHaveAttribute("aria-expanded", "false");
  });
  it("edits in the panel save through the same path", async () => {
    const { user, open, lastDoc } = setup();
    await open(/Rock Review/);
    await user.click(screen.getByRole("button", { name: "Edit Company rock" }));
    await user.click(within(panel()).getByRole("checkbox", { name: "Milestone done: First step" }));
    await waitFor(async () => expect((await lastDoc()).rocks[0].milestones[0].done).toBe(true));
    await user.selectOptions(within(panel()).getByLabelText("Status of Company rock"), "off-track");
    await waitFor(async () => expect((await lastDoc()).rocks[0].status).toBe("off-track"));
    // It autosaves (no Save button); the footer repeats the meeting's save status quietly, as in Bloom's goal drawer.
    expect(within(panel()).queryByRole("button", { name: /^Save/ })).toBeNull();
    await waitFor(() => expect(within(panel()).getByTestId("rock-panel-save-status")).toHaveTextContent("All changes saved"));
  });
  it("closes with the close button and with Esc, and focus goes back to the rock", async () => {
    const { user, open } = setup();
    await open(/Rock Review/);
    await user.click(screen.getByRole("button", { name: "Edit Company rock" }));
    await user.click(screen.getByRole("button", { name: "Close rock editor" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit Company rock" }));
    expect(panel()).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Company rock" })).toHaveFocus());
  });
  it("only one rock is open at a time", async () => {
    const { user, open } = setup();
    await open(/Rock Review/);
    await user.click(screen.getByRole("button", { name: "Edit Company rock" }));
    await user.click(screen.getByRole("button", { name: "Edit Marissa rock" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(panel()).getByLabelText("Rock title")).toHaveValue("Marissa rock");
    expect(screen.getByRole("button", { name: "Edit Company rock" })).toHaveAttribute("aria-expanded", "false");
  });
});
