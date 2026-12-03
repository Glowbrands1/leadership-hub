import { describe, expect, it } from "vitest";

import { byPriority, canPrioritize, priorityNumbers, togglePriority } from "./priority";
import type { Issue } from "./types";

// Numbered IDS priorities (Marissa's email after the first BCS DM L10, 17 Nov 2026). Invented issues.
const issue = (id: string, extra: Partial<Issue> = {}): Issue => ({ id, title: id, notes: "", resolved: false, ...extra });

describe("numbered priorities", () => {
  it("numbers the marked issues 1, 2, 3 in the order they were picked, not the list order", () => {
    let xs = [issue("a"), issue("b"), issue("c")];
    for (const id of ["c", "a", "b"]) xs = togglePriority(xs, id);
    expect([...priorityNumbers(xs)]).toEqual([
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
    expect(byPriority(xs, priorityNumbers(xs)).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("clearing one, or solving it, closes the gap; each list (short / long-term) has its own 1, 2, 3", () => {
    let xs = [issue("a"), issue("b"), issue("c"), issue("l", { term: "long" })];
    for (const id of ["a", "b", "c", "l"]) xs = togglePriority(xs, id);
    xs = togglePriority(xs, "a");
    expect(xs.find((i) => i.id === "a")).not.toHaveProperty("priorityOrder");
    expect(Object.fromEntries(priorityNumbers(xs))).toEqual({ b: 1, c: 2, l: 1 });
    xs = xs.map((i) => (i.id === "b" ? { ...i, resolved: true } : i));
    expect(Object.fromEntries(priorityNumbers(xs))).toEqual({ c: 1, l: 1 });
  });

  it("an issue marked before numbering (the Hub's \"!\", no order) counts as picked first", () => {
    let xs = [issue("a"), issue("old", { priority: true })];
    xs = togglePriority(xs, "a");
    expect(Object.fromEntries(priorityNumbers(xs))).toEqual({ old: 1, a: 2 });
  });

  // The owner, 30 Nov 2026: "on the all L10 IDS section, please only allow the top 3 rankings at a time. we should not be
  // able to number past 3. once those 3 topics are solved, we will re-rank the next 3 topics."
  it("cannot number past 3; solving or clearing one frees a number for the next topic", () => {
    let xs = [issue("a"), issue("b"), issue("c"), issue("d"), issue("e")];
    for (const id of ["a", "b", "c", "d"]) xs = togglePriority(xs, id);
    expect(Object.fromEntries(priorityNumbers(xs))).toEqual({ a: 1, b: 2, c: 3 });
    expect(xs.find((i) => i.id === "d")).not.toHaveProperty("priority");
    expect(canPrioritize(xs, "d")).toBe(false);
    xs = xs.map((i) => (["a", "b", "c"].includes(i.id) ? { ...i, resolved: true } : i));
    for (const id of ["d", "e"]) xs = togglePriority(xs, id);
    expect(Object.fromEntries(priorityNumbers(xs))).toEqual({ d: 1, e: 2 });
  });
});
