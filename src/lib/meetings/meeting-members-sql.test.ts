import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FULL_NAMES, MEETING_KEYS, MEMBERS } from "./config";

/**
 * The page's attendee list (MEMBERS) and the database's copy (l10.meeting_members) are the same list: the owner, 27 Nov
 * 2026, "there are already attendees there". The newest migration that writes l10.meeting_members must list exactly
 * MEMBERS by full name, so changing one without the other fails here.
 */
const DIR = join(process.cwd(), "supabase/migrations");

function latestSeed(): Set<string> {
  const file = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .reverse()
    .find((f) => /insert into l10\.meeting_members \(meeting_key, name\)/.test(readFileSync(join(DIR, f), "utf8")));
  if (!file) throw new Error("no migration writes l10.meeting_members");
  const sql = readFileSync(join(DIR, file), "utf8");
  const block = sql.slice(sql.indexOf("insert into l10.meeting_members"));
  const rows = [...block.matchAll(/\('([a-z-]+)', '((?:[^']|'')+)'\)/g)].map(([, k, n]) => `${k}|${n.replace(/''/g, "'")}`);
  return new Set(rows);
}

describe("l10.meeting_members is MEMBERS (the owner, 27 Nov 2026: \"there are already attendees there\")", () => {
  it("lists every meeting's attendees by full name, and nobody else", () => {
    const expected = new Set(MEETING_KEYS.flatMap((k) => MEMBERS[k].map((n) => `${k}|${FULL_NAMES[n] ?? n}`)));
    expect([...latestSeed()].sort()).toEqual([...expected].sort());
  });
  it("no migration after the People page empties the list: people added from the page would be lost", () => {
    const later = readdirSync(DIR).filter((f) => f.endsWith(".sql") && f > "20270115120000");
    for (const f of later) {
      for (const [statement] of readFileSync(join(DIR, f), "utf8").matchAll(/delete from l10\.meeting_members[^;]*;/g)) expect(statement, f).toMatch(/\bnot (mm\.)?from_page\b/);
    }
  });
});
