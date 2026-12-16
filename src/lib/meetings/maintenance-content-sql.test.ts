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

  it("loads the real to-dos and solved issues, and empties the scorecard, rocks and headlines", () => {
    for (const k of ["scorecard", "rocks", "headlines", "attendees"]) expect(body).toContain(`'${k}', '[]'::jsonb`);
    expect(body.match(/'id', 'mnt-todo-\d'/g)).toHaveLength(3);
    expect(body.match(/'id', 'mnt-issue-\d'.*'resolved', true/g)).toHaveLength(7);
    expect(body).toContain("Maintenance Hiring', 'notes', '', 'owner', 'Marissa Lempka'");
  });

  it("carries none of Lovable's sample content", () => {
    for (const s of ["Strong region rebound", "Two new hires", "labor % variance", "per-tan", "Unique Spa Tanner", "Revenue Comp", "Overdue to-do"]) {
      expect(body).not.toContain(s);
    }
  });
});
