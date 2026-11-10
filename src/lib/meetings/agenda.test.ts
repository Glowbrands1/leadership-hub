import { describe, expect, it } from "vitest";
import { agendaFor, MEETING_CATALOG } from "./config";

describe("Leadership L10 agenda", () => {
  it("adds up to the 90 minutes its cadence says: no Headlines or To-Do List, IDS 70", () => {
    const a = agendaFor("leadership");
    expect(a.map((s) => `${s.title} ${s.minutes}`)).toEqual(["Segue · Business Best 5", "Scorecard 5", "Rock Review 5", "IDS · Issues 70", "Conclude 5"]);
    expect(a.reduce((t, s) => t + s.minutes, 0)).toBe(90);
    expect(MEETING_CATALOG.leadership.cadence).toBe("Mondays · 90 min");
  });
  it("leaves the other meetings' agendas as they were (IDS 60, 90 minutes in all)", () => {
    const stc = agendaFor("stc-dm");
    expect(stc.find((s) => s.key === "ids")?.minutes).toBe(60);
    expect(stc.reduce((t, s) => t + s.minutes, 0)).toBe(90);
  });
});
