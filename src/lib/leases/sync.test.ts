import { describe, expect, it } from "vitest";
import { LEASE_BOOK } from "../data/lease-book";
import { applyChanges, display, minusDays, normalizeChanges } from "./sync";

describe("lease book sync", () => {
  it("keeps only real, valid changes to known fields, with the current value", () => {
    const changes = normalizeChanges(LEASE_BOOK, "kearney", [
      {
        field: "exp",
        value: "2031-12-31",
        page: "p.1 §3",
        reason: "Renewal extends the term",
      },
      { field: "mo", value: "$4,400.00", page: "p.1", reason: "New rent" },
      { field: "sf", value: 2400, page: "p.1", reason: "Same as now" },
      { field: "landlord", value: "  ", page: "", reason: "" },
      {
        field: "noticeDeadline",
        value: "2031-02-30",
        page: "",
        reason: "Not a real date",
      },
      { field: "hacked", value: "x", page: "", reason: "" },
      {
        field: "exp",
        value: "2040-01-01",
        page: "",
        reason: "Duplicate field",
      },
    ]);
    expect(changes.map((c) => [c.field, c.current, c.proposed])).toEqual([
      ["exp", "2028-12-31", "2031-12-31"],
      ["mo", 4200, 4400],
    ]);
  });

  it("checks options and steps", () => {
    const [opts] = normalizeChanges(LEASE_BOOK, "kearney", [
      {
        field: "options",
        options: [
          {
            start: "2032-01-01",
            end: "2036-12-31",
            rentPerSqFt: 23,
            monthlyRent: 4600,
          },
        ],
        page: "p.2",
        reason: "",
      },
    ]);
    expect(opts.proposed).toEqual([
      { s: "2032-01-01", e: "2036-12-31", psf: 23, mo: 4600 },
    ]);
    expect(
      normalizeChanges(LEASE_BOOK, "kearney", [
        {
          field: "options",
          options: [
            {
              start: "2036-01-01",
              end: "2032-01-01",
              rentPerSqFt: 1,
              monthlyRent: 1,
            },
          ],
        },
      ]),
    ).toEqual([]);
    const [step] = normalizeChanges(LEASE_BOOK, "kearney", [
      {
        field: "step",
        step: { date: "2027-01-01", rentPerSqFt: 21.5, monthlyRent: 4300 },
      },
    ]);
    expect(display(step.proposed)).toBe("2027-01-01: $21.50/sf ($4,300/mo)");
  });

  it("applies approved changes, recomputes the notice deadline and the runway, and notes the source", () => {
    const changes = normalizeChanges(LEASE_BOOK, "kearney", [
      { field: "exp", value: "2031-12-31", page: "p.1 §3", reason: "" },
      {
        field: "options",
        options: [
          {
            start: "2032-01-01",
            end: "2036-12-31",
            rentPerSqFt: 23,
            monthlyRent: 4600,
          },
        ],
        page: "p.2",
        reason: "",
      },
    ]);
    const next = applyChanges(LEASE_BOOK, "kearney", changes, {
      document: "Second Amendment.pdf",
      today: "2026-11-24",
    });
    const s = next.stores.kearney;
    expect(s.exp).toBe("2031-12-31");
    expect(s.noticeDeadline).toBe(minusDays("2031-12-31", s.noticeDays));
    expect(s.runway).toBe("2036-12-31");
    expect(next.abstracts.kearney.current_term_expiration).toBe("2031-12-31");
    expect(
      (next.abstracts.kearney.data_quality_notes as string[]).at(-1),
    ).toMatch(/Second Amendment\.pdf/);
    expect(next.builtOn).toBe("2026-11-24");
    // The original book is untouched.
    expect(LEASE_BOOK.stores.kearney.exp).toBe("2028-12-31");
  });

  it("works out notice deadlines", () => {
    expect(minusDays("2028-12-31", 180)).toBe("2028-07-04");
  });
});
