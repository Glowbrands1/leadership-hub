import { describe, expect, it } from "vitest";
import { MEETING_KEYS, orderMeetings } from "./config";

describe("orderMeetings", () => {
  it("puts the meetings in Lovable's order, not the database's alphabetical order", () => {
    const fromDatabase = ["bcs-dm", "bcs-gm", "leadership", "maintenance", "stc-dm"].map((key) => ({ key }));
    expect(orderMeetings(fromDatabase).map((m) => m.key)).toEqual(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance"]);
    expect(MEETING_KEYS).toEqual(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance"]);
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
