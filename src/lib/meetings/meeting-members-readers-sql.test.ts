import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 20261219120000 made a meeting's listed attendees (l10.meeting_members) members through app.has_role_for, but four
 * readers still listed people from app.user_roles only, so a listed attendee without the meeting role opened the
 * meeting yet heard nothing of its activity or recaps and was missing from its people and the calendar's team. The
 * newest definition of each, across every migration, must count listed attendees (l10.user_is_listed). The behaviour
 * itself is checked against a real database by supabase/tests/l10_meeting_members_notify_test.sql.
 */
const DIR = join(process.cwd(), "supabase/migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** The body of the last `create [or replace] function <name>(` in migration order, up to its closing `$$;`. */
function latest(name: string): { file: string; body: string; after: string } {
  const head = new RegExp(`create (?:or replace )?function ${name.replace(/\./g, "\\.")}\\(`, "g");
  let found: { file: string; body: string; after: string } | null = null;
  for (const file of files) {
    const sql = readFileSync(join(DIR, file), "utf8");
    for (const m of sql.matchAll(head)) {
      const start = m.index!;
      const open = sql.indexOf("$$", start);
      const close = sql.indexOf("$$;", open + 2);
      found = { file, body: sql.slice(start, close + 3), after: sql.slice(close + 3, close + 400) };
    }
  }
  if (!found) throw new Error(`no migration defines ${name}`);
  return found;
}

describe("every reader of a meeting's people counts its listed attendees", () => {
  it.each(["l10.record_changes_inner", "l10.record_recap", "l10._meeting_people_as", "app._calendar_team_of"])("%s", (name) => {
    const { body } = latest(name);
    expect(body).toMatch(/l10\.user_is_listed\(/);
    // Still the role holders too, unioned (each person once), and still a SECURITY DEFINER with an empty search_path.
    expect(body).toMatch(/app\.user_roles/);
    expect(body).toMatch(/\bunion\b(?! all)/);
    expect(body).toMatch(/security definer set search_path = ''/);
  });

  it("keeps each function's grants: nobody but the definer functions may run them", () => {
    const grants: Record<string, RegExp> = {
      "l10.record_changes_inner": /revoke all on function l10\.record_changes_inner\(text, jsonb, jsonb, uuid\) from public, anon, authenticated;/,
      "l10.record_recap": /revoke all on function l10\.record_recap\(text, uuid, numeric, integer, uuid\) from public, anon, authenticated;/,
      "l10._meeting_people_as": /revoke all on function l10\._meeting_people_as\(uuid, text\) from public, anon, authenticated, service_role;/,
      "app._calendar_team_of": /revoke all on function app\._calendar_team_of\(uuid\) from public, anon, authenticated, service_role;/,
    };
    for (const [name, grant] of Object.entries(grants)) expect(latest(name).after).toMatch(grant);
  });
});
