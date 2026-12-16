import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import { agendaFor, MEETING_KEYS } from "@/lib/meetings/config";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

const asSave = (fn: unknown) => fn as SaveFn;
const asEnd = (fn: unknown) => fn as EndFn;
const viewer = { id: "u1", label: "pat@example.com" };

// Synthetic data only.
const info = (key: string, name: string): MeetingInfo => ({ key, name, team: "Test team", cadence: "Mondays · 60 min", description: "" });
const doc = () => ({
  weekEndings: ["10/18/2026", "10/25/2026"],
  scorecard: [{ id: "s1", metric: "Sample metric", owner: "Pat", goal: "≥ 5%", goalValue: 5, higherIsBetter: true, format: "percent", weeks: [3, null] }],
  rocks: [{ id: "k1", title: "Sample company rock", owner: "Company", status: "on-track", milestones: [{ id: "m1", text: "Step one", done: false }] }],
  headlines: [],
  todos: [],
  issues: [
    { id: "i1", title: "First issue", notes: "", resolved: false },
    { id: "i2", title: "Second issue", notes: "", resolved: false },
    { id: "i3", title: "Done issue", notes: "", resolved: true },
  ],
  attendees: [],
  cascade: "",
  vto: { purpose: "Sample purpose" },
  seats: [],
  extraKeptKey: { a: 1 },
});
const loaded = (version = 3, d: Record<string, unknown> = doc()): LoadedMeeting => ({ version, updatedAt: null, doc: d });
const ok = (version: number): SaveOutcome => ({ ok: true, version, updatedAt: "2026-11-01T00:00:00Z" });

function setup(save: ReturnType<typeof vi.fn>, init = loaded(), key = "leadership", end: ReturnType<typeof vi.fn> = vi.fn()) {
  const user = userEvent.setup();
  render(<MeetingView info={info(key, "Test meeting")} initial={init} save={asSave(save)} end={asEnd(end)} viewer={viewer} pollMs={0} today="2026-11-01" debounceMs={0} />);
  return user;
}

