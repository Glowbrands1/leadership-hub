import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Rock } from "@/lib/meetings/types";
import type { Pulse } from "@/lib/tracker/tracker";
import { TrackerView, type SaveTrackerFn } from "./TrackerView";

// Synthetic values only.
const doc = {
  rockStandardPct: 80,
  measurables: [
    { id: "a", name: "Example measurable A", unit: "currency", kind: "ytd", higherIsBetter: true, baselineYear: 2025, baseline: 100, year: 2026, annualTarget: 200, longTargetYear: 2028, longTarget: 400, footnote: "A synthetic footnote", actuals: { Q1: { value: 20, asOf: "2026-03-31" } } },
  ],
};
const rocks: Rock[] = [
  { id: "r1", title: "Example rock", owner: "Company", status: "done", milestones: [], dueDate: "2026-11-30" },
  { id: "r2", title: "Example rock 2", owner: "Pat Example", status: "on-track", milestones: [], dueDate: "2026-12-15" },
];

function show(over: Partial<Parameters<typeof TrackerView>[0]> = {}) {
  const save = vi.fn<SaveTrackerFn>(async () => ({ ok: true, version: 4, updatedAt: "2026-11-02T10:00:00Z" }));
  render(<TrackerView initial={{ version: 3, updatedAt: null, doc }} rocks={rocks} canEdit save={save} today="2026-11-02" {...over} />);
  return { save, user: userEvent.setup() };
}

describe("TrackerView", () => {
  it("shows each measurable with its quarters, % of goal and a pace chip", () => {
    show();
    const row = within(screen.getByTestId("measurable-row"));
    expect(row.getByText("Example measurable A")).toBeInTheDocument();
    expect(row.getByText("A synthetic footnote")).toBeInTheDocument();
    expect(row.getByText("$20")).toBeInTheDocument();
    expect(row.getByText("as of 03/31")).toHaveAttribute("title", "as of 2026-03-31");
    // The long-term target sits under the year's target (no separate column).
    expect(row.getByTestId("long-target")).toHaveTextContent("2028: $400");
    expect(row.getByText("10%")).toBeInTheDocument(); // 20 of 200
    // 10% of the year's target when about a quarter of the year had passed.
    expect(row.getByText("Behind pace")).toBeInTheDocument();
  });

  it("rock completion by quarter comes from the meeting's rocks, against the standard", async () => {
    const { user } = show();
    await user.click(screen.getByRole("tab", { name: "Rocks by quarter" }));
    const row = within(screen.getByTestId("rock-quarter"));
    expect(row.getByText("Q4 2026")).toBeInTheDocument();
    expect(row.getByText("1 of 2 (50%)")).toBeInTheDocument();
    expect(row.getByText("1 of 1")).toBeInTheDocument();
    expect(row.getByText("Below standard")).toBeInTheDocument();
  });

  it("people who cannot edit get no Edit button; an empty tracker says so", () => {
    show({ canEdit: false, initial: { version: 0, updatedAt: null, doc: {} } });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByText(/No measurables tracked yet/)).toBeInTheDocument();
    expect(screen.getByText(/A Leadership Hub admin adds them/)).toBeInTheDocument();
  });

  it("an admin edits, adds a measurable and saves on top of the version they loaded", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const q2 = screen.getByLabelText("Example measurable A: Q2 actual");
    await user.type(q2, "90");
    await user.type(screen.getByLabelText("Example measurable A: Q2 as of"), "2026-06-30");
    await user.click(screen.getByRole("button", { name: "Add a measurable" }));
    expect(screen.getAllByTestId("measurable-edit")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledTimes(1);
    const [version, saved] = save.mock.calls[0];
    expect(version).toBe(3);
    const ms = (saved as { measurables: { actuals: Record<string, unknown> }[] }).measurables;
    expect(ms).toHaveLength(2);
    expect(ms[0].actuals.Q2).toEqual({ value: 90, asOf: "2026-06-30" });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    // The new one has no name yet: it still shows, so it is not lost.
    expect(screen.getAllByTestId("measurable-row")).toHaveLength(2);
    expect(screen.getByText("Untitled measurable")).toBeInTheDocument();
  });

  it("a stale save keeps the edits and offers their version or saving on top", async () => {
    const latest = { version: 5, updatedAt: null, doc: { measurables: [{ ...doc.measurables[0], name: "Renamed by someone else" }] } };
    const save = vi.fn<SaveTrackerFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest }).mockResolvedValueOnce({ ok: true, version: 6, updatedAt: "" });
    const { user } = show({ save });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Mine");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are still here");
    expect(screen.getByLabelText("Name")).toHaveValue("Mine");
    await user.click(screen.getByRole("button", { name: "Save mine on top" }));
    expect(save.mock.calls[1][0]).toBe(5);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("Load their version drops the edits and shows theirs", async () => {
    const latest = { version: 5, updatedAt: null, doc: { measurables: [{ ...doc.measurables[0], name: "Renamed by someone else" }] } };
    const save = vi.fn<SaveTrackerFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest });
    const { user } = show({ save });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Load their version" }));
    expect(screen.getByText("Renamed by someone else")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });

  it("a read-only old version has no Edit, Save or History controls", () => {
    show({ readOnly: true, canEdit: false });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("link", { name: "History" })).toBeNull();
  });
});

