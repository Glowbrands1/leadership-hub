import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { liveGaps } from "./live-gaps";
import { COMPUTED_SHAPES, classifyStored, computeGaps, isImportOnly } from "./gaps";
import type { Room, Salon, SalonDataset } from "./types";

const room = (over: Partial<Room>): Room => ({ id: "1", x: 0, y: 0, w: 10, h: 10, level: "l1", dims: "9 x 9", equip: [{ model: "m", sn: "S1", time: "", variant: "", notes: [] }], ...over });
const clean = (over: Partial<Salon> = {}): Salon => ({
  code: "T", state: "S", name: "T", brandCode: "", phone: "", address: "", asOf: "Oct 1, 2026", sqft: "2,000", sheet: "T",
  rooms: [room({})], fixtures: [{ key: "E", what: "Emergency light", x: 0, y: 0, inside: true }], doors: [], removed: [], removedNote: "",
  hvac: [{ tag: "A1", pos: "", make: "Carrier", model: "x", tons: 5, style: "", sn: "H1", type: "", duct: "", fuel: "", where: "", mfg: "Jan 2020", age: 6, installed: "", retired: false, retiredDate: "" }],
  tv: { counter: "", lobby: "", note: "" }, legend: ["Emergency light"], fixCounts: {}, gaps: [], ...over,
});
const models = { m: { name: "Model M" } };
const gaps = (s: Salon, notes: string[] = []) => computeGaps(s, models, notes);

describe("computeGaps", () => {
  it("finds nothing wrong with a complete salon", () => expect(gaps(clean())).toEqual([]));

  it("room on the map with no equipment or serial", () => {
    const s = clean({ rooms: [room({ equip: [], mapDesc: "Lvl 2" })] });
    expect(gaps(s)).toEqual(["Rm 1 is on the map but has no equipment or serial listed."]);
  });
  it("room marked inactive", () => expect(gaps(clean({ rooms: [room({ inactive: true })] }))).toEqual(["Rm 1 is marked inactive on the map."]));
  it("bed with no serial, and fixing the serial removes the gap", () => {
    const blank = clean({ rooms: [room({ equip: [{ model: "m", sn: "", time: "", variant: "", notes: [] }] })] });
    expect(gaps(blank)).toEqual(["Rm 1 Model M: no serial number on the sheet."]);
    const fixed = clean({ rooms: [room({ equip: [{ model: "m", sn: "S9", time: "", variant: "", notes: [] }] })] });
    expect(gaps(fixed)).toEqual([]);
  });
  it("no dimensions on file for some rooms (numeric order; util rooms exempt)", () => {
    const s = clean({ rooms: [room({ id: "10", dims: "" }), room({ id: "2", dims: "" }), room({ id: "3", dims: "8 x 8" }), room({ id: "4", dims: "", level: "util", equip: undefined })] });
    expect(gaps(s)).toEqual(["No dimensions on file for rm 2, 10."]);
  });
  it("no dimension table at all", () => {
    expect(gaps(clean({ rooms: [room({ dims: "" })] }))).toEqual(["No dimensions table on the sheet for any room."]);
  });
  it("empty rooms, listed in numeric order", () => {
    const s = clean({ rooms: [room({ id: "12", level: "empty", equip: undefined }), room({ id: "3", level: "empty", equip: undefined }), room({ id: "4" })] });
    expect(gaps(s)).toEqual(["Empty rooms: 3, 12."]);
  });
  it("square footage missing", () => {
    expect(gaps(clean({ sqft: null }))).toEqual(["Square footage not on the sheet."]);
    expect(gaps(clean({ sqft: "" }))).toEqual(["Square footage not on the sheet."]);
  });
  it("emergency lights in the legend but not on the map", () => {
    expect(gaps(clean({ fixtures: [] }))).toEqual(["Emergency lights are in the legend but not placed on the map."]);
    expect(gaps(clean({ fixtures: [], legend: ["Exit sign"] }))).toEqual([]);
  });
  it("stale sheet date", () => {
    expect(gaps(clean({ asOf: "Aug 31, 2025" }))).toEqual(["Sheet last updated Aug 31, 2025."]);
    expect(gaps(clean({ asOf: "" }))).toEqual([]);
    expect(computeGaps(clean({ asOf: "Aug 31, 2026" }), models, [], "2027")).toEqual(["Sheet last updated Aug 31, 2026."]);
  });
  it("HVAC: none in the export, and active units missing make or serial (retired units exempt)", () => {
    expect(gaps(clean({ hvac: [] }))).toEqual(["No HVAC units in the asset export for this salon."]);
    const unit = clean().hvac[0];
    const s = clean({ hvac: [{ ...unit, tag: "A1", sn: "" }, { ...unit, tag: "A2", make: "" }, { ...unit, tag: "A3", sn: "", retired: true }] });
    expect(gaps(s)).toEqual(["HVAC A1: make, model and serial not recorded in the asset export.", "HVAC A2: make, model and serial not recorded in the asset export."]);
  });
  it("hand-written notes sit after the sheet checks and before the HVAC checks", () => {
    const s = clean({ sqft: null, hvac: [] });
    expect(gaps(s, ["Typed note."])).toEqual(["Square footage not on the sheet.", "Typed note.", "No HVAC units in the asset export for this salon."]);
  });
});