describe("MeetingView", () => {
  it("never saves just from opening, and says nothing is saved for an empty meeting", async () => {
    const save = vi.fn();
    setup(save, loaded(0, {}), "bcs-dm");
    await new Promise((r) => setTimeout(r, 30));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "empty");
  });

  it("leadership has no headlines or to-do sections; other meetings do", () => {
    const { unmount } = render(<MeetingView info={info("leadership", "L")} initial={loaded()} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
    const agenda = within(screen.getByRole("region", { name: "Agenda" }));
    expect(agenda.queryByText(/Headlines/)).not.toBeInTheDocument();
    expect(agenda.queryByText(/To-Do List/)).not.toBeInTheDocument();
    unmount();
    // Was bcs-dm until 15 Nov 2026, when the BCS DM L10 took its Bloom Growth agenda ("To-dos", no Headlines; below),
    // and bcs-gm until 17 Nov 2026, when the BCS GM L10 took Segue, Scorecard, To-dos, IDS, Conclude.
    const other = render(<MeetingView info={info("maintenance", "G")} initial={loaded()} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
    expect(within(screen.getByRole("region", { name: "Agenda" })).getByText(/To-Do List/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Agenda" })).getByText(/Headlines/)).toBeInTheDocument();
    other.unmount();
    render(<MeetingView info={info("bcs-dm", "B")} initial={loaded()} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
    const bcs = within(screen.getByRole("region", { name: "Agenda" }));
    expect(bcs.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1 · AI Share5m", "2 · Metrics5m", "3 · Rocks5m", "4 · To-dos5m", "5 · Issues45m", "6 · Wrap-up5m"]);
    expect(bcs.queryByText(/Headlines/)).not.toBeInTheDocument();
    expect(screen.getByText("Round-robin: each person shares one AI use or tip, then you check them off.")).toBeInTheDocument();
  });

  it("segue lists this meeting's own members, not one shared list", () => {
    render(<MeetingView info={info("stc-dm", "S")} initial={loaded(0, {})} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
    // Changed on purpose 13 Nov 2026: the STC DM L10 shows its three DMs only, and has no Headlines (its leader asked).
    // Changed on purpose 7 Dec 2026 (Pau): NE Central's DM is no longer with the company; Sarah and Shelley remain.
    expect(screen.getAllByRole("button", { pressed: false }).filter((b) => /Cotton|Harrison/.test(b.textContent ?? ""))).toHaveLength(2);
    expect(screen.queryAllByRole("button").filter((b) => /Wade|Schildt|Bowen|Lempka/.test(b.textContent ?? ""))).toHaveLength(0);
  });

  // Changed on purpose 15 Nov 2026 (the owner's request): the STC DM L10 runs its Bloom Growth agenda, so the segue is
  // titled "AI Best Practice" (no "Segue ·") and IDS is "IDS", 25 minutes (it was "Segue · AI Best Practice" and
  // "IDS · Issues" 65 from 13 Nov 2026).
  it("STC DM L10 (its leader's request, 13 Nov 2026; Bloom's agenda, 15 Nov 2026): AI Best Practice, no Headlines, IDS 25, three people, hidden rows kept", async () => {
    const save = vi.fn().mockResolvedValue(ok(4));
    const hidden = { id: "att-dj", name: "DJ Wade", role: "", shared: true, rating: 9 };
    const user = setup(save, loaded(3, { ...doc(), attendees: [hidden] }), "stc-dm");
    const agenda = within(screen.getByRole("region", { name: "Agenda" }));
    expect(agenda.getByText(/AI Best Practice/)).toBeInTheDocument();
    expect(agenda.queryByText(/Headlines/)).not.toBeInTheDocument();
    expect(agenda.queryByText(/Business Best/)).not.toBeInTheDocument();
    expect(agenda.getByRole("button", { name: /· IDS/ })).toHaveTextContent(/IDS25m$/);
    expect(screen.getByText("Round-robin: each person shares one AI best practice, then you check them off.")).toBeInTheDocument();
    expect(document.body.textContent).toContain("Usually led by Madeline Patterson");
    // Checking Shelley off saves the three shown people AND DJ's saved row, untouched.
    await user.click(screen.getByRole("button", { name: /Shelley Harrison/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const sent = save.mock.calls[0][2] as { attendees: { name: string; shared: boolean; rating: number | null }[] };
    // Changed on purpose 7 Dec 2026 (Pau): NE Central's DM is no longer with the company.
    expect(sent.attendees.map((a) => a.name)).toEqual(["Sarah Cotton", "Shelley Harrison", "DJ Wade"]);
    expect(sent.attendees.find((a) => a.name === "Shelley Harrison")?.shared).toBe(true);
    expect(sent.attendees.find((a) => a.name === "DJ Wade")).toEqual(hidden);
    // IDS: no ranking in this meeting (the team's choice, 14 Nov 2026), and the hint does not mention it.
    await user.click(agenda.getByRole("button", { name: /· IDS/ }));
    expect(screen.queryByRole("region", { name: "Everyone's top three" })).not.toBeInTheDocument();
    // Changed on purpose 17 Nov 2026: the Bloom-style meetings number their issues (1, 2, 3 …).
    expect(screen.getByText("Identify, Discuss, Solve. Number the issues 1, 2, 3 in the order to work them, then solve them in that order.")).toBeInTheDocument();
  });

  it("saves an edit on top of the loaded version and only then says saved", async () => {
    const save = vi.fn().mockResolvedValue(ok(4));
    const user = setup(save);
    await user.click(screen.getByRole("button", { name: /All$/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toBe("leadership");
    expect(save.mock.calls[0][1]).toBe(3);
    const sent = save.mock.calls[0][2] as { attendees: { shared: boolean }[]; extraKeptKey: unknown };
    expect(sent.attendees.every((a) => a.shared)).toBe(true);
    expect(sent.extraKeptKey).toEqual({ a: 1 }); // unknown keys are written back
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saved"));
  });

  it("says Saving the moment something changes, never All changes saved while a change is pending", async () => {
    let finish: (o: SaveOutcome) => void = () => {};
    const save = vi.fn().mockReturnValue(new Promise<SaveOutcome>((r) => (finish = r)));
    const user = setup(save);
    expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
    await user.click(screen.getByRole("button", { name: /All$/ }));
    expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saving");
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saving"); // still waiting on the database
    finish(ok(4));
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saved"));
  });

  it("shows a failed save honestly and keeps the edit", async () => {
    const save = vi.fn().mockResolvedValue({ ok: false, kind: "unavailable", message: "The save did not go through." } satisfies SaveOutcome);
    const user = setup(save);
    await user.click(screen.getByRole("button", { name: /All$/ }));
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "failed"));
    expect(screen.getByTestId("save-status")).toHaveTextContent("Not saved");
    expect(screen.getByTestId("save-status")).not.toHaveTextContent("All changes saved");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("when someone else saved first, keeps both people's changes and saves again on top", async () => {
    const theirs = doc();
    theirs.issues = [...theirs.issues, { id: "i9", title: "Added by someone else", notes: "", resolved: false }];
    const save = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) } satisfies SaveOutcome)
      .mockResolvedValueOnce(ok(5));
    const user = setup(save);
    await user.click(screen.getByRole("button", { name: "Next: Scorecard".replace("Next: ", "") + " →" }).closest("button")!);
    await user.click(screen.getByRole("button", { name: /Add to IDS/ }));
    await user.type(screen.getByLabelText("Short issue title"), "My parked issue");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add to IDS" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1]).toBe(4); // second save is on top of their version
    const titles = (save.mock.calls[1][2] as { issues: { title: string }[] }).issues.map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(["Added by someone else", "My parked issue", "First issue"]));
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saved"));
  });

  // Changed on purpose 23 Nov 2026 (the owner: "even if 2 people change it should be fine and no banner"; the Ask Sunny DM L10
  // page stayed frozen behind the "Someone else changed this" banner): a clash never asks and never pauses the page.
  it("when both changed the same value, shows no banner, keeps the page usable and saves the latest on top of theirs", async () => {
    const theirs = doc();
    (theirs as Record<string, unknown>).rocks = [{ ...theirs.rocks[0], title: "Their new title" }];
    const save = vi.fn().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) } satisfies SaveOutcome).mockResolvedValue(ok(5));
    const user = setup(save);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Rock Review/ }));
    await user.click(screen.getByRole("button", { name: "Edit Sample company rock" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    const title = screen.getByDisplayValue("Sample company rock");
    await user.type(title, "!");
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("[inert]")).toBeNull();
    expect((save.mock.calls[1][2] as { rocks: { title: string }[] }).rocks[0].title).toBe("Sample company rock!");
    expect(save.mock.calls[1][1]).toBe(4);
  });

  // Changed on purpose (15 Nov 2026): the Leadership L10 numbers this meeting's 1, 2 and 3 on the list (the owner's
  // request) instead of per-person ranking, which the Maintenance L10 keeps (MeetingSections.test.tsx "issue rank control").
  // Changed on purpose 17 Nov 2026 (the owner: "I also don't love the current 1/2/3 setup on the Leadership L10 and
  // would like that revised"): the three 1 / 2 / 3 buttons became one numbered circle per issue (1, 2, 3 …, as on the
  // DM L10s); numbered issues move to the top of the list.
  it("numbers an issue 1, which moves to the top; converts it", async () => {
    const save = vi.fn().mockResolvedValue(ok(4));
    const user = setup(save);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    expect(screen.queryByRole("button", { name: /^Rank by you/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Set priority: Second issue" }));
    const top = within(screen.getByRole("list", { name: "Open issues" })).getAllByRole("listitem")[0];
    expect(within(top).getByRole("button", { name: "Priority 1: Second issue" })).toHaveTextContent("1");
    await user.click(within(top).getByRole("button", { name: "Second issue", expanded: false }));
    await user.click(within(screen.getByRole("region", { name: "Issue detail" })).getByRole("button", { name: "To-Do" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const sent = save.mock.calls.at(-1)![2] as { todos: { text: string; owner: string }[]; issues: { id: string; priority?: boolean; priorityOrder?: number; resolved: boolean }[] };
    expect(sent.todos[0]).toMatchObject({ text: "Second issue", owner: "—" });
    // The number is stored on the issue; converting does not solve it.
    expect(sent.issues.find((i) => i.id === "i2")).toMatchObject({ priority: true, priorityOrder: 1, resolved: false });
  });

  it("numbers given before Start are still there after Start (QA, 15 Nov 2026)", async () => {
    const save = vi.fn().mockResolvedValue(ok(4));
    const user = setup(save);
    const agenda = () => within(screen.getByRole("region", { name: "Agenda" }));
    await user.click(agenda().getByRole("button", { name: /IDS · Issues/ }));
    await user.click(screen.getByRole("button", { name: "Set priority: Second issue" }));
    await user.click(screen.getByRole("button", { name: "Set priority: First issue" }));
    await user.click(screen.getByRole("button", { name: "Start meeting" }));
    await user.click(agenda().getByRole("button", { name: /IDS · Issues/ }));
    expect(screen.getAllByTestId("priority-number").slice(0, 2).map((b) => b.getAttribute("aria-label"))).toEqual(["Priority 1: Second issue", "Priority 2: First issue"]);
    await waitFor(() => expect(save).toHaveBeenCalled());
    const sent = save.mock.calls.at(-1)![2] as { issues: { id: string; priority?: boolean; priorityOrder?: number }[] };
    expect(sent.issues.find((i) => i.id === "i2")).toMatchObject({ priority: true, priorityOrder: 1 });
  });

  it("edits a scorecard cell and adds a week", async () => {
    const save = vi.fn().mockResolvedValue(ok(4));
    const user = setup(save);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Scorecard/ }));
    await user.click(screen.getByRole("button", { name: "Sample metric 10/25/2026: —" }));
    const input = screen.getByLabelText("Sample metric 10/25/2026");
    await user.type(input, "7.5{Enter}");
    expect(screen.getByRole("button", { name: "Sample metric 10/25/2026: 7.5%" })).toHaveAttribute("data-tone", "good");
    await user.click(screen.getByRole("button", { name: "Add week" }));
    expect(screen.getByRole("columnheader", { name: "11/1/2026" })).toBeInTheDocument();
  });

  describe("concluding", () => {
    const goToConclude = async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Conclude/ }));

    it("saves the recap once with ratings, open to-dos and only this meeting's solved issues, then moves them on", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true, created: true });
      const user = setup(save, loaded(3, { ...doc(), todos: [{ id: "t1", text: "Carry me", owner: "Pat", done: false }] }), "leadership", end);
      // solve an issue in this meeting, then rate and conclude
      await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
      await user.click(screen.getByRole("button", { name: "Solve First issue" }));
      await goToConclude(user);
      await user.click(screen.getByRole("button", { name: "Curt Bowen: 9" }));
      await user.click(screen.getByRole("button", { name: "Marissa Lempka: 10" }));
      expect(screen.getByTestId("rating-average")).toHaveTextContent("9.5");
      await user.type(screen.getByLabelText("Cascading message"), "Great week");
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
      const [key, input] = end.mock.calls[0] as [string, { ratingAvg: number; openTodos: unknown[]; resolvedIssues: string[]; cascade: string; attendees: { name: string }[] }];
      expect(key).toBe("leadership");
      expect(input.ratingAvg).toBe(9.5);
      expect(input.openTodos).toHaveLength(1);
      expect(input.resolvedIssues).toEqual(["First issue"]);
      expect(input.cascade).toBe("Great week");
      expect(input.attendees.map((a) => a.name)).toEqual(["Curt Bowen", "Marissa Lempka", "Madeline Patterson"]);
      expect(await screen.findByText(/This meeting was ended and its recap saved/)).toBeInTheDocument();
      // the solved issue is moved to the recap session so it cannot show up in the next recap
      await waitFor(() => {
        const last = save.mock.calls.at(-1)![2] as { issues: { id: string; resolvedSession?: string }[] };
        expect(last.issues.find((i) => i.id === "i1")?.resolvedSession).toBe((input as unknown as { sessionId: string }).sessionId);
      });
    });

    it("clicking the selected rating again clears it; the average, count and recap follow", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true, created: true });
      const user = setup(save, loaded(), "leadership", end);
      await goToConclude(user);
      const nine = () => screen.getByRole("button", { name: "Curt Bowen: 9" });
      await user.click(nine());
      expect(nine()).toHaveAttribute("aria-pressed", "true");
      expect(nine()).toHaveAttribute("title", "Click again to clear");
      expect(screen.getByTestId("rating-average")).toHaveTextContent("9.0");
      expect(screen.getByText("avg · 1/3")).toBeInTheDocument();
      // A different number changes it.
      await user.click(screen.getByRole("button", { name: "Curt Bowen: 7" }));
      expect(screen.getByTestId("rating-average")).toHaveTextContent("7.0");
      // The same number again clears it: back to no rating.
      await user.click(screen.getByRole("button", { name: "Curt Bowen: 7" }));
      expect(screen.getByRole("button", { name: "Curt Bowen: 7" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByTestId("rating-average")).toHaveTextContent("—");
      expect(screen.getByText("avg · 0/3")).toBeInTheDocument();
      expect(screen.getByTestId("rating-note")).toHaveTextContent("Rating cleared for Curt Bowen");
      // Saved as cleared (not stuck on 7), and the recap has no rating.
      await waitFor(() => {
        const last = save.mock.calls.at(-1)![2] as { attendees: { name: string; rating: number | null }[] };
        expect(last.attendees.find((a) => a.name === "Curt Bowen")?.rating).toBeNull();
      });
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
      const input = end.mock.calls[0][1] as { ratingAvg: number | null; attendees: { name: string; rating: number | null }[] };
      expect(input.ratingAvg).toBeNull();
      expect(input.attendees.every((a) => a.rating === null)).toBe(true);
    });

    it("does not claim success when the recap was not saved, and a retry uses the same session so it saves once", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, kind: "unavailable", message: "The recap was not saved. Nothing was lost: try again." })
        .mockResolvedValueOnce({ ok: true, created: true });
      const user = setup(save, loaded(), "leadership", end);
      await goToConclude(user);
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("The recap was not saved");
      expect(screen.queryByText(/This meeting was ended/)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(2));
      expect((end.mock.calls[1][1] as { sessionId: string }).sessionId).toBe((end.mock.calls[0][1] as { sessionId: string }).sessionId);
      expect(await screen.findByText(/This meeting was ended and its recap saved/)).toBeInTheDocument();
    });

    it("treats a recap someone else already saved as done, without saving a second one", async () => {
      const end = vi.fn().mockResolvedValue({ ok: true, created: false });
      const user = setup(vi.fn().mockResolvedValue(ok(4)), loaded(), "leadership", end);
      await goToConclude(user);
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      expect(await screen.findByText(/This meeting was ended and its recap saved/)).toBeInTheDocument();
      expect(end).toHaveBeenCalledTimes(1);
    });

    it("does not save the recap while the latest changes are not saved", async () => {
      const save = vi.fn().mockResolvedValue({ ok: false, kind: "unavailable", message: "no" } satisfies SaveOutcome);
      const end = vi.fn();
      const user = setup(save, loaded(), "leadership", end);
      await goToConclude(user);
      await user.type(screen.getByLabelText("Cascading message"), "x");
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("not saved yet");
      expect(end).not.toHaveBeenCalled();
    });
  });

  describe("leaving a running meeting", () => {
    const liveTimer = (over: Record<string, unknown> = {}) => ({ started: true, running: true, ended: false, startedAt: Date.now() - 65_000, accum: 0, sessionId: "S-live", leader: "u1", leaderLabel: "pat@example.com", leaderView: "business-best", ...over });
    // Each render's document listeners are removed after every test, even one that fails part-way.
    const cleanups: (() => void)[] = [];
    afterEach(() => {
      cleanups.splice(0).forEach((c) => c());
      vi.restoreAllMocks();
    });
    /** The meeting plus a plain link and a sign-out form, as the sidebar and meeting bar put them on the page. */
    function renderWithExits(init: LoadedMeeting, end: ReturnType<typeof vi.fn> = vi.fn(), save: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue(ok(4)), extra: Partial<Parameters<typeof MeetingView>[0]> = {}) {
      const user = userEvent.setup();
      // Records clicks and submits that got past the guard (and stops jsdom from trying to navigate).
      const through: string[] = [];
      const onClick = (e: MouseEvent) => {
        const a = (e.target as Element).closest("a");
        if (a && !e.defaultPrevented) through.push(`link:${a.getAttribute("href")}`);
        e.preventDefault();
      };
      const onSubmit = (e: SubmitEvent) => {
        through.push("signout");
        e.preventDefault();
      };
      document.addEventListener("click", onClick);
      document.addEventListener("submit", onSubmit);
      const view = render(
        <>
          {/* A plain anchor on purpose: the meeting bar's app links are plain <a> elements too. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/meetings/recaps">Plain link</a>
          <a href="#scorecard">Hash link</a>
          <form action="/logout" method="post">
            <button type="submit">Sign out</button>
          </form>
          <MeetingView info={info("leadership", "Test meeting")} initial={init} save={asSave(save)} end={asEnd(end)} viewer={viewer} pollMs={0} today="2026-11-01" debounceMs={0} {...extra} />
        </>,
      );
      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        document.removeEventListener("click", onClick);
        document.removeEventListener("submit", onSubmit);
        view.unmount();
      };
      cleanups.push(cleanup);
      return { user, through, cleanup };
    }
    const beforeUnloadBlocked = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };

    it("asks before following a link away from a live meeting; Stay keeps them here", async () => {
      const { user, through, cleanup } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }));
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      const dialog = screen.getByRole("dialog", { name: "End the meeting before you leave?" });
      // Changed on purpose 15 Dec 2026: meetings no longer auto-end (20270104120000), so the warning says it stays open.
      expect(within(dialog).getByText(/it stays open, and no recap is saved until someone presses End/)).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Stay" })).toHaveFocus();
      expect(through).toEqual([]);
      await user.click(within(dialog).getByRole("button", { name: "Stay" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(through).toEqual([]);
      cleanup();
    });

    it("Escape stays, and Leave without ending goes where they were going", async () => {
      const { user, through, cleanup } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }));
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      await user.click(screen.getByRole("button", { name: "Leave without ending" }));
      expect(through).toEqual(["link:/meetings/recaps"]);
      cleanup();
    });

    it("signing out of a live meeting asks too", async () => {
      const posted = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {});
      const { user, through } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }));
      // jsdom does not submit forms from a button click, so send the submit event the browser would.
      fireEvent.submit(screen.getByRole("button", { name: "Sign out" }).closest("form")!);
      expect(screen.getByRole("dialog", { name: "End the meeting before you leave?" })).toBeInTheDocument();
      expect(through).toEqual([]);
      await user.click(screen.getByRole("button", { name: "Leave without ending" }));
      expect(posted).toHaveBeenCalledTimes(1);
    });

    it("End meeting & save recap from the dialog saves this session's recap once, marks the meeting over, then leaves", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true, created: true });
      const { user, through, cleanup } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }), end, save);
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(through).toEqual(["link:/meetings/recaps"]));
      expect(end).toHaveBeenCalledTimes(1);
      expect((end.mock.calls[0][1] as { sessionId: string }).sessionId).toBe("S-live");
      const last = save.mock.calls.at(-1)![2] as { timer: { ended: boolean; running: boolean } };
      expect(last.timer).toMatchObject({ ended: true, running: false });
      cleanup();
    });

    it("if the recap is not saved, they stay and see why", async () => {
      const end = vi.fn().mockResolvedValue({ ok: false, kind: "unavailable", message: "The recap was not saved. Nothing was lost: try again." });
      const { user, through, cleanup } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }), end);
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("The recap was not saved");
      expect(through).toEqual([]);
      cleanup();
    });

    it("closing or reloading the tab asks only while the meeting is live", async () => {
      const live = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }));
      expect(beforeUnloadBlocked()).toBe(true);
      live.cleanup();
      const notStarted = renderWithExits(loaded(3, doc()));
      expect(beforeUnloadBlocked()).toBe(false);
      notStarted.cleanup();
      const ended = renderWithExits(loaded(3, { ...doc(), timer: liveTimer({ ended: true, running: false, startedAt: null }) }));
      expect(beforeUnloadBlocked()).toBe(false);
      ended.cleanup();
      const old = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }), vi.fn(), vi.fn(), { readOnly: { version: 2, savedAtLabel: "Oct 1", historyHref: "/x" } });
      expect(beforeUnloadBlocked()).toBe(false);
      old.cleanup();
    });

    it("leaves new-tab clicks and #section links alone", async () => {
      const { user, through } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer() }));
      await user.click(screen.getByRole("link", { name: "Hash link" }));
      await user.keyboard("{Control>}");
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      await user.keyboard("{/Control}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(through).toEqual(["link:#scorecard", "link:/meetings/recaps"]);
    });

    it("never asks when the meeting is not running", async () => {
      const { user, through } = renderWithExits(loaded(3, doc()));
      await user.click(screen.getByRole("link", { name: "Plain link" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(through).toEqual(["link:/meetings/recaps"]);
    });

    it("well past its planned time, the meeting offers to end and save the recap", async () => {
      const end = vi.fn().mockResolvedValue({ ok: true, created: true });
      // Leadership plans 90 minutes; this clock has run 105.
      const { user, cleanup } = renderWithExits(loaded(3, { ...doc(), timer: liveTimer({ startedAt: Date.now() - 105 * 60_000 }) }), end);
      const banner = screen.getByTestId("past-planned-time");
      expect(banner).toHaveTextContent("past its planned time");
      await user.click(within(banner).getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
      expect(await screen.findByRole("region", { name: "Meeting over" })).toBeInTheDocument();
      cleanup();
    });

    it("an auto-saved meeting says so on its over card", () => {
      render(<MeetingView info={info("leadership", "T")} initial={loaded(3, { ...doc(), timer: liveTimer({ ended: true, running: false, startedAt: null, autoSaved: true }) })} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
      expect(screen.getByRole("heading", { name: "Auto-saved: meeting was not ended" })).toBeInTheDocument();
      expect(screen.getByTestId("meeting-auto-saved")).toBeInTheDocument();
    });
  });

  describe("server rendering", () => {
    it("the running clock renders the same text on the server and in the browser (no hydration mismatch)", async () => {
      const { renderToString } = await import("react-dom/server");
      const { hydrateRoot } = await import("react-dom/client");
      const serverTime = Date.parse("2026-11-02T15:00:45.700Z");
      const timer = { started: true, running: true, ended: false, startedAt: serverTime - 45_700, accum: 0, sessionId: "S-live", leader: "u1", leaderLabel: "pat", leaderView: "business-best" };
      const ui = <MeetingView info={info("leadership", "T")} initial={loaded(3, { ...doc(), timer })} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-02" serverTime={serverTime} />;
      // The server renders at serverTime; the browser hydrates 1.5 s later, across a second boundary.
      const realNow = Date.now;
      Date.now = () => serverTime;
      const html = renderToString(ui);
      Date.now = () => serverTime + 1500;
      const container = document.createElement("div");
      container.innerHTML = html;
      document.body.appendChild(container);
      const mismatches: unknown[] = [];
      let root: ReturnType<typeof hydrateRoot> | undefined;
      try {
        await act(async () => {
          root = hydrateRoot(container, ui, { onRecoverableError: (e) => mismatches.push(e) });
        });
        expect(mismatches).toEqual([]);
        expect(container.querySelector("[data-testid=clock]")?.textContent).toBe("00:45");
        // ...and keeps ticking afterwards (in server time, which the page lines up with on load).
        Date.now = () => serverTime + 1500 + 2000;
        await waitFor(() => expect(container.querySelector("[data-testid=clock]")?.textContent).toBe("00:47"), { timeout: 3000 });
      } finally {
        Date.now = realNow;
        act(() => root?.unmount());
        container.remove();
      }
    });
  });

  describe("the shared clock", () => {
    const withTimer = (t: Record<string, unknown>) => loaded(3, { ...doc(), timer: t });
    const running = (over: Record<string, unknown> = {}) => ({ started: true, running: true, ended: false, startedAt: Date.now() - 65_000, accum: 0, sessionId: "S-live", leader: "u1", leaderLabel: "pat@example.com", leaderView: "business-best", ...over });

    it("start meeting starts the clock, makes the starter the leader and saves it as a normal versioned save", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const user = setup(save);
      expect(screen.queryByTestId("clock")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Start meeting" }));
      expect(screen.getByTestId("clock")).toHaveTextContent("00:0");
      expect(screen.getByText("You're leading")).toBeInTheDocument();
      await waitFor(() => expect(save).toHaveBeenCalled());
      const sent = save.mock.calls[0][2] as { timer: { started: boolean; running: boolean; leader: string; sessionId: string } };
      expect(sent.timer).toMatchObject({ started: true, running: true, leader: "u1" });
      expect(save.mock.calls[0][1]).toBe(3);
    });

    it("the leader can pause and resume; someone else sees the clock without the controls", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const user = setup(save, withTimer(running()));
      expect(screen.getByTestId("clock")).toHaveTextContent("01:0");
      await user.click(screen.getByRole("button", { name: "Pause the meeting clock" }));
      await waitFor(() => expect(save).toHaveBeenCalled());
      expect((save.mock.calls[0][2] as { timer: { running: boolean; accum: number } }).timer).toMatchObject({ running: false });
      expect(screen.getByRole("button", { name: "Resume the meeting clock" })).toBeInTheDocument();
    });

    it("another person's screen shows who leads and has no clock controls", () => {
      const save = vi.fn();
      render(<MeetingView info={info("leadership", "T")} initial={withTimer(running({ leader: "someone-else", leaderLabel: "marissa@example.com" }))} save={asSave(save)} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
      expect(screen.getByText("marissa@example.com is leading")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Pause the meeting clock" })).not.toBeInTheDocument();
    });

    it("followers open on the section the leader is on", () => {
      render(<MeetingView info={info("leadership", "T")} initial={withTimer(running({ leader: "someone-else", leaderView: "ids" }))} save={asSave(vi.fn())} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} today="2026-11-01" />);
      expect(screen.getByRole("heading", { name: "IDS · Issues" })).toBeInTheDocument();
    });

    it("when the leader changes section the others follow after the next refresh", async () => {
      const first = withTimer(running({ leader: "someone-else", leaderView: "business-best" }));
      const next = loaded(4, { ...doc(), timer: running({ leader: "someone-else", leaderView: "scorecard" }) });
      const load = vi.fn().mockResolvedValue({ ok: true, loaded: next });
      render(<MeetingView info={info("leadership", "T")} initial={first} save={asSave(vi.fn())} end={asEnd(vi.fn())} load={load} viewer={viewer} pollMs={20} today="2026-11-01" />);
      expect(screen.getByRole("heading", { name: "Segue · Business Best" })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("heading", { name: "Scorecard" })).toBeInTheDocument());
    });

    it("a screen with unsaved edits of its own is not overwritten by a refresh", async () => {
      const load = vi.fn().mockResolvedValue({ ok: true, loaded: loaded(3) }); // nothing newer before the edit
      let finish: (o: SaveOutcome) => void = () => {};
      const save = vi.fn().mockReturnValue(new Promise<SaveOutcome>((r) => (finish = r)));
      const user = userEvent.setup();
      render(<MeetingView info={info("leadership", "T")} initial={loaded()} save={asSave(save)} end={asEnd(vi.fn())} load={load} viewer={viewer} pollMs={15} debounceMs={0} today="2026-11-01" />);
      await user.click(screen.getByRole("button", { name: /All$/ }));
      const callsAtEdit = load.mock.calls.length;
      load.mockResolvedValue({ ok: true, loaded: loaded(9, { ...doc(), cascade: "from someone else" }) });
      await new Promise((r) => setTimeout(r, 120));
      expect(load.mock.calls.length).toBe(callsAtEdit); // never looked while this screen had something unsaved
      expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(3);
      finish(ok(4));
    });

    // "Reopen this meeting" is now "Close" (it did the same: the message only), 15 Dec 2026; see the auto-saved tests below.
    // Changed on purpose 15 Dec 2026 (Pau: "should be can pause resume, or close or end and save"): a meeting someone
    // ended has the same four choices as an auto-saved one.
    // Changed on purpose: the card used to replace the agenda, scorecard, rocks and IDS until someone pressed Close.
    // Madeline, 16 Dec 2026 (Leadership L10): "if i click end and save, it refreshes to this same notification. we need to
    // be able to update scorecard, rocks, IDS etc during meeting meet times". The card now sits above the meeting page.
    it("the meeting over card sits above the meeting for everyone, with resume, end and save, close or a clean start", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const user = setup(save, withTimer(running({ ended: true, running: false, startedAt: null })));
      expect(screen.getByRole("region", { name: "Meeting over" })).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Agenda" })).toBeInTheDocument();
      expect(within(screen.getByRole("region", { name: "Meeting over" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Resume this meeting", "End meeting & save recap", "Close", "Start a new meeting"]);
      await user.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("region", { name: "Meeting over" })).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Agenda" })).toBeInTheDocument();
    });

    it("Madeline, 16 Dec 2026: after End meeting & save recap, the scorecard, rocks and IDS can still be updated without starting a new meeting", async () => {
      // "if i click "start new meeting", it literally starts the new meeting which i dont want. if i click end and save, it
      // refreshes to this same notification. we need to be able to update scorecard, rocks, IDS etc during meeting meet times"
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true });
      const user = setup(save, withTimer(running({ ended: true, running: false, startedAt: null, accum: 30 * 60_000, leader: "u2", leaderLabel: "someone" })), "leadership", end);
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
      expect(screen.getByRole("heading", { name: "This meeting was ended and its recap saved" })).toBeInTheDocument();
      const agenda = within(screen.getByRole("region", { name: "Agenda" }));
      await user.click(agenda.getByRole("button", { name: /Scorecard/ }));
      expect(screen.getByRole("heading", { name: "Scorecard" })).toBeInTheDocument();
      await user.click(agenda.getByRole("button", { name: /Rock/ }));
      expect(screen.getAllByRole("heading", { name: /Rock/ }).length).toBeGreaterThan(0);
      await user.click(agenda.getByRole("button", { name: /IDS/ }));
      expect(screen.getByRole("heading", { name: "IDS · Issues" })).toBeInTheDocument();
      // Nothing started a new meeting: same session, still ended, recap kept.
      await waitFor(() => expect(lastDoc(save).timer).toMatchObject({ ended: true, sessionId: "S-live" }));
    });

    // A DM L10 attendee (via Ask Sunny), 14 Dec 2026: "it was stuck in an auto-end meeting message, the only options are to
    // re-open and start new meeting, which i dont want to do either of." Pau, 15 Dec 2026: "should be can pause resume, or
    // close or end and save".
    const autoEnded = () => withTimer(running({ ended: true, running: false, startedAt: null, accum: 45 * 60_000, autoSaved: true, leader: "u2", leaderLabel: "someone" }));
    const lastDoc = (save: ReturnType<typeof vi.fn>) => save.mock.calls.at(-1)![2] as { timer: Record<string, unknown> };

    it("a meeting someone ended can be resumed (same session, clock from where it stopped) and ended again", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true });
      const user = setup(save, withTimer(running({ ended: true, running: false, startedAt: null, accum: 30 * 60_000, leader: "u2", leaderLabel: "someone" })), "leadership", end);
      await user.click(screen.getByRole("button", { name: "Resume this meeting" }));
      await waitFor(() => expect(lastDoc(save).timer).toMatchObject({ started: true, running: true, ended: false, sessionId: "S-live", accum: 30 * 60_000, leader: "u1" }));
      expect(screen.getByRole("button", { name: "Pause the meeting clock" })).toBeInTheDocument();
    });

    it("an auto-saved meeting offers Resume, End meeting & save recap, Close and Start a new meeting", () => {
      setup(vi.fn().mockResolvedValue(ok(4)), autoEnded());
      const card = within(screen.getByRole("region", { name: "Meeting over" }));
      expect(card.getAllByRole("button").map((b) => b.textContent)).toEqual(["Resume this meeting", "End meeting & save recap", "Close", "Start a new meeting"]);
    });

    it("Resume carries on the same meeting: same session, clock from where it stopped, this person leads with Pause", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const user = setup(save, autoEnded());
      await user.click(screen.getByRole("button", { name: "Resume this meeting" }));
      await waitFor(() => expect(save).toHaveBeenCalled());
      expect(lastDoc(save).timer).toMatchObject({ started: true, running: true, ended: false, autoSaved: false, sessionId: "S-live", accum: 45 * 60_000, leader: "u1" });
      expect(screen.queryByRole("region", { name: "Meeting over" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Pause the meeting clock" })).toBeInTheDocument();
    });

    it("End meeting & save recap saves a person's recap for the same session and drops the auto-saved mark", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const end = vi.fn().mockResolvedValue({ ok: true });
      const user = setup(save, autoEnded(), "leadership", end);
      await user.click(screen.getByRole("button", { name: "End meeting & save recap" }));
      await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
      expect(JSON.stringify(end.mock.calls[0][1])).toContain("S-live");
      await waitFor(() => expect(lastDoc(save).timer).toMatchObject({ ended: true, autoSaved: false, sessionId: "S-live" }));
      expect(screen.getByRole("heading", { name: "This meeting was ended and its recap saved" })).toBeInTheDocument();
    });

    it("keyboard shortcuts move between sections and open Add to IDS, but never while typing", async () => {
      const user = setup(vi.fn().mockResolvedValue(ok(4)));
      expect(screen.getByRole("heading", { name: "Segue · Business Best" })).toBeInTheDocument();
      await user.keyboard("n");
      expect(screen.getByRole("heading", { name: "Scorecard" })).toBeInTheDocument();
      await user.keyboard("{ArrowLeft}");
      expect(screen.getByRole("heading", { name: "Segue · Business Best" })).toBeInTheDocument();
      await user.keyboard("?");
      expect(screen.getByRole("note")).toHaveTextContent("Space start or pause");
      await user.keyboard("i");
      expect(screen.getByRole("dialog", { name: "Park an issue" })).toBeInTheDocument();
      await user.type(screen.getByLabelText("Short issue title"), "nnnp"); // typing letters must not navigate
      expect(screen.getByLabelText("Short issue title")).toHaveValue("nnnp");
    });

    it("writes clock times in the server's time, so a laptop with a wrong clock does not skew the timer", async () => {
      const save = vi.fn().mockResolvedValue(ok(4));
      const user = userEvent.setup();
      const serverAheadByTwoMinutes = Date.now() + 120_000;
      render(<MeetingView info={info("leadership", "T")} initial={loaded()} save={asSave(save)} end={asEnd(vi.fn())} viewer={viewer} serverTime={serverAheadByTwoMinutes} pollMs={0} debounceMs={0} today="2026-11-01" />);
      await user.click(screen.getByRole("button", { name: "Start meeting" }));
      await waitFor(() => expect(save).toHaveBeenCalled());
      const startedAt = (save.mock.calls[0][2] as { timer: { startedAt: number } }).timer.startedAt;
      expect(Math.abs(startedAt - serverAheadByTwoMinutes)).toBeLessThan(5_000);
      expect(screen.getByTestId("clock")).toHaveTextContent("00:0"); // and the clock itself is not minutes off
    });

    it("a follower's screen never writes clock changes, even when a section runs out of time", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const save = vi.fn().mockResolvedValue(ok(4));
        render(<MeetingView info={info("leadership", "T")} initial={withTimer(running({ leader: "someone-else", leaderView: "business-best" }))} save={asSave(save)} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} debounceMs={0} today="2026-11-01" />);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(310_000);
        });
        expect(save).not.toHaveBeenCalled();
        expect(screen.getByRole("heading", { name: "Segue · Business Best" })).toBeInTheDocument(); // only the leader moves on
      } finally {
        vi.useRealTimers();
      }
    });

    // Changed on purpose 23 Nov 2026 (the Ask Sunny DM L10 facilitator: "it moves us to the next section after a certain
    // timeframe, even when we aren't ready yet"; the owner: prevent it in all meetings): the clock never moves the meeting on.
    it("the leader's screen stays on its section when the planned time runs out, and nothing is written for the section", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const save = vi.fn().mockResolvedValue(ok(4));
        render(<MeetingView info={info("leadership", "T")} initial={withTimer(running())} save={asSave(save)} end={asEnd(vi.fn())} viewer={viewer} pollMs={0} debounceMs={0} today="2026-11-01" />);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(12 * 60_000);
        });
        expect(screen.getByRole("heading", { name: "Segue · Business Best" })).toBeInTheDocument();
        expect(screen.queryByText(/ran out of time/)).toBeNull();
        expect(save).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    // 3 Dec 2026, the owner: check every L10 (the SD and DM L10s too) stays on its page when the timer is done. Past the
    // whole meeting's planned time, on the leader's screen and on everyone else's.
    for (const key of MEETING_KEYS) {
      for (const who of ["leader", "attendee"] as const) {
        it(`${key}: the ${who}'s screen stays on its section after the whole meeting's planned time runs out`, async () => {
          vi.useFakeTimers({ shouldAdvanceTime: true });
          try {
            const save = vi.fn().mockResolvedValue(ok(4));
            const me = who === "leader" ? viewer : { id: "u2", label: "sam@example.com" };
            const agenda = agendaFor(key);
            const total = agenda.reduce((m, a) => m + a.minutes, 0);
            render(<MeetingView info={info(key, "T")} initial={withTimer(running())} save={asSave(save)} end={asEnd(vi.fn())} viewer={me} pollMs={0} debounceMs={0} today="2026-11-01" />);
            await act(async () => {
              await vi.advanceTimersByTimeAsync((total + 15) * 60_000);
            });
            expect(screen.getByRole("heading", { level: 2, name: new RegExp(agenda[0].title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })).toBeInTheDocument();
            for (const later of agenda.slice(1)) expect(screen.queryByRole("heading", { level: 2, name: later.title }), later.title).toBeNull();
            expect(save).not.toHaveBeenCalled();
          } finally {
            vi.useRealTimers();
          }
        });
      }
    }
  });
});
