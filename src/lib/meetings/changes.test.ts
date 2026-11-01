import { describe, expect, it } from "vitest";
import { changeParts, summarizeChange } from "./changes";

const base = () => ({
  issues: [{ id: "i1", title: "One", resolved: false }, { id: "i2", title: "Two", resolved: false, rank: 1 }],
  todos: [{ id: "t1", text: "Do it", done: false }],
  rocks: [{ id: "r1", title: "Rock", status: "on-track", milestones: [{ id: "m1", text: "Step", done: false }] }],
  scorecard: [{ id: "s1", metric: "M", weeks: [1, 2, null] }],
  headlines: [],
  vto: { purpose: "A" },
  seats: [],
  cascade: "",
  attendees: [],
  timer: { started: false },
});
type Doc = Record<string, unknown>;
const edit = (fn: (d: Doc) => void): Doc => {
  const d = structuredClone(base()) as Doc;
  fn(d);
  return d;
};

describe("summarizeChange", () => {
  it("says it is the first version, or that an earlier one is missing", () => {
    expect(summarizeChange(undefined, base())).toBe("First version");
    expect(summarizeChange(null, base())).toBe("Earlier version not available");
  });
  it("counts issues added, solved, deleted and re-ranked", () => {
    const next = edit((d) => {
      d.issues = [{ id: "i1", title: "One", resolved: true }, { id: "i3", title: "New", resolved: false }, { id: "i4", title: "Newer", resolved: false }];
    });
    expect(changeParts(base(), next)).toEqual(["2 issues added", "1 issue solved", "1 issue deleted"]);
    expect(summarizeChange(base(), next)).toBe("2 issues added, 1 issue solved, 1 issue deleted");
    expect(changeParts(base(), edit((d) => ((d.issues as { rank?: number }[])[0].rank = 2)))).toEqual(["1 issue re-ranked"]);
  });
  it("counts to-dos added and done, and rocks added, status changed, archived and milestones done", () => {
    const next = edit((d) => {
      d.todos = [{ id: "t1", text: "Do it", done: true }, { id: "t2", text: "New", done: false }];
      d.rocks = [{ id: "r1", title: "Rock", status: "done", archived: true, milestones: [{ id: "m1", text: "Step", done: true }] }, { id: "r2", title: "New", status: "on-track", milestones: [] }];
    });
    expect(changeParts(base(), next)).toEqual(["1 to-do added", "1 to-do done", "1 rock added", "1 rock status changed", "1 rock archived", "1 milestone done"]);
  });
  it("counts scorecard cells (including a new week), the business plan, chart, cascade and attached files", () => {
    const next = edit((d) => {
      d.scorecard = [{ id: "s1", metric: "M", weeks: [1, 5, 7, 9] }];
      d.vto = { purpose: "B" };
      d.cascade = "Hello";
      d.issues = [{ id: "i1", title: "One", resolved: false, files: [{ path: "a/b.pdf" }, { path: "a/c.pdf" }] }, base().issues[1]];
    });
    expect(changeParts(base(), next)).toEqual(["3 scorecard cells changed", "2 files attached", "business plan edited", "cascading message edited"]);
  });
  it("tells a clock-only or unchanged save apart", () => {
    expect(summarizeChange(base(), edit((d) => (d.timer = { started: true })))).toBe("Meeting clock or leader only");
    expect(summarizeChange(base(), base())).toBe("No visible change");
  });
  it("never includes any text from the documents", () => {
    const next = edit((d) => (d.issues = [{ id: "x", title: "SECRET TITLE", notes: "SECRET NOTES", resolved: false }]));
    expect(summarizeChange(base(), next)).not.toMatch(/SECRET/);
  });
  it("survives odd documents", () => {
    expect(() => summarizeChange({}, { issues: "nope", todos: [null, 3], rocks: [{}] } as never)).not.toThrow();
    expect(summarizeChange({}, {})).toBe("No visible change");
  });
});
