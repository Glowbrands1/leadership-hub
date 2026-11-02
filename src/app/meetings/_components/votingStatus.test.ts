import { describe, expect, it } from "vitest";
import type { Issue } from "@/lib/meetings/types";
import { votingStatus } from "./Ids";

const issue = (votes: Issue["votes"]): Issue => ({ id: "i1", title: "Synthetic issue", notes: "", resolved: false, votes });

describe("votingStatus: who has ranked and who is waiting", () => {
  it("matches attendees to voters by sign-in id through the member list, so two people with one first name are told apart", () => {
    const people = [
      { id: "u-a", name: "Alex Example" },
      { id: "u-b", name: "Alex Sample" },
    ];
    const issues = [issue({ "u-a": { rank: 1, name: "Alex" } })];
    const s = votingStatus(issues, [{ name: "Alex Example" }, { name: "Alex Sample" }], people);
    expect(s.voted).toEqual(["Alex"]);
    // By first name both would look voted; by id only Alex Example has.
    expect(s.waiting).toEqual(["Alex Sample"]);
  });

  it("counts a vote by id even when the voter's stored first name differs from the member list", () => {
    const issues = [issue({ "u-c": { rank: 2, name: "Chris" } })];
    expect(votingStatus(issues, [{ name: "Christopher Example" }], [{ id: "u-c", name: "Christopher Example" }]).waiting).toEqual([]);
  });

  it("falls back to the first name when the attendee is not on the member list, or the list has two of that full name", () => {
    const issues = [issue({ "u-x": { rank: 1, name: "Dana" } })];
    expect(votingStatus(issues, [{ name: "Dana Guest" }, { name: "Pat Guest" }]).waiting).toEqual(["Pat Guest"]);
    const twins = [
      { id: "u-1", name: "Sam Example" },
      { id: "u-2", name: "Sam Example" },
    ];
    expect(votingStatus([issue({ "u-9": { rank: 1, name: "Sam" } })], [{ name: "Sam Example" }], twins).waiting).toEqual([]);
  });

  it("ignores votes on solved issues", () => {
    const solved: Issue = { ...issue({ "u-a": { rank: 1, name: "Alex" } }), resolved: true };
    expect(votingStatus([solved], [{ name: "Alex Example" }], [{ id: "u-a", name: "Alex Example" }])).toEqual({ voted: [], waiting: ["Alex Example"] });
  });
});
