import { describe, expect, it } from "vitest";
import { addResponsibility, addSeat, childrenOf, patchSeat, readSeats, removeResponsibility, removeSeat } from "./seats";

describe("accountability seats", () => {
  it("reads only what is there and keeps unknown fields", () => {
    expect(readSeats(undefined)).toEqual([]);
    expect(readSeats([{ id: "a", title: "Lead", color: "red" }, "junk", { title: "no id" }])).toEqual([{ id: "a", title: "Lead", name: "", responsibilities: [], parentId: null, color: "red" }]);
  });

  it("adds, edits and nests seats", () => {
    let s = addSeat([], null, "  Visionary ", "a");
    s = addSeat(s, "a", "Sales", "b");
    expect(addSeat(s, "a", "   ", "c")).toBe(s);
    s = patchSeat(s, "a", { name: "Pat Example" });
    expect(childrenOf(s, null).map((x) => x.name)).toEqual(["Pat Example"]);
    expect(childrenOf(s, "a").map((x) => x.title)).toEqual(["Sales"]);
  });

  it("removing a seat removes everything below it", () => {
    let s = addSeat([], null, "A", "a");
    s = addSeat(s, "a", "B", "b");
    s = addSeat(s, "b", "C", "c");
    s = addSeat(s, null, "D", "d");
    expect(removeSeat(s, "b").map((x) => x.id)).toEqual(["a", "d"]);
  });

  it("adds and removes responsibilities", () => {
    let s = addSeat([], null, "A", "a");
    s = addResponsibility(s, "a", " Hiring ");
    s = addResponsibility(s, "a", "Budget");
    expect(addResponsibility(s, "a", " ")).toBe(s);
    expect(removeResponsibility(s, "a", 0)[0].responsibilities).toEqual(["Budget"]);
  });
});