describe("isImportOnly", () => {
  it("recognises the gaps that need import-time facts", () => {
    expect(isImportOnly("Sheet says 4 × Beam but 3 rooms are listed.")).toBe(true);
    expect(isImportOnly("Sheet says 4 × Beam but 1 room is listed.")).toBe(true);
    expect(isImportOnly("Rm 5 has equipment listed (A, B) but the room isn't drawn on the map.")).toBe(true);
    expect(isImportOnly("Dimension table lists rm 9, 10 but those rooms aren't on the map.")).toBe(true);
    expect(isImportOnly("Rm 7 is marked Empty on the map but a Beam is still listed for it.")).toBe(true);
    expect(isImportOnly("Rm 7 is colored/labeled Level 3 on the map, but the bed listed is a Beam (Level 2).")).toBe(true);
    expect(isImportOnly("Square footage not on the sheet.")).toBe(false);
  });
});

// Marissa's real data: nothing may be invented, and every stored gap that is not
// recomputed must be an import-time finding or one of her hand-written notes (free
// text that matches none of the rule shapes). Skips where the private dataset is
// absent (it never leaves a trusted machine); run it where data/private exists.
const REAL = path.join(process.cwd(), "data/private/salon-details.json");
const RULE_SHAPES = COMPUTED_SHAPES;
// Marissa's stored wording of rule 1 quoted a map description the dataset does not keep; compare without it.
const plain = (g: string) => g.replace(/^(Rm \S+ is on the map) as “.*” (but has no equipment)/, "$1 $2");
describe.skipIf(!existsSync(REAL))("gap rules on Marissa's published data", () => {
  const data = JSON.parse(existsSync(REAL) ? readFileSync(REAL, "utf8") : "{}") as SalonDataset;
  it("invent no gap and leave out only import-time findings and typed notes", () => {
    const problems: string[] = [];
    for (const s of Object.values(data.SALONS)) {
      const computed = computeGaps(s, data.MODELS);
      const stored = s.gaps.map(plain);
      const invented = computed.filter((g) => !stored.includes(g));
      const left = stored.filter((g) => !computed.includes(g) && !isImportOnly(g) && RULE_SHAPES.some((re) => re.test(g)));
      if (invented.length || left.length) problems.push(`${s.code}: invented ${JSON.stringify(invented)}; rule-shaped but not computed ${JSON.stringify(left)}`);
    }
    expect(problems).toEqual([]);
  });

  it("the live gap list is the stored list at baseline (47 gaps in all), rule 1 wording aside", () => {
    const live = liveGaps({ ...data, gapctx: {} }).data;
    const problems: string[] = [];
    let total = 0;
    for (const [code, s] of Object.entries(data.SALONS)) {
      const stored = s.gaps.map(plain).sort();
      const now = live.SALONS[code].gaps.slice().sort();
      total += now.length;
      if (JSON.stringify(stored) !== JSON.stringify(now)) problems.push(`${code}: stored ${JSON.stringify(stored)} live ${JSON.stringify(now)}`);
    }
    expect(problems).toEqual([]);
    expect(total).toBe(47);
  });
});

describe("classifyStored", () => {
  it("tells recomputed rule shapes (old and new wording of rule 1), import-only findings and hand-written notes apart", () => {
    expect(classifyStored("Rm 4 is on the map as “Lvl 2” but has no equipment or serial listed.")).toBe("computed");
    expect(classifyStored("Rm 4 is on the map but has no equipment or serial listed.")).toBe("computed");
    expect(classifyStored("Square footage not on the sheet.")).toBe("computed");
    expect(classifyStored("Sheet says 4 × Beam but 3 rooms are listed.")).toBe("import");
    expect(classifyStored("Rm 7 is marked Empty on the map but a Beam is still listed for it.")).toBe("import");
    expect(classifyStored("Call the landlord about the roof.")).toBe("note");
  });
});