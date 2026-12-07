import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { inWeek, OWNER_COLORS, ownerColor, weekRange } from "@/lib/meetings/bloom";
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

  // The owner's feedback on the scorecard (15 Nov 2026), points 1–4.
  it('"Add metric" is at the top, above the table (like "Add new rock"), and saves a row with name, owner, goal, unit and direction', async () => {
    const { user, save, open } = setup("stc-dm");
    await open();
    const form = screen.getByTestId("add-metric");
    expect(form.compareDocumentPosition(screen.getByTestId("bloom-scorecard")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const f = within(form);
    await user.type(f.getByLabelText("Metric name"), "Callbacks");
    const owner = within(f.getByLabelText("Metric owner")).getAllByRole("option")[1].textContent!;
    await user.selectOptions(f.getByLabelText("Metric owner"), owner);
    await user.type(f.getByLabelText("Goal"), "≤ 3");
    await user.selectOptions(f.getByLabelText("Format"), "number");
    await user.selectOptions(f.getByLabelText("Direction"), "lower");
    await user.click(f.getByRole("button", { name: "Add metric" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const saved = save.mock.calls.at(-1)![2] as { scorecard: Record<string, unknown>[] };
    expect(saved.scorecard.at(-1)).toMatchObject({ metric: "Callbacks", owner, goal: "≤ 3", goalValue: 3, format: "number", higherIsBetter: false, weeks: [null, null, null] });
  });

  it("week headers show the range on two lines, start over end, newest first", async () => {
    const { open } = setup("stc-dm");
    await open();
    const weeks = within(screen.getByTestId("bloom-scorecard")).getAllByRole("columnheader").slice(3);
    expect(weeks.map((h) => [h.querySelector("[data-week-start]")?.textContent, h.querySelector("[data-week-end]")?.textContent])).toEqual([
      ["9 Nov", "15 Nov"],
      ["2 Nov", "8 Nov"],
      ["26 Oct", "1 Nov"],
    ]);
    for (const h of weeks) for (const part of h.querySelectorAll("[data-week-start], [data-week-end]")) expect(part.className).toContain("block");
  });

  it("the current week's column is marked in its header and in every cell, not just the header", async () => {
    const { open } = setup("stc-dm");
    await open();
    const table = screen.getByTestId("bloom-scorecard");
    const heads = within(table).getAllByRole("columnheader");
    const col = heads.findIndex((h) => h.hasAttribute("data-current-week"));
    expect(heads[col].textContent).toBe("9 Nov / 15 Nov");
    expect(heads.filter((h) => h.hasAttribute("data-current-week"))).toHaveLength(1);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      const cells = within(r).getAllByRole("cell");
      expect(cells[col].hasAttribute("data-current-week")).toBe(true);
      expect(cells.filter((c) => c.hasAttribute("data-current-week"))).toHaveLength(1);
    }
  });

  it("each owner's avatar has its own stable colour, the same on every row, from tokens (no gold written in the component)", async () => {
    const { open } = setup("bcs-dm");
    await open();
    const table = screen.getByTestId("bloom-scorecard");
    const avery = within(table).getAllByTitle("Avery Quill").map((a) => a.getAttribute("data-owner-color"));
    expect(new Set(avery).size).toBe(1);
    expect(avery[0]).toBe(String(ownerColor("Avery Quill")));
    expect(within(table).getAllByTitle("Bo Lark")[0].getAttribute("data-owner-color")).toBe(String(ownerColor("Bo Lark")));
    for (const r of within(table).getAllByRole("row").slice(1)) expect(r.getAttribute("data-owner-row")).toMatch(/^[1-6]$/);
  });
});

describe("owner colours", () => {
  it("the same person always gets the same colour (1–6), whatever the case or spacing; different people spread over the palette", () => {
    expect(ownerColor("Avery Quill")).toBe(ownerColor("  avery   QUILL "));
    const names = ["Avery Quill", "Bo Lark", "Cy Marlow", "Dee Wren", "Eli Sorrel", "Fay Linden", "Gus Hollow", "Hal Brook"];
    for (const n of names) {
      expect(ownerColor(n)).toBeGreaterThanOrEqual(1);
      expect(ownerColor(n)).toBeLessThanOrEqual(OWNER_COLORS);
    }
    expect(new Set(names.map(ownerColor)).size).toBeGreaterThanOrEqual(4);
  });

  it("the palette and the current-week shade are tokens in globals.css, and the scorecard writes no gold of its own for them", () => {
    const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    for (let n = 1; n <= OWNER_COLORS; n++) {
      expect(css).toMatch(new RegExp(`--owner-${n}-bg:`));
      expect(css).toMatch(new RegExp(`--owner-${n}-ink:`));
      expect(css).toMatch(new RegExp(`\\[data-owner-color="${n}"\\] \\{ background-color: var\\(--owner-${n}-bg\\)`));
    }
    expect(css).toMatch(/--week-current:/);
    expect(css).toMatch(/td\[data-current-week\] \{\s*background-color: var\(--week-current\);/);
    const tsx = readFileSync(path.join(process.cwd(), "src/app/meetings/_components/Scorecard.tsx"), "utf8");
    const table = tsx.slice(tsx.indexOf("function BloomTable"));
    // The accents (week shading, avatars) come only through data attributes; the remove button's red hover is not one.
    expect(table).not.toMatch(/gold/i);
    expect(table).toContain("data-current-week=");
    expect(table).toContain("data-owner-color=");
  });
});

describe("Bloom-style scorecard: other meetings", () => {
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

// The 23 Nov 2026 audit: an entry that is not a number ("n/a") used to close the cell and snap back with no word.
describe("a scorecard entry that is not a number", () => {
  it("stays open and says so, saves nothing, and Escape cancels", async () => {
    const { user, save, open } = setup("stc-dm");
    await open();
    await user.click(screen.getAllByRole("button", { name: /^Sales calls/ })[0]);
    const input = screen.getByRole("textbox", { name: /^Sales calls/ });
    await user.clear(input);
    // Changed on purpose 24 Nov 2026: this typed "n/a", which is now a valid entry (the owner: "should be able to add N/A").
    await user.type(input, "12x{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Not a number");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(save).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: /^Sales calls/ })).toBeNull();
  });
});

// The owner, 24 Nov 2026: "should be able to add N/A". A week the metric does not apply shows N/A and is saved.
describe("N/A in a scorecard cell", () => {
  it("is saved as N/A, shown as N/A and uncoloured", async () => {
    const { user, save, open } = setup("stc-dm");
    await open();
    await user.click(screen.getAllByRole("button", { name: /^Sales calls/ })[0]);
    const input = screen.getByRole("textbox", { name: /^Sales calls/ });
    await user.clear(input);
    await user.type(input, "N/A{Enter}");
    expect(screen.queryByRole("alert")).toBeNull();
    const cell = screen.getAllByRole("button", { name: /^Sales calls.*: N\/A$/ })[0];
    expect(cell).toHaveTextContent("N/A");
    expect(cell).toHaveAttribute("data-tone", "plain");
    await waitFor(() => expect(save).toHaveBeenCalled());
    const row = (save.mock.calls.at(-1)![2] as { scorecard: { id: string; weeks: (number | null)[]; na?: number[] }[] }).scorecard.find((r) => r.id === "s1")!;
    expect(row.na?.length).toBe(1);
    expect(row.weeks[row.na![0]]).toBeNull();
  });
});

// Pau, 7 Dec 2026: "On the scorecard for ALL meetings, can you please create dividers between stores? You can also
// remove the "who" under the store scorecards since these are set up by location, we wouldnt need the DM name."
describe("store scorecards (set up by location): a divider per store, no Who", () => {
  const storeDoc = (rows: ReturnType<typeof row>[]) => ({ weekEndings: ["11/01/2026", "11/08/2026", "11/15/2026"], scorecard: rows });
  function render2(key: string, rows: ReturnType<typeof row>[]) {
    const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-01T00:00:00Z" } satisfies SaveOutcome);
    const user = userEvent.setup();
    render(<MeetingView info={info(key)} initial={{ version: 3, updatedAt: null, doc: storeDoc(rows) }} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-12" />);
    return { user, open: () => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Scorecard|Metrics/ })) };
  }
  const sd = [
    row("a1", "Alder Street · YOY Revenue", "Avery Quill", [1, 2, 3]),
    row("a2", "Alder Street · Club Close", "Avery Quill", [4, 5, 6]),
    row("b1", "Birch Road · YOY Revenue", "Avery Quill", [7, 8, 9]),
  ];

  it.each(["stc-sd-one", "stc-sd-two", "stc-sd-three"])("%s: each store opens with a divider headed by its name, and there is no Who column", async (key) => {
    const { open } = render2(key, sd);
    await open();
    const table = within(screen.getByTestId("bloom-scorecard"));
    expect(within(table.getAllByRole("rowgroup")[0]).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Metric", "Goal", "9 Nov / 15 Nov", "2 Nov / 8 Nov", "26 Oct / 1 Nov"]);
    expect(table.queryByTitle("Avery Quill")).not.toBeInTheDocument();
    const groups = table.getAllByRole("rowgroup").slice(1);
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Alder Street metrics", "Birch Road metrics"]);
    expect(groups.map((g) => within(g).getByRole("columnheader").textContent)).toEqual(["Alder Street", "Birch Road"]);
    // Under its store's divider a metric is named without the store in front; the cells still say which store.
    const metrics = within(groups[0]).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent?.replace("✕", ""));
    expect(metrics).toEqual(["YOY Revenue", "Club Close"]);
    expect(within(groups[0]).getByRole("button", { name: "Alder Street · YOY Revenue 9 Nov / 15 Nov: 3" })).toBeInTheDocument();
  });

  it("bcs-gm: each store (its owner) gets a divider, the district rows keep theirs, and there is no Who column", async () => {
    const { open } = render2("bcs-gm", [row("d1", "District AOV", "Avery Quill", [1, 2, 3]), row("s1", "AS - AOV", "Store Alder", [4, 5, 6]), row("s2", "AS - Fullness %", "Store Alder", [4, 5, 6])]);
    await open();
    const table = within(screen.getByTestId("bloom-scorecard"));
    expect(within(table.getAllByRole("rowgroup")[0]).getAllByRole("columnheader").map((h) => h.textContent)[0]).toBe("Metric");
    expect(table.getAllByRole("rowgroup").slice(1).map((g) => within(g).getByRole("columnheader").textContent)).toEqual(["Avery Quill", "Store Alder"]);
  });

  // QA, 7 Dec 2026: "On SD L10 scorecards, metrics with no store prefix get a divider titled with the DM's name. Put
  // those under a "District" divider instead"; "Store dividers: keep a stable order (sort by store name), and make
  // grouping tolerant of spacing/case differences in the store prefix."
  it("SD L10: district metrics under District at the top, then stores sorted by name, whatever the spacing or case", async () => {
    const { open } = render2("stc-sd-two", [
      row("b1", "Birch Road · YOY Revenue", "Avery Quill", [1, 2, 3]),
      row("d1", "District PTA", "Avery Quill", [1, 2, 3]),
      row("a1", "Alder Street · YOY Revenue", "Avery Quill", [1, 2, 3]),
      row("a2", " alder  street ·Club Close", "Avery Quill", [1, 2, 3]),
    ]);
    await open();
    const table = within(screen.getByTestId("bloom-scorecard"));
    const groups = table.getAllByRole("rowgroup").slice(1);
    expect(groups.map((g) => within(g).getByRole("columnheader").textContent)).toEqual(["District", "Alder Street", "Birch Road"]);
    expect(screen.getByTestId("bloom-scorecard").textContent).not.toMatch(/Avery Quill/);
    expect(within(groups[1]).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent?.replace("✕", ""))).toEqual(["YOY Revenue", "Club Close"]);
  });

  it("the DM L10s are not store scorecards: they keep Who and no dividers", async () => {
    const { open } = render2("stc-dm", sd);
    await open();
    const table = within(screen.getByTestId("bloom-scorecard"));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)[0]).toBe("Who");
    expect(document.querySelectorAll("[data-store-divider]")).toHaveLength(0);
  });
});
