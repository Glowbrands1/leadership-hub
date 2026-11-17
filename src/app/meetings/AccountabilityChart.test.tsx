import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { MeetingInfo } from "@/lib/meetings/types";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

// Synthetic data only.
// A meeting with the Reference views. This was "stc-dm" until 13 Nov 2026, when the STC DM L10 lost its Reference
// (config.ts hasReference), then "bcs-dm" until 15 Nov 2026, when the BCS DM L10 lost it too; "bcs-gm" keeps it.
// Was bcs-gm until 17 Nov 2026, when the BCS GM L10 lost its Reference views and rocks (Segue, Scorecard, To-dos, IDS, Conclude).
const info: MeetingInfo = { key: "maintenance", name: "Test meeting", team: "Test team", cadence: "Tuesdays", description: "" };
const ok = (version: number): SaveOutcome => ({ ok: true, version, updatedAt: "2026-11-01T00:00:00Z" });

function setup(seats: unknown[] = [], save = vi.fn().mockResolvedValue(ok(2))) {
  const user = userEvent.setup();
  render(<MeetingView info={info} initial={{ version: 1, updatedAt: null, doc: { seats, rocks: [], extraKept: { a: 1 } } }} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u1", label: "pat@example.com" }} pollMs={0} today="2026-11-01" debounceMs={0} />);
  return { user, save };
}

describe("Accountability chart in a meeting", () => {
  it("is a reference item in the agenda sidebar and starts empty without saving", async () => {
    const { user, save } = setup();
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: "Accountability Chart" }));
    expect(screen.getByText("No seats yet. Add the first one above.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(save).not.toHaveBeenCalled();
  });

  it("adds a seat, a person, a responsibility and a child seat, and saves them in the meeting document with the version it loaded", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Accountability Chart" }));
    await user.type(screen.getByLabelText("Add a top-level seat"), "Sample Visionary{Enter}");
    await user.type(screen.getByLabelText("Who sits in Sample Visionary"), "Pat Example");
    await user.type(screen.getByLabelText("Add a responsibility to Sample Visionary"), "Vision{Enter}");
    await user.type(screen.getByLabelText("Add a seat below Sample Visionary"), "Sample Sales{Enter}");
    expect(screen.getByLabelText("Seat title for Sample Sales")).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalled());
    const [key, version, saved] = save.mock.calls.at(-1)!;
    expect(key).toBe("maintenance");
    expect(save.mock.calls[0][1]).toBe(1);
    expect(version).toBeGreaterThanOrEqual(1);
    expect(saved.extraKept).toEqual({ a: 1 });
    const seats = saved.seats as { title: string; name: string; responsibilities: string[]; parentId: string | null; id: string }[];
    const root = seats.find((s) => s.title === "Sample Visionary")!;
    expect(root).toMatchObject({ name: "Pat Example", responsibilities: ["Vision"], parentId: null });
    expect(seats.find((s) => s.title === "Sample Sales")!.parentId).toBe(root.id);
  });

  it("removing a seat removes the seats below it", async () => {
    const { user, save } = setup([
      { id: "a", title: "Top", name: "", responsibilities: [], parentId: null },
      { id: "b", title: "Below", name: "", responsibilities: [], parentId: "a" },
      { id: "c", title: "Other", name: "", responsibilities: [], parentId: null },
    ]);
    await user.click(screen.getByRole("button", { name: "Accountability Chart" }));
    await user.click(screen.getByRole("button", { name: "Remove seat Top and the seats below it" }));
    expect(screen.queryByLabelText("Seat title for Below")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Seat title for Other")).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls.at(-1)![2].seats as { id: string }[]).map((s) => s.id)).toEqual(["c"]);
  });
});
