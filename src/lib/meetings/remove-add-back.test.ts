import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authDecision, hubNavMode } from "../hub-auth";

/**
 * Remove, then add back, a Group B account (salon_viewer + meeting_maintenance; Pau, 17 Dec 2026). The sign-in rules open
 * the Maintenance L10 by the role, not the attendee list, so add back must return the role. The roles below go through
 * the two statements of l10_set_attendee_removed as written in the migration; supabase/tests/
 * l10_remove_attendee_archive_test.sql runs the function itself against a real database.
 */
const sql = readFileSync(join(process.cwd(), "supabase/migrations/20270108120000_l10_remove_attendee_archive_meeting.sql"), "utf8").replace(/\r\n/g, "\n");
const start = sql.indexOf("create function public.l10_set_attendee_removed(");
const body = sql.slice(start, sql.indexOf("$$;", start));
const addBack = body.slice(body.indexOf("if not p_removed then"), body.indexOf("return;"));
const remove = body.slice(body.indexOf("return;"));

const ROLE = "meeting_maintenance";
const PAGES = ["/meetings", "/meetings/maintenance", "/meetings/maintenance/history", "/meetings/calendar", "/meetings/recaps"];

function removeThenAddBack(before: string[]) {
  const deletes = /delete from app\.user_roles/.test(remove);
  const saves = /returning ur\.\*\)\s*insert into l10\.attendee_removed_roles/.test(remove);
  const restores = /insert into app\.user_roles[^;]*from l10\.attendee_removed_roles/.test(addBack);
  const removed = deletes ? before.filter((r) => r !== ROLE) : before;
  const saved = deletes && saves ? before.filter((r) => r === ROLE) : [];
  return { removed, after: restores ? [...removed, ...saved] : removed };
}

describe("remove and add back, salon_viewer + meeting_maintenance", () => {
  const before = ["salon_viewer", ROLE];
  const { removed, after } = removeThenAddBack(before);

  it("ends with the same roles as before", () => {
    expect([...after].sort()).toEqual([...before].sort());
    expect(hubNavMode(after)).toBe("maintenance");
  });

  it.each(PAGES)("%s opens before, is closed while removed, and opens again after", (path) => {
    expect(authDecision(path, "", before)).toEqual({ action: "next" });
    expect(authDecision(path, "", removed)).toEqual({ action: "redirect", to: "/salon" });
    expect(authDecision(path, "", after)).toEqual({ action: "next" });
  });

  it("restores the roles before it forgets the removal, which the saved roles go with", () => {
    expect(addBack.indexOf("insert into app.user_roles")).toBeGreaterThan(-1);
    expect(addBack.indexOf("insert into app.user_roles")).toBeLessThan(addBack.indexOf("delete from l10.attendee_removals"));
  });
});
