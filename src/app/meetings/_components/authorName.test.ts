import { describe, expect, it } from "vitest";
import { authorName, initials } from "./Ids";

const people = [
  { id: "u1", name: "Pat Example" },
  { id: "u2", name: "Sam Sample" },
  { id: "u3", name: "Sam Other" },
];

describe("added-by initials", () => {
  it("keeps a full name and reads two letters", () => {
    expect(initials(authorName("Madeline Patterson", people))).toBe("MP");
  });
  it("matches a lone first name to the one member with that first name", () => {
    expect(authorName("Pat", people)).toBe("Pat Example");
    expect(initials(authorName("pat", people))).toBe("PE");
  });
  it("does not guess between two members with the same first name", () => {
    expect(authorName("Sam", people)).toBe("Sam");
  });
  it("falls back to the hub's known full names, so Marissa and Maddie are ML and MP, not both M", () => {
    expect(initials(authorName("Marissa"))).toBe("ML");
    expect(initials(authorName("Maddie"))).toBe("MP");
  });
  it("an email reads from its name part", () => {
    expect(initials(authorName("pat.example@example.com", people))).toBe("PE");
  });
});
