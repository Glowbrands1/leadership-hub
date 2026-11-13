import { describe, expect, it } from "vitest";
import { agendaFor, MEETING_CATALOG, SECTION_HINTS, sectionHintsFor, segueName } from "./config";

describe("Leadership L10 agenda", () => {
  it("adds up to the 90 minutes its cadence says: no Headlines or To-Do List, IDS 70", () => {
    const a = agendaFor("leadership");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["Segue · Business Best 5", "Scorecard 5", "Rock Review 5", "IDS · Issues 70", "Conclude 5"]);
    expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    expect(MEETING_CATALOG.leadership.cadence).toBe("Mondays · 90 min");
  });
  it("leaves the BCS and Maintenance agendas as they were (all seven, IDS 60, 90 minutes in all)", () => {
    // Was checked on stc-dm until 13 Nov 2026; the STC DM L10 has its own agenda now (below).
    for (const key of ["bcs-dm", "bcs-gm", "maintenance"]) {
      const a = agendaFor(key);
      expect(a.map((s) => s.key)).toEqual(["business-best", "scorecard", "rocks", "headlines", "todos", "ids", "conclude"]);
      expect(a[0].title).toBe("Segue · Business Best");
      expect(a.find((s) => s.key === "ids")?.minutes).toBe(60);
      expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    }
  });
});

describe("STC DM L10 agenda (its leader's request, 13 Nov 2026)", () => {
  it("has no Headlines; its 5 minutes go to IDS (65), so it stays 90 minutes", () => {
    const a = agendaFor("stc-dm");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["Segue · AI Best Practice 5", "Scorecard 5", "Rock Review 5", "To-Do List 5", "IDS · Issues 65", "Conclude 5"]);
    expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    expect(MEETING_CATALOG["stc-dm"].cadence).toBe("Tuesdays · 90 min");
  });
  it("its segue asks for an AI best practice; every other meeting keeps Business Best", () => {
    expect(segueName("stc-dm")).toBe("AI Best Practice");
    expect(sectionHintsFor("stc-dm")["business-best"]).toBe("Round-robin: each person shares one AI best practice, then you check them off.");
    for (const key of ["leadership", "bcs-dm", "bcs-gm", "maintenance"]) {
      expect(segueName(key)).toBe("Business Best");
      expect(sectionHintsFor(key)).toBe(SECTION_HINTS);
    }
    // Only the segue hint differs.
    expect({ ...sectionHintsFor("stc-dm"), "business-best": "" }).toEqual({ ...SECTION_HINTS, "business-best": "" });
  });
});
