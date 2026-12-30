import { describe, expect, it } from "vitest";
import { autoApprove, byDepartment, isNamedApprover, parseHistory, parsePending, plainMessage, stepsOf, undoable } from "./approvals";

const md = "---\nname: reviews\n---\n\n# Reviews\n\n## When to use\n1. not a step\n\n## Steps\n1. Ask\n2. Thank\n\n## Checks\n- 1 star\n";
const row = { id: "sug_1", kind: "skill", title: "Reviews", summary: "New", text: md, author: "Ann", created_at: "2026-12-30 15:04:05.12+00" };
const dept = (department: string, skills: unknown[] = [], notes: unknown[] = [], auto_approve = false) => ({ department, auto_approve, skills, notes });

describe("pending", () => {
  it("reads skills and notes by department, with a skill's steps and the auto-approve switch", () => {
    const got = parsePending({ count: 2, departments: [dept("Marketing", [row]), dept("SOPs", [], [{ ...row, id: "sug_2", kind: "note", author: null }], true)] })!;
    expect(got.auto).toEqual({ Marketing: false, SOPs: true });
    expect(got.items[0]).toEqual({ id: "sug_1", department: "Marketing", kind: "skill", title: "Reviews", author: "Ann", at: "2026-12-30T15:04:05.12+00:00", text: md, steps: ["Ask", "Thank"], summary: "New" });
    expect(got.items[1]).toMatchObject({ id: "sug_2", kind: "note", author: null, steps: [], text: md });
    expect(byDepartment(got.items).map((g) => g.department)).toEqual(["Marketing", "SOPs"]);
  });
  it("anything else is unreadable, never an empty list", () => {
    for (const bad of [{}, { departments: "x" }, { departments: [{ department: "A", auto_approve: true, notes: [] }] }, { departments: [dept("A", [{ title: "no id" }])] }]) expect(parsePending(bad)).toBeNull();
    expect(parsePending({ count: 0, departments: [] })).toEqual({ items: [], auto: {} });
  });
  it("steps at the very end of the text", () => expect(stepsOf("## Steps\n1. One\n2) Two")).toEqual(["One", "Two"]));
});

const act = (id: string, action: string, more = {}) => ({ id, action, target_id: "t", department: "SOPs", actor: "Curt Bowen", message: "", created_at: "2026-12-30 10:00:00+00", undone_at: null, undone_by: null, ...more });

describe("history", () => {
  it("undo is offered on the latest action not yet undone, of any kind, and never on an undo or an older note change", () => {
    const h = parseHistory({ history: [act("act_4", "undo"), act("act_3", "approve", { undone_at: "x", undone_by: "Curt Bowen" }), act("act_2", "skip"), act("act_1", "approve")] })!;
    expect(undoable(h)?.id).toBe("act_2");
    expect(h[1]).toMatchObject({ undone: true, undoneBy: "Curt Bowen" });
    expect(undoable(parseHistory({ history: [act("ver_1", "approve")] })!)).toBeNull();
    expect(parseHistory({ history: [{ id: "act_1" }] })).toBeNull();
    expect(parseHistory({})).toBeNull();
  });
  it("messages lose the brain's ids", () => {
    expect(plainMessage("Skipped sug_12-ab: duplicate")).toBe("Skipped: duplicate");
    expect(plainMessage("Approved skill reviews. Saved Team-Skills/x/SKILL.md. Suggestion sug_12-ab approved.")).toBe("Approved skill reviews. Saved Team-Skills/x/SKILL.md.");
    expect(plainMessage("Undid approve on sug_1. Restored the previous state.")).toBe("Undid approve. Restored the previous state.");
    expect(plainMessage("Saved a.\n- old\n+ new")).toBe("Saved a.");
  });
});

it("auto-approve: the brain's word first, then the last change still standing, else unknown", () => {
  const set = (id: string, department: string, on: string, more = {}) => act(id, "set_auto_approve", { department, message: `${department} auto-approve is now ${on}.`, ...more });
  const h = parseHistory({ history: [set("act_4", "SOPs", "off", { undone_at: "x" }), set("act_3", "SOPs", "on"), set("act_2", "Marketing", "on"), set("act_1", "Curt", "on")] })!;
  const got = Object.fromEntries(autoApprove({ Marketing: false }, h).map((a) => [a.department, a.on]));
  expect(got).toMatchObject({ Marketing: false, SOPs: true, Curt: true, Maintenance: null });
});

it("the three named leaders", () => {
  expect(["Curt Bowen", "Marissa Lempka", "Madeline Patterson"].every(isNamedApprover)).toBe(true);
  expect(isNamedApprover("Sarah Cotton")).toBe(false);
  expect(isNamedApprover(null)).toBe(false);
});
