import { describe, expect, it } from "vitest";
import { mergeThreeWay } from "@/lib/meetings/merge";
import { activeTrigger, filterPeople, fromDisplay, makeToken, mentionsToText, splitMentions, toDisplay, tokenIds, tokenName } from "./mentions";

const PAT = { id: "00000000-0000-4000-8000-0000000000a1", name: "Pat Example" };
const SAM = { id: "00000000-0000-4000-8000-0000000000a2", name: "Sam Sample" };
const SAMUEL = { id: "00000000-0000-4000-8000-0000000000a3", name: "Sam" };
const roster = [PAT, SAM, SAMUEL];

describe("tokens", () => {
  it("makes tokens the database recognises and strips unsafe characters from the name", () => {
    expect(makeToken(PAT)).toBe("@[Pat Example|00000000-0000-4000-8000-0000000000a1]");
    expect(tokenName("A|B]C[D")).toBe("A B C D");
    expect(tokenIds(`x ${makeToken(PAT)} y ${makeToken(PAT)} ${makeToken(SAM)}`)).toEqual([PAT.id, SAM.id]);
  });
  it("shows the roster's own name, never the name inside the token, and leaves unknown ids as plain text", () => {
    const forged = `hi @[The CEO says pay|${PAT.id}] and @[Ghost Person|00000000-0000-4000-8000-00000000ffff]`;
    const segs = splitMentions(forged, roster);
    expect(segs.filter((s) => s.type === "mention")).toEqual([
      { type: "mention", name: "Pat Example", id: PAT.id, known: true },
      { type: "mention", name: "Unknown person", id: "00000000-0000-4000-8000-00000000ffff", known: false },
    ]);
    expect(mentionsToText(forged, roster)).toBe("hi @Pat Example and @Unknown person");
  });
  it("ignores half-typed, malformed and over-long tokens", () => {
    for (const t of ["@[Pat|nope]", `@[Pat|${PAT.id}`, `@Pat Example`, `@[${"x".repeat(81)}|${PAT.id}]`, `@[|${PAT.id}]`]) {
      expect(splitMentions(t, roster)).toEqual([{ type: "text", text: t }]);
    }
  });
});

describe("editing display", () => {
  it("round-trips: stored text shows @Name and goes back to the same stored text", () => {
    const stored = `ask ${makeToken(PAT)}, and ${makeToken(SAM)}.`;
    const shown = toDisplay(stored, roster);
    expect(shown).toBe("ask @Pat Example, and @Sam Sample.");
    expect(fromDisplay(shown, stored, roster)).toBe(stored);
  });
  it("only turns a name back into a token for people already mentioned or just picked (typed names never do)", () => {
    expect(fromDisplay("hello @Pat Example", "hello", roster)).toBe("hello @Pat Example");
    expect(fromDisplay("hello @Pat Example", "hello", roster, [PAT.id])).toBe(`hello ${makeToken(PAT)}`);
  });
  it("prefers the longest name and respects word boundaries", () => {
    const both = `${makeToken(SAM)} ${makeToken(SAMUEL)}`;
    expect(fromDisplay("@Sam Sample @Sam", both, roster)).toBe(both);
    expect(fromDisplay("@Samuel", `${makeToken(SAMUEL)}`, roster)).toBe("@Samuel");
  });
  it("leaves tokens of people not on the roster raw so nothing is lost", () => {
    const stored = `x @[Gone|00000000-0000-4000-8000-00000000ffff] y`;
    expect(toDisplay(stored, roster)).toBe(stored);
    expect(fromDisplay(stored, stored, roster)).toBe(stored);
  });
  it("keeps two people with the same name as raw tokens (they cannot be told apart)", () => {
    const twins = [PAT, { id: "00000000-0000-4000-8000-0000000000b1", name: "Pat Example" }];
    const stored = makeToken(twins[1]);
    expect(toDisplay(stored, twins)).toBe(stored);
  });
  it("does not change text with no tokens (old text is untouched)", () => {
    const old = "Plain old note with @Marissa and email a@b.com";
    expect(toDisplay(old, roster)).toBe(old);
    expect(fromDisplay(old, old, roster)).toBe(old);
  });
});

describe("picker trigger", () => {
  it("opens for @ at the start or after a space and not inside a word or email", () => {
    expect(activeTrigger("hi @Pa", 6)).toEqual({ start: 3, query: "Pa" });
    expect(activeTrigger("@", 1)).toEqual({ start: 0, query: "" });
    expect(activeTrigger("a@b", 3)).toBeNull();
    expect(activeTrigger("hi @Pat Example", 15)).toBeNull();
    expect(activeTrigger("hi (@Pa", 7)).toEqual({ start: 4, query: "Pa" });
  });
  it("filters by any word, starts first", () => {
    expect(filterPeople(roster, "ex").map((p) => p.name)).toEqual(["Pat Example"]);
    expect(filterPeople(roster, "sa").map((p) => p.name)).toEqual(["Sam Sample", "Sam"]);
    expect(filterPeople(roster, "").length).toBe(3);
    expect(filterPeople(roster, "zzz")).toEqual([]);
  });
});

describe("saving and merging keep tokens as they are", () => {
  it("two people adding different mentions to different items both survive a merge", () => {
    const base = { issues: [{ id: "i1", title: "A", notes: "" }, { id: "i2", title: "B", notes: "" }] };
    const mine = { issues: [{ id: "i1", title: "A", notes: `ask ${makeToken(PAT)}` }, base.issues[1]] };
    const theirs = { issues: [base.issues[0], { id: "i2", title: "B", notes: `ping ${makeToken(SAM)}` }] };
    const r = mergeThreeWay(base, mine, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.merged).toEqual({ issues: [{ id: "i1", title: "A", notes: `ask ${makeToken(PAT)}` }, { id: "i2", title: "B", notes: `ping ${makeToken(SAM)}` }] });
  });
  it("two people mentioning in the same note is reported as a conflict, and the stored tokens are unchanged either way", () => {
    const base = { cascade: "" };
    const r = mergeThreeWay(base, { cascade: makeToken(PAT) }, { cascade: makeToken(SAM) });
    expect(r.conflicts.length).toBe(1);
    expect([makeToken(PAT), makeToken(SAM)]).toContain((r.merged as { cascade: string }).cascade);
  });
  it("a token in untouched text survives a merge byte for byte", () => {
    const text = `keep ${makeToken(PAT)} exactly`;
    const base = { cascade: text, todos: [] as unknown[] };
    const r = mergeThreeWay(base, { ...base, todos: [{ id: "t", text: "x" }] }, { ...base, cascade: text });
    expect((r.merged as { cascade: string }).cascade).toBe(text);
  });
});
