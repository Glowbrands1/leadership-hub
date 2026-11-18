import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

// IDS on a Bloom-style meeting (the DM L10s; the owner's request, 15 Nov 2026). Synthetic data only.
const info = (key: string): MeetingInfo => ({ key, name: "Test L10", team: "Test team", cadence: "Tuesdays · 90 min", description: "" });
const doc = () => ({
  issues: [
    { id: "i1", title: "First issue", notes: "", resolved: false, owner: "Ann Owner" },
    { id: "i2", title: "Second issue", notes: "", resolved: false, addedBy: "Zed Adder" },
    { id: "i3", title: "Third issue", notes: "", resolved: false, priority: true, owner: "Zed Owner" },
    { id: "i4", title: "Parked issue", notes: "", resolved: false, term: "long" },
    { id: "i5", title: "Solved issue", notes: "", resolved: true, resolvedAt: "2026-11-14T12:00:00.000Z" },
  ],
});

function setup(key: string) {
  const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-01T00:00:00Z" } satisfies SaveOutcome);
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: doc() };
  const user = userEvent.setup();
  render(<MeetingView info={info(key)} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-15" />);
  const open = () => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /· IDS|· Issues/ }));
  const lastDoc = async () => {
    await waitFor(() => expect(save).toHaveBeenCalled());
    return save.mock.calls.at(-1)![2] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const titles = () => within(screen.getByRole("tabpanel")).getAllByRole("listitem").map((li) => li.querySelector("[aria-expanded] .font-semibold")?.textContent);
  return { user, open, lastDoc, titles };
}

describe("Bloom-style IDS", () => {
  // Changed on purpose 17 Nov 2026 (the DM L10 run-through): the "!" toggle became a numbered circle (1, 2, 3 …).
  it("has the three tabs with counts, and each row a priority circle, the owner's initials, the title, Solve and the term button", async () => {
    const { open } = setup("stc-dm");
    await open();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Short term (3)", "Long-term (1)", "Recently solved (1)"]);
    const row = within(within(screen.getByRole("tabpanel")).getAllByRole("listitem").find((li) => li.textContent?.includes("First issue"))!);
    expect(row.getByRole("button", { name: "Set priority: First issue" })).toHaveAttribute("aria-pressed", "false");
    expect(row.getByTitle("Ann Owner")).toHaveTextContent("AO");
    expect(row.getByRole("button", { name: "Solve First issue" })).toBeInTheDocument();
    expect(row.getByRole("button", { name: "Move to long-term: First issue" })).toBeInTheDocument();
    // An issue with no owner keeps the initials of whoever added it.
    const second = within(within(screen.getByRole("tabpanel")).getAllByRole("listitem").find((li) => li.textContent?.includes("Second issue"))!);
    expect(second.getByTitle("Added by Zed Adder")).toHaveTextContent("ZA");
  });

  it("numbered issues come first, then the old ! issues; Oldest / Newest orders the rest; the number saves on the issue", async () => {
    const { user, open, lastDoc, titles } = setup("bcs-dm");
    await open();
    expect(titles()).toEqual(["Third issue", "First issue", "Second issue"]);
    await user.selectOptions(screen.getByLabelText("Sort issues"), "newest");
    expect(titles()).toEqual(["Third issue", "Second issue", "First issue"]);
    await user.click(screen.getByRole("button", { name: "Set priority: First issue" }));
    await waitFor(async () => expect((await lastDoc()).issues.find((i: { id: string }) => i.id === "i1")).toMatchObject({ priority: true, priorityOrder: 1 }));
    // The old "!" issue counts as picked first (the apps' priority.ts), so it stays 1 and First issue is 2.
    expect(titles()).toEqual(["Third issue", "First issue", "Second issue"]);
  });

  it("the quick-add has an owner picker; the new issue saves with its owner", async () => {
    const { user, open, lastDoc } = setup("stc-dm");
    await open();
    // IDS's own quick-add, not the New Issue bar's picker (inline at the top of the page since 15 Nov 2026).
    const picker = screen.getAllByLabelText("Issue owner").find((el) => !el.closest('form[aria-label="New Issue"]'))!;
    const ownerName = within(picker).getAllByRole("option")[1].textContent!;
    await user.selectOptions(picker, ownerName);
    await user.type(screen.getByLabelText("Identify a new issue"), "Broken door{Enter}");
    await waitFor(async () => expect((await lastDoc()).issues.at(-1)).toMatchObject({ title: "Broken door", owner: ownerName, resolved: false }));
  });

  it("other meetings keep IDS as it was", async () => {
    const { user } = setup("maintenance"); // Was bcs-gm until 17 Nov 2026, when the BCS GM L10 lost its Reference views and rocks (Segue, Scorecard, To-dos, IDS, Conclude).
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /IDS · Issues/ }));
    expect(screen.queryByLabelText("Sort issues")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Priority:/ })).toBeNull();
  });
});
