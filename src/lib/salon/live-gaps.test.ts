import { describe, expect, it } from "vitest";
import { gapItems, liveGaps } from "./live-gaps";
import { TODAY, makeFixture } from "./test-fixture";
import type { SalonDataset } from "./types";

void TODAY;

function base(): SalonDataset {
  const d = makeFixture();
  const s = d.SALONS["KS-TST"];
  s.gaps = [
    "Rm 2 is on the map as “Lvl 2” but has no equipment or serial listed.", // computed shape (old wording): replaced by the live rule
    "Sheet says 4 × Beam but 3 rooms are listed.", // import-only
    "Call Marissa about the exit signs.", // hand-written note from the source
  ];
  return d;
}

describe("gapItems", () => {
  it("builds the list from the live data plus unresolved import findings and notes", () => {
    const d = base();
    const s = d.SALONS["KS-TST"];
    s.rooms[1].equip = []; // a bed room whose last bed was removed
    const items = gapItems(s, d.MODELS, { notes: { "KS-TST": [{ id: "n1", text: "Typed in the Hub." }] } });
    const texts = items.map((i) => i.text);
    expect(texts).toContain("Rm 2 is on the map but has no equipment or serial listed."); // new wording, live
    expect(texts).not.toContain("Rm 2 is on the map as “Lvl 2” but has no equipment or serial listed."); // stored copy never shown
    expect(items.find((i) => i.text === "Sheet says 4 × Beam but 3 rooms are listed.")?.kind).toBe("import");
    expect(items.find((i) => i.text === "Call Marissa about the exit signs.")?.kind).toBe("note");
    expect(items.find((i) => i.text === "Typed in the Hub.")).toMatchObject({ kind: "typed", noteId: "n1" });
    expect(items.find((i) => i.text.startsWith("Rm 2 is on the map"))?.kind).toBe("computed");
    // Notes sit before the HVAC checks, import findings come last.
    const idx = (t: string) => texts.indexOf(t);
    expect(idx("Call Marissa about the exit signs.")).toBeLessThan(idx("Typed in the Hub."));
    expect(texts[texts.length - 1]).toBe("Sheet says 4 × Beam but 3 rooms are listed.");
  });

  it("a gap goes away when its cause is fixed", () => {
    const d = base();
    const s = d.SALONS["KS-TST"];
    s.rooms[1].equip = [];
    expect(gapItems(s, d.MODELS, {}).some((i) => i.text.startsWith("Rm 2 is on the map"))).toBe(true);
    s.rooms[1].equip = [{ model: "demo-faster-40", sn: "X-1", time: "", variant: "", notes: [] }];
    expect(gapItems(s, d.MODELS, {}).some((i) => i.text.startsWith("Rm 2 is on the map"))).toBe(false);
  });

  it("a resolved finding or note stops counting; the stored text stays in the data", () => {
    const d = base();
    const s = d.SALONS["KS-TST"];
    const ctx = { resolved: { "KS-TST": [{ id: "r1", gap: "Sheet says 4 × Beam but 3 rooms are listed.", note: "Counted again", by: null, at: null }, { id: "r2", gap: "Call Marissa about the exit signs.", note: "Done", by: null, at: null }] } };
    const texts = gapItems(s, d.MODELS, ctx).map((i) => i.text);
    expect(texts).not.toContain("Sheet says 4 × Beam but 3 rooms are listed.");
    expect(texts).not.toContain("Call Marissa about the exit signs.");
    expect(s.gaps).toHaveLength(3);
  });

  it("the stale year comes from the setting", () => {
    const d = base();
    const s = d.SALONS["KS-TST"];
    s.asOf = "Oct 1, 2026";
    expect(gapItems(s, d.MODELS, {}).some((i) => i.text.startsWith("Sheet last updated"))).toBe(false);
    expect(gapItems(s, d.MODELS, { settings: { stale_year: "2027" } }).some((i) => i.text === "Sheet last updated Oct 1, 2026.")).toBe(true);
  });
});

describe("liveGaps", () => {
  it("leaves the dataset untouched without the database context (sample, file, encrypted sources)", () => {
    const d = base();
    const r = liveGaps(d);
    expect(r.data).toBe(d);
    expect(r.items).toBeNull();
  });

  it("with the context, every salon's gaps are the live list and the counts follow", () => {
    const d = base();
    d.gapctx = { notes: { "KS-TST": [{ id: "n1", text: "Typed." }] } };
    const r = liveGaps(d);
    expect(r.data.SALONS["KS-TST"].gaps).toEqual(r.items!["KS-TST"].map((i) => i.text));
    expect(r.data.SALONS["KS-TST"].gaps).toContain("Typed.");
    expect(d.SALONS["KS-TST"].gaps).toHaveLength(3); // the input is not changed
  });
});
