import { describe, expect, it } from "vitest";
import { MEETING_CATALOG, MEETING_KEYS, orderMeetings, pickerEntries } from "./config";

describe("orderMeetings", () => {
  it("puts the meetings in Lovable's order, not the database's alphabetical order", () => {
    // The three STC SD L10s were added after Lovable's five (17 Nov 2026).
    const fromDatabase = ["bcs-dm", "bcs-gm", "leadership", "maintenance", "stc-dm", "stc-sd-one", "stc-sd-three", "stc-sd-two"].map((key) => ({ key }));
    expect(orderMeetings(fromDatabase).map((m) => m.key)).toEqual(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance", "stc-sd-one", "stc-sd-two", "stc-sd-three"]);
    expect(MEETING_KEYS).toEqual(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance", "stc-sd-one", "stc-sd-two", "stc-sd-three"]);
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
  it("locks the meetings the database did not list, keeping the order", () => {
    const e = pickerEntries([info("stc-dm")]);
    expect(e.map((x) => [x.info.key, x.locked])).toEqual([["leadership", true], ["stc-dm", false], ["bcs-dm", true], ["bcs-gm", true], ["maintenance", true], ["stc-sd-one", true], ["stc-sd-two", true], ["stc-sd-three", true]]);
  });
  it("gives nothing to someone who can open no meeting", () => {
    expect(pickerEntries([])).toEqual([]);
  });
  it("uses the database's words for open meetings and only the public catalog words for locked ones", () => {
    const e = pickerEntries([{ ...info("stc-dm"), name: "Renamed in the database" }]);
    expect(e[1].info.name).toBe("Renamed in the database");
    expect(Object.keys(e[0].info).sort()).toEqual(["cadence", "description", "key", "name", "team"]);
  });
  it("keeps an unknown open meeting from the database after the known ones", () => {
    const e = pickerEntries([info("leadership"), { key: "extra", name: "Extra", team: "T", cadence: "C", description: "D" }]);
    expect(e.at(-1)).toMatchObject({ locked: false, info: { key: "extra" } });
    expect(e).toHaveLength(MEETING_KEYS.length + 1);
  });
});
