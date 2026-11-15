import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import { inWeek, weekRange } from "@/lib/meetings/bloom";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// The scorecard on a Bloom-style meeting (the DM L10s; the owner's request, 15 Nov 2026). Synthetic data only.
const info = (key: string): MeetingInfo => ({ key, name: "Test L10", team: "Test team", cadence: "Tuesdays · 90 min", description: "" });
const row = (id: string, metric: string, owner: string, weeks: (number | null)[]) => ({ id, metric, owner, goal: "≥ 5", goalValue: 5, higherIsBetter: true, format: "number", weeks });
const doc = () => ({
  weekEndings: ["11/01/2026", "11/08/2026", "11/15/2026"],
  scorecard: [row("s1", "Sales calls", "Avery Quill", [4, 6, null]), row("s2", "Reviews", "Bo Lark", [7, 2, 5]), row("s3", "Visits", "Avery Quill", [5, 5, 9])],
});

function setup(key: string) {
  const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-01T00:00:00Z" } satisfies SaveOutcome);
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: doc() };
  const user = userEvent.setup();
  render(<MeetingView info={info(key)} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-12" />);
  const open = () => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Scorecard|Metrics/ }));
  return { user, save, open };
}

describe("Bloom-style scorecard", () => {
  it("has Who, Metric, Goal, then the weeks newest first headed by their range, with this week shaded", async () => {
    const { open } = setup("stc-dm");
    await open();
    const table = within(screen.getByTestId("bloom-scorecard"));
    const heads = table.getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual(["Who", "Metric", "Goal", "9 Nov / 15 Nov", "2 Nov / 8 Nov", "26 Oct / 1 Nov"]);
    expect(heads.filter((h) => h.dataset.current).map((h) => h.textContent)).toEqual(["9 Nov / 15 Nov"]);
  });

  it("groups rows by owner (initials, full name on hover) and tints cells: green on goal, red off goal, an empty box for a week not entered", async () => {
    const { open } = setup("bcs-dm");
    await open();
    const groups = within(screen.getByTestId("bloom-scorecard")).getAllByRole("rowgroup").slice(1); // after the header
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Avery Quill's metrics", "Bo Lark's metrics"]);
    expect(within(groups[0]).getAllByRole("row").map((r) => within(r).getAllByRole("cell")[1].textContent?.replace("✕", ""))).toEqual(["Sales calls", "Visits"]);
    expect(within(groups[0]).getAllByTitle("Avery Quill")[0]).toHaveTextContent("AQ");
    const calls = within(within(groups[0]).getAllByRole("row")[0]);
    const empty = calls.getByRole("button", { name: "Sales calls 9 Nov / 15 Nov: —" });
    expect(empty).toHaveAttribute("data-tone", "empty");
    expect(empty).toHaveTextContent(/^$/);
    expect(empty.className).toContain("border-dashed");
    const on = calls.getByRole("button", { name: "Sales calls 2 Nov / 8 Nov: 6" });
    expect(on).toHaveAttribute("data-tone", "good");
    expect(on.className).toContain("bg-[#e1f1e4]");
    const off = calls.getByRole("button", { name: "Sales calls 26 Oct / 1 Nov: 4" });
    expect(off.className).toContain("bg-[#fbe4e4]");
  });

  it("entering a week saves through the same path", async () => {
    const { user, save, open } = setup("stc-dm");
    await open();
    await user.click(screen.getByRole("button", { name: "Sales calls 9 Nov / 15 Nov: —" }));
    await user.type(screen.getByRole("textbox", { name: "Sales calls 9 Nov / 15 Nov" }), "8{Enter}");
    await waitFor(() => expect(save).toHaveBeenCalled());
    const saved = save.mock.calls.at(-1)![2] as { scorecard: { id: string; weeks: (number | null)[] }[] };
    expect(saved.scorecard.find((r) => r.id === "s1")!.weeks).toEqual([4, 6, 8]);
  });

  it("other meetings keep their scorecard as it was", async () => {
    const { open } = setup("leadership");
    await open();
    expect(screen.queryByTestId("bloom-scorecard")).toBeNull();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent).slice(0, 3)).toEqual(["Metric", "Owner", "Goal"]);
  });
});

describe("week helpers", () => {
  it("heads a week by its range and finds this week", () => {
    expect(weekRange("11/08/2026")).toBe("2 Nov / 8 Nov");
    expect(weekRange("01/03/2027")).toBe("28 Dec / 3 Jan");
    expect(inWeek("11/15/2026", "2026-11-09")).toBe(true);
    expect(inWeek("11/15/2026", "2026-11-15")).toBe(true);
    expect(inWeek("11/15/2026", "2026-11-08")).toBe(false);
    expect(inWeek("11/15/2026", "2026-11-16")).toBe(false);
  });
});
