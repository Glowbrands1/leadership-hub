import { describe, expect, it } from "vitest";
import { isNoteDraft, noteRef, outcomeText, resolveRecipients } from "./notes";

const people = [
  { id: "c", name: "Curran Barrett" },
  { id: "m", name: "Marina Lowe" },
  { id: "d", name: "Madison Pryor" },
  { id: "x", name: "Curtis Example" },
  { id: "s1", name: "Sam Example" },
  { id: "s2", name: "Sam Sample" },
];

describe("resolveRecipients: names to real accounts on the member list", () => {
  it("matches a first name, a full name, a last name and an @-name to exactly one person", () => {
    expect(resolveRecipients(["Curran", "marina lowe", "Pryor", "@Madison"], people).to.map((p) => p.id)).toEqual(["c", "m", "d"]);
  });
  it("a whole-word match beats a prefix match (Curran is Curran Barrett, not Curtis)", () => {
    expect(resolveRecipients(["Curran"], people)).toEqual({ to: [{ id: "c", name: "Curran Barrett" }], unclear: [] });
  });
  it("never guesses: several matches or none are left for the person to pick", () => {
    const r = resolveRecipients(["Sam", "Lawrence", "Ma"], people);
    expect(r.to).toEqual([]);
    expect(r.unclear).toEqual([
      { asked: "Sam", options: [{ id: "s1", name: "Sam Example" }, { id: "s2", name: "Sam Sample" }] },
      { asked: "Lawrence", options: [] },
      // Two letters is too short for a prefix guess.
      { asked: "Ma", options: [] },
    ]);
  });
  it("a prefix of three or more letters matches when it is unique", () => {
    expect(resolveRecipients(["Mari"], people).to.map((p) => p.id)).toEqual(["m"]);
    expect(resolveRecipients(["Mad"], people).to.map((p) => p.id)).toEqual(["d"]);
  });
  it("lists each person once", () => {
    expect(resolveRecipients(["Curran", "Curran Barrett"], people).to).toHaveLength(1);
  });
});

describe("note helpers", () => {
  it("noteRef keeps the tool call id safe for the database (letters, digits, _ and -, at most 60)", () => {
    expect(noteRef("toolu_01AbC-xyz")).toBe("toolu_01AbC-xyz");
    expect(noteRef("call:1/2 3")).toBe("call123");
    expect(noteRef("a".repeat(80))).toHaveLength(60);
    expect(noteRef("")).toBe("note");
  });
  it("isNoteDraft accepts only a draft", () => {
    expect(isNoteDraft({ status: "draft_not_sent", meeting: { key: "leadership", name: "L" }, to: [], unclear: [], message: "hi", people: [] })).toBe(true);
    expect(isNoteDraft({ error: "x" })).toBe(false);
    expect(isNoteDraft(null)).toBe(false);
  });
  it("says what happened per recipient", () => {
    expect(outcomeText("sent")).toBe("Sent");
    expect(outcomeText("muted")).toMatch(/turned notes off/);
    expect(outcomeText("not_in_meeting")).toMatch(/not in this meeting/);
  });
});
