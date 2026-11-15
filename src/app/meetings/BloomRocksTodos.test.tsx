import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// Rocks and To-dos on a Bloom-style meeting (the DM L10s; the owner's request, 15 Nov 2026). Synthetic data only.
// The people are the meeting's own (config.ts MEMBERS), so owners come from that list.
const info = (key: string): MeetingInfo => ({ key, name: "Test L10", team: "Test team", cadence: "Tuesdays · 90 min", description: "" });
const doc = () => ({
  rocks: [
    {
      id: "k1",
      title: "Open two rooms",
      owner: "Zed Owner",
      status: "on-track",
      milestones: [
        { id: "m1", text: "Sign the lease", done: true },
        { id: "m2", text: "Hire staff", done: false, dueDate: "2026-11-01" },
        { id: "m3", text: "Open", done: false, dueDate: "2026-12-20" },
      ],
    },
    { id: "k2", title: "Train managers", owner: "Ann Owner", status: "off-track", milestones: [] },
    { id: "k3", title: "Old rock", owner: "Ann Owner", status: "done", milestones: [], archived: true },
  ],
  todos: [
    { id: "t1", text: "Order towels", owner: "Zed Owner", done: false, due: "Next wk", dueDate: "2026-11-20" },
    { id: "t2", text: "Call the landlord", owner: "Ann Owner", done: true, due: "Next wk" },
    { id: "t3", text: "Post the schedule", owner: "Ann Owner", done: false, due: "Next wk", dueDate: "2026-11-10" },
    { id: "t4", text: "Fix the sign", owner: "Zed Owner", done: true, due: "Next wk" },
  ],
});

function setup(key: string) {
  const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-01T00:00:00Z" } satisfies SaveOutcome);
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: doc() };
  const user = userEvent.setup();
  render(<MeetingView info={info(key)} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-15" />);
  const open = (name: RegExp) => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name }));
  const lastDoc = async () => {
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save.mock.calls.at(-1)![2] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { user, open, lastDoc };
}

describe("Bloom-style Rocks", () => {
  it("has an All rocks tab, owner groups with initials and full name, and a milestone bar under each title", async () => {
    const { open } = setup("stc-dm");
    await open(/Rock Review/);
    expect(screen.getByRole("tab", { name: "All rocks (2)" })).toHaveAttribute("aria-selected", "true");
    const zed = screen.getByRole("region", { name: "Zed Owner's Rocks" });
    expect(within(zed).getByRole("heading", { name: "Zed Owner" })).toBeInTheDocument();
    expect(within(zed).getByTitle("Zed Owner")).toHaveTextContent("ZO");
    const bar = within(zed).getByRole("img", { name: "Milestones: 1 done, 1 overdue, 1 to do" });
    expect([...bar.children].map((c) => (c as HTMLElement).dataset.state)).toEqual(["done", "overdue", "open"]);
    // A rock with no milestones has no bar and no chevron.
    const ann = screen.getByRole("region", { name: "Ann Owner's Rocks" });
    expect(within(ann).queryByRole("img")).toBeNull();
    expect(within(ann).queryByRole("button", { name: /milestones of/ })).toBeNull();
  });

  it("the chevron and Expand milestones show the milestones; Owner: A–Z sorts the owners; a click opens the side panel", async () => {
    const { user, open } = setup("bcs-dm");
    await open(/Rocks/);
    const names = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    const before = names();
    await user.click(screen.getByRole("button", { name: "Owner: A–Z" }));
    expect(screen.getByRole("button", { name: "Owner: A–Z" })).toHaveAttribute("aria-pressed", "true");
    expect(names()).toEqual([...before].sort((a, b) => (a ?? "").localeCompare(b ?? "")));
    expect(screen.queryByRole("list", { name: "Milestones of Open two rooms" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show milestones of Open two rooms" }));
    const list = within(screen.getByRole("list", { name: "Milestones of Open two rooms" }));
    expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["✓Sign the lease", "Hire staff11-01-2026", "Open12-20-2026"]);
    await user.click(screen.getByRole("button", { name: "Hide milestones of Open two rooms" }));
    expect(screen.queryByRole("list", { name: "Milestones of Open two rooms" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Expand milestones" }));
    expect(screen.getByRole("list", { name: "Milestones of Open two rooms" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit Open two rooms" }));
    expect(screen.getByRole("dialog", { name: "Edit rock" })).toBeInTheDocument();
  });

  it("the quick-add row at the top adds a rock with its owner", async () => {
    const { user, open, lastDoc } = setup("stc-dm");
    await open(/Rock Review/);
    await user.type(screen.getByLabelText("New rock title"), "Launch the app{Enter}");
    await waitFor(async () => expect((await lastDoc()).rocks.at(-1)).toMatchObject({ title: "Launch the app", status: "on-track" }));
  });
});

describe("Bloom-style To-dos", () => {
  it("shows % Completed, rows with a round check, the owner's initials, the text and the due date as MM-DD-YYYY", async () => {
    const { open } = setup("stc-dm");
    await open(/To-do List/);
    expect(screen.getByTestId("todos-completed")).toHaveTextContent("50% Completed");
    const rows = within(screen.getByRole("list", { name: "To-dos" })).getAllByRole("listitem");
    const row = within(rows.find((r) => r.textContent?.includes("Order towels"))!);
    expect(row.getByRole("checkbox", { name: "Done: Order towels" })).toHaveAttribute("aria-checked", "false");
    expect(row.getByTitle("Zed Owner")).toHaveTextContent("ZO");
    expect(row.getByTestId("todo-due")).toHaveTextContent("11-20-2026");
    const doneRow = within(rows.find((r) => r.textContent?.includes("Call the landlord"))!);
    expect(doneRow.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
    expect(doneRow.getByRole("checkbox")).toHaveTextContent("✓");
    expect(doneRow.getByText("Call the landlord").closest("span.line-through")).not.toBeNull();
  });

  it("checking a to-do saves; the chevron shows its details; Owner: A–Z sorts by owner; the quick-add row adds with the owner", async () => {
    const { user, open, lastDoc } = setup("bcs-dm");
    await open(/To-dos/);
    await user.click(screen.getByRole("checkbox", { name: "Done: Order towels" }));
    await waitFor(async () => expect((await lastDoc()).todos.find((t: { id: string }) => t.id === "t1").done).toBe(true));
    await user.click(screen.getByRole("button", { name: "Show details: Post the schedule" }));
    expect(screen.getByRole("button", { name: "Delete to-do Post the schedule" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Owner: A–Z" }));
    const owners = within(screen.getByRole("list", { name: "To-dos" })).getAllByRole("listitem").map((li) => li.querySelector("[title]")?.getAttribute("title"));
    expect(owners).toEqual([...owners].sort());
    const owner = within(screen.getByLabelText("To-do owner")).getAllByRole("option")[1].textContent!;
    await user.selectOptions(screen.getByLabelText("To-do owner"), owner);
    await user.type(screen.getByLabelText("New to-do"), "Book the trainer{Enter}");
    await waitFor(async () => expect((await lastDoc()).todos.at(-1)).toMatchObject({ text: "Book the trainer", owner, done: false }));
  });

  it("other meetings keep their Rocks and To-dos as they were", async () => {
    const { open } = setup("leadership");
    await open(/Rock Review/);
    expect(screen.queryByRole("tab", { name: /All rocks/ })).toBeNull();
    expect(screen.queryByRole("img", { name: /Milestones:/ })).toBeNull();
  });
});
