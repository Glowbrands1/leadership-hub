import { describe, expect, it } from "vitest";
import { agendaFor, cadenceLabel, IDS_HINT_NO_RANKING, IDS_HINT_NUMBERING, idsNumbering, idsRanking, MEETING_CATALOG, SECTION_HINTS, sectionHintsFor, segueName } from "./config";

describe("IDS ranking", () => {
  it("is off for the DM-type L10s (STC DM, BCS DM, BCS GM), with a hint that does not mention it; on for the others", () => {
    for (const key of ["stc-dm", "bcs-dm", "bcs-gm"]) {
      expect(idsRanking(key)).toBe(false);
      // Changed on purpose 17 Nov 2026: these Bloom-style meetings number their issues (1, 2, 3 …), so they take the
      // numbering hint (IDS_HINT_NO_RANKING stays for any meeting that neither ranks nor numbers).
      expect(IDS_HINT_NO_RANKING).not.toMatch(/rank/i);
      expect(sectionHintsFor(key).ids).toBe(IDS_HINT_NUMBERING);
      expect(sectionHintsFor(key).ids).not.toMatch(/rank/i);
    }
    // Changed on purpose (15 Nov 2026): the Leadership L10 moved from per-person ranking to facilitator numbering on the
    // list (the owner's request); the Maintenance L10 keeps per-person ranking.
    expect(idsRanking("maintenance")).toBe(true);
    expect(sectionHintsFor("maintenance").ids).toBe(SECTION_HINTS.ids);
    expect(idsRanking("leadership")).toBe(false);
    expect(idsNumbering("leadership")).toBe(true);
    expect(sectionHintsFor("leadership").ids).toBe(IDS_HINT_NUMBERING);
    for (const key of ["stc-dm", "bcs-dm", "bcs-gm", "maintenance"]) expect(idsNumbering(key)).toBe(false);
  });
});

describe("Leadership L10 agenda", () => {
  it("adds up to the 90 minutes its cadence says: no Headlines or To-Do List, IDS 70", () => {
    const a = agendaFor("leadership");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["Segue · Business Best 5", "Scorecard 5", "Rock Review 5", "IDS · Issues 70", "Conclude 5"]);
    expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    expect(MEETING_CATALOG.leadership.cadence).toBe("Mondays · 90 min");
  });
  it("leaves the Maintenance agenda as it was (all seven, IDS 60, 90 minutes in all)", () => {
    // Was checked on stc-dm until 13 Nov 2026, on bcs-dm until 15 Nov 2026 and on bcs-gm until 17 Nov 2026; those now run
    // their own agendas (below).
    for (const key of ["maintenance"]) {
      const a = agendaFor(key);
      expect(a.map((s) => s.key)).toEqual(["business-best", "scorecard", "rocks", "headlines", "todos", "ids", "conclude"]);
      expect(a[0].title).toBe("Segue · Business Best");
      expect(a.find((s) => s.key === "ids")?.minutes).toBe(60);
      expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    }
  });
});