describe("TrackerView: 3-year glide path", () => {
  it("shows the straight-line waypoints and where the latest actual sits, from the measurables (nothing typed twice)", async () => {
    const level = { ...doc.measurables[0], kind: "level", unit: "number", baseline: 100, longTarget: 400, actuals: { Q4: { value: 150, asOf: "2026-12-31" } } };
    render(<TrackerView initial={{ version: 1, updatedAt: null, doc: { measurables: [level, { id: "n", name: "No path yet", unit: "number" }] } }} rocks={[]} canEdit={false} today="2026-11-02" />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "3-Year Glide Path" }));
    const row = within(screen.getByTestId("glide-row"));
    expect(row.getByText("Example measurable A")).toBeInTheDocument();
    expect(row.getAllByText("200").length).toBeGreaterThan(0); // the 2026 waypoint (and the path then)
    expect(row.getByText("300")).toBeInTheDocument();
    expect(row.getByText("400")).toBeInTheDocument();
    expect(row.getByText("Behind by 50")).toBeInTheDocument();
    expect(screen.getByText(/1 measurable\(s\) have no baseline or long-term target yet/)).toBeInTheDocument();
  });

  it("says how a path appears when no measurable has one", async () => {
    render(<TrackerView initial={{ version: 0, updatedAt: null, doc: {} }} rocks={[]} canEdit={false} today="2026-11-02" />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "3-Year Glide Path" }));
    expect(screen.getByText(/No glide path yet/)).toBeInTheDocument();
  });
});

describe("TrackerView: Team Health", () => {
  const pulses = [
    { id: "p1", date: "2026-07-15", scores: { trust: 3, conflict: 3, commitment: 3, accountability: 3, results: 3 }, behaviors: [], facilitatorNotes: "" },
    { id: "p2", date: "2026-10-15", scores: { trust: 4, conflict: 2.5, commitment: 3, accountability: 3, results: 3 }, behaviors: [{ id: "b", text: "Example behavior", score: 2, owner: "Pat Example", note: "Synthetic note" }], facilitatorNotes: "Synthetic facilitator note" },
  ];
  it("shows the latest pulse: overall %, change, each competency with its change, lowest behaviors, notes, and the history", async () => {
    render(<TrackerView initial={{ version: 1, updatedAt: null, doc: { pulses } }} rocks={[]} canEdit={false} today="2026-11-02" />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Team Health" }));
    expect(screen.getByRole("heading", { name: "Pulse 2026-10-15" })).toBeInTheDocument();
    expect(screen.getByTestId("health-overall")).toHaveTextContent("62%"); // 15.5 / 25
    expect(screen.getByTestId("health-overall")).toHaveTextContent("+2 pts");
    const trust = within(screen.getAllByTestId("competency-row")[0]);
    expect(trust.getByText("4 / 5")).toBeInTheDocument();
    expect(trust.getByText("+1")).toBeInTheDocument();
    expect(within(screen.getAllByTestId("competency-row")[1]).getByText("−0.5")).toBeInTheDocument();
    expect(within(screen.getByTestId("behavior-row")).getByText("Pat Example")).toBeInTheDocument();
    expect(screen.getByText("Synthetic facilitator note")).toBeInTheDocument();
    expect(screen.getAllByTestId("pulse-row").map((r) => r.querySelector("th")?.textContent)).toEqual(["2026-10-15", "2026-07-15"]);
  });

  it("an admin adds a pulse with scores and a behavior, and it is saved", async () => {
    const save = vi.fn<SaveTrackerFn>(async () => ({ ok: true, version: 2, updatedAt: "" }));
    const user = userEvent.setup();
    render(<TrackerView initial={{ version: 1, updatedAt: null, doc: {} }} rocks={[]} canEdit save={save} today="2026-11-02" />);
    await user.click(screen.getByRole("tab", { name: "Team Health" }));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("tab", { name: "Team Health" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Add a pulse" }));
    await user.type(screen.getByLabelText("Trust"), "4");
    await user.type(screen.getByLabelText("Conflict"), "9"); // capped at 5
    await user.click(screen.getByRole("button", { name: "Add a behavior" }));
    await user.type(screen.getByLabelText("Behavior 1"), "Example behavior");
    await user.type(screen.getByLabelText("Behavior 1 score"), "2");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = save.mock.calls[0][1] as { pulses: Pulse[] };
    expect(saved.pulses).toHaveLength(1);
    expect(saved.pulses[0]).toMatchObject({ date: "2026-11-02", scores: { trust: 4, conflict: 5 }, behaviors: [{ text: "Example behavior", score: 2 }] });
    expect(await screen.findByRole("heading", { name: "Pulse 2026-11-02" })).toBeInTheDocument();
  });

  it("says how to start when there is no pulse", async () => {
    render(<TrackerView initial={{ version: 0, updatedAt: null, doc: {} }} rocks={[]} canEdit={false} today="2026-11-02" />);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Team Health" }));
    expect(screen.getByText(/No Team Health pulse yet/)).toBeInTheDocument();
  });
});
