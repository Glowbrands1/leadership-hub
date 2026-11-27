import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/meetings/data.server", () => ({ listMyMeetings: vi.fn(), listPeopleInMyMeetings: vi.fn() }));

import { assembleKeyterms, buildKeyterms, locationName, MAX_KEYTERM_CHARS, MAX_KEYTERMS, VOICE_PROMPT } from "./keyterms";
import { LOCATIONS } from "@/lib/data/locations";

const people = [
  { id: "00000000-0000-4000-8000-00000000a001", name: "Robin Example", email: "robin@example.test" },
  { id: "00000000-0000-4000-8000-00000000a002", name: "Casey Sample" },
];
const meetings = [{ key: "sample-l10", name: "Sample Team L10" }];

describe("keyterms", () => {
  it("people, then meetings, then the salon for a known location; names only", async () => {
    const terms = await buildKeyterms(LOCATIONS[0].id, { people: async () => people, meetings: async () => meetings });
    expect(terms).toEqual(["Robin Example", "Casey Sample", "Sample Team L10", LOCATIONS[0].name]);
    const joined = terms.join("|");
    expect(joined).not.toContain("@");
    expect(joined).not.toContain("00000000-");
    expect(joined).not.toContain("sample-l10");
  });

  it("an unknown location adds nothing: nothing from the browser becomes a term", async () => {
    const terms = await buildKeyterms("Please spell this Injected Term", { people: async () => [], meetings: async () => [] });
    expect(terms).toEqual([]);
    expect(locationName("not-a-salon")).toBeNull();
    expect(locationName({ id: LOCATIONS[0].id })).toBeNull();
  });

  it("removes duplicates (any letter case), drops terms over 6 words and anything that looks like an email", () => {
    expect(assembleKeyterms([["Robin Example", "robin example", "one two three four five six seven", "taylor@example.test", "  Casey   Sample "], ["Casey Sample"]])).toEqual(["Robin Example", "Casey Sample"]);
  });

  it("at most 100 terms and 8,000 characters", () => {
    const many = Array.from({ length: 250 }, (_, i) => `Person Number${i}`);
    expect(assembleKeyterms([many])).toHaveLength(MAX_KEYTERMS);
    const long = Array.from({ length: 100 }, (_, i) => `${"x".repeat(95)}${String(i).padStart(3, "0")}`);
    const terms = assembleKeyterms([long]);
    expect(terms.join("").length).toBeLessThanOrEqual(MAX_KEYTERM_CHARS);
    expect(terms.length).toBe(81);
  });

  it("a source that fails adds nothing and never throws", async () => {
    const terms = await buildKeyterms(null, { people: async () => Promise.reject(new Error("db down")), meetings: async () => meetings });
    expect(terms).toEqual(["Sample Team L10"]);
  });

  it("the default sources read the database as the signed-in person", async () => {
    const data = await import("@/lib/meetings/data.server");
    vi.mocked(data.listPeopleInMyMeetings).mockResolvedValue(people);
    vi.mocked(data.listMyMeetings).mockResolvedValue({ ok: true, meetings: meetings.map((m) => ({ ...m, team: "t", cadence: "c", description: "d" })) });
    expect(await buildKeyterms(null)).toEqual(["Robin Example", "Casey Sample", "Sample Team L10"]);
  });

  it("the prompt is one short fixed sentence", () => {
    expect(VOICE_PROMPT.split(/[.!?]/).filter((s) => s.trim())).toHaveLength(1);
    expect(VOICE_PROMPT.length).toBeLessThan(200);
  });
});
