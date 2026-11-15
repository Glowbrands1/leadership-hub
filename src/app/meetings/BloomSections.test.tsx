import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingInfo, RecapRow } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// Segue and Conclude on a Bloom-style meeting (the DM L10s; the owner's request, 15 Nov 2026). Synthetic data only.
const info = (key: string): MeetingInfo => ({ key, name: "Test L10", team: "Test team", cadence: "Tuesdays · 90 min", description: "" });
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
  open_todos: [
    { text: "Order towels", owner: "Avery Quill", dueDate: "2026-11-20" },
    { text: "Call the landlord", owner: "Bo Lark", due: "Next wk" },
    { text: "Post the schedule", owner: "Avery Quill" },
  ],
  resolved_issues: [{ title: "Front desk coverage", owner: "Bo Lark" }, "Old style title"],
  notes: "Talked about the holiday hours",
  todos_done: 3,
  todos_total: 4,
  ...over,
});

function setup(key: string, over: { doc?: Record<string, unknown>; recaps?: RecapRow[] } = {}) {
  const save = vi.fn().mockResolvedValue(ok(4));
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: over.doc ?? {} };
  const user = userEvent.setup();
  render(<MeetingView info={info(key)} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-15" recaps={over.recaps} />);
  const open = (name: RegExp) => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name }));
  const lastDoc = async () => {
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save.mock.calls.at(-1)![2] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { user, open, lastDoc, save };
}

describe("Bloom-style Segue", () => {
  it("shows last week's feedback on top, then this week's icebreaker question (saved as segueQuestion), then the round-robin", async () => {
    const { user, lastDoc } = setup("stc-dm", { recaps: [recap()], doc: { segueQuestion: "What AI tool saved you time?" } });
    const feedback = screen.getByRole("region", { name: "Last week's feedback" });
    expect(within(feedback).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["9Avery Quill", "8Bo Lark"]);
    expect(feedback).toHaveTextContent("Meeting rating 8.5");
    const question = within(screen.getByRole("region", { name: "This week's icebreaker question" })).getByLabelText("This week's icebreaker question");
    expect(question).toHaveValue("What AI tool saved you time?");
    await user.type(question, " And how?");
    await waitFor(async () => expect((await lastDoc()).segueQuestion).toBe("What AI tool saved you time? And how?"));
    // The round-robin list is still there, below.
    expect(screen.getByText(/Round-robin: check off each attendee/)).toBeInTheDocument();
    // Order on the page: feedback, question, round-robin.
    const order = [feedback, screen.getByRole("region", { name: "This week's icebreaker question" }), screen.getByText(/Round-robin: check off each attendee/)];
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the icebreaker question shows the save status under it, so typing visibly saves (the owner thought it did not, 15 Nov 2026)", async () => {
    const { user, save } = setup("stc-dm");
    const box = within(screen.getByRole("region", { name: "This week's icebreaker question" }));
    expect(box.getByRole("heading", { name: "THIS WEEK'S ICEBREAKER QUESTION" })).toBeInTheDocument();
    const field = box.getByLabelText("This week's icebreaker question");
    expect(field).toHaveAttribute("placeholder", "Add this week's icebreaker question…");
    await user.type(field, "Best tool this week?");
    await waitFor(() => expect(save).toHaveBeenCalled());
    await waitFor(() => expect(box.getByTestId("segue-save-status")).toHaveTextContent("All changes saved"));
  });

  it("with no past feedback, says where to give it", () => {
    setup("bcs-dm");
    expect(within(screen.getByRole("region", { name: "Last week's feedback" })).getByText("Add your feedback in Conclude to see it here.")).toBeInTheDocument();
  });
});

describe("Bloom-style Conclude", () => {
  it("before the meeting starts, shows the last meeting's summary: stats, feedback, to-dos by owner with MM-DD-YYYY dues, issues solved and notes", async () => {
    const { open } = setup("stc-dm", { recaps: [recap()] });
    await open(/Conclude/);
    const summary = within(screen.getByTestId("last-meeting-conclusion"));
    const stats = summary.getAllByRole("definition").map((d) => d.textContent);
    expect(stats).toEqual(["8.5", "75%", "2", "58m"]);
    expect(summary.getAllByRole("term").map((d) => d.textContent)).toEqual(["Meeting rating", "To-dos completed", "Issues solved", "Total time"]);
    expect(within(summary.getByRole("list", { name: "Feedback" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["9Avery Quill", "8Bo Lark"]);
    const todos = summary.getByRole("group", { name: "To-dos by owner" });
    expect(todos.textContent).toBe("AQAvery QuillOrder towels11-20-2026Post the scheduleBLBo LarkCall the landlordNext wk");
    // By owner; an issue from an older recap (a plain title) has none.
    expect(summary.getByRole("group", { name: "Issues solved by owner" }).textContent).toBe("BLBo LarkFront desk coverageUUnassignedOld style title");
    expect(summary.getByText("Talked about the holiday hours")).toBeInTheDocument();
    // No End meeting button before the meeting starts.
    expect(screen.queryByRole("button", { name: /End meeting/ })).toBeNull();
  });

  it("during the meeting, keeps the existing Conclude steps", async () => {
    const { open } = setup("stc-dm", { recaps: [recap()], doc: { timer: { started: true, running: true, startedAt: Date.now(), leader: "u", leaderLabel: "u", sessionId: "s2" } } });
    await open(/Conclude/);
    expect(screen.queryByTestId("last-meeting-conclusion")).toBeNull();
    expect(screen.getByLabelText("Cascading message")).toBeInTheDocument();
  });

  it("other meetings keep their Segue and Conclude as they were", async () => {
    const { open } = setup("leadership", { recaps: [recap({ meeting_key: "leadership" })] });
    expect(screen.queryByRole("region", { name: "Last week's feedback" })).toBeNull();
    expect(screen.queryByRole("region", { name: "This week's icebreaker question" })).toBeNull();
    await open(/Conclude/);
    expect(screen.queryByTestId("last-meeting-conclusion")).toBeNull();
    expect(screen.getByLabelText("Cascading message")).toBeInTheDocument();
  });
});

describe("Bloom-style Conclude on an older recap", () => {
  it("shows a dash for To-dos completed when the recap has no counts", async () => {
    const { open } = setup("stc-dm", { recaps: [recap({ todos_done: null, todos_total: null })] });
    await open(/Conclude/);
    expect(within(screen.getByTestId("last-meeting-conclusion")).getAllByRole("definition")[1]).toHaveTextContent("—");
  });
});
