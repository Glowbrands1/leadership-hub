import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The Maintenance L10 replaces the previous app's sample meeting with its real one (Pau, 16 Dec 2026). The migration
 * must change the Maintenance page only, keep the replaced version in history, and carry none of Lovable's sample content.
 */
const sql = readFileSync(join(process.cwd(), "supabase/migrations/20270106120000_l10_maintenance_real_content.sql"), "utf8");
const body = sql.replace(/^--.*$/gm, "");

describe("20270106120000_l10_maintenance_real_content", () => {
  it("rewrites the Maintenance page only, after keeping the current version in history", () => {
    const updates = [...body.matchAll(/update l10\.meeting_state[\s\S]*?where ([^;]+);/g)].map((m) => m[1].trim());
    expect(updates).toEqual(["meeting_key = 'maintenance'"]);
    expect(body.indexOf("insert into l10.meeting_state_history")).toBeLessThan(body.indexOf("update l10.meeting_state"));
    expect(body).toMatch(/delete from l10\.meeting_members\s+where meeting_key = 'maintenance'/);
    expect(body).not.toMatch(/delete from l10\.meeting_members;/);
    expect(body).toMatch(/on conflict \(meeting_key, name\) do nothing/);
  });

  it("loads the real scorecard, to-dos and solved issues, and empties the rocks and headlines", () => {
    for (const k of ["rocks", "headlines", "attendees"]) expect(body).toContain(`'${k}', '[]'::jsonb`);
    // The six Bloom Growth measurables, one value per week ending, every week 01/11/2026 to 12/13/2026.
    const rows = [...body.matchAll(/'(\{"id": "mnt-[^']*(?:''[^']*)*)'::jsonb/g)].map((m) => JSON.parse(m[1].replace(/''/g, "'")));
    expect(rows.map((r) => r.metric)).toEqual(["STC Woven Tickets (Days Open)", "BCS Tickets - Woven", "STC Maint. Exp (invoices MTD)", "Cory's Vehicle Inventory", "Jon's Vehicle Inventory", "Matt's Vehicle Inventory"]);
    const endings = JSON.parse(/'weekEndings', '(\[[^']*\])'::jsonb/.exec(body)![1]) as string[];
    expect([endings.length, endings[0], endings.at(-1)]).toEqual([49, "01/11/2026", "12/13/2026"]);
    expect(body).toContain("'weekCount', 49,");
    for (const r of rows) {
      expect(r.weeks).toHaveLength(49);
      expect(r.higherIsBetter).toBe(false);
    }
    expect(rows.map((r) => r.weeks.filter((w: number | null) => w !== null).length)).toEqual([16, 16, 47, 16, 14, 1]);
    expect(rows[2]).toMatchObject({ goal: "≤ $10,000", goalValue: 10000, format: "currency" });
    expect(rows[2].weeks[0]).toBe(2899.29);
    expect(rows[0].weeks.at(-3)).toBe(16.47);
    expect(body.match(/'id', 'mnt-todo-\d'/g)).toHaveLength(4);
    expect(body.match(/'id', 'mnt-issue-\d'.*'resolved', true/g)).toHaveLength(7);
    // Every open issue, in Bloom Growth's "Oldest" order; its "MP" is Madeline Patterson.
    const open = [...body.matchAll(/'id', '(mnt-open-\d)', 'title', '([^']+)', 'notes', '', 'owner', ('[^']+'|owner), 'resolved', false/g)];
    expect(open.map((m) => m[1])).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `mnt-open-${n}`));
    expect(open.filter((m) => m[3] === "'Madeline Patterson'").map((m) => m[2])).toEqual(["Privacy Screen cleaning process", "Hydros overheating", "poly arms/cords"]);
    expect(body).toContain("Maintenance Hiring', 'notes', '', 'owner', 'Marissa Lempka'");
  });

  it("carries none of Lovable's sample content", () => {
    for (const s of ["Strong region rebound", "Two new hires", "labor % variance", "per-tan", "Unique Spa Tanner", "Revenue Comp", "Overdue to-do"]) {
      expect(body).not.toContain(s);
    }
  });
});
