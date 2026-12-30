import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FULL_NAMES, KNOWN_ROLES, MEETING_CATALOG, MEETING_KEYS, MEMBERS, STC_SD_KEYS, orderMeetings, pickerEntries } from "./config";

describe("orderMeetings", () => {
  it("puts the meetings in Lovable's order, not the database's alphabetical order", () => {
    // The three STC SD L10s were added after Lovable's five (17 Nov 2026).
    const fromDatabase = ["bcs-dm", "bcs-gm", "leadership", "maintenance", "stc-dm", "stc-sd-one", "stc-sd-three", "stc-sd-two"].map((key) => ({ key }));
    expect(orderMeetings(fromDatabase).map((m) => m.key)).toEqual(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance", "stc-sd-one", "stc-sd-two", "stc-sd-three"]);
    expect(MEETING_KEYS).toEqual(["leadership", "ai-simply-done", "stc-dm", "bcs-dm", "bcs-gm", "maintenance", "stc-sd-one", "stc-sd-two", "stc-sd-three", "hr", "crunch"]);
  });
  it("shows only the meetings it is given, in that order, and leaves unknown ones last", () => {
    expect(orderMeetings([{ key: "maintenance" }, { key: "somewhere-new" }, { key: "stc-dm" }]).map((m) => m.key)).toEqual(["stc-dm", "maintenance", "somewhere-new"]);
    expect(orderMeetings([])).toEqual([]);
  });
  it("does not change the list it was given", () => {
    const input = [{ key: "bcs-dm" }, { key: "leadership" }];
    orderMeetings(input);
    expect(input.map((m) => m.key)).toEqual(["bcs-dm", "leadership"]);
  });
});

describe("pickerEntries", () => {
  const info = (key: string) => ({ key, ...MEETING_CATALOG[key as keyof typeof MEETING_CATALOG] });
  const all = MEETING_KEYS.map(info);
  it("shows all five unlocked for someone who can open all of them, in Lovable's order", () => {
    const e = pickerEntries([...all].reverse());
    expect(e.map((x) => x.info.key)).toEqual([...MEETING_KEYS]);
    expect(e.every((x) => !x.locked)).toBe(true);
  });
  // Changed on purpose 18 Nov 2026 (the owner: "make sure not attendees cant see these meetings"): the meetings the
  // database did not list are left out entirely, not shown locked.
  it("lists only the meetings the database listed for this person, nothing about the others", () => {
    const e = pickerEntries([info("stc-dm")]);
    expect(e.map((x) => [x.info.key, x.locked])).toEqual([["stc-dm", false]]);
    expect(JSON.stringify(e)).not.toContain("BCS");
  });
  it("gives nothing to someone who can open no meeting", () => {
    expect(pickerEntries([])).toEqual([]);
  });
  it("uses the database's words for the meetings it lists", () => {
    const e = pickerEntries([{ ...info("stc-dm"), name: "Renamed in the database" }]);
    expect(e[0].info.name).toBe("Renamed in the database");
  });
  it("keeps an unknown open meeting from the database after the known ones", () => {
    const e = pickerEntries([info("leadership"), { key: "extra", name: "Extra", team: "T", cadence: "C", description: "D" }]);
    expect(e.at(-1)).toMatchObject({ locked: false, info: { key: "extra" } });
    expect(e).toHaveLength(2);
  });
});

describe("STC SD L10 attendees (Madeline's list, 19 Nov 2026)", () => {
  const shown = (key: "stc-sd-one" | "stc-sd-two" | "stc-sd-three") => MEMBERS[key].map((f) => FULL_NAMES[f] ?? f);
  it("each district meeting has its DM and every SD and ASD on her list, by Woven's spelling", () => {
    expect(shown("stc-sd-one")).toEqual([
      // Changed on purpose 7 Dec 2026 (Pau): NE Central's DM is no longer with the company. And (Madeline): Sydney Young is off NE Central.
      "Kivryn Belville", "Machelle Jewett", "Kammala Ruckle", "Allison Brandt",
    ]);
    expect(shown("stc-sd-two")).toEqual([
      "Sarah Cotton", "Savana Sonier", "Courtnee Bond", "Erin Nelson", "Kristin Foltz", "Kailey Sejkora", "Aundasey Wilson", "Carly Dolt", "Grace Heusinkvelt",
      // Changed on purpose (Madeline, 28 Dec 2026): Lincoln joins Sarah's district; St. Joseph leaves it for the Kansas City meeting.
      "Brandi Algya", "Kateryna Wiggam", "Taylor Garcia",
    ]);
    expect(shown("stc-sd-three")).toEqual(["Shelley Harrison", "Veronica Farris", "Kaitlyn Mazzei", "Kylie Burt"]);
  });
  it("shows each person's role: District Manager, SD or ASD (\"We will have SD and ASD roles on these\")", () => {
    // Changed on purpose 7 Dec 2026 (Pau): NE Central has no DM, so its list is SDs and ASDs only.
    for (const key of ["stc-sd-two", "stc-sd-three"] as const) {
      const [dm, ...rest] = shown(key);
      expect(KNOWN_ROLES[dm]).toBe("District Manager");
      for (const name of rest) expect(["SD", "ASD"]).toContain(KNOWN_ROLES[name]);
    }
    for (const name of shown("stc-sd-one")) expect(["SD", "ASD"]).toContain(KNOWN_ROLES[name]);
    expect(KNOWN_ROLES["Brandi Algya"]).toBe("ASD");
    expect(KNOWN_ROLES["Sydney Young"]).toBe("SD");
  });
});

// Pau, 7 Dec 2026: "Her district name can be updated to NE Central, Sarahs can be updated to Omaha NE, Shelleys can be
// renamed Kansas City."
describe("STC SD L10s are named by area", () => {
  it("NE Central, Omaha NE and Kansas City; no DM's name, and only Sarah and Shelley are DMs on the lists", () => {
    expect(STC_SD_KEYS.map((k) => MEETING_CATALOG[k].name)).toEqual(["NE Central SD L10", "Omaha NE SD L10", "Kansas City SD L10"]);
    expect(STC_SD_KEYS.map((k) => MEETING_CATALOG[k].team)).toEqual([
      "STC Salon Directors · NE Central district", "STC Salon Directors · Omaha NE district", "STC Salon Directors · Kansas City district",
    ]);
    expect(JSON.stringify(MEETING_CATALOG)).not.toMatch(/Sarah|Shelley/);
    expect(MEETING_KEYS.flatMap((k) => MEMBERS[k]).filter((f) => KNOWN_ROLES[FULL_NAMES[f] ?? f] === "District Manager").sort()).toEqual(["Sarah", "Sarah", "Shelley", "Shelley"]);
  });
  it("the database names them the same (newest migration)", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261228120000_l10_stc_districts_renamed.sql"), "utf8");
    for (const k of STC_SD_KEYS) expect(sql).toContain(`set name = '${MEETING_CATALOG[k].name}',`);
  });
});
