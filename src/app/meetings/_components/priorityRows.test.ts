import { describe, expect, it } from "vitest";
import type { Issue } from "@/lib/meetings/types";
import { priorityRows } from "./Ids";

const issue = (votes: Issue["votes"], id = "i1", title = "Synthetic issue"): Issue => ({ id, title, notes: "", resolved: false, votes });
const titles = (r: ReturnType<typeof priorityRows>[number]) => [r.picks[1]?.title, r.picks[2]?.title, r.picks[3]?.title];

describe("priorityRows: everyone's own top three", () => {
  it("one row per attendee, each with their own 1, 2 and 3 in order", () => {
    const issues = [
      issue({ "u-a": { rank: 2, name: "Alex" }, "u-b": { rank: 1, name: "Bea" } }, "i1", "First"),
      issue({ "u-a": { rank: 1, name: "Alex" } }, "i2", "Second"),
      issue({ "u-a": { rank: 3, name: "Alex" } }, "i3", "Third"),
    ];
    const people = [
      { id: "u-a", name: "Alex Example" },
      { id: "u-b", name: "Bea Example" },
    ];
    const rows = priorityRows(issues, [{ name: "Alex Example" }, { name: "Bea Example" }], people);
    expect(rows.map((r) => r.name)).toEqual(["Alex Example", "Bea Example"]);
    expect(titles(rows[0])).toEqual(["Second", "First", "Third"]);
    expect(titles(rows[1])).toEqual(["First", undefined, undefined]);
  });

  it("matches attendees to voters by sign-in id through the member list, so two people with one first name are told apart", () => {
    const people = [
      { id: "u-a", name: "Alex Example" },
      { id: "u-b", name: "Alex Sample" },
    ];
    const rows = priorityRows([issue({ "u-a": { rank: 1, name: "Alex" } })], [{ name: "Alex Example" }, { name: "Alex Sample" }], people);
    expect(rows.map((r) => [r.name, r.ranked])).toEqual([
      ["Alex Example", true],
      ["Alex Sample", false],
    ]);
  });

  it("uses a vote by id even when the voter's stored first name differs from the member list", () => {
    const rows = priorityRows([issue({ "u-c": { rank: 2, name: "Chris" } })], [{ name: "Christopher Example" }], [{ id: "u-c", name: "Christopher Example" }]);
    expect(rows).toHaveLength(1);
    expect(titles(rows[0])).toEqual([undefined, "Synthetic issue", undefined]);
  });

  it("falls back to the first name when the attendee is not on the member list, or the list has two of that full name", () => {
    const rows = priorityRows([issue({ "u-x": { rank: 1, name: "Dana" } })], [{ name: "Dana Guest" }, { name: "Pat Guest" }]);
    expect(rows.map((r) => [r.name, r.ranked])).toEqual([
      ["Dana Guest", true],
      ["Pat Guest", false],
    ]);
    const twins = [
      { id: "u-1", name: "Sam Example" },
      { id: "u-2", name: "Sam Example" },
    ];
    expect(priorityRows([issue({ "u-9": { rank: 1, name: "Sam" } })], [{ name: "Sam Example" }], twins).map((r) => r.ranked)).toEqual([true]);
  });

  it("adds a row for someone who ranked but is not an attendee", () => {
    const rows = priorityRows([issue({ "u-z": { rank: 1, name: "Zoe" } })], [{ name: "Pat Guest" }]);
    expect(rows.map((r) => [r.name, r.ranked])).toEqual([
      ["Pat Guest", false],
      ["Zoe", true],
    ]);
  });

  it("ignores votes on solved issues", () => {
    const solved: Issue = { ...issue({ "u-a": { rank: 1, name: "Alex" } }), resolved: true };
    expect(priorityRows([solved], [{ name: "Alex Example" }], [{ id: "u-a", name: "Alex Example" }])).toEqual([{ name: "Alex Example", picks: {}, ranked: false }]);
  });
});