// Changed on purpose 15 Nov 2026 (the owner's request): the DM L10s follow their Bloom Growth agendas exactly, as QA read
// them from Bloom. Until then the STC DM L10 ran "Segue · AI Best Practice 5 … IDS · Issues 65" (13 Nov 2026) and the
// BCS DM L10 the full seven-section agenda.
describe("DM L10 agendas follow Bloom Growth (the owner's request, 15 Nov 2026)", () => {
  it("STC DM L10 (Bloom 1675): AI Best Practice 5, Scorecard 10, Rock Review 8, To-do List 5, IDS 25, Conclude 5", () => {
    const a = agendaFor("stc-dm");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["AI Best Practice 5", "Scorecard 10", "Rock Review 8", "To-do List 5", "IDS 25", "Conclude 5"]);
    expect(a.map((s) => s.key)).toEqual(["business-best", "scorecard", "rocks", "todos", "ids", "conclude"]);
  });
  it("BCS DM L10 (Bloom 121717): AI Share 5, Metrics 5, Rocks 5, To-dos 5, Issues 45, Wrap-up 5; no Headlines", () => {
    const a = agendaFor("bcs-dm");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["AI Share 5", "Metrics 5", "Rocks 5", "To-dos 5", "Issues 45", "Wrap-up 5"]);
    // The Hub's own keys, so saved meetings and ?view= links are unchanged.
    expect(a.map((s) => s.key)).toEqual(["business-best", "scorecard", "rocks", "todos", "ids", "conclude"]);
  });
  it("their round-robin is about AI; every other meeting keeps Business Best", () => {
    expect(segueName("stc-dm")).toBe("AI Best Practice");
    expect(segueName("bcs-dm")).toBe("AI Share");
    expect(sectionHintsFor("stc-dm")["business-best"]).toBe("Round-robin: each person shares one AI best practice, then you check them off.");
    expect(sectionHintsFor("bcs-dm")["business-best"]).toBe("Round-robin: each person shares one AI use or tip, then you check them off.");
    for (const key of ["leadership", "bcs-gm", "maintenance"]) expect(segueName(key)).toBe("Business Best");
    expect(sectionHintsFor("maintenance")).toBe(SECTION_HINTS);
    // The Leadership L10 differs only in its IDS hint (facilitator numbering, 15 Nov 2026).
    expect({ ...sectionHintsFor("leadership"), ids: "" }).toEqual({ ...SECTION_HINTS, ids: "" });
    // The segue hint differs, and (no ranking on its IDS) the IDS hint.
    expect({ ...sectionHintsFor("stc-dm"), "business-best": "", ids: "" }).toEqual({ ...SECTION_HINTS, "business-best": "", ids: "" });
  });
});

describe("cadence line (QA, 15 Nov 2026)", () => {
  it("the DM L10s show their agenda's total, so the words cannot drift from it; the others show their cadence as stored", () => {
    // The STC DM L10 meets on Mondays (Bloom Growth, 26 Nov 2026; it said Tuesdays until then), on purpose.
    expect(cadenceLabel("stc-dm", MEETING_CATALOG["stc-dm"].cadence)).toBe("Mondays · 58 min");
    expect(cadenceLabel("bcs-dm", MEETING_CATALOG["bcs-dm"].cadence)).toBe("Tuesdays · 70 min");
    for (const key of ["stc-dm", "bcs-dm"]) expect(cadenceLabel(key, "Tuesdays")).toBe(`Tuesdays · ${agendaFor(key).reduce((t, a) => t + a.minutes, 0)} min`);
    for (const key of ["leadership", "bcs-gm", "maintenance"] as const) expect(cadenceLabel(key, MEETING_CATALOG[key].cadence)).toBe(MEETING_CATALOG[key].cadence);
  });
});

// 17 Nov 2026: "Let's also proceed with building out GM L10 in Bubbles and SD L10 in Ask Sunny. We don't use rocks at the
// GM/SD level, so the agenda for both should be: 1. Segue 2. Scorecard 3. To-dos 4. IDS 5. Conclude".
describe("the BCS GM L10 and the STC SD L10s", () => {
  it("run Segue, Scorecard, To-dos, IDS, Conclude in 60 minutes, Bloom-style, without rocks, Reference or ranking", async () => {
    const { STC_SD_KEYS, bloomStyle, hasReference, hasRocks, idsRanking, cadenceLabel } = await import("./config");
    expect(STC_SD_KEYS).toEqual(["stc-sd-one", "stc-sd-two", "stc-sd-three"]);
    for (const key of ["bcs-gm", ...STC_SD_KEYS]) {
      expect(agendaFor(key).map((s) => s.title)).toEqual(["Segue", "Scorecard", "To-dos", "IDS", "Conclude"]);
      expect(agendaFor(key).reduce((t, s) => t + s.minutes, 0)).toBe(60);
      expect(bloomStyle(key)).toBe(true);
      expect(hasReference(key)).toBe(false);
      expect(hasRocks(key)).toBe(false);
      expect(idsRanking(key)).toBe(false);
      expect(cadenceLabel(key, "Wednesdays · 90 min")).toBe("Wednesdays · 60 min");
    }
    for (const key of ["leadership", "stc-dm", "bcs-dm", "maintenance"]) expect(hasRocks(key)).toBe(true);
  });
});
