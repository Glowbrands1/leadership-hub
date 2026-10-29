import { describe, expect, it } from "vitest";
import { applyCounts, blockedNotSkipped, undecidedConflicts, validateCandidateText, type ImportItem } from "./import";

const item = (over: Partial<ImportItem>): ImportItem => ({ item: "rooms|S/1", table: "rooms", key: "S/1", op: "update", salon: "S", cols: [], problems: [], ...over });
const conflict = item({ op: "conflict", cols: [{ col: "dims", st: "conflict" }, { col: "level", st: "take" }] });

describe("undecidedConflicts", () => {
  it("counts every conflicting field without a side, and nothing else", () => {
    expect(undecidedConflicts([conflict], {})).toBe(1);
    expect(undecidedConflicts([conflict], { [conflict.item]: "hub" })).toBe(0);
    expect(undecidedConflicts([conflict], { [conflict.item]: { dims: "source" } })).toBe(0);
    expect(undecidedConflicts([conflict], { [conflict.item]: "skip" })).toBe(0);
    expect(undecidedConflicts([item({ op: "update" })], {})).toBe(0);
  });
  it("a record dropped by the source but edited here needs a side", () => {
    const gone = item({ item: "doors|S/Front", table: "doors", op: "conflict_remove" });
    expect(undecidedConflicts([gone], {})).toBe(1);
    expect(undecidedConflicts([gone], { [gone.item]: "source" })).toBe(0);
  });
});

describe("blockedNotSkipped", () => {
  const bad = item({ op: "add", problems: [{ col: "level", message: "level must be one of" }] });
  it("a record that fails the edit rules blocks the apply until it is skipped", () => {
    expect(blockedNotSkipped([bad], {})).toBe(1);
    expect(blockedNotSkipped([bad], { [bad.item]: "skip" })).toBe(0);
  });
});

describe("applyCounts", () => {
  it("counts what would be written, without skipped records, removals only when the source wins, and never kept-removed records", () => {
    const rm = item({ item: "doors|a", table: "doors", op: "remove" });
    const keep = item({ item: "doors|b", table: "doors", op: "conflict_remove" });
    const take = item({ item: "doors|c", table: "doors", op: "conflict_remove" });
    const k = item({ item: "doors|d", op: "kept_removed" });
    const sk = item({ item: "rooms|x", op: "add" });
    expect(applyCounts([conflict, rm, keep, take, k, sk], { "doors|b": "hub", "doors|c": "source", "rooms|x": "skip", [conflict.item]: "hub" })).toEqual({ update: 1, remove: 2 });
  });
});

describe("validateCandidateText", () => {
  it("refuses an empty file, text that is not JSON, a file without SALONS, and a huge file", () => {
    expect(validateCandidateText("")?.message).toBe("That file is empty");
    expect(validateCandidateText("{nope")?.message).toContain("not valid JSON");
    expect(validateCandidateText('{"a":1}')?.message).toContain("needs SALONS");
    expect(validateCandidateText('{"SALONS":[]}')?.message).toContain("needs SALONS");
    expect(validateCandidateText("x".repeat(4_000_001))?.message).toContain("too large");
    expect(validateCandidateText('{"SALONS":{}}')).toBeNull();
  });
});
