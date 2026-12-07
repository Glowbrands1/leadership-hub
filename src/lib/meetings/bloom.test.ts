import { describe, expect, it } from "vitest";
import { metricUnderLocation, scorecardGroups } from "./bloom";

// QA, 7 Dec 2026, on the store dividers (Pau's request the same day): "metrics with no store prefix get a divider
// titled with the DM's name. Put those under a "District" divider instead"; "keep a stable order (sort by store
// name), and make grouping tolerant of spacing/case differences in the store prefix". Invented names only.
const r = (metric: string, owner = "Avery Quill") => ({ metric, owner });

describe("scorecardGroups", () => {
  it('"metric" (SD L10s): District first, then stores sorted by name; spacing and case never split a store', () => {
    const groups = scorecardGroups([r("Birch Road · PPTA"), r("District PTA"), r("alder street·PPTA"), r("Alder  Street · Club Close")], "metric");
    expect(groups.map((g) => [g.label, g.store, g.rows.length])).toEqual([
      ["District", false, 1],
      ["Alder Street", true, 2],
      ["Birch Road", true, 1],
    ]);
  });

  it('"owner" (BCS GM L10): the meeting\'s people first as they appear, then the stores sorted by name', () => {
    const groups = scorecardGroups(
      [r("S - AOV", "Store South"), r("District AOV", "Bo Lark"), r("N - AOV", "Store North"), r("S - Fullness", "store  south"), r("District LPT", "Avery Quill")],
      "owner",
      ["Avery Quill", "Bo Lark"],
    );
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ["Bo Lark", 1],
      ["Avery Quill", 1],
      ["Store North", 1],
      ["Store South", 2],
    ]);
  });

  it("strips the store from a metric under its divider, whatever the spacing or case", () => {
    expect(metricUnderLocation({ metric: " alder  street ·Club Close" }, "Alder Street")).toBe("Club Close");
    expect(metricUnderLocation({ metric: "District PTA" }, "District")).toBe("District PTA");
  });
});
